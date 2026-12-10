// Toutes les dates métier de l'app sont des chaînes "YYYY-MM-DD" en heure
// locale (date_debut, date_fin, etc.). `Date.prototype.toISOString()`
// convertit en UTC : pour tout fuseau en avance sur UTC (Europe, Égypte —
// donc toute l'équipe), minuit local tombe la veille en UTC, ce qui fait
// glisser silencieusement la date d'un jour en arrière. Ne jamais dériver
// une date "calendrier" avec toISOString — toujours passer par ces helpers.
export function localDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function todayStr(): string {
  return localDateStr(new Date());
}

// Un <input type="date"> natif ne devrait renvoyer une valeur que si les 3
// segments sont valides et complets — mais certains navigateurs ont un bug
// connu où une année tapée en partie (ex. "202" puis l'utilisateur quitte le
// champ trop vite) se retrouve complétée à tort avec un zéro en tête plutôt
// que rejetée, donnant une date du type "0202-01-31" (année 202) au lieu de
// "2027-01-31" — silencieusement enregistrée telle quelle, ce qui fait à la
// fois planter l'affichage de l'année (tronquée) et classer l'activité à
// tort comme "déjà passée" (comparaison de chaînes "0202-..." < date du
// jour). Vécu : Caroline Mombelli, deux activités 2027 touchées — demande
// de Mélanie, 2026-12-10. Les appelants de ce helper doivent ignorer le
// changement (garder l'ancienne valeur) plutôt que d'écrire une date dont
// l'année n'est pas plausible.
export function anneeDatePlausible(dateStr: string | null | undefined): boolean {
  if (!dateStr) return true; // champ vidé : jamais ce bug, toujours accepté
  const annee = Number(dateStr.slice(0, 4));
  const courante = new Date().getFullYear();
  return Number.isInteger(annee) && annee >= courante - 1 && annee <= courante + 5;
}

export function addDays(dateStr: string, n: number): string {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + n);
  return localDateStr(d);
}

// Index JS Date.getDay() (0 = dimanche) vers le nom de jour tel qu'utilisé
// dans catalogue_activites.jours_disponibles.
export const WEEKDAY_FR = [
  "Dimanche",
  "Lundi",
  "Mardi",
  "Mercredi",
  "Jeudi",
  "Vendredi",
  "Samedi",
] as const;

export function weekdayFr(dateStr: string): string {
  const d = new Date(dateStr + "T00:00:00");
  return WEEKDAY_FR[d.getDay()];
}

export function nowHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// "2026-08-28" -> "28/08" — jj/mm, convention réutilisée partout où une
// date courte doit s'afficher (annulations, billets…).
export function fmtDDMM(dateStr: string | null): string {
  if (!dateStr) return "";
  const d = new Date(dateStr + "T00:00:00");
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// "09:00" -> "9h" / "09:30" -> "9h30" — heure courte façon "à l'oral",
// jamais "09h00" avec minutes à zéro.
export function fmtHeureCourte(heure: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(heure);
  if (!m) return "";
  const h = Number(m[1]);
  const min = m[2];
  return min === "00" ? `${h}h` : `${h}h${min}`;
}

// Suffixe "(annulé le 28/08)" ou "(annulé le 28/08 à 9h)" à coller après le
// titre d'une activité annulée — heure omise si non renseignée.
export function fmtAnnulationSuffix(dateStr: string | null, heure: string): string {
  const jjmm = fmtDDMM(dateStr);
  if (!jjmm) return "(annulé)";
  const h = fmtHeureCourte(heure);
  return h ? `(annulé le ${jjmm} à ${h})` : `(annulé le ${jjmm})`;
}
