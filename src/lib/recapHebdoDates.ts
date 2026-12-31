import { localDateStr } from "@/lib/dates";

// Helpers purs du récap hebdo (RecapHebdoAssistant.tsx côté client +
// recapHebdo.ts côté serveur) — séparés du reste pour que le composant
// client n'importe jamais src/lib/supabase/admin (clé service role).
// Les conseillères qui reçoivent le récap hebdo (email du lundi 8h +
// popup de progression).
//
// VOLONTAIREMENT VIDE depuis le 31/12/2026 : Mélanie fait désormais le
// bilan de la semaine de vive voix avec chaque conseillère, et ne veut
// plus d'envoi automatique — ni email du lundi, ni popup, pour personne.
// Tout le reste du dispositif est conservé intact (cron, route API,
// composant, table recap_hebdo_etat, moteur de calcul) : il suffit de
// remettre un prénom ici pour tout réactiver, sans rien réécrire.
//
// Historique : la liste valait ["Sylvie", "Justine"] bien après leur
// départ du 19/12 — elles ont reçu leur récap jusqu'au lundi 28/12 —
// alors qu'Audray, arrivée le 13/12, n'en avait jamais reçu un seul.
export const RECAP_EMPLOYEES: readonly string[] = [];
export type RecapEmployee = string;

export const OBJECTIFS = {
  ventes: 40,
  panierMoyen: 450,
  activitesParClient: 3.5,
  relances: 25,
  verifications: 20,
} as const;

export const PALIERS = [
  { nom: "Oasis", min: 0 },
  { nom: "Dune", min: 40 },
  { nom: "Palmeraie", min: 70 },
  { nom: "Pyramide", min: 100 },
  { nom: "Pharaon", min: 130 },
] as const;

export function palierPour(points: number) {
  let courant: (typeof PALIERS)[number] = PALIERS[0];
  for (const p of PALIERS) if (points >= p.min) courant = p;
  const suivant = PALIERS[PALIERS.indexOf(courant) + 1] || null;
  return { nom: courant.nom, suivant: suivant ? { nom: suivant.nom, pointsRestants: suivant.min - points } : null };
}

export type StatsCategories = {
  ventes: number;
  panierMoyen: number;
  activitesParClient: number;
  relances: number;
  verifications: number;
};

export function pointsSemaine(s: StatsCategories): number {
  const pct = [
    (s.ventes / OBJECTIFS.ventes) * 100,
    (s.panierMoyen / OBJECTIFS.panierMoyen) * 100,
    (s.activitesParClient / OBJECTIFS.activitesParClient) * 100,
    (s.relances / OBJECTIFS.relances) * 100,
    (s.verifications / OBJECTIFS.verifications) * 100,
  ];
  return Math.round(pct.reduce((a, b) => a + b, 0) / pct.length);
}

export const CATEGORIES: { key: keyof StatsCategories; label: string; unite: "€" | "" }[] = [
  { key: "panierMoyen", label: "panier moyen par client", unite: "€" },
  { key: "ventes", label: "ventes confirmées", unite: "" },
  { key: "activitesParClient", label: "activités par client", unite: "" },
  { key: "relances", label: "relances", unite: "" },
  { key: "verifications", label: "vérifications", unite: "" },
];

function formatNombre(n: number, unite: string): string {
  const s = n.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
  return unite === "€" ? `${s} €` : s;
}

// Message d'encouragement honnête : jamais de "continue comme ça" générique
// sur une catégorie à 0 (bug remonté par Mélanie, 2026-11-30) — on nomme
// toujours la vraie catégorie la plus faible, et on ne félicite que ce qui
// est réellement au-dessus de l'objectif.
export function messageEncouragement(
  stats: StatsCategories,
  palierSuivant: { nom: string; pointsRestants: number } | null
): string {
  const pourcentages = CATEGORIES.map((c) => ({ ...c, pct: (stats[c.key] / OBJECTIFS[c.key]) * 100, valeur: stats[c.key] }));
  const depassees = pourcentages.filter((c) => c.pct >= 100);
  const pire = [...pourcentages].sort((a, b) => a.pct - b.pct)[0];
  const meilleure = [...pourcentages].sort((a, b) => b.pct - a.pct)[0];

  if (depassees.length >= 3) {
    const noms = depassees.map((c) => c.label).join(", ");
    const suite = palierSuivant
      ? ` Encore un petit effort sur ${pire.label} (${formatNombre(pire.valeur, pire.unite)} pour viser ${formatNombre(OBJECTIFS[pire.key], pire.unite)}) et tu passes ${palierSuivant.nom} dans la foulée 🔥`
      : "";
    return `Très belle semaine 🙌 ${depassees.length} catégories sur 5 au-dessus de l'objectif : ${noms}.${suite}`;
  }
  if (depassees.length > 0) {
    return `Belle progression sur ${depassees.map((c) => c.label).join(" et ")} 🙌 Le point à rattraper maintenant : ${pire.label} (${formatNombre(pire.valeur, pire.unite)} cette semaine). Tu as ce qu'il faut pour le faire grimper 💪`;
  }
  return `Tes ${meilleure.label} sont le point fort de la semaine (${formatNombre(meilleure.valeur, meilleure.unite)}), bravo ! Le vrai point à rattraper, c'est ${pire.label} (${formatNombre(pire.valeur, pire.unite)} cette semaine) — à reprendre dès lundi 🎯`;
}

export type ActivitesAPousser = {
  sens: "montante" | "descendante";
  activites: { nom: string; actuel: number; precedent: number; delta: number }[];
};

// Alterne une semaine sur deux (voir isoWeekNumber/choisirActivitesAPousser
// côté serveur) : soit "qui montent, à pousser tant que ça plaît", soit
// "qui étaient dans le top le mois dernier et redescendent, à pousser pour
// les faire remonter" — jamais les deux en même temps, demande de
// Mélanie, 2026-11-30.
export function messageActivitesAPousser(aPousser: ActivitesAPousser): string {
  if (aPousser.activites.length === 0) return "";
  const noms = aPousser.activites.map((a) => a.nom);
  const listeNoms = noms.length === 1 ? noms[0] : `${noms.slice(0, -1).join(", ")} et ${noms[noms.length - 1]}`;
  if (aPousser.sens === "montante") {
    const details = aPousser.activites.map((a) => `${a.precedent} → ${a.actuel} réservations`).join(" / ");
    return `Les activités à pousser cette semaine : ${listeNoms}. Les clients répondent bien en ce moment (${details} ce mois-ci) — c'est le bon moment pour les proposer plus souvent.`;
  }
  const details = aPousser.activites.map((a) => `${a.precedent} → ${a.actuel} réservations`).join(" / ");
  return `Les activités à pousser cette semaine : ${listeNoms}. Elles faisaient partie des plus vendues le mois dernier et reculent ce mois-ci (${details}) — à remettre en avant auprès des clients pour inverser la tendance.`;
}

export function mondayOf(dateStr: string): string {
  const d = new Date(dateStr + "T00:00:00");
  const jour = d.getDay();
  const decalage = jour === 0 ? -6 : 1 - jour;
  d.setDate(d.getDate() + decalage);
  return localDateStr(d);
}

export function addDaysLocal(dateStr: string, n: number): string {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + n);
  return localDateStr(d);
}

// Numéro de semaine ISO — sert à alterner d'une semaine sur deux le type
// d'activité "à pousser" côté agence (montante / à relancer), demande de
// Mélanie, 2026-11-30.
export function isoWeekNumber(dateStr: string): number {
  const d = new Date(dateStr + "T00:00:00");
  const target = new Date(d.valueOf());
  const dayNr = (d.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  const firstThursday = target.valueOf();
  target.setMonth(0, 1);
  if (target.getDay() !== 4) target.setMonth(0, 1 + ((4 - target.getDay() + 7) % 7));
  return 1 + Math.round((firstThursday - target.valueOf()) / (7 * 24 * 3600 * 1000));
}
