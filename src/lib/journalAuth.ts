import { createClient } from "@/lib/supabase/client";

// Journal maison des événements d'authentification (table
// auth_evenements, migration 0241).
//
// Pourquoi maison : auth.audit_log_entries est vide sur ce projet et
// Supabase supprime la ligne de auth.sessions à la déconnexion. Après les
// déconnexions d'Audray des 23 et 27/12/2026, il n'existait tout
// simplement aucune trace permettant de dire ce qui s'était passé.
//
// Règle : journaliser ne doit jamais gêner. Toute erreur d'écriture est
// avalée, et rien n'attend la réponse.

export type EvenementAuth =
  | "connexion"
  | "deconnexion"
  | "jeton_rafraichi"
  | "jeton_echec"
  | "session_reprise";

// Un identifiant par onglet : c'est le seul moyen de distinguer l'onglet
// d'Audray de celui de sa Yasmine, qui partagent compte et navigateur.
const CLE_ONGLET = "adr_onglet_id";

export function idOnglet(): string {
  if (typeof window === "undefined") return "";
  try {
    let id = sessionStorage.getItem(CLE_ONGLET);
    if (!id) {
      id = Math.random().toString(36).slice(2, 10);
      sessionStorage.setItem(CLE_ONGLET, id);
    }
    return id;
  } catch {
    return "";
  }
}

export function journaliserAuth(
  evenement: EvenementAuth,
  infos: { email?: string | null; userId?: string | null; detail?: string } = {}
): void {
  if (typeof window === "undefined") return;
  try {
    const supabase = createClient();
    void supabase
      .from("auth_evenements")
      .insert({
        user_id: infos.userId ?? null,
        email: infos.email ?? "",
        evenement,
        detail: (infos.detail ?? "").slice(0, 500),
        user_agent: navigator.userAgent.slice(0, 300),
        onglet: idOnglet(),
      })
      .then(
        () => {},
        () => {}
      );
  } catch {
    // Un journal qui plante ne doit jamais empêcher de travailler.
  }
}
