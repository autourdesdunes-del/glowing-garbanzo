import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetchAll";
import {
  cleanKommoName,
  contactDuPayload,
  CRM_STATUT_TO_KOMMO_STATUS_ID,
  nomProvisoire,
  parseKommoFormBody,
} from "@/lib/kommoWebhook";
import { addKommoLeadNote, updateKommoLeadStatus } from "@/lib/kommoApi";
import { extractProspectInfoFromMessage, KommoExtractedInfo } from "@/lib/kommoExtraction";
import { localDateStr } from "@/lib/dates";
import { CANAL_A_PRECISER, PROSPECT_STATUTS } from "@/lib/constants";
import { normPhone } from "@/lib/duplicates";
import { fusionnerDoublonsSurs } from "@/lib/fusionDoublonsServeur";

// Contrairement au webhook classique (kommo/webhook/route.ts), ce chemin de
// création "premier message" ne rapprochait que par kommo_lead_id/contact_id
// — un même client qui repart sur un NOUVEAU lead Kommo (nouveau séjour,
// nouvelle conversation) créait donc systématiquement un doublon, même hors
// tout incident. Même logique de rapprochement par téléphone que le webhook
// classique, gardée volontairement séparée (fichiers indépendants) plutôt
// que partagée, comme les autres copies de ce même garde-fou dans ce repo.
type FicheRapprochee = { id: string; statut: string; nom: string | null };

// Rapprochement par téléphone ou par contact Kommo, en préférant
// TOUJOURS un dossier déjà confirmé : c'est lui qu'il faut relier au
// lead, sinon le lead retombe sur une carte prospect et la personne
// existe en double (demande de Mélanie, 2026-12-26). Une fiche archivée
// par une fusion ("Client annulé") n'est jamais rapprochée : son
// historique vit désormais sur la fiche gardée.
async function findClientByContact(
  admin: ReturnType<typeof createAdminClient>,
  telephone: string,
  contactId: number | null
): Promise<FicheRapprochee | null> {
  const target = normPhone(telephone);
  if ((!target || target.length < 6) && !contactId) return null;
  // fetchAllRows, pas .select() seul : PostgREST plafonne à 1000 lignes par
  // requête (voir src/lib/supabase/fetchAll.ts) — la table clients a
  // dépassé 1000 lignes, un .select() simple perdait silencieusement les
  // fiches hors de cette fenêtre et ne les proposait jamais en doublon
  // (pic de doublons constaté le 2026-10-24).
  const { data } = await fetchAllRows<{
    id: string;
    telephone: string;
    statut: string;
    nom: string;
    telephone_2: string | null;
    kommo_contact_id: number | null;
  }>(admin, "clients", "id, telephone, telephone_2, statut, nom, kommo_contact_id", "created_at", false);

  const candidats = data.filter((c) => {
    if (c.statut === "Client annulé") return false;
    if (contactId && c.kommo_contact_id === contactId) return true;
    if (!target || target.length < 6) return false;
    return normPhone(c.telephone) === target || normPhone(c.telephone_2) === target;
  });
  if (candidats.length === 0) return null;
  const confirme = candidats.find((c) => c.statut === "Client confirmé");
  const retenu = confirme ?? candidats[0];
  return { id: retenu.id, statut: retenu.statut, nom: retenu.nom };
}

// Sans ça, le statut avancé ici serait écrasé au prochain sync : le cron
// kommo-reconcile et le webhook classique traitent Kommo comme la seule
// source de vérité pour un lead lié (kommo_lead_id non nul) et réécrivent
// le statut CRM depuis la vraie étape Kommo dès qu'ils la revoient. Il faut
// donc pousser CE changement vers Kommo aussi, pas seulement dans le CRM —
// best-effort (jamais bloquant : le statut CRM reste posé même si l'appel
// Kommo échoue, comme pushStatutToKommo côté navigateur dans AppShell.tsx).
async function pousserStatutVersKommo(leadId: number | null, statut: string, note?: string) {
  if (!leadId) return;
  const statusId = CRM_STATUT_TO_KOMMO_STATUS_ID[statut];
  if (!statusId) return;
  await updateKommoLeadStatus(leadId, statusId);
  // Note visible directement dans le fil Kommo (là où les employées
  // travaillent) pour qu'elles comprennent pourquoi le lead vient de
  // bouger de colonne sans qu'elles l'aient fait elles-mêmes.
  if (note) await addKommoLeadNote(leadId, note);
}

// "Devis donné" et "Réservé" (étapes IA côté kommoExtraction.ts, sur les
// messages du PROSPECT) n'ont volontairement pas d'équivalent de statut
// CRM ici : pas de statut "Devis donné" dans le pipeline CRM, et une
// confirmation ne doit jamais être déclenchée par une simple détection IA
// sur un message (ça reste une action humaine, via "Passer en client
// confirmé"). "Programme envoyé" et "Demande d'infos envoyée" ne sont PAS
// déduits de ce que dit/comprend le prospect : ce sont des événements
// précis et datés côté ÉQUIPE — l'envoi d'un message reconnaissable — voir
// estMessageDemandeInfos et estMessageProgrammeEnvoye ci-dessous.

function normalizeText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, "")
    .toLowerCase();
}

// Message-type envoyé par l'équipe pour collecter les infos nécessaires à
// la validation d'une réservation (texte de référence donné par Mélanie le
// 2026-09-08) — c'est CET envoi, et rien d'autre, qui définit le statut
// "Demande d'infos envoyée". Détection par mots-clés (pas d'IA : c'est un
// message-type copié-collé par l'équipe, pas un texte à interpréter) sur
// au moins 3 marqueurs distinctifs, pour tolérer de petites variations de
// formulation sans se déclencher sur un message qui n'a rien à voir.
const DEMANDE_INFOS_MARKERS = [
  "nombre de personnes",
  "dates du sejour",
  "pseudo instagram",
  "photo des passeports",
  "comment avez-vous connu",
  "numero de chambre",
  "numero egyptien",
];

function estMessageDemandeInfos(text: string): boolean {
  const normalized = normalizeText(text);
  return DEMANDE_INFOS_MARKERS.filter((m) => normalized.includes(m)).length >= 3;
}

// Devis/programme envoyé par l'équipe (3 exemples réels donnés par
// Mélanie le 2026-09-08, très différents en contenu mais partageant
// toujours cette structure) — au moins 2 des 3 marqueurs suivants :
// "Séjour du [date]", une ligne de total ("➡️Total : 880 euros" — la
// flèche est habituelle mais pas garantie, certaines employées l'oublient
// et écrivent juste "Total : ..."), et un prix détaillé par
// adulte/enfant/personne.
const TOTAL_AVEC_MONTANT_RE = /total\D{0,15}\d/;

function estMessageProgrammeEnvoye(text: string): boolean {
  const normalized = normalizeText(text);
  let marqueurs = 0;
  if (normalized.includes("sejour du")) marqueurs++;
  if (TOTAL_AVEC_MONTANT_RE.test(normalized)) marqueurs++;
  if (
    normalized.includes("euros par adulte") ||
    normalized.includes("euros par enfant") ||
    normalized.includes("euros par personne")
  ) {
    marqueurs++;
  }
  return marqueurs >= 2;
}

// Un seul message peut en théorie matcher les deux déclencheurs (rare en
// pratique, les marqueurs des deux visent des messages très différents) —
// dans ce cas on avance vers l'étape la plus loin dans le pipeline, jamais
// les deux à la fois ni en arrière.
function statutCibleDepuisMessageEquipe(text: string): string | null {
  const demandeInfos = estMessageDemandeInfos(text);
  const programmeEnvoye = estMessageProgrammeEnvoye(text);
  if (demandeInfos && programmeEnvoye) {
    return PROSPECT_STATUTS.indexOf("Demande d'infos envoyée") > PROSPECT_STATUTS.indexOf("Programme envoyé")
      ? "Demande d'infos envoyée"
      : "Programme envoyé";
  }
  if (demandeInfos) return "Demande d'infos envoyée";
  if (programmeEnvoye) return "Programme envoyé";
  return null;
}

// Étape 2 (légère) de l'intégration Kommo : reçoit, message par message, le
// texte des conversations WhatsApp/Instagram — via un scénario Salesbot
// configuré dans Kommo ("message reçu → envoyer vers cette URL"), car le
// webhook classique Kommo (route /api/kommo/webhook) ne contient jamais le
// texte des messages. On ne stocke jamais ce texte dans Supabase : chaque
// message met juste à jour, via l'IA, un petit état structuré sur la fiche
// (dates de séjour estimées, hôtel, PAX, résumé, activités d'intérêt).
//
// Payload attendu (JSON ou form-urlencoded), à configurer côté Salesbot :
//   token       : le KOMMO_WEBHOOK_SECRET, en query string (?token=...)
//   lead_id     : id du lead Kommo (prioritaire pour retrouver la fiche)
//   contact_id  : id du contact Kommo (utilisé si pas de lead_id)
//   text        : le texte du message
//   direction   : "in" (message du prospect) ou "out" (message envoyé par l'équipe)

export async function POST(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token");
  const expected = process.env.KOMMO_WEBHOOK_SECRET;

  if (!expected || token !== expected) {
    return new Response("Unauthorized", { status: 401 });
  }

  const contentType = request.headers.get("content-type") || "";
  let payload: Record<string, unknown> = {};
  try {
    if (contentType.includes("application/json")) {
      payload = await request.json();
    } else {
      payload = parseKommoFormBody(await request.text());
    }
  } catch {
    payload = { _parse_error: true };
  }

  const admin = createAdminClient();

  const { data: logRow } = await admin
    .from("kommo_webhook_events")
    .insert({ event_type: "prospect_message", payload })
    .select("id")
    .single();

  // Tout le traitement part APRÈS la réponse (next/server `after`) :
  // extraction IA, relecture de toute la table clients, fusion des
  // doublons — plusieurs secondes. Kommo coupe un webhook qui traîne,
  // c'est exactement ce qu'il a fait au webhook "changement d'étape" le
  // 2026-09-30 ("Webhook disabled due to an invalid response"). Celui-ci
  // n'a tenu que parce qu'il était plus léger ; la fusion automatique
  // ajoutée le 2026-12-26 l'aurait fait basculer à son tour.
  after(async () => {
    try {
      const clientId = await processMessage(admin, payload);
      if (clientId && logRow) {
        await admin.from("kommo_webhook_events").update({ client_id: clientId }).eq("id", logRow.id);
      }
      // Si cette carte prospect a un dossier confirmé évident en face, on
      // la fusionne tout de suite plutôt que d'attendre qu'une conseillère
      // la voie — c'est ce message-ci qui la faisait remonter dans les
      // relances (demande de Mélanie, 2026-12-26).
      if (clientId) {
        try {
          await fusionnerDoublonsSurs(admin, { prospectId: clientId });
        } catch (e) {
          console.error("Kommo message: fusion automatique échouée", clientId, e);
        }
      }
    } catch (err) {
      if (logRow) {
        await admin
          .from("kommo_webhook_events")
          .update({ error: String(err instanceof Error ? err.message : err) })
          .eq("id", logRow.id);
      }
    }
  });

  return new Response("ok", { status: 200 });
}

async function processMessage(
  admin: ReturnType<typeof createAdminClient>,
  payload: Record<string, unknown>
): Promise<string | null> {
  const leadId = payload.lead_id ? Number(payload.lead_id) : null;
  const contactId = payload.contact_id ? Number(payload.contact_id) : null;
  const text = typeof payload.text === "string" ? payload.text : "";
  const direction = payload.direction === "out" ? "out" : "in";
  if (!leadId && !contactId) return null;

  const nowIso = new Date().toISOString();
  const SELECT_FIELDS =
    "id, nom, telephone, canal, pseudo_contact, kommo_contact_id, statut, kommo_lead_id, kommo_resume, kommo_sejour_debut_estime, kommo_sejour_fin_estime, kommo_hotel_estime, kommo_nb_adultes_estime, kommo_nb_enfants_estime, kommo_ages_enfants_estime, kommo_activites_interet, kommo_activites_a_eviter, kommo_programme_envoye_resume, kommo_etape_detectee, kommo_premier_echange_le, kommo_demande_infos_envoyee_le";

  let query = admin.from("clients").select(SELECT_FIELDS);
  query = leadId ? query.eq("kommo_lead_id", leadId) : query.eq("kommo_contact_id", contactId);
  const selectRes = await query.maybeSingle();
  if (selectRes.error) throw new Error(`select existing failed: ${selectRes.error.message}`);
  let existing = selectRes.data;
  let isNewClient = false;

  // Premier message d'un lead qui vient d'apparaître dans Kommo : la fiche
  // CRM n'existe pas encore (le webhook classique "lead_added" arrive
  // parfois après, ou pas du tout selon la config Kommo) — on la crée ici
  // à la volée avec ce que le payload du message fournit déjà, plutôt que
  // de perdre ce premier message.
  if (!existing) {
    isNewClient = true;
    const additionalData = (payload.additional_data as Record<string, unknown>) || {};
    // Le contact du lead vit à trois endroits selon les payloads : on les
    // regarde tous (voir contactDuPayload). Avant, seul
    // main_contact_phones était lu — vide près d'une fois sur deux —, donc
    // aucun rapprochement n'était tenté et une carte prospect naissait à
    // côté du dossier confirmé déjà saisi par la conseillère.
    const duPayload = contactDuPayload(additionalData);
    const nom =
      duPayload.nomContact ||
      duPayload.nomLead ||
      (leadId ? `Lead Kommo #${leadId}` : `Contact Kommo #${contactId}`);
    const telephone = duPayload.telephone;
    const contactIdPayload = contactId ?? duPayload.contactId;
    const status = additionalData.status as { id?: number; name?: string } | undefined;

    // Un même client reparti sur un nouveau lead/contact Kommo (nouveau
    // séjour, nouvelle conversation) ne doit pas créer une deuxième fiche —
    // on rattache ce nouveau lead/contact à la fiche existante au lieu d'en
    // créer une autre. Une exception ici (échec de la requête) ne doit
    // jamais être traitée comme "aucun match" : mieux vaut relancer ce
    // message au prochain appel que créer un doublon à l'aveugle.
    const rapproche = await findClientByContact(admin, telephone, contactIdPayload);
    const matchedId = rapproche?.id ?? null;

    if (matchedId) {
      const relinkRes = await admin
        .from("clients")
        .update({
          kommo_lead_id: leadId ?? undefined,
          kommo_contact_id: contactIdPayload ?? undefined,
          kommo_premier_echange_le: nowIso,
          kommo_synced_at: nowIso,
        })
        .eq("id", matchedId)
        .select(SELECT_FIELDS)
        .single();
      if (relinkRes.error) throw new Error(`relink existing client failed: ${relinkRes.error.message}`);
      existing = relinkRes.data;
      isNewClient = false;
    } else {
      const insertRes = await admin
        .from("clients")
        .insert({
          nom,
          statut: "Prospect",
          telephone,
          // Déduit du contact Kommo, jamais "WhatsApp" par défaut : voir
          // canalDuContact() et la migration 0240.
          canal: duPayload.canal,
          ...(duPayload.username ? { pseudo_contact: duPayload.username } : {}),
          kommo_lead_id: leadId,
          kommo_contact_id: contactIdPayload,
          kommo_pipeline_status_id: status?.id ?? null,
          kommo_pipeline_status_nom: status?.name || "",
          kommo_premier_echange_le: nowIso,
          kommo_synced_at: nowIso,
        })
        .select(SELECT_FIELDS)
        .single();
      if (insertRes.error) {
        // Deux messages quasi simultanés pour un même lead tout juste créé
        // peuvent tous les deux ne trouver aucune fiche existante et tenter
        // de la créer — le premier réussit, le second tombe sur la contrainte
        // unique (kommo_lead_id/kommo_contact_id). Plutôt que de perdre ce
        // message, on relit la fiche que l'autre requête vient de créer.
        if (insertRes.error.code === "23505") {
          const retryQuery = leadId
            ? admin.from("clients").select(SELECT_FIELDS).eq("kommo_lead_id", leadId)
            : admin.from("clients").select(SELECT_FIELDS).eq("kommo_contact_id", contactId);
          const retryRes = await retryQuery.maybeSingle();
          if (retryRes.error || !retryRes.data) {
            throw new Error(`create client failed: ${insertRes.error.message}`);
          }
          existing = retryRes.data;
          isNewClient = false;
        } else {
          throw new Error(`create client failed: ${insertRes.error.message}`);
        }
      } else {
        existing = insertRes.data;
      }
    }
  }
  if (!existing) return null;

  // Chaque message rafraîchit ce que Kommo sait du contact, même sur une
  // fiche déjà connue : le nom tant qu'il est resté provisoire ("Lead
  // #25248470", le nom par défaut de Kommo — 588 des 600 derniers
  // événements), et le téléphone/contact tant qu'ils sont vides. Sans ça
  // une carte gardait son nom de lead à vie : introuvable par son nom
  // dans le CRM, et impossible à rapprocher du dossier confirmé faute de
  // numéro (relevé par Mélanie le 2026-12-26). On ne réécrase jamais un
  // nom ou un numéro déjà saisis par l'équipe.
  const duLead = contactDuPayload(payload.additional_data);
  const rafraichi: Record<string, unknown> = {};
  const nomKommo = duLead.nomContact || duLead.nomLead;
  if (nomKommo && !nomProvisoire(nomKommo) && nomProvisoire(existing.nom)) rafraichi.nom = nomKommo;
  if (duLead.telephone && !existing.telephone) rafraichi.telephone = duLead.telephone;
  if (duLead.contactId && !existing.kommo_contact_id) rafraichi.kommo_contact_id = duLead.contactId;
  if (duLead.username && !existing.pseudo_contact) rafraichi.pseudo_contact = duLead.username;
  // Le canal se précise dès que Kommo donne enfin un signal, jamais dans
  // l'autre sens : un canal choisi par l'équipe n'est pas réécrasé.
  if (duLead.canal !== CANAL_A_PRECISER && existing.canal === CANAL_A_PRECISER) {
    rafraichi.canal = duLead.canal;
  }
  if (Object.keys(rafraichi).length > 0) {
    // Le contact Kommo porte un index unique (migration 0027) : s'il est
    // déjà sur une autre fiche, on garde au moins le reste plutôt que de
    // perdre toute la mise à jour.
    const { error } = await admin.from("clients").update(rafraichi).eq("id", existing.id);
    if (error && rafraichi.kommo_contact_id) {
      delete rafraichi.kommo_contact_id;
      if (Object.keys(rafraichi).length > 0) {
        await admin.from("clients").update(rafraichi).eq("id", existing.id);
      }
    }
  }

  // Date du tout premier échange et de dernier échange (dans chaque sens) —
  // posées à chaque message reçu, indépendamment du contenu, y compris les
  // messages sans texte (photo, sticker...).
  const echangePatch: Record<string, unknown> = {};
  if (!isNewClient && !existing.kommo_premier_echange_le) echangePatch.kommo_premier_echange_le = nowIso;
  if (direction === "out") echangePatch.kommo_last_team_reply_at = nowIso;
  else echangePatch.kommo_last_client_message_at = nowIso;

  // Un message de l'équipe (direction "out") ne sert qu'à horodater la
  // réponse — jamais d'appel IA dessus : l'extraction ne sert qu'à
  // comprendre ce que dit le PROSPECT, pas à analyser nos propres messages.
  // Ça divise par ~2 le nombre d'appels IA (voir project_kommo_etape_detectee).
  // Exception : on regarde quand même (sans IA, juste des mots-clés) si CE
  // message de l'équipe est un message reconnaissable — demande d'infos ou
  // programme/devis — seul déclencheur de ces deux statuts.
  if (!text.trim() || direction === "out") {
    const statutPatch: Record<string, unknown> = {};
    let noteKommo: string | undefined;
    const statutCible = direction === "out" && text.trim() ? statutCibleDepuisMessageEquipe(text) : null;
    if (
      statutCible &&
      PROSPECT_STATUTS.includes(existing.statut) &&
      PROSPECT_STATUTS.indexOf(statutCible) > PROSPECT_STATUTS.indexOf(existing.statut)
    ) {
      statutPatch.statut = statutCible;
      if (statutCible === "Demande d'infos envoyée") {
        if (!existing.kommo_demande_infos_envoyee_le) {
          statutPatch.kommo_demande_infos_envoyee_le = localDateStr(new Date());
        }
        noteKommo =
          "🤖 Message-type de demande d'infos détecté (nom, pax, dates, hôtel, contact, passeports...) → prospect déplacé automatiquement dans \"Demande d'infos envoyée\".";
      } else if (statutCible === "Programme envoyé") {
        noteKommo =
          "🤖 Programme/devis détecté (séjour, prix détaillé par personne, total) → prospect déplacé automatiquement dans \"Programme envoyé\".";
      }
    }
    if (Object.keys(echangePatch).length > 0 || Object.keys(statutPatch).length > 0) {
      const patchRes = await admin
        .from("clients")
        .update({ ...echangePatch, ...statutPatch })
        .eq("id", existing.id);
      if (patchRes.error) throw new Error(`update echange dates failed: ${patchRes.error.message}`);
      if (typeof statutPatch.statut === "string") {
        await pousserStatutVersKommo(existing.kommo_lead_id, statutPatch.statut, noteKommo);
      }
    }
    return existing.id;
  }

  const previousInfo: KommoExtractedInfo = {
    resume: existing.kommo_resume || null,
    sejour_debut_estime: existing.kommo_sejour_debut_estime,
    sejour_fin_estime: existing.kommo_sejour_fin_estime,
    hotel_estime: existing.kommo_hotel_estime || null,
    nb_adultes_estime: existing.kommo_nb_adultes_estime,
    nb_enfants_estime: existing.kommo_nb_enfants_estime,
    ages_enfants_estime: existing.kommo_ages_enfants_estime || null,
    activites_interet: existing.kommo_activites_interet || null,
    activites_a_eviter: existing.kommo_activites_a_eviter || null,
    programme_envoye_resume: existing.kommo_programme_envoye_resume || null,
    etape_detectee: existing.kommo_etape_detectee || null,
    // Jamais reporté d'un message à l'autre — l'IA le réévalue à chaque
    // fois sur le seul message courant (voir kommoExtraction.ts).
    incident_signale: null,
  };

  const updated = await extractProspectInfoFromMessage({
    previousInfo,
    newMessageText: text,
    newMessageDirection: direction,
    todayStr: localDateStr(new Date()),
  });
  if (!updated) return existing.id;

  const updateRes = await admin
    .from("clients")
    .update({
      ...echangePatch,
      kommo_resume: updated.resume || "",
      kommo_sejour_debut_estime: updated.sejour_debut_estime,
      kommo_sejour_fin_estime: updated.sejour_fin_estime,
      kommo_hotel_estime: updated.hotel_estime || "",
      kommo_nb_adultes_estime: updated.nb_adultes_estime,
      kommo_nb_enfants_estime: updated.nb_enfants_estime,
      kommo_ages_enfants_estime: updated.ages_enfants_estime || "",
      kommo_activites_interet: updated.activites_interet || "",
      kommo_activites_a_eviter: updated.activites_a_eviter || "",
      kommo_programme_envoye_resume: updated.programme_envoye_resume || "",
      kommo_etape_detectee: updated.etape_detectee || "",
      kommo_extraction_updated_at: nowIso,
    })
    .eq("id", existing.id);
  if (updateRes.error) throw new Error(`update client failed: ${updateRes.error.message}`);

  return existing.id;
}
