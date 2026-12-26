import { createAdminClient } from "@/lib/supabase/admin";
import { fetchKommoLeadDetaille } from "@/lib/kommoApi";
import { KOMMO_STATUS_MAP, cleanKommoName } from "@/lib/kommoWebhook";
import { CONFIRME_AILLEURS } from "@/lib/constants";
import { noterSante, SANTE_KOMMO_RECONCILE } from "@/lib/integrationSante";

// Filet de sécurité pour le sync Kommo → CRM : le webhook classique
// n'émet pas toujours d'événement quand un lead est clôturé "Réservé"
// côté Kommo (bouton de clôture, distinct d'un simple déplacement
// d'étape) — des fiches restaient bloquées sur "Demande d'infos envoyée"
// alors que le client avait déjà payé.
//
// Réécrit le 2026-12-26. L'ancienne version interrogeait l'API une fois
// par fiche active, soit 777 appels d'affilée : Kommo ferme la connexion
// au-delà de ~7 requêtes/seconde, et une fonction Vercel est coupée bien
// avant la fin. Comme fetchKommoLead renvoyait null aussi bien sur une
// coupure que sur "rien trouvé", le cron passait au lead suivant en
// silence — résultat, zéro fiche rattrapée en trois mois, sans la moindre
// trace.
//
// Maintenant : un LOT par passage, espacé pour rester sous la limite
// Kommo, en commençant par les fiches vues il y a le plus longtemps. La
// base entière est donc couverte en quelques jours, en boucle. Une
// coupure arrête la passe et s'affiche dans le bandeau rouge du tableau
// de bord (integration_sante) au lieu de disparaître.

const ACTIVE_STATUSES = ["Prospect", "À relancer", "Programme envoyé", "Demande d'infos envoyée"];

// 7 req/s est la limite Kommo ; on vise large pour ne jamais s'en
// approcher, et 200 leads tiennent largement dans le temps d'exécution.
const LOT = 200;
const PAUSE_MS = 180;
// Deux coupures d'affilée : inutile d'insister, Kommo ne répond plus.
const PANNES_AVANT_ARRET = 2;

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function GET(request: Request) {
  const auth = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  const admin = createAdminClient();
  // "Vus il y a le plus longtemps d'abord" : c'est la reprise. Chaque
  // passage met kommo_synced_at à jour sur les fiches traitées, qui
  // repassent donc en fin de file — sans curseur à stocker nulle part.
  const { data: clients, error } = await admin
    .from("clients")
    .select("id, nom, statut, kommo_lead_id, kommo_synced_at")
    .in("statut", ACTIVE_STATUSES)
    .not("kommo_lead_id", "is", null)
    .order("kommo_synced_at", { ascending: true, nullsFirst: true })
    .limit(LOT);

  if (error) {
    await noterSante(admin, SANTE_KOMMO_RECONCILE, false, `Lecture des clients impossible : ${error.message}`);
    return Response.json({ error: error.message }, { status: 500 });
  }

  const updates: { nom: string; from: string; to: string }[] = [];
  let examines = 0;
  let absents = 0;
  let pannes = 0;
  let dernierePanne = "";

  for (const client of clients ?? []) {
    await dormir(PAUSE_MS);
    const reponse = await fetchKommoLeadDetaille(client.kommo_lead_id as number);

    if (reponse.etat === "panne") {
      pannes++;
      dernierePanne = reponse.detail;
      if (pannes >= PANNES_AVANT_ARRET) break;
      continue;
    }
    // Une vraie réponse : la panne éventuelle n'était qu'un hoquet.
    pannes = 0;
    examines++;

    // Horodate la fiche même quand rien ne change : c'est ce qui la fait
    // passer en fin de file et permet au lot suivant d'avancer.
    const vuLe = { kommo_synced_at: new Date().toISOString() };

    if (reponse.etat === "absent") {
      absents++;
      await admin.from("clients").update(vuLe).eq("id", client.id);
      continue;
    }

    const statusId = typeof reponse.lead.status_id === "number" ? reponse.lead.status_id : null;
    const mapped = statusId !== null ? KOMMO_STATUS_MAP[statusId] : undefined;
    if (!mapped || mapped.statutCrm === client.statut) {
      await admin.from("clients").update(vuLe).eq("id", client.id);
      continue;
    }

    // Le nom corrigé par l'équipe côté Kommo au moment de clôturer le
    // lead ("Prénom NOM" à la place d'un pseudo) suit le statut.
    const cleanedNom = cleanKommoName(reponse.lead.name || "");

    // "Client confirmé" n'est jamais écrit automatiquement — seule une
    // employée crée ou transforme une fiche en client confirmé. Un lead
    // "Réservé" bascule donc vers CONFIRME_AILLEURS, qui la sort des
    // listes actives sans se faire passer pour le vrai dossier.
    const statutAEcrire = mapped.statutCrm === "Client confirmé" ? CONFIRME_AILLEURS : mapped.statutCrm;

    const { error: updateError } = await admin
      .from("clients")
      .update({
        ...vuLe,
        statut: statutAEcrire,
        kommo_pipeline_status_id: statusId,
        kommo_pipeline_status_nom: mapped.nom,
        ...(cleanedNom ? { nom: cleanedNom } : {}),
      })
      .eq("id", client.id);

    if (!updateError) {
      updates.push({ nom: client.nom as string, from: client.statut as string, to: statutAEcrire });
    }
  }

  const coupe = pannes >= PANNES_AVANT_ARRET;
  await noterSante(
    admin,
    SANTE_KOMMO_RECONCILE,
    !coupe,
    coupe
      ? `Kommo a cessé de répondre après ${examines} lead(s) : ${dernierePanne}. Les statuts ne sont plus rattrapés tant que ça dure.`
      : ""
  );

  return Response.json({
    lot: clients?.length ?? 0,
    examines,
    absents,
    updated: updates.length,
    interrompu: coupe,
    updates,
  });
}
