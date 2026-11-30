import { createAdminClient } from "@/lib/supabase/admin";
import { resaTotalMontant } from "@/lib/resa";
import { Client, Reservation, ReservationOption, ReservationTarif } from "@/lib/types";
import {
  addDaysLocal,
  isoWeekNumber,
  mondayOf,
  pointsSemaine,
  palierPour,
  OBJECTIFS,
  RECAP_EMPLOYEES,
  RecapEmployee,
  StatsCategories,
} from "@/lib/recapHebdoDates";

export * from "@/lib/recapHebdoDates";

// Moteur de calcul serveur du récap hebdo de motivation (/api/recap-hebdo,
// cron email) — demande de Mélanie, 2026-11-30. Visuel validé avant tout
// code (widget "recap_semaine_23_29" partagé dans la conversation) : points
// = moyenne des % d'objectif atteint sur 5 catégories, paliers
// desert-themed. Formule explicitement présentée comme une proposition, pas
// un acquis métier gravé dans le marbre.
type AdminClient = ReturnType<typeof createAdminClient>;

// Statistiques réelles d'une employée sur une fenêtre [debut, finInclus] —
// toujours basé sur created_at (quand la réservation/relance a été
// SAISIE), pas date_debut du séjour : confirmé explicitement par Mélanie
// (2026-11-30), à l'inverse de la convention "ventes" officielle de
// DirectionView.tsx qui regarde date_debut. Les deux conventions coexistent
// et ne doivent jamais être mélangées.
export async function statsEmployeSemaine(
  admin: AdminClient,
  prenom: RecapEmployee,
  debut: string,
  finInclus: string
): Promise<StatsCategories> {
  const finExclusive = addDaysLocal(finInclus, 1);

  const [{ data: reservations }, { data: clients }, { data: options }, { data: tarifs }, { data: verifs }, { data: profils }] =
    await Promise.all([
      admin
        .from("reservations")
        .select("*")
        .eq("cree_par_nom", prenom)
        .eq("statut_resa", "Confirmée")
        .gte("created_at", debut)
        .lt("created_at", finExclusive),
      admin.from("clients").select("*").eq("statut", "Client confirmé"),
      admin.from("reservation_options").select("*"),
      admin.from("reservation_tarifs").select("*"),
      admin.from("verifications").select("id").eq("nom", prenom).gte("date", debut).lte("date", finInclus),
      admin.from("profiles").select("id, email").eq("prenom", prenom).maybeSingle(),
    ]);

  const clientById = new Map(((clients as Client[]) || []).map((c) => [c.id, c]));
  const optionsByResa = new Map<string, ReservationOption[]>();
  ((options as ReservationOption[]) || []).forEach((o) => {
    optionsByResa.set(o.reservation_id, [...(optionsByResa.get(o.reservation_id) || []), o]);
  });
  const tarifsByResa = new Map<string, ReservationTarif[]>();
  ((tarifs as ReservationTarif[]) || []).forEach((t) => {
    tarifsByResa.set(t.reservation_id, [...(tarifsByResa.get(t.reservation_id) || []), t]);
  });

  const mesVentes = ((reservations as (Reservation & { client_id: string })[]) || []).filter((r) =>
    clientById.has(r.client_id)
  );

  const totalParClient = new Map<string, number>();
  for (const r of mesVentes) {
    const client = clientById.get(r.client_id)!;
    const total = resaTotalMontant(
      r as unknown as Reservation,
      client as unknown as Client,
      optionsByResa.get(r.id) || [],
      tarifsByResa.get(r.id) || []
    );
    totalParClient.set(r.client_id, (totalParClient.get(r.client_id) || 0) + total);
  }
  const nClients = totalParClient.size;
  const sommeTotale = [...totalParClient.values()].reduce((a, b) => a + b, 0);

  let nRelances = 0;
  const email = (profils as { email?: string } | null)?.email;
  if (email) {
    const { data: logs } = await admin
      .from("activity_log")
      .select("id")
      .eq("table_name", "clients")
      .eq("actor_email", email)
      .not("changes->dernier_contact_date", "is", null)
      .gte("created_at", debut)
      .lt("created_at", finExclusive);
    nRelances = (logs || []).length;
  }

  return {
    ventes: mesVentes.length,
    panierMoyen: nClients > 0 ? Math.round((sommeTotale / nClients) * 100) / 100 : 0,
    activitesParClient: nClients > 0 ? Math.round((mesVentes.length / nClients) * 100) / 100 : 0,
    relances: nRelances,
    verifications: (verifs || []).length,
  };
}

// Tendance mensuelle (mois en cours vs mois précédent) par activité —
// alimente "les activités à pousser" côté agence. Basé sur date_debut (la
// saison de l'activité), pas created_at : c'est quand elle plaît qui
// compte, pas quand elle a été saisie.
export async function tendanceActivitesMois(admin: AdminClient) {
  const now = new Date();
  const moisActuel = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const moisPrecDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const moisPrecedent = `${moisPrecDate.getFullYear()}-${String(moisPrecDate.getMonth() + 1).padStart(2, "0")}`;

  const [{ data: clients }, { data: reservations }] = await Promise.all([
    admin.from("clients").select("id, statut").eq("statut", "Client confirmé"),
    admin.from("reservations").select("client_id, nom_activite, date_debut, statut_resa").eq("statut_resa", "Confirmée"),
  ]);
  const clientIds = new Set(((clients as { id: string }[]) || []).map((c) => c.id));

  const counts: Record<string, { actuel: number; precedent: number }> = {};
  for (const r of (reservations as { client_id: string; nom_activite: string; date_debut: string | null }[]) || []) {
    if (!clientIds.has(r.client_id) || !r.date_debut) continue;
    const mk = r.date_debut.slice(0, 7);
    if (mk !== moisActuel && mk !== moisPrecedent) continue;
    counts[r.nom_activite] = counts[r.nom_activite] || { actuel: 0, precedent: 0 };
    if (mk === moisActuel) counts[r.nom_activite].actuel += 1;
    else counts[r.nom_activite].precedent += 1;
  }

  return Object.entries(counts)
    .map(([nom, c]) => ({ nom, actuel: c.actuel, precedent: c.precedent, delta: c.actuel - c.precedent }))
    .filter((r) => r.actuel >= 3 || r.precedent >= 3);
}

// Alterne une semaine sur deux entre "activités qui montent" (à pousser
// tant qu'elles plaisent) et "activités qui étaient dans le top du mois
// dernier et qui redescendent" (à pousser pour les faire remonter) —
// demande de Mélanie, 2026-11-30 : jamais les deux à la fois, jamais de
// liste figée à l'avance, toujours recalculé sur les vraies réservations.
export function choisirActivitesAPousser(
  tendances: { nom: string; actuel: number; precedent: number; delta: number }[],
  semaineDebut: string
) {
  const montante = isoWeekNumber(semaineDebut) % 2 === 0;
  if (montante) {
    const top = tendances
      .filter((t) => t.delta > 0)
      .sort((a, b) => b.delta - a.delta)
      .slice(0, 2);
    return { sens: "montante" as const, activites: top };
  }
  const top = tendances
    .filter((t) => t.precedent >= 15 && t.delta < 0)
    .sort((a, b) => a.delta - b.delta)
    .slice(0, 2);
  return { sens: "descendante" as const, activites: top };
}

function moy(nombres: number[]): number {
  if (nombres.length === 0) return 0;
  return Math.round((nombres.reduce((a, b) => a + b, 0) / nombres.length) * 100) / 100;
}

// Construit le récap complet d'une employée pour la semaine en cours
// (recap de la semaine précédente, lundi à dimanche) — utilisé par
// /api/recap-hebdo (popup) ET par le cron d'email hebdo, pour ne jamais
// dupliquer cette logique entre les deux canaux.
export async function construireRecap(admin: AdminClient, prenom: RecapEmployee) {
  const today = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, heure locale serveur
  const semaineDebut = mondayOf(today);
  const recapDebut = addDaysLocal(semaineDebut, -7);
  const recapFin = addDaysLocal(semaineDebut, -1);

  const autres = RECAP_EMPLOYEES.filter((p) => p !== prenom);

  // Les 4 semaines qui précèdent la semaine recapée : la 1ère est "semaine
  // dernière" (réutilisée telle quelle), les 4 servent à la moyenne agence —
  // moyenne des moyennes de chaque employée, jamais mélangée avec une autre
  // fenêtre (incident du 2026-11-30 : mélanger les fenêtres faussait tout).
  const fenetres4Semaines = [1, 2, 3, 4].map((k) => ({
    debut: addDaysLocal(semaineDebut, -7 * (k + 1)),
    fin: addDaysLocal(semaineDebut, -7 * k - 1),
  }));

  const [statsRecap, statsParSemaine, statsAutresParSemaine] = await Promise.all([
    statsEmployeSemaine(admin, prenom, recapDebut, recapFin),
    Promise.all(fenetres4Semaines.map((f) => statsEmployeSemaine(admin, prenom, f.debut, f.fin))),
    Promise.all(autres.flatMap((p) => fenetres4Semaines.map((f) => statsEmployeSemaine(admin, p, f.debut, f.fin)))),
  ]);

  const semaineDerniere = statsParSemaine[0];
  const moyenne4Semaines = (liste: StatsCategories[]): StatsCategories => ({
    ventes: moy(liste.map((s) => s.ventes)),
    panierMoyen: moy(liste.map((s) => s.panierMoyen)),
    activitesParClient: moy(liste.map((s) => s.activitesParClient)),
    relances: moy(liste.map((s) => s.relances)),
    verifications: moy(liste.map((s) => s.verifications)),
  });

  const moyMoiCles = moyenne4Semaines(statsParSemaine);
  const moyennesAutres = autres.map((_, i) => moyenne4Semaines(statsAutresParSemaine.slice(i * 4, i * 4 + 4)));
  const moyenneAgence: StatsCategories = {
    ventes: moy([moyMoiCles.ventes, ...moyennesAutres.map((m) => m.ventes)]),
    panierMoyen: moy([moyMoiCles.panierMoyen, ...moyennesAutres.map((m) => m.panierMoyen)]),
    activitesParClient: moy([moyMoiCles.activitesParClient, ...moyennesAutres.map((m) => m.activitesParClient)]),
    relances: moy([moyMoiCles.relances, ...moyennesAutres.map((m) => m.relances)]),
    verifications: moy([moyMoiCles.verifications, ...moyennesAutres.map((m) => m.verifications)]),
  };

  const points = pointsSemaine(statsRecap);
  const palier = palierPour(points);

  const tendances = await tendanceActivitesMois(admin);
  const aPousser = choisirActivitesAPousser(tendances, semaineDebut);

  return {
    prenom,
    semaineDebut,
    recapDebut,
    recapFin,
    objectifs: OBJECTIFS,
    stats: statsRecap,
    semaineDerniere,
    moyenneAgence,
    points,
    palier,
    aPousser,
  };
}
