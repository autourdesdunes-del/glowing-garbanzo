"use client";

import { useMemo, useState } from "react";
import { Client } from "@/lib/types";
import {
  classerProspect,
  estClientPerdu,
  indexerConfirmes,
  estConfirme,
  estCoteProspect,
  fenetreSejour,
  type FicheDoublon,
} from "@/lib/doublonsKommo";

// Bandeau "Doublon possible" affiché sur les DEUX fiches : la carte
// prospect et le dossier client confirmé qui lui correspond.
//
// Pourquoi ici et pas dans la popup DoublonPossibleAlert : celle-ci se
// déclenche sur doublon_possible_id, posé à la création par le webhook,
// et n'en montre qu'un à la fois. Ce bandeau, lui, se calcule en direct
// sur la règle partagée (lib/doublonsKommo.ts) — il apparaît donc aussi
// sur les ~80 doublons déjà en base, que personne n'avait signalés.
//
// "Ce n'est pas un doublon" écrit doublon_traite en base (même source de
// vérité que la popup et le tableau de bord) : le choix vaut pour toute
// l'équipe, et la règle ne repropose plus jamais ce rapprochement.
export default function DoublonProspectBadge({
  client,
  clients,
  onOpenClient,
  onFusionner,
  onPasUnDoublon,
}: {
  client: Client;
  clients: Client[];
  onOpenClient: (id: string) => void;
  onFusionner: (idGarde: string, idRetire: string) => Promise<void>;
  onPasUnDoublon: (id: string) => void;
}) {
  const [confirmation, setConfirmation] = useState(false);
  const [enCours, setEnCours] = useState(false);

  const info = useMemo(() => {
    const fiches = clients as unknown as FicheDoublon[];
    // Index construit une fois : sans lui, chaque ouverture de fiche
    // comparait 1 643 fiches à 762 dossiers confirmés et figeait la page
    // ~2 s (mesuré le 2026-12-27). Voir indexerConfirmes.
    const index = indexerConfirmes(fiches.filter(estConfirme));
    const moi = client as unknown as FicheDoublon;

    // Sur une carte prospect ou une fiche "Client perdu" : on cherche
    // son dossier confirmé.
    if (estCoteProspect(moi) || estClientPerdu(moi)) {
      const v = classerProspect(moi, index, { inclurePerdus: true });
      if (v.action === "ignorer" || !v.cible) return null;
      return { prospect: moi, confirme: v.cible, raisons: v.raisons, motif: v.motif, sur: "prospect" as const };
    }
    // Homonyme signalé à la création par le webhook (doublon_possible_id)
    // : aucun autre point commun que le nom, donc la règle calculée ne le
    // voit pas. Il mérite le bandeau, pas une pop-up bloquante — c'est ce
    // qui revenait en boucle après l'acceptation des 224 anciens leads.
    if (client.doublon_possible_id && !client.doublon_traite) {
      const autre = clients.find((c) => c.id === client.doublon_possible_id);
      if (autre && autre.statut !== "Client annulé") {
        const moiFiche = moi;
        const autreFiche = autre as unknown as FicheDoublon;
        const confirmeDesDeux = estConfirme(autreFiche) ? autreFiche : moiFiche;
        const autreQueLui = confirmeDesDeux.id === autreFiche.id ? moiFiche : autreFiche;
        return {
          prospect: autreQueLui,
          confirme: confirmeDesDeux,
          raisons: ["même nom"],
          motif: "homonyme repéré à la création, aucun autre point commun",
          sur: estCoteProspect(moi) ? ("prospect" as const) : ("confirme" as const),
        };
      }
    }
    // Sur un dossier confirmé : on cherche la carte prospect restée ouverte.
    if (estConfirme(moi)) {
      for (const f of fiches) {
        if (!estCoteProspect(f) && !estClientPerdu(f)) continue;
        const v = classerProspect(f, index, { inclurePerdus: true });
        if (v.cible?.id !== moi.id) continue;
        if (v.action === "ignorer") continue;
        return { prospect: f, confirme: moi, raisons: v.raisons, motif: v.motif, sur: "confirme" as const };
      }
    }
    return null;
  }, [client, clients]);

  if (!info) return null;
  const { prospect, confirme, raisons, motif, sur } = info;
  const autre = sur === "prospect" ? confirme : prospect;
  const fenetre = fenetreSejour(autre);

  return (
    <div className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
      <div className="font-medium">
        Doublon possible —{" "}
        {sur === "prospect"
          ? "cette personne a déjà un dossier confirmé"
          : "une autre fiche de cette personne est encore ouverte"}
      </div>
      <button
        type="button"
        onClick={() => onOpenClient(autre.id)}
        className="mt-1 block text-left underline underline-offset-2"
      >
        « {autre.nom} » — {autre.statut}
        {fenetre ? ` · ${fenetre.debut} → ${fenetre.fin}` : ""}
      </button>
      <div className="mt-1 text-amber-800">
        Rapproché par : {raisons.join(", ")}
        {motif ? ` — ${motif}` : ""}
      </div>

      {confirmation ? (
        <div className="mt-2 rounded-md bg-white/70 p-2">
          <p className="text-amber-900">
            La fiche « {prospect.nom} » sera archivée et son historique rattaché au dossier de
            « {confirme.nom} ». Les activités, paiements et statuts du dossier confirmé ne changent
            pas.
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              disabled={enCours}
              onClick={async () => {
                setEnCours(true);
                // Le dossier confirmé est TOUJOURS celui qu'on garde.
                await onFusionner(confirme.id, prospect.id);
                setEnCours(false);
                setConfirmation(false);
              }}
              className="rounded-md bg-amber-700 px-2 py-1 font-medium text-white disabled:opacity-50"
            >
              {enCours ? "Fusion…" : "Oui, fusionner"}
            </button>
            <button
              type="button"
              onClick={() => setConfirmation(false)}
              className="rounded-md border border-amber-300 px-2 py-1"
            >
              Annuler
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-2 flex gap-2">
          <button
            type="button"
            onClick={() => setConfirmation(true)}
            className="rounded-md bg-amber-700 px-2 py-1 font-medium text-white"
          >
            Fusionner
          </button>
          <button
            type="button"
            onClick={() => onPasUnDoublon(prospect.id)}
            className="rounded-md border border-amber-300 px-2 py-1"
          >
            Ce n&apos;est pas un doublon
          </button>
        </div>
      )}
    </div>
  );
}
