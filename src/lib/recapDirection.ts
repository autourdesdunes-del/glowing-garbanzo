import { createAdminClient } from "@/lib/supabase/admin";
import { resaTotalMontant } from "@/lib/resa";
import { Client, Reservation, ReservationOption, ReservationTarif } from "@/lib/types";
import { addDaysLocal, mondayOf } from "@/lib/recapHebdoDates";

// Récap hebdo personnel pour Mélanie (recapDirection — email du lundi 8h,
// voir /api/cron/recap-direction-email) — demande du 2026-11-30. Portée
// volontairement limitée à ce qui est réellement trackable dans le CRM :
// pas de TikTok/Pinterest/avis Google/articles de blog (aucune donnée
// fiable derrière), pas de "flyers en attente" (rien en base ne
// correspond à ce que Mélanie a en tête — à reprendre plus tard si un
// vrai suivi est mis en place).
type AdminClient = ReturnType<typeof createAdminClient>;

const OBJECTIF_PLANNING_JOURS = 60;
const EMPLOYEES_PLANNING = ["Sylvie", "Justine"] as const;
const EMPLOYEES_SALAIRES = ["Sylvie", "Justine"] as const;

export async function construireRecapDirection(admin: AdminClient) {
  const today = new Date().toLocaleDateString("en-CA");
  const semaineDebut = mondayOf(today);
  const semaineDerniereDebut = addDaysLocal(semaineDebut, -7);
  const semaineDerniereFin = addDaysLocal(semaineDebut, -1);

  const [enRetard, stats, activites, instagram, conversion] = await Promise.all([
    calculerEnRetard(admin, today),
    calculerStatsAgence(admin, semaineDerniereDebut, semaineDerniereFin),
    calculerActivites(admin),
    calculerInstagram(admin, semaineDerniereDebut, semaineDerniereFin),
    calculerConversion(admin, semaineDerniereDebut, semaineDerniereFin),
  ]);

  return { semaineDebut, semaineDerniereDebut, semaineDerniereFin, enRetard, stats, activites, instagram, conversion };
}

// Nouveaux contacts (prospects) de la semaine vs combien ont déjà confirmé —
// demande de Mélanie, 2026-12-07, après avoir découvert en explorant Kommo
// que certains "nouveaux contacts" sont en fait des doublons de fiche (un
// message d'une cliente déjà existante — remerciement post-séjour, par
// exemple — crée parfois une toute nouvelle ligne `clients` au lieu de
// rattacher le message à sa fiche existante, faute de numéro de téléphone
// sur ce nouveau fil Kommo pour faire le lien). On ne peut dédoublonner
// fiablement que sur le NOM COMPLET (au moins un espace, prénom+nom) déjà
// vu avant cette semaine — un match sur le seul prénom ("Nathalie",
// "Emma"...) donne beaucoup trop de faux positifs (des gens différents
// partagent juste un prénom courant) pour être utilisable automatiquement.
// Donc ce chiffre reste un plancher prudent, pas un dédoublonnage exhaustif.
async function calculerConversion(admin: AdminClient, semDebut: string, semFin: string) {
  const semFinExclusive = addDaysLocal(semFin, 1);
  const tousLesClientsRaw = await fetchAll(admin, "clients", "id, nom, statut, created_at");
  const tousLesClients = tousLesClientsRaw as unknown as { id: string; nom: string; statut: string; created_at: string }[];
  const nomNormalise = (nom: unknown) => String(nom || "").trim().toLowerCase();

  const nouveauxBruts = tousLesClients.filter((c) => c.created_at >= semDebut && c.created_at < semFinExclusive);

  let doublonsDetectes = 0;
  let confirmes = 0;
  for (const c of nouveauxBruts) {
    const nomNorm = nomNormalise(c.nom);
    const estNomComplet = nomNorm.includes(" ") && nomNorm.length > 4;
    const dejaConnuAvant =
      estNomComplet &&
      tousLesClients.some(
        (other) => other.id !== c.id && nomNormalise(other.nom) === nomNorm && other.created_at < semDebut
      );
    if (dejaConnuAvant) {
      doublonsDetectes++;
      continue;
    }
    if (c.statut === "Client confirmé") confirmes++;
  }

  return {
    nouveauxContactsBruts: nouveauxBruts.length,
    doublonsDetectes,
    nouveauxContactsNets: nouveauxBruts.length - doublonsDetectes,
    dontConfirmes: confirmes,
  };
}

async function calculerEnRetard(admin: AdminClient, today: string) {
  const { count: nConges } = await admin.from("conges").select("id", { count: "exact", head: true }).eq("statut", "En attente");
  const { count: nRemboursements } = await admin
    .from("remboursements")
    .select("id", { count: "exact", head: true })
    .neq("statut", "Effectué");

  const moisActuel = today.slice(0, 7);
  const jourDuMois = Number(today.slice(8, 10));
  const { data: profils } = await admin.from("profiles").select("id, prenom").in("prenom", EMPLOYEES_SALAIRES);
  const { data: salaires } = await admin.from("employe_salaires").select("user_id, date_versement");
  const salairesManquants =
    jourDuMois > 3
      ? (profils || [])
          .filter((p) => !(salaires || []).some((s) => s.user_id === p.id && s.date_versement.slice(0, 7) === moisActuel))
          .map((p) => p.prenom)
      : [];

  const dateLimite = addDaysLocal(today, OBJECTIF_PLANNING_JOURS);
  const { data: profilsPlanning } = await admin.from("profiles").select("id, prenom").in("prenom", EMPLOYEES_PLANNING);
  const { data: shifts } = await admin.from("planning_shifts").select("user_id, date");
  const planningEnRetard = (profilsPlanning || [])
    .filter((p) => {
      const dates = (shifts || []).filter((s) => s.user_id === p.id).map((s) => s.date);
      const derniere = dates.length ? dates.sort().pop()! : null;
      return !derniere || derniere < dateLimite;
    })
    .map((p) => p.prenom);

  return {
    congesEnAttente: nConges || 0,
    remboursementsEnAttente: nRemboursements || 0,
    salairesManquants,
    planningEnRetard,
  };
}

// Le type de requête Supabase généré est trop profond pour être nommé
// proprement ici (même souci que stats-employes/route.ts) ; "any" délibéré,
// confiné à cette seule fonction utilitaire de pagination.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fetchAll(admin: AdminClient, table: string, select: string, filter?: (q: any) => any) {
  let all: Record<string, unknown>[] = [];
  let from = 0;
  const pageSize = 1000;
  while (true) {
    let q = admin.from(table).select(select).range(from, from + pageSize - 1);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) throw error;
    all = all.concat((data as unknown as Record<string, unknown>[]) || []);
    if (!data || data.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

async function calculerStatsAgence(admin: AdminClient, semDebut: string, semFin: string) {
  const semFinExclusive = addDaysLocal(semFin, 1);
  const now = new Date();
  const moisActuel = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const moisPrecDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const moisPrecedent = `${moisPrecDate.getFullYear()}-${String(moisPrecDate.getMonth() + 1).padStart(2, "0")}`;

  const clients = await fetchAll(admin, "clients", "*", (q) => q.eq("statut", "Client confirmé"));
  const clientById = new Map((clients as Client[]).map((c) => [c.id, c]));
  const reservations = await fetchAll(admin, "reservations", "*", (q) => q.eq("statut_resa", "Confirmée"));
  const options = await fetchAll(admin, "reservation_options", "*");
  const tarifs = await fetchAll(admin, "reservation_tarifs", "*");
  const optByResa = new Map<string, ReservationOption[]>();
  (options as ReservationOption[]).forEach((o) => optByResa.set(o.reservation_id, [...(optByResa.get(o.reservation_id) || []), o]));
  const tarByResa = new Map<string, ReservationTarif[]>();
  (tarifs as ReservationTarif[]).forEach((t) => tarByResa.set(t.reservation_id, [...(tarByResa.get(t.reservation_id) || []), t]));

  function bilanMois(mk: string) {
    let ventes = 0;
    let ca = 0;
    for (const r of reservations as (Reservation & { client_id: string; date_debut: string })[]) {
      if (!r.date_debut || !r.date_debut.startsWith(mk)) continue;
      const client = clientById.get(r.client_id);
      if (!client) continue;
      ventes++;
      ca += resaTotalMontant(r, client, optByResa.get(r.id) || [], tarByResa.get(r.id) || []);
    }
    return { ventes, ca: Math.round(ca) };
  }

  const resasSemaine = (reservations as (Reservation & { client_id: string; created_at: string })[]).filter(
    (r) => clientById.has(r.client_id) && r.created_at >= semDebut && r.created_at < semFinExclusive
  ).length;

  const relances = await fetchAll(admin, "activity_log", "id", (q) =>
    q
      .eq("table_name", "clients")
      .not("changes->dernier_contact_date", "is", null)
      .gte("created_at", semDebut)
      .lt("created_at", semFinExclusive)
  );
  const verifs = await fetchAll(admin, "verifications", "id", (q) => q.gte("date", semDebut).lte("date", semFin));

  return {
    moisActuel: bilanMois(moisActuel),
    moisPrecedent: bilanMois(moisPrecedent),
    resasSemaineDerniere: resasSemaine,
    relancesSemaineDerniere: relances.length,
    verifsSemaineDerniere: verifs.length,
  };
}

async function calculerActivites(admin: AdminClient) {
  const now = new Date();
  const moisActuel = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const moisPrecDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const moisPrecedent = `${moisPrecDate.getFullYear()}-${String(moisPrecDate.getMonth() + 1).padStart(2, "0")}`;

  const clients = await fetchAll(admin, "clients", "id, statut", (q) => q.eq("statut", "Client confirmé"));
  const clientIds = new Set((clients as { id: string }[]).map((c) => c.id));
  const reservations = await fetchAll(admin, "reservations", "client_id, nom_activite, date_debut, statut_resa", (q) =>
    q.eq("statut_resa", "Confirmée")
  );

  const countsActuel: Record<string, number> = {};
  const countsPrecedent: Record<string, number> = {};
  for (const r of reservations as { client_id: string; nom_activite: string; date_debut: string | null }[]) {
    if (!clientIds.has(r.client_id) || !r.date_debut) continue;
    if (r.date_debut.startsWith(moisActuel)) countsActuel[r.nom_activite] = (countsActuel[r.nom_activite] || 0) + 1;
    if (r.date_debut.startsWith(moisPrecedent)) countsPrecedent[r.nom_activite] = (countsPrecedent[r.nom_activite] || 0) + 1;
  }
  const toutes = new Set([...Object.keys(countsActuel), ...Object.keys(countsPrecedent)]);
  const rows = [...toutes].map((nom) => ({
    nom,
    actuel: countsActuel[nom] || 0,
    precedent: countsPrecedent[nom] || 0,
    delta: (countsActuel[nom] || 0) - (countsPrecedent[nom] || 0),
  }));

  return {
    topVentes: rows
      .filter((r) => r.actuel > 0)
      .sort((a, b) => b.actuel - a.actuel)
      .slice(0, 5),
    topMoinsVentes: rows
      .filter((r) => r.actuel > 0)
      .sort((a, b) => a.actuel - b.actuel)
      .slice(0, 5),
    enHausse: rows
      .filter((r) => r.delta > 0)
      .sort((a, b) => b.delta - a.delta)
      .slice(0, 5),
    enBaisse: rows
      .filter((r) => r.delta < 0)
      .sort((a, b) => a.delta - b.delta)
      .slice(0, 5),
  };
}

async function calculerInstagram(admin: AdminClient, semDebut: string, semFin: string) {
  const semFinExclusive = addDaysLocal(semFin, 1);
  const { data: media } = await admin
    .from("instagram_media")
    .select("posted_at, media_type, views, likes, saved, shares, comments")
    .gte("posted_at", semDebut)
    .lt("posted_at", semFinExclusive)
    .order("posted_at");
  const { count: nStories } = await admin
    .from("instagram_stories")
    .select("id", { count: "exact", head: true })
    .gte("posted_at", semDebut)
    .lt("posted_at", semFinExclusive);

  return { posts: media || [], nStories: nStories || 0 };
}
