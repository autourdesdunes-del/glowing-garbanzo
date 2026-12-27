"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { journaliserAuth } from "@/lib/journalAuth";

// Surveille la session et remplace la redirection brutale vers /login.
//
// Avant : dès que la session sautait, l'onglet partait sur /login et tout
// ce qui était en cours de saisie disparaissait. Audray l'a vécu trois
// fois les 23 et 27/12/2026, dont une fois en pleine fiche client.
//
// Maintenant, quand Supabase annonce une déconnexion :
//   1. on tente une reprise silencieuse (refreshSession) — dans la
//      plupart des cas la session est encore récupérable, l'échec venait
//      d'un à-coup réseau ou d'un onglet voisin qui tenait le verrou de
//      rafraîchissement trop longtemps ;
//   2. si ça ne suffit pas, on affiche un bandeau et on propose de se
//      reconnecter DANS UN AUTRE ONGLET, pour que la saisie en cours
//      reste à l'écran et puisse être réenregistrée ensuite.
//
// Chaque étape est journalisée (auth_evenements) : c'est ce qui manquait
// pour comprendre les épisodes passés.
export default function SessionSentinelle() {
  const [perdue, setPerdue] = useState(false);
  const [reprise, setRepriseEnCours] = useState(false);
  const email = useRef<string>("");
  const userId = useRef<string>("");

  const tenterReprise = useCallback(async (): Promise<boolean> => {
    const supabase = createClient();
    const { data, error } = await supabase.auth.refreshSession();
    if (data?.session) {
      journaliserAuth("session_reprise", {
        email: data.session.user.email,
        userId: data.session.user.id,
      });
      return true;
    }
    journaliserAuth("jeton_echec", {
      email: email.current,
      userId: userId.current,
      detail: error?.message || "refreshSession sans session",
    });
    return false;
  }, []);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => {
      if (data?.user) {
        email.current = data.user.email || "";
        userId.current = data.user.id;
      }
    });

    const { data: sub } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (session?.user) {
        email.current = session.user.email || "";
        userId.current = session.user.id;
      }
      if (event === "SIGNED_IN") {
        journaliserAuth("connexion", { email: email.current, userId: userId.current });
        setPerdue(false);
        return;
      }
      if (event === "TOKEN_REFRESHED") {
        journaliserAuth("jeton_rafraichi", { email: email.current, userId: userId.current });
        return;
      }
      if (event === "SIGNED_OUT") {
        journaliserAuth("deconnexion", {
          email: email.current,
          userId: userId.current,
          detail: "événement SIGNED_OUT reçu du client Supabase",
        });
        setRepriseEnCours(true);
        const recuperee = await tenterReprise();
        setRepriseEnCours(false);
        setPerdue(!recuperee);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [tenterReprise]);

  if (!perdue && !reprise) return null;

  return (
    <div className="fixed inset-x-0 top-0 z-[95] bg-[#8B4531] px-4 py-2 text-xs text-white shadow">
      {reprise ? (
        <span>Connexion perdue — tentative de reprise…</span>
      ) : (
        <div className="flex flex-wrap items-center justify-center gap-3">
          <span>
            <strong>Session expirée.</strong> Ne ferme pas cette page : ce que tu as saisi est
            encore à l&apos;écran. Reconnecte-toi dans un autre onglet, puis reviens enregistrer.
          </span>
          <button
            type="button"
            onClick={() => window.open("/login", "_blank", "noopener")}
            className="rounded-md bg-white px-2.5 py-1 font-medium text-[#8B4531] hover:opacity-90"
          >
            Se reconnecter dans un onglet
          </button>
          <button
            type="button"
            onClick={async () => {
              setRepriseEnCours(true);
              const ok = await tenterReprise();
              setRepriseEnCours(false);
              setPerdue(!ok);
            }}
            className="rounded-md border border-white/40 px-2.5 py-1 font-medium hover:bg-white/10"
          >
            C&apos;est fait, vérifier
          </button>
        </div>
      )}
    </div>
  );
}
