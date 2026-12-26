import type { SupabaseClient } from "@supabase/supabase-js";

// Journal de santé des intégrations (table integration_sante, migration
// 0239) : une ligne par vérification, toujours écrasée.
//
// Raison d'être : la panne du jeton Kommo a duré trois mois sans que
// personne la voie. Toute panne doit maintenant laisser une trace lisible
// dans le CRM, pas seulement dans des logs que personne ne lit.

export const SANTE_KOMMO_API = "kommo_api";
export const SANTE_KOMMO_RECONCILE = "kommo_reconcile";
export const SANTE_KOMMO_WEBHOOK_ETAPES = "kommo_webhook_etapes";

export type LigneSante = {
  cle: string;
  ok: boolean;
  detail: string;
  en_panne_depuis: string | null;
  verifie_le: string;
};

export const LIBELLES_SANTE: Record<string, string> = {
  [SANTE_KOMMO_API]: "API Kommo",
  [SANTE_KOMMO_RECONCILE]: "Rattrapage des statuts Kommo",
  [SANTE_KOMMO_WEBHOOK_ETAPES]: "Webhook Kommo « changement d'étape »",
};

/**
 * Enregistre le résultat d'une vérification. `en_panne_depuis` est posé au
 * premier échec et conservé tant que la panne dure — c'est lui qui permet
 * d'afficher depuis quand, plutôt qu'un "en panne" sans profondeur.
 *
 * Volontairement silencieux en cas d'échec d'écriture : cette fonction est
 * appelée depuis des chemins best-effort (webhook, cron) qu'elle ne doit
 * jamais faire tomber.
 */
export async function noterSante(
  admin: SupabaseClient,
  cle: string,
  ok: boolean,
  detail = ""
): Promise<void> {
  try {
    const maintenant = new Date().toISOString();
    let enPanneDepuis: string | null = null;
    if (!ok) {
      const { data } = await admin
        .from("integration_sante")
        .select("ok, en_panne_depuis")
        .eq("cle", cle)
        .maybeSingle();
      enPanneDepuis = data && !data.ok && data.en_panne_depuis ? data.en_panne_depuis : maintenant;
    }
    await admin
      .from("integration_sante")
      .upsert({ cle, ok, detail, en_panne_depuis: enPanneDepuis, verifie_le: maintenant });
  } catch {
    // Une panne de journalisation ne doit pas masquer l'action en cours.
  }
}

/** Les pannes en cours, celles qui méritent le bandeau rouge. */
export function pannesEnCours(lignes: LigneSante[]): LigneSante[] {
  return lignes.filter((l) => !l.ok);
}

export function depuisQuand(ligne: LigneSante): string {
  if (!ligne.en_panne_depuis) return "";
  const jours = Math.floor((Date.now() - Date.parse(ligne.en_panne_depuis)) / 86400000);
  if (jours <= 0) return "depuis aujourd'hui";
  if (jours === 1) return "depuis hier";
  if (jours < 31) return `depuis ${jours} jours`;
  const mois = Math.round(jours / 30);
  return `depuis ${mois} mois`;
}
