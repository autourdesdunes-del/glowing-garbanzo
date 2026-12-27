"use client";

import { useMemo, useState } from "react";
import { Client } from "@/lib/types";
import {
  classerProspect,
  estClientPerdu,
  estConfirme,
  estCoteProspect,
  fenetreSejour,
  indexerConfirmes,
  type FicheDoublon,
  type VerdictDoublon,
} from "@/lib/doublonsKommo";

// Liste des doublons à trancher à la main, en un seul endroit.
//
// Remplace la pop-up DoublonPossibleAlert, qui s'ouvrait à chaque
// chargement sur le premier doublon venu et bloquait l'écran. En
// acceptant d'un coup les 224 anciens leads de "Incoming leads" le
// 2026-12-26, Mélanie s'est retrouvée avec une pop-up en boucle sur des
// homonymes sans intérêt ("So" vs "So", "Bernard" vs "Bernard").
//
// Deux origines, affichées ensemble :
// - le rapprochement calculé (téléphone, lead, contact, pseudo) quand il
//   reste douteux — la fusion sûre, elle, se fait toute seule ;
// - doublon_possible_id, posé à la création par le webhook sur un simple
//   homonyme. C'est le plus bruyant, et le moins fiable.
//
// "Ce n'est pas un doublon" écrit doublon_traite en base : la réponse
// vaut pour toute l'équipe et la ligne ne revient plus.

type Ligne = {
  fiche: Client;
  autre: Client;
  raisons: string[];
  motif: string;
  origine: "calcule" | "homonyme";
};

function fmt(c: Client): string {
  const f = fenetreSejour(c as unknown as FicheDoublon);
  return [c.telephone || c.pseudo_contact || "pas de contact", f ? `${f.debut} → ${f.fin}` : "pas de dates"]
    .filter(Boolean)
    .join(" · ");
}

export default function DoublonsAView({
  clients,
  onOpenClient,
  onFusionner,
  onPasUnDoublon,
}: {
  clients: Client[];
  onOpenClient: (id: string) => void;
  onFusionner: (idGarde: string, idRetire: string) => Promise<void>;
  onPasUnDoublon: (id: string) => void;
}) {
  const [enCours, setEnCours] = useState<string | null>(null);
  const [confirme, setConfirme] = useState<string | null>(null);

  const lignes = useMemo<Ligne[]>(() => {
    const fiches = clients as unknown as FicheDoublon[];
    // Index construit une fois — voir indexerConfirmes.
    const index = indexerConfirmes(fiches.filter(estConfirme));
    const parId = new Map(clients.map((c) => [c.id, c]));
    const out: Ligne[] = [];
    const vues = new Set<string>();

    for (const f of fiches) {
      if (!estCoteProspect(f) && !estClientPerdu(f)) continue;
      const v: VerdictDoublon = classerProspect(f, index, { inclurePerdus: true });
      if (v.action !== "a_verifier" || !v.cible) continue;
      const fiche = parId.get(f.id);
      const autre = parId.get(v.cible.id);
      if (!fiche || !autre) continue;
      vues.add(f.id);
      out.push({ fiche, autre, raisons: v.raisons, motif: v.motif, origine: "calcule" });
    }

    // Homonymes signalés à la création, pas encore tranchés.
    for (const c of clients) {
      if (!c.doublon_possible_id || c.doublon_traite) continue;
      if (vues.has(c.id)) continue;
      const autre = parId.get(c.doublon_possible_id);
      if (!autre || autre.statut === "Client annulé") continue;
      out.push({
        fiche: c,
        autre,
        raisons: ["même nom"],
        motif: "homonyme repéré à la création, aucun autre point commun",
        origine: "homonyme",
      });
    }
    return out;
  }, [clients]);

  const calcules = lignes.filter((l) => l.origine === "calcule");
  const homonymes = lignes.filter((l) => l.origine === "homonyme");

  const bloc = (titre: string, aide: string, liste: Ligne[]) => (
    <section className="mb-8">
      <h2 className="font-heading text-sm font-semibold text-[#171717]">
        {titre} ({liste.length})
      </h2>
      <p className="mt-0.5 mb-3 text-xs text-[#666666]">{aide}</p>
      {liste.length === 0 && <p className="text-sm text-neutral-400">Rien à trancher ici.</p>}
      <div className="space-y-2">
        {liste.map((l) => {
          const cle = `${l.fiche.id}-${l.autre.id}`;
          // Le dossier confirmé est toujours celui qu'on garde.
          const garde = estConfirme(l.autre as unknown as FicheDoublon) ? l.autre : l.fiche;
          const retire = garde.id === l.autre.id ? l.fiche : l.autre;
          return (
            <div key={cle} className="rounded-md border border-[#eaeaea] bg-white p-3 text-sm">
              <div className="grid gap-2 sm:grid-cols-2">
                {[l.fiche, l.autre].map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onOpenClient(c.id)}
                    className="rounded-md bg-[#fafafa] p-2 text-left hover:bg-[#f0f0f0]"
                  >
                    <span className="block font-medium text-[#171717]">{c.nom || "Sans nom"}</span>
                    <span className="block text-xs text-[#666666]">
                      {c.statut} · {fmt(c)}
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-[#666666]">
                {l.raisons.join(", ")} — {l.motif}
              </p>
              {confirme === cle ? (
                <div className="mt-2 rounded-md bg-amber-50 p-2 text-xs text-amber-900">
                  « {retire.nom} » sera archivée et son historique rattaché à « {garde.nom} ». Les
                  activités, paiements et statuts de la fiche gardée ne changent pas.
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      disabled={enCours === cle}
                      onClick={async () => {
                        setEnCours(cle);
                        await onFusionner(garde.id, retire.id);
                        setEnCours(null);
                        setConfirme(null);
                      }}
                      className="rounded-md bg-amber-700 px-2 py-1 font-medium text-white disabled:opacity-50"
                    >
                      {enCours === cle ? "Fusion…" : "Oui, fusionner"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirme(null)}
                      className="rounded-md border border-amber-300 px-2 py-1"
                    >
                      Annuler
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirme(cle)}
                    className="rounded-full bg-[#171717] px-2.5 py-1 text-xs font-medium text-white hover:opacity-90"
                  >
                    Fusionner
                  </button>
                  <button
                    type="button"
                    onClick={() => onPasUnDoublon(l.fiche.id)}
                    className="rounded-full border border-[#eaeaea] px-2.5 py-1 text-xs font-medium text-[#666666] hover:bg-[#fafafa]"
                  >
                    Ce n&apos;est pas un doublon
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );

  return (
    <div className="p-4">
      {lignes.length === 0 ? (
        <p className="text-sm text-neutral-400">Aucun doublon à trancher.</p>
      ) : (
        <>
          {bloc(
            "Doublons probables",
            "Même téléphone, même lead ou même pseudo qu'un dossier confirmé, mais un détail empêche la fusion automatique.",
            calcules
          )}
          {bloc(
            "Homonymes",
            "Deux fiches portent le même nom, et rien d'autre ne les relie. Souvent de faux doublons — répondre « ce n'est pas un doublon » les retire définitivement de cette liste.",
            homonymes
          )}
        </>
      )}
    </div>
  );
}
