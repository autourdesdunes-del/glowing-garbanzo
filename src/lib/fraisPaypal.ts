import type { SupabaseClient } from "@supabase/supabase-js";
import type { PaiementEtape, PaypalPaiement } from "@/lib/types";

// Frais PayPal pris en charge par l'agence.
//
// Un paiement envoyé sans « entre proches » arrive amputé des frais : 45 €
// envoyés, 43,34 € reçus. Sans geste de l'agence, ces 1,66 € restent dus
// et s'affichent partout comme « 1,66 € to pay to activity » — alors que
// personne ne va les réclamer au comptoir.
//
// Le geste s'écrit à deux endroits : `frais_offerts` sur le paiement (ce
// que ça coûte à l'agence, pour le total du mois) et une ligne d'étape de
// paiement (pour que tous les calculs de reste à payer la voient). Voir la
// migration 0237.

/** Mode de l'étape qui porte les frais offerts — reconnu à l'affichage. */
export const MODE_FRAIS_OFFERTS = "Frais PayPal offerts";

/** Un paiement sur lequel l'agence peut offrir les frais. */
export function peutOffrirFrais(p: PaypalPaiement): boolean {
  return !p.entre_proches && Number(p.frais) > 0;
}

/** Les frais sont-ils déjà pris en charge ? */
export function fraisDejaOfferts(p: PaypalPaiement): boolean {
  return Number(p.frais_offerts) > 0;
}

/** Montant des frais, toujours positif. */
export function montantFrais(p: PaypalPaiement): number {
  return Math.round((Number(p.frais) || 0) * 100) / 100;
}

/** Une étape de paiement qui porte des frais offerts. */
export function estEtapeFraisOfferts(e: PaiementEtape): boolean {
  return e.mode === MODE_FRAIS_OFFERTS;
}

/**
 * Total des frais offerts sur un mois donné (AAAA-MM), d'après la date de
 * réception du paiement PayPal — pas la date du geste : ce qui compte est
 * le mois où l'argent est entré amputé.
 */
export function fraisOffertsDuMois(paiements: PaypalPaiement[], mois: string): number {
  const total = paiements
    .filter((p) => Number(p.frais_offerts) > 0 && (p.paypal_recu_le || "").slice(0, 7) === mois)
    .reduce((s, p) => s + (Number(p.frais_offerts) || 0), 0);
  return Math.round(total * 100) / 100;
}

/** Note portée par la ligne d'étape, pour que l'historique se relise seul. */
export function noteFraisOfferts(p: PaypalPaiement): string {
  const eur = (n: number) => (Number(n) || 0).toLocaleString("fr-FR");
  return `Frais PayPal pris en charge par l'agence — ${eur(montantFrais(p))} € retenus sur les ${eur(
    p.montant
  )} € envoyés`;
}

// Écriture en base, partagée par les deux endroits qui offrent les frais :
// le rattachement (AppShell) et la fenêtre Paiements d'une fiche
// (ClientDetail). Chacun met ensuite à jour son propre état local.
/**
 * Crée la ligne « frais offerts » et marque le paiement. Rend l'étape
 * créée, ou null si quelque chose a échoué — dans ce cas rien n'est resté
 * à moitié écrit : la ligne est retirée si le paiement n'a pas pu suivre.
 */
export async function offrirFraisPaypalDb(
  db: SupabaseClient,
  paiement: PaypalPaiement,
  clientId: string
): Promise<PaiementEtape | null> {
  const montant = montantFrais(paiement);
  if (montant <= 0) return null;
  const { data, error } = await db
    .from("paiements_etapes")
    .insert({
      client_id: clientId,
      montant,
      mode: MODE_FRAIS_OFFERTS,
      date: paiement.paypal_recu_le.slice(0, 10),
      note: noteFraisOfferts(paiement),
      activite_nom: "",
      montant_egp: 0,
      paypal_paiement_id: paiement.id,
    })
    .select()
    .single();
  if (error || !data) return null;
  const etape = data as PaiementEtape;
  const { error: errPaiement } = await db
    .from("paypal_paiements")
    .update({ frais_offerts: montant })
    .eq("id", paiement.id);
  if (errPaiement) {
    await db.from("paiements_etapes").delete().eq("id", etape.id).eq("mode", MODE_FRAIS_OFFERTS);
    return null;
  }
  return etape;
}

/** Retour en arrière : les frais redeviennent à la charge de la cliente. */
export async function annulerFraisPaypalDb(db: SupabaseClient, paiement: PaypalPaiement): Promise<boolean> {
  const { error } = await db
    .from("paiements_etapes")
    .delete()
    .eq("paypal_paiement_id", paiement.id)
    .eq("mode", MODE_FRAIS_OFFERTS);
  if (error) return false;
  const { error: errPaiement } = await db
    .from("paypal_paiements")
    .update({ frais_offerts: 0 })
    .eq("id", paiement.id);
  return !errPaiement;
}
