"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  CATEGORIES,
  OBJECTIFS,
  StatsCategories,
  mondayOf,
  messageEncouragement,
  messageActivitesAPousser,
  ActivitesAPousser,
} from "@/lib/recapHebdoDates";
import { fmtDDMM } from "@/lib/dates";

const CHECK_MS = 60 * 1000;
const PALIER_EMOJI: Record<string, string> = { Oasis: "🌵", Dune: "🌙", Palmeraie: "🌴", Pyramide: "🔺", Pharaon: "👑" };

type RecapData = {
  recapDebut: string;
  recapFin: string;
  stats: StatsCategories;
  semaineDerniere: StatsCategories;
  moyenneAgence: StatsCategories;
  points: number;
  palier: { nom: string; suivant: { nom: string; pointsRestants: number } | null };
  aPousser: ActivitesAPousser;
};

function flecheVs(actuel: number, reference: number) {
  if (actuel > reference) return <span className="text-[#1D9E75]">▲</span>;
  if (actuel < reference) return <span className="text-[#C0392B]">▼</span>;
  return <span className="text-neutral-400">—</span>;
}

// "Récap hebdo", le popup de motivation (points/palier/objectifs) montré
// une fois par semaine à la connexion, le lundi (ou au 1er login suivant si
// la personne n'a pas travaillé lundi) — demande de Mélanie, 2026-11-30.
// Visuel validé avant tout code (widget "recap_semaine_23_29"). Pas de
// garde ni d'escalade comme Luis : juste un popup qu'on peut fermer, lu une
// fois par semaine (recap_hebdo_etat.popup_vu), jamais ré-affiché avant la
// semaine suivante.
export default function RecapHebdoAssistant({ userId, monPrenom }: { userId: string; monPrenom: string }) {
  const supabase = createClient();
  const [data, setData] = useState<RecapData | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let enCours = false;
    const verifier = async () => {
      if (enCours || visible) return;
      enCours = true;
      try {
        const today = new Date().toLocaleDateString("en-CA");
        const semaineDebut = mondayOf(today);
        const { data: etat } = await supabase
          .from("recap_hebdo_etat")
          .select("*")
          .eq("user_id", userId)
          .eq("semaine_debut", semaineDebut)
          .maybeSingle();
        if (etat && etat.popup_vu) return;
        if (!etat) {
          await supabase.from("recap_hebdo_etat").insert({ user_id: userId, semaine_debut: semaineDebut });
        }
        const res = await fetch("/api/recap-hebdo");
        if (res.ok) {
          setData(await res.json());
          setVisible(true);
        }
      } finally {
        enCours = false;
      }
    };
    verifier();
    const interval = setInterval(verifier, CHECK_MS);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const fermer = async () => {
    setVisible(false);
    const today = new Date().toLocaleDateString("en-CA");
    const semaineDebut = mondayOf(today);
    await supabase
      .from("recap_hebdo_etat")
      .update({ popup_vu: true })
      .eq("user_id", userId)
      .eq("semaine_debut", semaineDebut);
  };

  if (!visible || !data) return null;

  const message = messageEncouragement(data.stats, data.palier.suivant);
  const messageActivites = messageActivitesAPousser(data.aPousser);
  const pointsPourNiveau = data.palier.suivant ? data.palier.suivant.pointsRestants : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-2xl bg-white shadow-xl">
        <div className="flex items-center gap-3 bg-[#5C2A1D] px-5 py-4">
          <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-[#C9973E] text-xl">
            🌴
          </div>
          <div>
            <p className="text-sm font-semibold text-white">Ta progression — {monPrenom}</p>
            <p className="text-xs text-[#E8D4C4]">
              récap de la semaine du {fmtDDMM(data.recapDebut)} au {fmtDDMM(data.recapFin)}
            </p>
          </div>
        </div>
        <div className="p-5">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-sm text-neutral-500">Niveau actuel</span>
            <span className="text-sm font-semibold text-[#5C2A1D]">
              {data.palier.nom} {PALIER_EMOJI[data.palier.nom]}
            </span>
          </div>
          <div className="mb-1 h-2 overflow-hidden rounded-full bg-[#F2E6D2]">
            <div
              className="h-full rounded-full bg-[#C9973E]"
              style={{ width: `${Math.max(Math.min((data.points / (data.points + pointsPourNiveau || 1)) * 100, 100), 4)}%` }}
            />
          </div>
          <p className="mb-3.5 text-[11px] text-neutral-400">
            {data.palier.suivant ? `${pointsPourNiveau} points avant ${data.palier.suivant.nom}` : "Niveau le plus haut atteint 👑"}
          </p>

          <div className="mb-3.5 flex items-baseline gap-2">
            <span className="text-[28px] font-medium text-[#171717]">{data.points}</span>
            <span className="text-sm text-neutral-500">points cette semaine</span>
          </div>

          <p className="mb-4 rounded-lg bg-[#F2E6D2] px-3.5 py-2.5 text-sm leading-relaxed text-[#171717]">{message}</p>

          <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-neutral-400">Détail de la semaine</p>
          <div className="mb-4 grid grid-cols-2 gap-2.5">
            {CATEGORIES.map((c) => {
              const valeur = data.stats[c.key];
              const objectif = OBJECTIFS[c.key];
              const atteint = valeur >= objectif;
              return (
                <div key={c.key} className="rounded-md bg-[#fafafa] p-3">
                  <p className="mb-1.5 text-[11px] capitalize text-neutral-500">{c.label}</p>
                  <p className="mb-1.5 text-lg font-medium text-[#171717]">
                    {valeur.toLocaleString("fr-FR", { maximumFractionDigits: 2 })}
                    {c.unite}
                  </p>
                  <div className="space-y-0.5 border-t border-neutral-100 pt-1.5 text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-neutral-400">Objectif</span>
                      <span className={atteint ? "text-[#1D9E75]" : "text-[#C0392B] underline"}>
                        {objectif.toLocaleString("fr-FR")}
                        {c.unite}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-neutral-400">Moy. agence</span>
                      <span className="flex items-center gap-1 text-neutral-600">
                        {data.moyenneAgence[c.key].toLocaleString("fr-FR", { maximumFractionDigits: 1 })}
                        {c.unite} {flecheVs(valeur, data.moyenneAgence[c.key])}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-neutral-400">Sem. dernière</span>
                      <span className="flex items-center gap-1 text-neutral-600">
                        {data.semaineDerniere[c.key].toLocaleString("fr-FR", { maximumFractionDigits: 1 })}
                        {c.unite} {flecheVs(valeur, data.semaineDerniere[c.key])}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {messageActivites && (
            <div className="mb-4 border-t border-neutral-100 pt-3.5">
              <p className="mb-1.5 text-sm font-medium text-[#5C2A1D]">Côté agence</p>
              <p className="text-[13px] leading-relaxed text-neutral-600">{messageActivites}</p>
            </div>
          )}

          <button
            type="button"
            onClick={fermer}
            className="w-full rounded-lg bg-[#171717] px-3 py-2.5 text-sm font-medium text-white hover:opacity-90"
          >
            Merci, c&apos;est noté 🙌
          </button>
        </div>
      </div>
    </div>
  );
}
