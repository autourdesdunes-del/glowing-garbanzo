"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  depuisQuand,
  LIBELLES_SANTE,
  pannesEnCours,
  type LigneSante,
} from "@/lib/integrationSante";

// Bandeau rouge en haut du tableau de bord dès qu'une intégration est en
// panne (table integration_sante, migration 0239).
//
// Pourquoi il existe : le jeton d'API Kommo a expiré et personne ne l'a vu
// pendant trois mois. Pendant ce temps la recherche de lead de "+ Nouveau
// client" renvoyait "Aucun résultat", les dossiers confirmés se créaient
// sans lien Kommo, et ~80 doublons prospect/client se sont accumulés. Rien
// ne le disait nulle part. Une panne d'intégration doit se voir là où
// l'équipe travaille, tous les jours, pas dans des logs.
//
// Volontairement non masquable : tant que la panne dure, le bandeau reste.
export default function AlerteIntegrationSante() {
  const [pannes, setPannes] = useState<LigneSante[]>([]);

  useEffect(() => {
    const supabase = createClient();
    let vivant = true;
    const lire = async () => {
      const { data } = await supabase.from("integration_sante").select("*");
      if (vivant) setPannes(pannesEnCours((data ?? []) as LigneSante[]));
    };
    lire();
    // Une panne ne se résout pas à la minute : une relecture toutes les
    // dix minutes suffit, et le bandeau disparaît de lui-même une fois le
    // cron repassé au vert.
    const t = setInterval(lire, 600000);
    return () => {
      vivant = false;
      clearInterval(t);
    };
  }, []);

  if (pannes.length === 0) return null;

  return (
    <div className="mb-4 rounded-md border border-red-300 bg-red-50 px-4 py-3">
      <div className="flex items-center gap-2 text-sm font-semibold text-red-800">
        <span aria-hidden>🔴</span>
        {pannes.length === 1 ? "Une intégration est en panne" : `${pannes.length} intégrations sont en panne`}
      </div>
      <ul className="mt-2 space-y-1.5">
        {pannes.map((p) => (
          <li key={p.cle} className="text-xs text-red-900">
            <span className="font-medium">{LIBELLES_SANTE[p.cle] || p.cle}</span>
            {p.en_panne_depuis ? ` — en panne ${depuisQuand(p)}` : ""}
            {p.detail ? <span className="block text-red-800">{p.detail}</span> : null}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-red-700">
        Vérifié chaque matin à 7h. Le bandeau disparaît tout seul dès que c&apos;est réparé.
      </p>
    </div>
  );
}
