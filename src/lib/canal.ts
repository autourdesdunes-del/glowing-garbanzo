import { CANAL_A_PRECISER } from "./constants";

// Canal d'une fiche quand Kommo n'a rien pu nous dire.
//
// Kommo ne remplit jamais le champ "username" de ses contacts (0 fois sur
// 1 000 messages relus), et la file /leads/unsorted — seul endroit qui
// donnait le vrai canal — est vide depuis que l'étape "Incoming leads"
// est désactivée. Reste un indice solide, constaté par Mélanie : une
// conversation sans numéro de téléphone vient presque toujours
// d'Instagram, là où WhatsApp en fournit toujours un.
//
// C'est un indice, pas une déduction : on l'affiche à côté de
// "À préciser" pour orienter la correction, jamais à la place du canal
// enregistré.
export function indiceCanal(client: { canal: string; telephone: string | null }): string {
  if (client.canal !== CANAL_A_PRECISER) return "";
  const aUnNumero = (client.telephone || "").replace(/\D/g, "").length >= 6;
  return aUnNumero ? "" : "probablement Instagram";
}
