import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetchAll";
import { fetchKommoLeadContactInfo, fetchKommoUnsortedCanal } from "@/lib/kommoApi";
import { localDateStr } from "@/lib/dates";
import { normText, normPhone } from "@/lib/duplicates";
import { CONFIRME_AILLEURS } from "@/lib/constants";
import {
    cleanKommoName,
    detectKommoEventType,
    extractContactEntries,
    extractCustomFieldValue,
    extractLeadEntries,
    nomSembleComplet,
    parseKommoFormBody,
      KOMMO_STATUS_MAP,
} from "@/lib/kommoWebhook";

// Kommo ne matche une fiche existante que par kommo_lead_id/téléphone/email
// — jamais par nom, trop risqué de rapprocher deux personnes différentes
// sans validation humaine. Quand aucun de ces signaux ne suffit pour un
// PROSPECT, on crée quand même la fiche (ne jamais bloquer la synchro du
// haut de l'entonnoir) mais on cherche un nom proche parmi les clients
// existants pour la marquer "à vérifier" — voir migration 0068 et
// DoublonPossibleAlert (pop-up) côté app. Un lead qui arrive directement en
// "Client confirmé" sans fiche existante ne passe PAS par cette fonction :
// voir le garde-fou dans processLeadEvent (demande de Mélanie, 2026-10-15).
// Sans le check d'erreur, une requête en échec (pic de charge, timeout...)
// renvoyait data=null exactement comme "aucun match trouvé" : la fiche
// existante n'était jamais rapprochée et un doublon était créé à la place.
// Probable cause du pic de doublons du 22/09 (voir migration 88f5267, même
// jour — CPU saturé, ces requêtes non indexées étaient de bonnes
// candidates à l'échec silencieux). On distingue maintenant l'échec
// (exception, l'appelant doit sauter cette entrée plutôt que créer un
// client) du "vraiment aucun match" (null).
async function findPossibleDuplicateByName(
  admin: ReturnType<typeof createAdminClient>,
  nom: string
): Promise<string | null> {
  const target = normText(nom);
  if (!target) return null;
  // Exclut les fiches déjà fusionnées/annulées (fusionnerClients,
  // AppShell.tsx) — sans ça, un nouveau lead au nom identique pouvait être
  // proposé en doublon de l'ancienne fiche vidée par la fusion, au lieu de
  // la fiche vivante qui a récupéré l'historique réel.
  // fetchAllRows, pas .select() seul : PostgREST plafonne à 1000 lignes par
  // requête (voir src/lib/supabase/fetchAll.ts) — la table clients a
  // dépassé 1000 lignes, un .select() simple perdait silencieusement les
  // fiches hors de cette fenêtre et ne les proposait jamais en doublon
  // (pic de doublons constaté le 2026-10-24, cette fois sans lien avec la
  // charge CPU évoquée plus haut pour l'incident du 22/09).
  const { data } = await fetchAllRows<{ id: string; nom: string; statut: string }>(
    admin,
    "clients",
    "id, nom, statut",
    "created_at",
    false
  );
  const match = data.filter((c) => c.statut !== "Client annulé").find((c) => normText(c.nom) === target);
  return match?.id ?? null;
}

// Rapprochement par téléphone, chiffres seulement — Kommo (ou une saisie
// manuelle) peut renvoyer le même numéro avec un espacement différent
// ("+33601048769" vs "+ 33 6 01 04 87 69"), et une comparaison stricte
// (.eq() sur la colonne brute) les traite comme deux personnes différentes,
// créant un doublon à chaque léger changement de formatage. Même logique de
// normalisation que findDuplicateClients (création manuelle, src/lib/duplicates.ts)
// — jusqu'ici jamais branchée côté webhook.
async function findClientIdByPhone(
  admin: ReturnType<typeof createAdminClient>,
  telephone: string
): Promise<{ id: string; statut: string; nom: string; nom_verrouille: boolean } | null> {
  const target = normPhone(telephone);
  if (!target || target.length < 6) return null;
  // fetchAllRows, voir le commentaire de findPossibleDuplicateByName
  // ci-dessus — même plafond de 1000 lignes sur ce .select().
  const { data } = await fetchAllRows<{
    id: string;
    telephone: string;
    statut: string;
    nom: string;
    nom_verrouille: boolean;
  }>(admin, "clients", "id, telephone, statut, nom, nom_verrouille", "created_at", false);
  const match = data.filter((c) => c.telephone).find((c) => normPhone(c.telephone) === target);
  return match ? { id: match.id, statut: match.statut, nom: match.nom, nom_verrouille: match.nom_verrouille } : null;
}

// Id du statut Kommo "Demande d'infos envoyée" (cf. KOMMO_STATUS_MAP) — sert
// à horodater l'entrée dans cette étape, une seule fois côté webhook
// classique (fiable), pas déduit par l'IA.
const DEMANDE_INFOS_STATUS_ID = 109792995;

// Étape 1 (lecture seule) de l'intégration Kommo : ce endpoint reçoit les
// webhooks Kommo (statut de lead, contact ajouté/modifié) et se contente de
// journaliser + relier des fiches client. Il n'envoie jamais rien vers
// Kommo — l'écriture (étape 2) sera un endpoint séparé, activé plus tard.
//
// Le token en query string est notre seule protection : Kommo n'envoie pas
// de header de signature fiable pour les webhooks classiques d'une
// intégration privée. Ne jamais rendre cette URL publique.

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
                const rawText = await request.text();
                payload = parseKommoFormBody(rawText);
        }
  } catch {
        payload = { _parse_error: true };
  }

  const admin = createAdminClient();
    const eventType = detectKommoEventType(payload);

  const { data: logRow } = await admin
      .from("kommo_webhook_events")
      .insert({ event_type: eventType, payload })
      .select("id")
      .single();

  // Le traitement part APRÈS la réponse (next/server `after`). Kommo a
  // désactivé ce webhook le 2026-09-30 avec "Webhook disabled due to an
  // invalid response", et il n'a plus rien émis pendant trois mois : le
  // traitement était fait avant de répondre, or il appelle l'API Kommo et
  // relit toute la table clients (2 400+ lignes, plusieurs allers-retours)
  // — plusieurs secondes par événement, bien au-delà de ce que Kommo
  // tolère. L'enregistrement du payload, lui, reste synchrone : même si la
  // suite échoue, l'événement est en base et le healthcheck le voit.
  after(async () => {
        try {
                const clientId = await processKommoEvent(admin, payload, eventType);
                if (clientId && logRow) {
                        await admin.from("kommo_webhook_events").update({ client_id: clientId }).eq("id", logRow.id);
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

async function processKommoEvent(
    admin: ReturnType<typeof createAdminClient>,
    payload: Record<string, unknown>,
    eventType: string
  ): Promise<string | null> {
    if (eventType === "lead_status_changed" || eventType === "lead_added") {
          return processLeadEvent(admin, payload);
    }
    if (eventType === "contact_added_or_updated") {
          return processContactEvent(admin, payload);
    }
    // task_added_or_updated / talk / inconnu : journalisés seulement pour
  // l'instant, le temps de voir de vrais payloads et décider quoi en faire.
  return null;
}

async function processLeadEvent(
      admin: ReturnType<typeof createAdminClient>,
      payload: Record<string, unknown>
    ): Promise<string | null> {
      const entries = extractLeadEntries(payload);
      let lastClientId: string | null = null;
      // Un seul appel pour tout le batch, pas un par lead — voir
      // fetchKommoUnsortedCanal (kommoApi.ts) pour pourquoi c'est le seul
      // endroit gratuit où Kommo donne le vrai canal (WhatsApp vs
      // Instagram...) d'un lead qui vient d'être créé.
      const { byLeadId: canalParLeadId } = await fetchKommoUnsortedCanal();

      for (const entry of entries) {
              const leadId = Number(entry.id);
              if (!leadId) continue;
          
              const statusId = entry.status_id ? Number(entry.status_id) : null;
              const mapped = statusId ? KOMMO_STATUS_MAP[statusId] : undefined;
              const statusNom = typeof entry.status_name === "string" && entry.status_name
                        ? entry.status_name
                        : mapped?.nom ?? "";
              const entryName = typeof entry.name === "string" ? entry.name : "";
          
              const { data: existing } = await admin
                        .from("clients")
                        .select("id, nom, telephone, email, statut, kommo_demande_infos_envoyee_le, nom_verrouille, kommo_contact_id")
                        .eq("kommo_lead_id", leadId)
                        .maybeSingle();

              if (existing) {
                        const patch: Record<string, unknown> = {
                                    kommo_pipeline_status_id: statusId,
                                    kommo_pipeline_status_nom: statusNom,
                                    kommo_synced_at: new Date().toISOString(),
                        };
                        // "Client annulé"/"Client perdu" sont des décisions manuelles côté
                        // CRM, sans équivalent dans le pipeline Kommo — un webhook qui
                        // resynchronise juste le statut (message reçu, etc., sans que
                        // personne n'ait rouvert le lead côté Kommo) ne doit jamais les
                        // écraser silencieusement en le repassant "Client confirmé".
                        if (mapped && existing.statut !== "Client annulé" && existing.statut !== "Client perdu") {
                                    // "Client confirmé" n'est jamais écrit automatiquement : seule
                                    // une employée/la direction crée ou transforme une fiche en
                                    // client confirmé (elle créera sa propre nouvelle fiche à la
                                    // main). Un lead qui passe "Réservé" côté Kommo sur une fiche
                                    // encore Prospect bascule donc vers CONFIRME_AILLEURS — elle
                                    // sort des listes actives sans jamais se faire passer pour la
                                    // vraie fiche confirmée (demande de Mélanie, 2026-10-24). Si la
                                    // fiche est déjà "Client confirmé" (posé à la main), on ne
                                    // touche plus à son statut du tout.
                                    if (mapped.statutCrm === "Client confirmé") {
                                                if (existing.statut !== "Client confirmé") patch.statut = CONFIRME_AILLEURS;
                                    } else {
                                                patch.statut = mapped.statutCrm;
                                    }
                        }
                        // Horodate l'entrée dans "Demande d'infos envoyée" une seule fois
                        // (ne réécrase pas une date déjà posée si le lead y repasse).
                        if (statusId === DEMANDE_INFOS_STATUS_ID && !existing.kommo_demande_infos_envoyee_le) {
                                    patch.kommo_demande_infos_envoyee_le = localDateStr(new Date());
                        }

                        // Le nom se resynchronise à chaque webhook, mais seulement tant que
                        // personne n'a modifié le nom depuis le CRM (nom_verrouille, posé par
                        // updateClientById/addClient dès qu'une conseillère tape un nom) —
                        // sinon ça écrasait la correction manuelle de l'équipe par un pseudo
                        // Kommo jamais mis à jour (perte constatée le 30/09 sur 257 fiches).
                        // nomSembleComplet reste un filet de sécurité pour les fiches pas
                        // encore repassées par une conseillère depuis la migration du champ.
                        // Priorité au nom du LEAD lui-même (entry.name, ce que les employées
                        // éditent réellement en haut de la fiche Kommo) — le nom du CONTACT
                        // lié (récupéré via API) ne sert que de repli, car il peut être vide
                        // ou périmé (souvent un pseudo Instagram/WhatsApp jamais mis à jour)
                        // même quand le lead, lui, a été correctement renommé "Prénom NOM".
                        const cleanedFromEntry = cleanKommoName(entryName);
                        // Sans kommo_contact_id posé ici, un simple renommage du CONTACT côté
                        // Kommo (webhook "contact", processContactEvent) ne retrouvait jamais
                        // cette fiche par cet id — un doublon était créé à la place (vécu,
                        // demande de Mélanie 2026-10-15). On va chercher l'info de contact tant
                        // que cet id n'est pas encore connu, même quand le nom du lead suffit.
                        const info =
                                    cleanedFromEntry && existing.kommo_contact_id
                                        ? null
                                        : await fetchKommoLeadContactInfo(leadId);
                        const cleanedNom = cleanedFromEntry || cleanKommoName(info?.nom || "");
                        const nomProtege = existing.nom_verrouille || nomSembleComplet(existing.nom);
                        if (cleanedNom && !nomProtege) patch.nom = cleanedNom;
                        if (info?.telephone && !existing.telephone) patch.telephone = info.telephone;
                        if (info?.email && !existing.email) patch.email = info.email;
                        if (info?.contactId && !existing.kommo_contact_id) patch.kommo_contact_id = info.contactId;

                        await admin.from("clients").update(patch).eq("id", existing.id);
                        lastClientId = existing.id;
                        continue;
              }
          
              let nom = entryName;
              let telephone = "";
              let email = "";
              // Capturé pour être posé sur la fiche (matchée ou créée)
              // ci-dessous — sans lui, un futur webhook "contact" (ex. simple
              // renommage côté Kommo) ne retrouve jamais cette fiche par
              // kommo_contact_id et crée un doublon à la place.
              let contactId: number | null = null;
              if (!nom) {
                        const info = await fetchKommoLeadContactInfo(leadId);
                        if (info) {
                                    nom = info.nom;
                                    telephone = info.telephone;
                                    email = info.email;
                                    contactId = info.contactId;
                        }
              } else {
                        // Le nom du lead est déjà connu (cas très courant : un lead
                        // EXISTANT qui change de pipeline/statut, ex. passage "Client
                        // confirmé") — mais sans le téléphone, le rapprochement par
                        // téléphone juste en dessous ne s'exécute jamais. Or Kommo
                        // attribue souvent un NOUVEAU lead_id à un lead déplacé dans un
                        // autre pipeline (ex. pipeline "gagné"/confirmé) : la fiche CRM
                        // existante n'était alors retrouvée ni par kommo_lead_id (déjà
                        // différent) ni par téléphone (jamais allé le chercher) → une
                        // nouvelle fiche en doublon était créée à chaque confirmation.
                        // On va donc chercher le téléphone même quand le nom est déjà là.
                        const info = await fetchKommoLeadContactInfo(leadId);
                        if (info?.telephone) telephone = info.telephone;
                        if (info?.email) email = info.email;
                        contactId = info?.contactId ?? null;
              }
              nom = cleanKommoName(nom);

              let matchedId: string | null = null;
              let matchedStatut: string | null = null;
              let matchedNom: string | null = null;
              let matchedNomVerrouille = false;
              // Une exception ici (échec de la requête, jamais un simple
              // "pas de match") ne doit jamais tomber dans le else ci-dessous
              // et créer un doublon — on saute ce lead pour ce webhook, il
              // sera retraité au prochain événement Kommo le concernant.
              try {
                        if (telephone) {
                                  const found = await findClientIdByPhone(admin, telephone);
                                  matchedId = found?.id ?? null;
                                  matchedStatut = found?.statut ?? null;
                                  matchedNom = found?.nom ?? null;
                                  matchedNomVerrouille = found?.nom_verrouille ?? false;
                        }
              } catch (e) {
                        console.error("Kommo webhook: rapprochement par téléphone échoué, lead ignoré", leadId, e);
                        continue;
              }

              if (matchedId) {
                        const gardeStatut = matchedStatut === "Client annulé" || matchedStatut === "Client perdu";
                        // Même garde-fou que ci-dessus (existing/patch.statut) : jamais
                        // d'écriture automatique de "Client confirmé" — CONFIRME_AILLEURS à
                        // la place, sauf si la fiche l'est déjà (posé à la main).
                        const statutAEcrire =
                                  mapped && !gardeStatut
                                        ? mapped.statutCrm === "Client confirmé"
                                              ? matchedStatut === "Client confirmé"
                                                    ? null
                                                    : CONFIRME_AILLEURS
                                              : mapped.statutCrm
                                        : null;
                        await admin
                                    .from("clients")
                                    .update({
                                                  kommo_lead_id: leadId,
                                                  kommo_pipeline_status_id: statusId,
                                                  kommo_pipeline_status_nom: statusNom,
                                                  kommo_synced_at: new Date().toISOString(),
                                                  ...(statutAEcrire ? { statut: statutAEcrire } : {}),
                                                  ...(nom && !(matchedNomVerrouille || nomSembleComplet(matchedNom)) ? { nom } : {}),
                                                  ...(contactId ? { kommo_contact_id: contactId } : {}),
                                    })
                                    .eq("id", matchedId);
                        lastClientId = matchedId;
              } else if (mapped?.statutCrm === "Client confirmé") {
                        // Jamais de création automatique directement en "Client confirmé" —
                        // c'est précisément ce cas qui créait des doublons invisibles (la
                        // fiche confirmée créée à la volée, jamais revue par une employée).
                        // Une employée doit créer et relier la fiche elle-même ; le prochain
                        // webhook (ou la réconciliation) la retrouvera alors normalement.
                        // Les PROSPECTS continuent eux de se créer automatiquement
                        // ci-dessous (demande de Mélanie, 2026-10-15).
                        console.log("Kommo webhook: lead déjà confirmé sans fiche CRM, ignoré (création manuelle requise)", leadId);
              } else {
                        let doublonPossibleId: string | null = null;
                        try {
                                  doublonPossibleId = await findPossibleDuplicateByName(admin, nom);
                        } catch (e) {
                                  console.error("Kommo webhook: recherche de doublon par nom échouée, lead ignoré", leadId, e);
                                  continue;
                        }
                        const canalDetecte = canalParLeadId.get(leadId);
                        const { data: created } = await admin
                                    .from("clients")
                                    .insert({
                                                  nom: nom || `Lead Kommo #${leadId}`,
                                                  statut: mapped?.statutCrm ?? "Prospect",
                                                  telephone,
                                                  email,
                                                  kommo_lead_id: leadId,
                                                  ...(contactId ? { kommo_contact_id: contactId } : {}),
                                                  kommo_pipeline_status_id: statusId,
                                                  kommo_pipeline_status_nom: statusNom,
                                                  kommo_synced_at: new Date().toISOString(),
                                                  doublon_possible_id: doublonPossibleId,
                                                  ...(canalDetecte ? { canal: canalDetecte } : {}),
                                    })
                                    .select("id")
                                    .single();
                        lastClientId = created?.id ?? null;
              }
      }
    
      return lastClientId;
}

async function processContactEvent(
    admin: ReturnType<typeof createAdminClient>,
    payload: Record<string, unknown>
  ): Promise<string | null> {
    const entries = extractContactEntries(payload);
    let lastClientId: string | null = null;
    const { byContactId: canalParContactId } = await fetchKommoUnsortedCanal();

  for (const entry of entries) {
        const contactId = Number(entry.id);
        if (!contactId) continue;

      const phone = extractCustomFieldValue(entry, "PHONE");
        const email = extractCustomFieldValue(entry, "EMAIL");
        const nom = cleanKommoName(typeof entry.name === "string" ? entry.name : "");

      const { data: existing } = await admin
          .from("clients")
          .select("id, nom, telephone, email, nom_verrouille")
          .eq("kommo_contact_id", contactId)
          .maybeSingle();

      if (existing) {
              const patch: Record<string, unknown> = { kommo_synced_at: new Date().toISOString() };
              // Le nom se resynchronise à chaque webhook, mais seulement tant que
              // personne n'a modifié le nom depuis le CRM (nom_verrouille, même
              // garde-fou que processLeadEvent — perte constatée le 30/09).
              // Téléphone/email ne se comblent eux que s'ils sont vides.
          if (nom && !(existing.nom_verrouille || nomSembleComplet(existing.nom))) patch.nom = nom;
              if (!existing.telephone && phone) patch.telephone = phone;
              if (!existing.email && email) patch.email = email;
              await admin.from("clients").update(patch).eq("id", existing.id);
              lastClientId = existing.id;
              continue;
      }

      // Pas de fiche existante liée à ce contact : on tente un rapprochement
      // par téléphone/email avant de créer un doublon. Une exception ici ne
      // doit jamais être traitée comme "aucun match" (voir findClientIdByPhone)
      // — on saute ce contact plutôt que de créer un doublon à l'aveugle.
      let matchedId: string | null = null;
      let matchedNom: string | null = null;
      let matchedNomVerrouille = false;
      try {
        if (phone) {
                const found = await findClientIdByPhone(admin, phone);
                matchedId = found?.id ?? null;
                matchedNom = found?.nom ?? null;
                matchedNomVerrouille = found?.nom_verrouille ?? false;
        }
        if (!matchedId && email) {
                const { data, error } = await admin
                  .from("clients")
                  .select("id, nom, nom_verrouille")
                  .eq("email", email)
                  .maybeSingle();
                if (error) throw new Error(`lookup by email: ${error.message}`);
                matchedId = data?.id ?? null;
                matchedNom = data?.nom ?? null;
                matchedNomVerrouille = data?.nom_verrouille ?? false;
        }
      } catch (e) {
        console.error("Kommo webhook: rapprochement de contact échoué, contact ignoré", contactId, e);
        continue;
      }

      if (matchedId) {
              await admin
                .from("clients")
                .update({
                            kommo_contact_id: contactId,
                            kommo_synced_at: new Date().toISOString(),
                            ...(nom && !(matchedNomVerrouille || nomSembleComplet(matchedNom)) ? { nom } : {}),
                })
                .eq("id", matchedId);
              lastClientId = matchedId;
      } else {
              // Un contact (pas encore un lead) ne peut créer qu'un PROSPECT —
              // jamais un client confirmé, donc pas besoin du garde-fou de
              // processLeadEvent ici.
              let doublonPossibleId: string | null = null;
              try {
                doublonPossibleId = await findPossibleDuplicateByName(admin, nom);
              } catch (e) {
                console.error("Kommo webhook: recherche de doublon par nom échouée, contact ignoré", contactId, e);
                continue;
              }
              const canalDetecte = canalParContactId.get(contactId);
              const { data: created } = await admin
                .from("clients")
                .insert({
                            nom: nom || `Contact Kommo #${contactId}`,
                            statut: "Prospect",
                            telephone: phone || "",
                            email: email || "",
                            kommo_contact_id: contactId,
                            kommo_synced_at: new Date().toISOString(),
                            doublon_possible_id: doublonPossibleId,
                            ...(canalDetecte ? { canal: canalDetecte } : {}),
                })
                .select("id")
                .single();
              lastClientId = created?.id ?? null;
      }
  }

  return lastClientId;
}
