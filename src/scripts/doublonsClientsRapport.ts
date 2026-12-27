/**
 * Inventaire des doublons de la table clients. LECTURE SEULE : ce script
 * n'écrit rien, jamais.
 *
 * Regroupe les fiches qui partagent le même NOM (insensible à la casse et
 * aux accents) OU le même TÉLÉPHONE (normalisé, chiffres seulement). Le
 * regroupement est transitif : si A et B ont le même nom et que B et C ont
 * le même numéro, les trois sont dans le même groupe.
 *
 *   npx tsx src/scripts/doublonsClientsRapport.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { normPhone, normText } from "@/lib/duplicates";
import { paiementProgress } from "@/lib/resa";
import type {
  Client,
  PaiementEtape,
  Reservation,
  ReservationOption,
  ReservationTarif,
} from "@/lib/types";

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split("\n")
    .filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()])
);
const URL_BASE = env.NEXT_PUBLIC_SUPABASE_URL;
const CLE = env.SUPABASE_SERVICE_ROLE_KEY;
const H = {
  apikey: CLE,
  Authorization: `Bearer ${CLE}`,
  // Rend les écritures de ce script identifiables dans le journal
  // d'activité (migration 0241) — ce script ne fait que lire, mais on
  // garde la même règle partout.
  "X-CRM-Acteur": "script@autourdesdunes",
};

async function lireTout<T>(chemin: string): Promise<T[]> {
  const out: T[] = [];
  for (let offset = 0; ; offset += 1000) {
    const r = await fetch(`${URL_BASE}/rest/v1/${chemin}&offset=${offset}&limit=1000`, { headers: H });
    const j = await r.json();
    if (!Array.isArray(j)) throw new Error(JSON.stringify(j));
    out.push(...j);
    if (j.length < 1000) return out;
  }
}

// Union-find : le regroupement doit être transitif, sinon une même
// personne se retrouve éclatée en deux groupes selon qu'on l'a reconnue
// par son nom ou par son numéro.
class Groupes {
  private parent = new Map<string, string>();
  racine(x: string): string {
    const p = this.parent.get(x);
    if (p === undefined) {
      this.parent.set(x, x);
      return x;
    }
    if (p === x) return x;
    const r = this.racine(p);
    this.parent.set(x, r);
    return r;
  }
  unir(a: string, b: string) {
    const ra = this.racine(a);
    const rb = this.racine(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

const fmtDate = (d: string | null) => (d ? d.split("T")[0] : "");

async function main() {
  const [clients, reservations, options, tarifs, etapes] = await Promise.all([
    lireTout<Client>("clients?select=*&order=created_at.asc"),
    lireTout<Reservation>("reservations?select=*&order=created_at.asc"),
    lireTout<ReservationOption>("reservation_options?select=*&order=id.asc"),
    lireTout<ReservationTarif>("reservation_tarifs?select=*&order=id.asc"),
    lireTout<PaiementEtape>("paiements_etapes?select=*&order=id.asc"),
  ]);

  const resasParClient = new Map<string, Reservation[]>();
  for (const r of reservations) {
    const l = resasParClient.get(r.client_id) || [];
    l.push(r);
    resasParClient.set(r.client_id, l);
  }
  const optParResa: Record<string, ReservationOption[]> = {};
  for (const o of options) (optParResa[o.reservation_id] ||= []).push(o);
  const tarParResa: Record<string, ReservationTarif[]> = {};
  for (const t of tarifs) (tarParResa[t.reservation_id] ||= []).push(t);
  const etapesParClient = new Map<string, PaiementEtape[]>();
  for (const e of etapes) {
    const l = etapesParClient.get(e.client_id) || [];
    l.push(e);
    etapesParClient.set(e.client_id, l);
  }

  // Un groupe par nom normalisé, un par téléphone normalisé, fusionnés.
  const g = new Groupes();
  const parNom = new Map<string, string[]>();
  const parTel = new Map<string, string[]>();
  for (const c of clients) {
    g.racine(c.id);
    const nom = normText(c.nom);
    if (nom) (parNom.get(nom) || parNom.set(nom, []).get(nom)!).push(c.id);
    for (const t of [c.telephone, c.telephone_2]) {
      const tel = normPhone(t);
      if (tel.length >= 6) (parTel.get(tel) || parTel.set(tel, []).get(tel)!).push(c.id);
    }
  }
  for (const liste of [...parNom.values(), ...parTel.values()]) {
    for (let i = 1; i < liste.length; i++) g.unir(liste[0], liste[i]);
  }

  const parGroupe = new Map<string, Client[]>();
  for (const c of clients) {
    const r = g.racine(c.id);
    (parGroupe.get(r) || parGroupe.set(r, []).get(r)!).push(c);
  }

  type Ligne = {
    nom: string;
    telephone: string;
    statut: string;
    debut: string;
    fin: string;
    nbActivites: number;
    total: number;
    paye: number;
    passeports: string;
    creeLe: string;
  };
  const groupes: { tri: string; lignes: Ligne[] }[] = [];

  for (const membres of parGroupe.values()) {
    if (membres.length < 2) continue;
    const lignes: Ligne[] = [];
    let plusProche = "";
    for (const c of membres) {
      const resas = resasParClient.get(c.id) || [];
      const prog = paiementProgress(c, resas, optParResa, tarParResa, etapesParClient.get(c.id) || []);
      const debut = fmtDate(c.date_debut);
      if (debut && (!plusProche || debut < plusProche)) plusProche = debut;
      lignes.push({
        nom: c.nom || "(sans nom)",
        telephone: [c.telephone, c.telephone_2].filter(Boolean).join(" / ") || "—",
        statut: c.statut,
        debut,
        fin: fmtDate(c.date_fin),
        nbActivites: resas.length,
        total: Math.round(prog.totalSejour),
        paye: Math.round(prog.totalPaye),
        passeports: (c.passeport_photos || []).length > 0 ? `oui (${c.passeport_photos.length})` : "non",
        creeLe: fmtDate(c.created_at),
      });
    }
    lignes.sort((a, b) => (a.creeLe < b.creeLe ? -1 : 1));
    // Les groupes sans aucune date de séjour passent en dernier.
    groupes.push({ tri: plusProche || "9999-12-31", lignes });
  }
  groupes.sort((a, b) => a.tri.localeCompare(b.tri));

  const total = groupes.reduce((s, x) => s + x.lignes.length, 0);
  console.log(`${clients.length} fiches en base — ${groupes.length} groupes de doublons, ${total} fiches concernées.\n`);

  for (const [i, grp] of groupes.entries()) {
    console.log(
      `\n■ Groupe ${i + 1} — ${grp.lignes.length} fiches${grp.tri !== "9999-12-31" ? ` · séjour le plus proche : ${grp.tri}` : " · aucune date de séjour"}`
    );
    console.log(
      "   " +
        "Nom".padEnd(30) +
        "Téléphone".padEnd(26) +
        "Statut".padEnd(18) +
        "Séjour".padEnd(24) +
        "Act.".padEnd(6) +
        "Total".padEnd(9) +
        "Payé".padEnd(9) +
        "Passep.".padEnd(10) +
        "Créée le"
    );
    for (const l of grp.lignes) {
      console.log(
        "   " +
          l.nom.slice(0, 29).padEnd(30) +
          l.telephone.slice(0, 25).padEnd(26) +
          l.statut.padEnd(18) +
          `${l.debut || "—"} → ${l.fin || "—"}`.padEnd(24) +
          String(l.nbActivites).padEnd(6) +
          `${l.total} €`.padEnd(9) +
          `${l.paye} €`.padEnd(9) +
          l.passeports.padEnd(10) +
          l.creeLe
      );
    }
  }

  const esc = (s: unknown) => `"${String(s ?? "").replace(/"/g, '""')}"`;
  const csv = ["Groupe;Séjour le plus proche;Nom;Téléphone;Statut;Début;Fin;Activités;Total €;Payé €;Passeports;Créée le"]
    .concat(
      groupes.flatMap((grp, i) =>
        grp.lignes.map((l) =>
          [i + 1, grp.tri === "9999-12-31" ? "" : grp.tri, l.nom, l.telephone, l.statut, l.debut, l.fin, l.nbActivites, l.total, l.paye, l.passeports, l.creeLe]
            .map(esc)
            .join(";")
        )
      )
    )
    .join("\n");
  writeFileSync("/Users/melaniemartin/Desktop/doublons-clients.csv", "﻿" + csv, "utf8");
  console.log("\nCSV écrit sur le Bureau : doublons-clients.csv");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
