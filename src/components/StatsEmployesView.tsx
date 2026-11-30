"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { addDays, fmtDDMM, todayStr, weekdayFr } from "@/lib/dates";

// Même quota que LuisAssistant.tsx (QUOTA_VERIFS_JOUR, pas exporté de là —
// Luis ne gère que sa popup, pas l'historique) : 3 vérifications de dossier
// par jour. Historique sur 14 jours glissants.
const QUOTA_VERIFS_JOUR = 3;
const HISTORIQUE_JOURS = 14;
const EMPLOYES_LUIS = ["Sylvie", "Justine"];

type EmployeStats = {
  prenom: string;
  reservations: number;
  joursTravailles: number;
  moyenneParJour: number | null;
  ca: number;
  marge: number;
  panierMoyen: number | null;
  verifications: number;
  auRevoirEnvoyes: number;
  avisDemandes: number;
  relances: number;
};

type StatsResponse = { windowStart: string; employes: EmployeStats[] };

function euros(n: number) {
  return (Number(n) || 0).toLocaleString("fr-FR");
}

// Une ligne de comparaison : deux barres horizontales côte à côte, la plus
// haute valeur en avant — pour une direction qui compare du personnel,
// voir d'un coup d'œil qui est devant compte plus que le chiffre exact.
function CompareRow({
  label,
  values,
  format = (n) => String(n),
  colors,
  caveat,
}: {
  label: string;
  values: { prenom: string; value: number | null }[];
  format?: (n: number) => string;
  colors: string[];
  caveat?: string;
}) {
  const max = Math.max(...values.map((v) => v.value || 0), 1);
  return (
    <div className="mb-4">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-sm font-medium text-[#171717]">{label}</span>
        {caveat && <span className="text-[11px] italic text-neutral-400">{caveat}</span>}
      </div>
      <div className="space-y-1.5">
        {values.map((v, i) => (
          <div key={v.prenom} className="flex items-center gap-2">
            <span className="w-16 flex-shrink-0 text-xs text-neutral-500">{v.prenom}</span>
            <div className="h-5 flex-1 overflow-hidden rounded bg-neutral-100">
              <div
                className="h-full rounded"
                style={{
                  width: `${v.value != null && v.value > 0 ? Math.max((v.value / max) * 100, 4) : 0}%`,
                  background: colors[i],
                }}
              />
            </div>
            {/* Toujours affiché à côté, jamais DANS la barre — une barre à 0
                ou presque vide ne peut pas contenir de texte lisible, le
                chiffre disparaissait silencieusement (vécu : "Justine" à 0
                vérification semblait manquant plutôt que nul, 2026-10-28). */}
            <span className="w-16 flex-shrink-0 text-right text-xs font-medium text-[#171717]">
              {v.value != null ? format(v.value) : "—"}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// Tableau "Jour × personne" réutilisé pour l'historique vérifications ET
// relances (même format, même code de couleur) — factorisé pour ne pas
// dupliquer ce rendu entre les deux quotas de Luis.
function LuisHistoriqueTable({
  titre,
  historique,
  joursHistorique,
}: {
  titre: string;
  historique: Record<string, Record<string, number>> | null;
  joursHistorique: string[];
}) {
  return (
    <div>
      <div>
        <h2 className="font-heading text-lg font-semibold text-[#171717]">{titre}</h2>
        <p className="mt-1 text-sm text-neutral-500">
          2 dernières semaines — quota de {QUOTA_VERIFS_JOUR} par jour travaillé. Un jour vide peut être un jour de
          repos/congé (voir Planning équipe), pas forcément un quota manqué.
        </p>
      </div>
      {!historique ? (
        <div className="mt-2 text-sm text-neutral-400">Chargement…</div>
      ) : (
        <div className="mt-2 overflow-hidden rounded-[6px] border border-[#eaeaea] bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#eaeaea] bg-[#fafafa] text-left text-xs text-neutral-500">
                <th className="px-3 py-2 font-medium">Jour</th>
                {EMPLOYES_LUIS.map((nom) => (
                  <th key={nom} className="px-3 py-2 text-right font-medium">
                    {nom}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {joursHistorique.map((jour) => (
                <tr key={jour} className="border-b border-[#f0f0f0] last:border-0">
                  <td className="px-3 py-1.5 text-neutral-600">
                    {weekdayFr(jour)} {fmtDDMM(jour)}
                  </td>
                  {EMPLOYES_LUIS.map((nom) => {
                    const n = historique[jour]?.[nom] ?? 0;
                    const fait = n >= QUOTA_VERIFS_JOUR;
                    return (
                      <td
                        key={nom}
                        className={`px-3 py-1.5 text-right font-medium ${
                          n === 0 ? "text-neutral-300" : fait ? "text-green-700" : "text-orange-600"
                        }`}
                      >
                        {n === 0 ? "—" : `${n}/${QUOTA_VERIFS_JOUR}${fait ? " ✓" : ""}`}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function StatsEmployesView() {
  const [data, setData] = useState<StatsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/direction/stats-employes");
        if (!res.ok) throw new Error("Échec du chargement.");
        setData(await res.json());
      } catch (e) {
        setError(e instanceof Error ? e.message : "Erreur inconnue.");
      }
    })();
  }, []);

  // Historique "Luis" : pour chaque jour des 2 dernières semaines, le
  // nombre de vérifications de dossier réellement faites par Sylvie/Justine
  // (table verifications, la même que compte LuisAssistant.tsx pour décider
  // d'afficher sa popup) comparé au quota du jour — répond directement à
  // "est-ce qu'elles ont fait leurs vérifs", demande de Mélanie, 2026-11-30.
  const [luisHistorique, setLuisHistorique] = useState<Record<string, Record<string, number>> | null>(null);
  useEffect(() => {
    (async () => {
      const supabase = createClient();
      const depuis = addDays(todayStr(), -HISTORIQUE_JOURS + 1);
      const { data: verifs } = await supabase.from("verifications").select("nom, date").gte("date", depuis);
      const parJour: Record<string, Record<string, number>> = {};
      (verifs || []).forEach((v) => {
        if (!EMPLOYES_LUIS.includes(v.nom)) return;
        parJour[v.date] = parJour[v.date] || {};
        parJour[v.date][v.nom] = (parJour[v.date][v.nom] || 0) + 1;
      });
      setLuisHistorique(parJour);
    })();
  }, []);

  // Même historique, pour les relances cette fois — pas de table dédiée
  // horodatée par relance (contrairement à verifications) : chaque
  // "Relancé aujourd'hui" écrase juste clients.dernier_contact_date/
  // dernier_contact_par_id, donc impossible de relire "combien le 25/11" une
  // fois le 26/11 passé. Le journal d'activité (activity_log), lui, garde
  // une ligne horodatée à chaque update — relu ici en filtrant les updates
  // qui ont touché dernier_contact_date, et en retrouvant le prénom de
  // l'auteur via son email (actor_email, rempli par un trigger Postgres,
  // fiable indépendamment du front).
  const [relancesHistorique, setRelancesHistorique] = useState<Record<string, Record<string, number>> | null>(null);
  useEffect(() => {
    (async () => {
      const supabase = createClient();
      const depuis = new Date(Date.now() - HISTORIQUE_JOURS * 24 * 3600 * 1000).toISOString();
      const [{ data: logs }, { data: profiles }] = await Promise.all([
        supabase
          .from("activity_log")
          .select("actor_email, created_at")
          .eq("table_name", "clients")
          .not("changes->dernier_contact_date", "is", null)
          .gte("created_at", depuis)
          .limit(5000),
        supabase.from("profiles").select("email, prenom"),
      ]);
      const prenomParEmail: Record<string, string> = {};
      (profiles || []).forEach((p) => {
        if (p.email) prenomParEmail[p.email] = p.prenom;
      });
      const parJour: Record<string, Record<string, number>> = {};
      (logs || []).forEach((l) => {
        const prenom = prenomParEmail[l.actor_email || ""];
        if (!prenom || !EMPLOYES_LUIS.includes(prenom)) return;
        const date = (l.created_at || "").slice(0, 10);
        parJour[date] = parJour[date] || {};
        parJour[date][prenom] = (parJour[date][prenom] || 0) + 1;
      });
      setRelancesHistorique(parJour);
    })();
  }, []);

  const joursHistorique = Array.from({ length: HISTORIQUE_JOURS }, (_, i) =>
    addDays(todayStr(), -i)
  );

  const colors = ["#8B4531", "#0F5C56"];

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-6">
      <div>
        <h2 className="font-heading text-lg font-semibold text-[#171717]">Stat employés</h2>
        <p className="mt-1 text-sm text-neutral-500">
          Sylvie vs Justine — depuis le 20 septembre 2026. Laura n&apos;est pas comparée (rôle différent, rédaction de
          programme ponctuelle).
        </p>
      </div>

      {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-600">{error}</div>}
      {!data ? (
        <div className="text-sm text-neutral-400">Chargement…</div>
      ) : (
        <div className="rounded-[6px] border border-[#eaeaea] bg-[#fafafa] p-5">
          <CompareRow
            label="Réservations rentrées"
            values={data.employes.map((e) => ({ prenom: e.prenom, value: e.reservations }))}
            colors={colors}
            caveat={data.employes.map((e) => `${e.prenom} : ${e.joursTravailles}j travaillés`).join(" · ")}
          />
          <CompareRow
            label="Moyenne par jour travaillé"
            values={data.employes.map((e) => ({ prenom: e.prenom, value: e.moyenneParJour }))}
            format={(n) => `${n}/j`}
            colors={colors}
          />
          <CompareRow
            label="Panier moyen (dossiers confirmés)"
            values={data.employes.map((e) => ({ prenom: e.prenom, value: e.panierMoyen }))}
            format={(n) => `${euros(n)} €`}
            colors={colors}
            caveat="Seules les réservations d'un dossier déjà « Client confirmé » comptent."
          />
          <CompareRow
            label="CA généré (dossiers confirmés)"
            values={data.employes.map((e) => ({ prenom: e.prenom, value: e.ca }))}
            format={(n) => `${euros(n)} €`}
            colors={colors}
            caveat="« Qui a saisi la réservation » ≠ « qui a convaincu le client »."
          />
          <CompareRow
            label="Marge générée"
            values={data.employes.map((e) => ({ prenom: e.prenom, value: e.marge }))}
            format={(n) => `${euros(n)} €`}
            colors={colors}
          />
          <CompareRow
            label="Relances effectuées"
            values={data.employes.map((e) => ({ prenom: e.prenom, value: e.relances }))}
            colors={colors}
          />
          <CompareRow
            label="Dossiers vérifiés"
            values={data.employes.map((e) => ({ prenom: e.prenom, value: e.verifications }))}
            colors={colors}
          />
          <CompareRow
            label="« Au revoir » (J+1) envoyés"
            values={data.employes.map((e) => ({ prenom: e.prenom, value: e.auRevoirEnvoyes }))}
            colors={colors}
          />
          <CompareRow
            label="Avis clients demandés"
            values={data.employes.map((e) => ({ prenom: e.prenom, value: e.avisDemandes }))}
            colors={colors}
          />
        </div>
      )}

      <LuisHistoriqueTable
        titre="Luis — vérifications de dossier"
        historique={luisHistorique}
        joursHistorique={joursHistorique}
      />
      <LuisHistoriqueTable
        titre="Luis — relances prospects"
        historique={relancesHistorique}
        joursHistorique={joursHistorique}
      />
    </div>
  );
}
