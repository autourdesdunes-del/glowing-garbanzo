"use client";

import { useEffect, useRef, useState } from "react";
import { toPng } from "html-to-image";
import jsPDF from "jspdf";
import QRCode from "qrcode";
import { Client, PaiementEtape, Reservation, ReservationOption, ReservationTarif } from "@/lib/types";
import {
  agesLabel,
  fmtEncaisseLe,
  reservationsActives,
  resaTotalMontant,
  paiementProgress,
  paiementStatutKey,
  paxLine as paxLineActivite,
  optionsBadge,
  isDeuxiemeIleOption,
  isSortieEnMer,
} from "@/lib/resa";
import { todayStr } from "@/lib/dates";
import { PAYPAL_ME_LINK, PAYPAL_EMAIL, BANK_DETAILS } from "@/lib/constants";
import { PAYPAL_ENTRE_PROCHES_1, PAYPAL_ENTRE_PROCHES_2 } from "@/lib/paypalScreenshots";
import { INTEGRAL_MODES } from "@/components/clientSteps/PaiementResteFlow";

// Un PNG (Instagram) est une image plate — aucun lien ne peut jamais y être
// cliquable, quel que soit l'outil utilisé. Le QR code est le contournement
// standard : l'appli Photos (iOS et Android) détecte un QR code dans une
// image et propose de l'ouvrir directement, même en le regardant depuis le
// même téléphone qui l'a reçu (pas besoin d'un second appareil).

// L'appli PayPal (Android en tout cas) lit mal un montant paypal.me écrit
// avec un POINT décimal — elle le multiplie par 100 au moment de payer (ex.
// .../35.00 devient "3 500,00 €" dans l'appli, alors que le lien s'affiche
// correctement "35,00 €" dans un navigateur juste avant). Une virgule
// n'a pas ce problème et reste acceptée aussi bien par l'appli que par le
// web — vécu : 3 clients facturés 3 500 € au lieu de leur acompte/solde réel
// en scannant le QR code, demande de Mélanie, 2026-11-30.
function paypalAmountSegment(montant: number) {
  return montant.toFixed(2).replace(".", ",");
}

function acomptePaypalInfo(client: Client) {
  const acompteMontant = client.paiement_type === "acompte" ? Number(client.acompte_montant) || 0 : 0;
  const acomptePaypal = client.paiement_type === "acompte" && client.acompte_mode === "PayPal";
  const url = acomptePaypal && PAYPAL_ME_LINK ? `${PAYPAL_ME_LINK}/${paypalAmountSegment(acompteMontant)}` : null;
  return { acompteMontant, acomptePaypal, url };
}

// Le mode de règlement du solde (RDV planifié / activité en €, en EGP ou
// mixte / PayPal / virement / CB) est le même champ (paiement_integral_mode,
// voir PaiementResteFlow) qu'on règle tout le séjour en intégral ou
// seulement le reste après un acompte — le bon de confirmation doit donc
// s'y référer dans les deux cas plutôt que de supposer un règlement en
// espèces en euros par défaut, sans quoi un solde convenu par PayPal,
// virement, CB ou en EGP affichait quand même "en espèces, en euros" au
// client (vécu : un solde de 11 915 EGP annoncé comme "en euros" ici).
function soldePaiementInfo(client: Client, soldeMontant: number) {
  const mode = client.paiement_integral_mode || null;
  const modeInfo = mode ? INTEGRAL_MODES.find((m) => m.key === mode) : null;
  const isPaypal = mode === "paypal";
  const url = isPaypal && PAYPAL_ME_LINK ? `${PAYPAL_ME_LINK}/${paypalAmountSegment(soldeMontant)}` : null;
  return { mode, label: modeInfo?.label || null, isPaypal, url };
}

// client.reprise_mode est écrit dans le même vocabulaire texte que
// client.solde_mode ("PayPal", "Virement bancaire"...), pas dans les clés
// d'INTEGRAL_MODES ("paypal", "virement"...) que soldePaiementInfo renvoie
// et que tout le reste de ce fichier compare — sans cette table de
// conversion, une reprise en PayPal/virement/CB ne matchait jamais
// `soldeInfo.isPaypal`/`soldeInfo.mode === "virement"` plus bas.
const REPRISE_MODE_TO_INTEGRAL_KEY: Record<string, string> = {
  PayPal: "paypal",
  "Virement bancaire": "virement",
  "Carte bleue": "cb",
  "Espèces EUR": "activite_eur",
  "Espèces EGP": "activite_egp",
  "Modes différents": "activite_mixte",
};

// Le règlement effectif à présenter au client sur ce bon : soit une reprise
// en cours (nouvelle activité ajoutée après un solde déjà soldé, voir
// client.reprise_*), soit le règlement d'origine (client.solde_*/
// paiement_integral_mode). Les deux étaient jusqu'ici mélangés — un bon
// régénéré après une reprise continuait de citer l'ancienne activité de
// collecte (souvent déjà passée) et l'ancien mode, jamais la reprise PayPal
// réellement en cours (vécu sur BENZIDOUR Benamar — demande de Mélanie,
// 2026-12-13). Toujours ce règlement-ci qui doit apparaître sur le bon :
// une reprise, par nature, est TOUJOURS plus récente que le règlement
// d'origine qu'elle complète.
function soldeEffectif(
  client: Client,
  actives: Reservation[],
  soldeMontantOrigine: number
): {
  montant: number;
  mode: string | null;
  isPaypal: boolean;
  paypalUrl: string | null;
  activite: Reservation | null;
  rdv: { date: string | null; heure: string; lieu: string } | null;
  date: string | null;
  dateDepassee: boolean;
} {
  const repriseEnCours = Number(client.reprise_montant) > 0;
  if (repriseEnCours) {
    const montant = Number(client.reprise_montant) || 0;
    const mode = REPRISE_MODE_TO_INTEGRAL_KEY[client.reprise_mode] || null;
    const isPaypal = mode === "paypal";
    // reprise_activite_id est TOUJOURS renseigné pour une reprise (c'est
    // l'activité qui l'a déclenchée), même en PayPal/virement/CB — mais le
    // gabarit plus bas traite "une activité de collecte connue" comme
    // synonyme de "à régler en espèces sur place" (soldeActivite prioritaire
    // sur soldeInfo.isPaypal). Sans ce filtre, une reprise PayPal retombait
    // à tort sur le texte "en espèces... lors de l'activité X", sans bouton
    // ni QR PayPal — repéré en testant ce correctif avant de le livrer.
    const modeCashActivite = mode === "activite_eur" || mode === "activite_egp" || mode === "activite_mixte";
    const activite =
      client.reprise_activite_id && modeCashActivite
        ? actives.find((r) => r.id === client.reprise_activite_id) || null
        : null;
    // La date de référence (pour l'alerte "déjà passé") doit elle rester
    // celle de l'activité cible même hors espèces — un reprise PayPal
    // rattachée à une activité déjà passée reste un cas à signaler.
    const activiteCible = client.reprise_activite_id
      ? actives.find((r) => r.id === client.reprise_activite_id) || null
      : null;
    const date = activiteCible?.date_debut || null;
    return {
      montant,
      mode,
      isPaypal,
      paypalUrl: isPaypal && PAYPAL_ME_LINK ? `${PAYPAL_ME_LINK}/${paypalAmountSegment(montant)}` : null,
      activite,
      rdv: null, // une reprise ne passe jamais par un rendez-vous dédié
      date,
      dateDepassee: !!date && date < todayStr(),
    };
  }
  const rdv = soldeRdvInfo(client);
  const activite = client.solde_activite_id
    ? actives.find((r) => r.id === client.solde_activite_id) || null
    : null;
  const { isPaypal, url, mode } = soldePaiementInfo(client, soldeMontantOrigine);
  const date = rdv?.date || activite?.date_debut || null;
  return {
    montant: soldeMontantOrigine,
    mode,
    isPaypal,
    paypalUrl: url,
    activite,
    rdv,
    date,
    dateDepassee: !!date && date < todayStr(),
  };
}

// Calcul partagé entre le gabarit affiché (ConfirmationTemplate) et le
// composant qui pilote la génération (ConfirmationDocumentStage, qui doit
// savoir À L'AVANCE si un 2e QR code PayPal — celui du solde/de la reprise,
// distinct de celui de l'acompte — doit être préparé avant de rasteriser.
// Une seule source de vérité pour ne jamais laisser les deux diverger.
function calculerActivesEtSolde(
  client: Client,
  reservations: Reservation[],
  resaOptions: Record<string, ReservationOption[]>,
  resaTarifs: Record<string, ReservationTarif[]>,
  paiementsEtapes: PaiementEtape[]
) {
  // Un bon de confirmation envoyé au client ne doit jamais lister une
  // activité encore en Brouillon (prix/détails pas finalisés) comme si elle
  // était réservée — même filtre que la facture (generateClientDocument.ts).
  const actives = reservationsActives(reservations)
    .filter((r) => r.statut_resa === "Confirmée")
    .filter((r) => r.date_debut)
    .slice()
    .sort((a, b) => (a.date_debut || "").localeCompare(b.date_debut || ""));

  const { acompteMontant } = acomptePaypalInfo(client);
  const paiementProgressInfo = paiementProgress(client, reservations, resaOptions, resaTarifs, paiementsEtapes);
  const etapesSum = paiementsEtapes.reduce((s, e) => s + (Number(e.montant) || 0), 0);
  // Activités du jour même pas encore rattachées au solde principal (statut
  // live "attente"/"attente_paypal" — jamais le r.paiement_statut stocké,
  // qui peut être périmé — et jamais le point de collecte du solde
  // lui-même, solde_activite_id/reprise_activite_id, qui restent dans le
  // solde groupé) : un paiement dû CE JOUR, séparé du solde principal prévu
  // plus tard, doit apparaître comme son propre montant plutôt que d'être
  // fondu dans un "Solde à régler" unique (vécu : Elodie Ribière, demande de
  // Mélanie, 2026-12-09).
  const activitesAujourdhui = actives.filter((r) => {
    if (r.date_debut !== todayStr()) return false;
    if (r.id === client.solde_activite_id) return false;
    if (r.id === client.reprise_activite_id) return false;
    const statut = paiementStatutKey(client, r);
    return statut === "attente" || statut === "attente_paypal";
  });
  const idsAujourdhui = new Set(activitesAujourdhui.map((r) => r.id));
  const montantAujourdhui = activitesAujourdhui.reduce(
    (s, r) =>
      s +
      Math.max(
        resaTotalMontant(r, client, resaOptions[r.id] || [], resaTarifs[r.id] || []) - (Number(r.avoir_utilise) || 0),
        0
      ),
    0
  );
  const activesHorsAujourdhui = actives.filter((r) => !idsAujourdhui.has(r.id));
  const totalSejourHorsAujourdhui = activesHorsAujourdhui.reduce(
    (s, r) => s + resaTotalMontant(r, client, resaOptions[r.id] || [], resaTarifs[r.id] || []),
    0
  );
  const avoirUtilise = activesHorsAujourdhui.reduce((s, r) => s + (Number(r.avoir_utilise) || 0), 0);
  // L'acompte se soustrait toujours sur son montant PRÉVU (acompteMontant),
  // jamais seulement s'il est déjà réellement encaissé (acompte_paye) — voir
  // le commentaire détaillé historique sur ce point (Gwenaëlle Robert,
  // Julie Bosredon, 2026-12-09) dans l'ancien emplacement de ce calcul.
  const soldeCouvert = client.solde_paye ? paiementProgressInfo.soldeMontantRegle : 0;
  const soldeMontantOrigine = Math.max(
    totalSejourHorsAujourdhui - acompteMontant - etapesSum - avoirUtilise - soldeCouvert,
    0
  );
  const solde = soldeEffectif(client, actives, soldeMontantOrigine);
  return { actives, montantAujourdhui, solde };
}

// Bon de confirmation envoyé au client une fois son séjour réservé —
// remplace la suite de messages WhatsApp manuscrits (bons Kommo un par un +
// conditions + PayPal + solde, cf. retour de Mélanie du 2026-09-01 : "assez
// brouillon, pas facile à comprendre"). Rendu en HTML réel puis rasterisé
// (comme CatalogueFlyer.tsx) plutôt que dessiné dans jsPDF : ça permet
// d'obtenir EXACTEMENT le même rendu (police Geist du CRM, mise en page) en
// PDF (WhatsApp) et en PNG (Instagram, qui n'accepte pas les PDF en DM).
const DOC_WIDTH = 800;

function euros(n: number) {
  return `${(Number(n) || 0).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}
function fmtDateLong(dateStr: string | null) {
  if (!dateStr) return "—";
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}
function fmtDateShort(dateStr: string) {
  const d = new Date(dateStr + "T00:00:00");
  const label = d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

// Le solde peut se régler sur une activité (générique, "votre première
// activité") ou sur un rendez-vous dédié à l'hôtel (date/heure/lieu saisis
// dans Paiements) — deux mécanismes distincts déjà présents dans la fiche
// client (cf. rdvPlanifie dans PlanningView.tsx), jamais mélangés.
function soldeRdvInfo(client: Client) {
  if (client.solde_activite_id) return null;
  if (!client.solde_rdv_heure && !client.solde_rdv_lieu) return null;
  return { date: client.solde_date, heure: client.solde_rdv_heure, lieu: client.solde_rdv_lieu };
}

function paxLineSejour(client: Client) {
  const parts: string[] = [`${client.adultes} adulte${client.adultes > 1 ? "s" : ""}`];
  if (client.enfants > 0) {
    parts.push(`${client.enfants} enfant${client.enfants > 1 ? "s" : ""}${agesLabel(client.ages_enfants)}`);
  }
  if (client.bebes > 0) {
    parts.push(
      `${client.bebes} bébé${client.bebes > 1 ? "s" : ""}${agesLabel(client.ages_bebes, client.ages_bebes_unite)}`
    );
  }
  return parts.join(", ");
}

// Politique fixe de l'agence (pas de champ base de données dédié — même
// principe que le disclaimer du devis/facture dans generateClientDocument.ts)
const CONDITIONS_ANNULATION =
  "Remboursement intégral jusqu'à 24h avant une activité (48h pour les excursions culturelles). Passé ce délai, ou en cas de non-présentation, le montant n'est pas remboursé. Les acomptes billets d'avion ne sont jamais remboursables ; tout autre acompte l'est jusqu'à 48h avant, sauf croisières sur le Nil et hôtels.";

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 22 }}>
      <div
        style={{
          fontSize: 13.5,
          fontWeight: 600,
          color: "#211C16",
          textTransform: "uppercase",
          letterSpacing: 0.7,
          marginBottom: 10,
        }}
      >
        {label}
      </div>
      {children}
    </div>
  );
}

function ConfirmationTemplate({
  client,
  reservations,
  resaOptions,
  resaTarifs,
  paiementsEtapes = [],
  hotelVille,
  qrDataUrl,
  qrDataUrlSolde,
  activitesAffichees = null,
}: {
  client: Client;
  reservations: Reservation[];
  resaOptions: Record<string, ReservationOption[]>;
  resaTarifs: Record<string, ReservationTarif[]>;
  paiementsEtapes?: PaiementEtape[];
  hotelVille?: string;
  qrDataUrl?: string | null;
  // QR code du lien PayPal du SOLDE (reprise ou règlement d'origine) —
  // distinct de qrDataUrl (celui de l'acompte) : les deux peuvent coexister
  // sur un même bon (acompte encore dû + reprise PayPal en même temps).
  qrDataUrlSolde?: string | null;
  // Sous-ensemble d'activités à faire figurer dans le programme (ex: on
  // renvoie un bon seulement pour une nouvelle activité ajoutée après coup,
  // sans réafficher les anciennes déjà passées et réglées) — null affiche
  // tout, comme avant. Le total/acompte/solde ci-dessous restent calculés
  // sur TOUTES les activités (actives, non filtré) : c'est ce qui fait que
  // le solde annoncé "additionne" automatiquement un éventuel reste encore
  // dû sur les activités non affichées, sans calcul séparé (demande de
  // Mélanie, 2026-10-18).
  activitesAffichees?: string[] | null;
}) {
  const { actives, montantAujourdhui, solde } = calculerActivesEtSolde(
    client,
    reservations,
    resaOptions,
    resaTarifs,
    paiementsEtapes
  );

  const activesProgramme = activitesAffichees
    ? actives.filter((r) => activitesAffichees.includes(r.id))
    : actives;

  const totalSejour = actives.reduce(
    (s, r) => s + resaTotalMontant(r, client, resaOptions[r.id] || [], resaTarifs[r.id] || []),
    0
  );
  const totalAffiche = activesProgramme.reduce(
    (s, r) => s + resaTotalMontant(r, client, resaOptions[r.id] || [], resaTarifs[r.id] || []),
    0
  );
  const estPartiel = activesProgramme.length !== actives.length;
  const { acompteMontant, acomptePaypal, url: paypalUrl } = acomptePaypalInfo(client);
  const soldeMontant = solde.montant;
  const soldeRdv = solde.rdv;
  const soldeActivite = solde.activite;
  const soldeDate = solde.date;
  const soldeDateDepassee = solde.dateDepassee;
  const soldeInfo = { mode: solde.mode, isPaypal: solde.isPaypal, url: solde.paypalUrl };
  const soldeEgp = soldeInfo.mode === "activite_egp";
  const soldeMixte = soldeInfo.mode === "activite_mixte";
  const soldeDevise = soldeEgp ? "en livres égyptiennes (EGP)" : soldeMixte ? "en euros et en livres égyptiennes (EGP)" : "en euros";

  return (
    <div
      style={{
        width: DOC_WIDTH,
        background: "#FAF8F2",
        fontFamily: "var(--font-geist-sans), system-ui, sans-serif",
        color: "#211C16",
      }}
    >
      <div style={{ background: "#211C16", padding: "30px 34px 24px", textAlign: "center" }}>
        <div style={{ fontSize: 14, fontWeight: 600, color: "#C9973E", letterSpacing: 2, textTransform: "uppercase" }}>
          Autour des Dunes
        </div>
        <div style={{ fontSize: 30, fontWeight: 600, color: "#FFFFFF", marginTop: 10 }}>
          {estPartiel ? "Activité(s) confirmée(s)" : "Séjour confirmé"}
        </div>
        <div style={{ fontFamily: "var(--font-fraunces)", fontStyle: "italic", fontSize: 16, color: "#C9B79A", marginTop: 8 }}>
          Du {fmtDateLong(client.date_debut)} au {fmtDateLong(client.date_fin)} — {hotelVille || "Hurghada"}
        </div>
      </div>

      <div style={{ padding: 32 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 24 }}>
          <div>
            <div style={{ fontSize: 19, fontWeight: 600 }}>{client.nom || "—"}</div>
            <div style={{ fontSize: 14.5, color: "#6B6558", marginTop: 3 }}>{paxLineSejour(client)}</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 12.5, color: "#948C7A" }}>{estPartiel ? "Total de ce bon" : "Total du séjour"}</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: "#C9973E" }}>{euros(totalAffiche)}</div>
          </div>
        </div>

        <Section label="Programme">
          <div style={{ borderRadius: 10, overflow: "hidden", background: "#FFFFFF", border: "0.5px solid #EBE6D9" }}>
            {activesProgramme.map((r, i) => {
              const total = resaTotalMontant(r, client, resaOptions[r.id] || [], resaTarifs[r.id] || []);
              const options = optionsBadge(
                (resaOptions[r.id] || []).filter((o) => !isDeuxiemeIleOption(o.nom)),
                actives,
                r.id
              );
              return (
                <div
                  key={r.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    padding: "13px 15px",
                    borderBottom: i < activesProgramme.length - 1 ? "1px solid #EBE6D9" : "none",
                  }}
                >
                  <div>
                    <div style={{ fontFamily: "var(--font-fraunces)", fontStyle: "italic", fontSize: 13.5, color: "#8B7F63" }}>
                      {fmtDateShort(r.date_debut || "")}
                    </div>
                    <div style={{ fontSize: 15.5, fontWeight: 500, marginTop: 2 }}>{r.nom_activite || "Activité"}</div>
                    <div style={{ fontSize: 13, color: "#8B8373", marginTop: 3 }}>{paxLineActivite(r, client)}</div>
                    {options && (
                      <div style={{ fontSize: 13, color: "#8B8373", marginTop: 1 }}>{options}</div>
                    )}
                    {isSortieEnMer(r.nom_activite || "") && (
                      // Taxe gouvernementale d'accès aux réserves naturelles de la
                      // mer Rouge, en vigueur depuis le 1er janvier 2027 — demande
                      // de Mélanie, 2026-12-31.
                      <div style={{ fontSize: 11.5, color: "#8B7F63", marginTop: 4, maxWidth: 420, lineHeight: 1.4 }}>
                        Nouvelle taxe obligatoire du gouvernement égyptien depuis le 1er janvier 2027 : frais
                        d&apos;accès aux réserves naturelles de la mer Rouge, 5 $ par personne et par sortie
                        (adultes et enfants), à régler directement à bord du bateau. Elle est imposée par
                        l&apos;État, pas par l&apos;agence : le prix de votre activité ne change pas, prévoyez
                        simplement cette somme en espèces.
                      </div>
                    )}
                  </div>
                  <div style={{ fontSize: 15.5, fontWeight: 600, whiteSpace: "nowrap", marginLeft: 12 }}>{euros(total)}</div>
                </div>
              );
            })}
          </div>
        </Section>

        <Section label="Conditions de paiement">
          <div style={{ background: "#F2E6D2", borderRadius: 10, padding: "15px 17px" }}>
            {client.paiement_type === "acompte" && client.acompte_paye && (
              // Un bon régénéré après coup (ex. une activité ajoutée après
              // le règlement de l'acompte) ne doit jamais redemander un
              // acompte déjà payé — le client a déjà le lien/RIB du premier
              // envoi, le re-proposer ici prête à confusion (demande de
              // Mélanie, 2026-10-29).
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  fontSize: 15.5,
                  marginBottom: 10,
                  color: "#0F5C56",
                }}
              >
                <span>
                  ✓ Acompte déjà réglé · {client.acompte_mode || "—"}
                  {client.acompte_date_encaissement && (
                    <span style={{ fontSize: 11.5, opacity: 0.75, marginLeft: 6 }}>
                      (le {fmtEncaisseLe(client.acompte_date_encaissement, client.acompte_encaisse_ts)})
                    </span>
                  )}
                </span>
                <span style={{ fontWeight: 700 }}>{euros(acompteMontant)}</span>
              </div>
            )}
            {client.paiement_type === "acompte" && !client.acompte_paye && (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", fontSize: 15.5, marginBottom: 10 }}>
                  <span>
                    Acompte à régler via · {client.acompte_mode || "—"}
                    {acomptePaypal && (
                      <span style={{ fontSize: 11.5, color: "#948C7A", marginLeft: 6 }}>({PAYPAL_EMAIL})</span>
                    )}
                  </span>
                  <span style={{ fontWeight: 700 }}>{euros(acompteMontant)}</span>
                </div>
                {client.acompte_mode === "Virement bancaire" && (
                  <div
                    style={{
                      fontSize: 13,
                      color: "#5C5342",
                      lineHeight: 1.8,
                      background: "#FFFFFF",
                      borderRadius: 6,
                      padding: "11px 13px",
                      marginBottom: 10,
                    }}
                  >
                    <div>Bank Name : {BANK_DETAILS.bankName}</div>
                    <div>Branch : {BANK_DETAILS.branch}</div>
                    <div>Customer Name : {BANK_DETAILS.customerName}</div>
                    <div>
                      IBAN – EUR Account : <strong>{BANK_DETAILS.ibanEur}</strong>
                    </div>
                    <div>Swift Code : {BANK_DETAILS.swiftCode}</div>
                    <div style={{ marginTop: 6 }}>
                      ☺️ Merci de bien sélectionner la ligne <strong>IBAN – EUR Account</strong>.
                    </div>
                  </div>
                )}
                {acomptePaypal && (
                  <>
                    {paypalUrl ? (
                      <div style={{ display: "flex", gap: 8, marginBottom: 10, alignItems: "center" }}>
                        <a
                          href={paypalUrl}
                          style={{
                            flex: 1,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            textAlign: "center",
                            background: "#211C16",
                            color: "#FFFFFF",
                            fontSize: 14.5,
                            fontWeight: 600,
                            borderRadius: 8,
                            padding: "11px 10px",
                            textDecoration: "none",
                          }}
                        >
                          Payer {euros(acompteMontant)} sur PayPal ↗
                        </a>
                        {qrDataUrl && (
                          <div
                            style={{
                              background: "#FFFFFF",
                              borderRadius: 8,
                              padding: 4,
                              flexShrink: 0,
                              lineHeight: 0,
                            }}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={qrDataUrl} alt="QR code de paiement PayPal" style={{ width: 48, height: 48 }} />
                          </div>
                        )}
                      </div>
                    ) : (
                      <div style={{ fontSize: 13.5, color: "#5C5342", marginBottom: 10 }}>
                        Adresse PayPal : {PAYPAL_EMAIL}
                      </div>
                    )}
                    <div
                      style={{
                        fontSize: 13.5,
                        color: "#5C5342",
                        lineHeight: 1.7,
                        background: "#FFFFFF",
                        borderRadius: 6,
                        padding: "11px 13px",
                        marginBottom: 10,
                      }}
                    >
                      <div style={{ marginBottom: 8 }}>
                        1) Pensez à sélectionner <strong>« paiement entre proches »</strong> sur PayPal pour éviter une
                        taxe (3,1 % du montant).
                        <br />
                        <span style={{ color: "#A32D2D" }}>Info : en cas d&apos;oubli, cette taxe vous sera re-facturée.</span>
                      </div>
                      <div style={{ marginBottom: 10 }}>
                        2) Si vous ne trouvez pas l&apos;option « entre proches », contactez-nous avant de clôturer
                        l&apos;envoi du paiement.
                      </div>
                      <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={PAYPAL_ENTRE_PROCHES_1}
                          alt="Écran PayPal — Entre proches"
                          style={{ width: 120, borderRadius: 4, border: "0.5px solid #EBE6D9" }}
                        />
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={PAYPAL_ENTRE_PROCHES_2}
                          alt="Écran PayPal — Pour vos proches coché"
                          style={{ width: 120, borderRadius: 4, border: "0.5px solid #EBE6D9" }}
                        />
                      </div>
                      <div>3) Une fois le règlement effectué, envoyez-nous une capture d&apos;écran de la confirmation.</div>
                    </div>
                  </>
                )}
              </>
            )}
            {montantAujourdhui > 0 && (
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: 15.5,
                  fontWeight: 600,
                  paddingTop: client.paiement_type === "acompte" ? 10 : 0,
                  borderTop: client.paiement_type === "acompte" ? "1px solid rgba(33,28,22,0.12)" : "none",
                }}
              >
                <span>À régler aujourd&apos;hui</span>
                <span>{euros(montantAujourdhui)}</span>
              </div>
            )}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 15.5,
                fontWeight: 600,
                paddingTop: montantAujourdhui > 0 ? 6 : client.paiement_type === "acompte" ? 10 : 0,
                borderTop:
                  montantAujourdhui === 0 && client.paiement_type === "acompte"
                    ? "1px solid rgba(33,28,22,0.12)"
                    : "none",
              }}
            >
              <span>
                {soldeInfo.isPaypal || soldeInfo.mode === "virement"
                  ? "Solde à régler"
                  : soldeRdv
                    ? "Solde à régler sur place - rendez-vous paiement"
                    : "Solde à régler sur place"}
              </span>
              <span>{euros(soldeMontant)}</span>
            </div>
            <div style={{ fontSize: 13.5, color: "#5C5342", lineHeight: 1.7, marginTop: 6 }}>
              {soldeDateDepassee ? (
                // Un règlement dont la seule date connue (rendez-vous ou
                // activité de collecte) est déjà passée ne doit jamais être
                // présenté au client comme s'il restait à prévoir "le ..." —
                // ça ne veut plus rien dire. Vécu sur BENZIDOUR Benamar :
                // bon citant "lors de l'activité Le Caire 2 jours le 12
                // décembre" alors que cette date était déjà passée (demande
                // de Mélanie, 2026-12-13).
                <strong style={{ color: "#A32D2D" }}>
                  ⚠ Le rendez-vous/l&apos;activité prévu pour ce règlement est déjà passé — merci de nous
                  recontacter pour convenir d&apos;un nouveau mode ou d&apos;une nouvelle date.
                </strong>
              ) : soldeRdv ? (
                <>
                  <strong>En espèces en euros,</strong> lors d&apos;un rendez-vous dédié
                  {soldeRdv.date ? (
                    <>
                      {" "}
                      le <u>{fmtDateLong(soldeRdv.date)}</u>
                    </>
                  ) : null}
                  {soldeRdv.heure ? (
                    <>
                      {" "}
                      à <u>{soldeRdv.heure}</u>
                    </>
                  ) : null}
                  {soldeRdv.lieu ? (
                    <>
                      {" "}
                      — <u>{soldeRdv.lieu}</u>
                    </>
                  ) : null}
                  . Les <u>distributeurs égyptiens ne délivrent pas d&apos;euros</u> —{" "}
                  <strong>à prévoir avant le départ.</strong>
                </>
              ) : soldeActivite ? (
                <>
                  <strong>En espèces, {soldeDevise},</strong> auprès de notre équipe lors de l&apos;activité{" "}
                  <u>
                    « {soldeActivite.nom_activite || "Activité"} »
                    {soldeActivite.date_debut ? ` le ${fmtDateLong(soldeActivite.date_debut)}` : ""}
                  </u>
                  {!soldeEgp && (
                    <>
                      . Les <u>distributeurs égyptiens ne délivrent pas d&apos;euros</u> —{" "}
                      <strong>à prévoir avant le départ.</strong>
                    </>
                  )}
                </>
              ) : soldeInfo.isPaypal ? (
                <>
                  {soldeInfo.url ? (
                    <div style={{ display: "flex", gap: 8, marginBottom: 10, alignItems: "center" }}>
                      <a
                        href={soldeInfo.url}
                        style={{
                          flex: 1,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          textAlign: "center",
                          background: "#211C16",
                          color: "#FFFFFF",
                          fontSize: 14.5,
                          fontWeight: 600,
                          borderRadius: 8,
                          padding: "11px 10px",
                          textDecoration: "none",
                        }}
                      >
                        Payer {euros(soldeMontant)} sur PayPal ↗
                      </a>
                      {qrDataUrlSolde && (
                        <div
                          style={{
                            background: "#FFFFFF",
                            borderRadius: 8,
                            padding: 4,
                            flexShrink: 0,
                            lineHeight: 0,
                          }}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={qrDataUrlSolde}
                            alt="QR code de paiement PayPal"
                            style={{ width: 48, height: 48 }}
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div style={{ marginBottom: 10 }}>
                      <strong>Via PayPal</strong> — adresse PayPal : {PAYPAL_EMAIL}
                    </div>
                  )}
                  Pensez à sélectionner <strong>« paiement entre proches »</strong> pour éviter une taxe de 3,1 %
                  (voir les questions fréquentes ci-dessous).
                </>
              ) : soldeInfo.mode === "virement" ? (
                <>
                  <strong>Par virement bancaire</strong> — voici le RIB de l&apos;agence :
                  <div
                    style={{
                      fontSize: 13,
                      color: "#5C5342",
                      lineHeight: 1.8,
                      background: "#FFFFFF",
                      borderRadius: 6,
                      padding: "11px 13px",
                      marginTop: 8,
                      marginBottom: 8,
                    }}
                  >
                    <div>Bank Name : {BANK_DETAILS.bankName}</div>
                    <div>Branch : {BANK_DETAILS.branch}</div>
                    <div>Customer Name : {BANK_DETAILS.customerName}</div>
                    <div>
                      IBAN – EUR Account : <strong>{BANK_DETAILS.ibanEur}</strong>
                    </div>
                    <div>Swift Code : {BANK_DETAILS.swiftCode}</div>
                  </div>
                  ☺️ Merci de bien sélectionner la ligne <strong>IBAN – EUR Account</strong>.
                </>
              ) : soldeInfo.mode === "cb" ? (
                <>
                  <strong>Par carte bancaire</strong>, avec le terminal de paiement de notre équipe — lors d&apos;une
                  activité ou directement à votre hôtel.
                </>
              ) : (
                <>
                  <strong>En espèces, en euros,</strong> <u>auprès de notre équipe présente sur votre première activité</u>.
                  Les <u>distributeurs égyptiens ne délivrent pas d&apos;euros</u> — <strong>à prévoir avant le départ.</strong>
                </>
              )}
            </div>
            <div style={{ fontSize: 13, color: "#A32D2D", fontWeight: 700, lineHeight: 1.6, marginTop: 10 }}>
              ⚠ Le solde doit être réglé en une seule fois, en intégralité — {euros(soldeMontant)}, pas seulement le
              montant d&apos;une activité. À défaut de paiement intégral remis ce jour-là, l&apos;agence se réserve le
              droit de reporter ou d&apos;annuler
              cette activité ou toute autre prochaine activité non réglée
              {soldeDate && !soldeDateDepassee ? ` le ${fmtDateLong(soldeDate)}` : ""}.
            </div>
          </div>
        </Section>

        <Section label="À savoir">
          <div style={{ background: "#FFFFFF", border: "0.5px solid #EBE6D9", borderRadius: 10, padding: "15px 17px" }}>
            <div style={{ fontSize: 15.5, fontWeight: 600, marginBottom: 4 }}>
              Horaire du rendez-vous transfert depuis votre hôtel
            </div>
            <div style={{ fontSize: 13.5, color: "#6B6558", lineHeight: 1.6, marginBottom: 15 }}>
              Confirmé la veille de chaque activité, entre 17h et 19h.
            </div>
            <div style={{ fontSize: 15.5, fontWeight: 600, marginBottom: 4 }}>Annulation</div>
            <div style={{ fontSize: 13.5, color: "#6B6558", lineHeight: 1.65 }}>{CONDITIONS_ANNULATION}</div>
          </div>
        </Section>

        {/* "Pourquoi en une seule fois" s'applique quel que soit le mode de
            règlement du solde (c'est la règle, pas une particularité
            PayPal) — les deux questions PayPal, elles, ne se justifient que
            s'il reste un vrai paiement PayPal à venir : un acompte PayPal
            déjà réglé n'en a plus besoin (demande de Mélanie, 2026-10-29). */}
        {soldeMontant > 0 && (
          <Section label="Questions fréquentes">
            <div style={{ background: "#FFFFFF", border: "0.5px solid #EBE6D9", borderRadius: 10, padding: "15px 17px" }}>
              <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 5 }}>
                Pourquoi le solde doit-il être payé en une seule fois, en intégralité ?
              </div>
              <div
                style={{
                  fontSize: 13.5,
                  color: "#6B6558",
                  lineHeight: 1.65,
                  marginBottom: (acomptePaypal && !client.acompte_paye) || soldeInfo.isPaypal ? 16 : 0,
                }}
              >
                Dès que vous réservez, nous payons vos activités à l&apos;avance auprès de nos prestataires sur
                place — le règlement complet nous permet donc de valider et garantir vos places.
              </div>
              {((acomptePaypal && !client.acompte_paye) || soldeInfo.isPaypal) && (
                <>
                  <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 5 }}>
                    Pourquoi « paiement entre proches » ?
                  </div>
                  <div style={{ fontSize: 13.5, color: "#6B6558", lineHeight: 1.65, marginBottom: 16 }}>
                    Sans cette option, PayPal nous prélève 3,1 % du montant envoyé — nous devons alors vous refacturer
                    cette part pour ne pas la perdre, comme pour tous nos clients. Une facture justificative peut vous
                    être fournie sur demande. Si vous préférez régler en « Biens et services », ajoutez simplement 3,1 %
                    à votre montant d&apos;acompte.
                  </div>
                  <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 5 }}>Vous n&apos;avez pas de compte PayPal ?</div>
                  <div style={{ fontSize: 13.5, color: "#6B6558", lineHeight: 1.65 }}>
                    Vous pouvez en créer un en une minute —{" "}
                    <a
                      href="https://www.paypal.com/fr/webapps/mpp/account-selection"
                      style={{ color: "#8B7F63", textDecoration: "underline" }}
                    >
                      cliquez ici pour voir comment
                    </a>
                    . Vous pouvez aussi demander à un proche de régler à votre place : il suffit d&apos;indiquer le nom
                    de la réservation en référence du paiement.
                  </div>
                </>
              )}
            </div>
          </Section>
        )}

        <div style={{ textAlign: "center" }}>
          <div style={{ fontFamily: "var(--font-fraunces)", fontSize: 17, fontWeight: 600, color: "#211C16" }}>
            Merci d&apos;avoir choisi Autour des Dunes
          </div>
          <div style={{ fontSize: 13, color: "#948C7A", marginTop: 8 }}>Une question ? Écrivez-nous.</div>
        </div>
      </div>
    </div>
  );
}

export default function ConfirmationDocumentStage({
  client,
  reservations,
  resaOptions,
  resaTarifs,
  paiementsEtapes = [],
  hotelVille,
  format,
  activitesAffichees = null,
  onDone,
}: {
  client: Client | null;
  reservations: Reservation[];
  resaOptions: Record<string, ReservationOption[]>;
  resaTarifs: Record<string, ReservationTarif[]>;
  paiementsEtapes?: PaiementEtape[];
  hotelVille?: string;
  format: "pdf" | "png" | null;
  activitesAffichees?: string[] | null;
  onDone: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // undefined = pas encore calculé, null = pas de PayPal sur ce séjour.
  const [qrDataUrl, setQrDataUrl] = useState<string | null | undefined>(undefined);
  // QR du solde/de la reprise — distinct de celui de l'acompte ci-dessus,
  // les deux pouvant coexister sur un même bon (voir soldeEffectif).
  const [qrDataUrlSolde, setQrDataUrlSolde] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (!client) {
      setQrDataUrl(undefined);
      return;
    }
    const { url } = acomptePaypalInfo(client);
    if (!url) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(url, { width: 200, margin: 1 }).then((dataUrl) => {
      if (!cancelled) setQrDataUrl(dataUrl);
    });
    return () => {
      cancelled = true;
    };
  }, [client]);

  useEffect(() => {
    if (!client) {
      setQrDataUrlSolde(undefined);
      return;
    }
    const { solde } = calculerActivesEtSolde(client, reservations, resaOptions, resaTarifs, paiementsEtapes);
    if (!solde.paypalUrl) {
      setQrDataUrlSolde(null);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(solde.paypalUrl, { width: 200, margin: 1 }).then((dataUrl) => {
      if (!cancelled) setQrDataUrlSolde(dataUrl);
    });
    return () => {
      cancelled = true;
    };
  }, [client, reservations, resaOptions, resaTarifs, paiementsEtapes]);

  useEffect(() => {
    if (!client || !format || qrDataUrl === undefined || qrDataUrlSolde === undefined) return;
    let cancelled = false;
    const run = async () => {
      await document.fonts.ready;
      await new Promise((r) => setTimeout(r, 50));
      if (cancelled || !ref.current) return;
      // Les captures PayPal + le QR code sont des <img> ordinaires — sans
      // attendre explicitement leur chargement ET leur décodage, toPng peut
      // rasteriser avant qu'ils soient prêts et les rendre invisibles dans
      // le résultat (constaté plusieurs fois, de façon intermittente : la
      // photo "entre proches" absente du PDF/PNG généré alors que tout est
      // en data URI donc déjà "chargé" — img.complete peut être vrai avant
      // que le décodage pour affichage soit réellement terminé, d'où
      // decode() plutôt qu'un simple check de complete).
      const imgs = Array.from(ref.current.querySelectorAll("img"));
      await Promise.all(
        imgs.map((img) =>
          img
            .decode()
            .catch(
              () =>
                new Promise<void>((resolve) => {
                  img.onload = () => resolve();
                  img.onerror = () => resolve();
                })
            )
        )
      );
      // Laisse le navigateur peindre réellement les images décodées avant
      // de rasteriser — decode() résout dès que les pixels sont prêts, pas
      // forcément une fois qu'ils sont passés par le pipeline de rendu.
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      if (cancelled || !ref.current) return;
      try {
        // Les liens (PayPal.me, créer un compte) doivent rester mesurés
        // AVANT la rasterisation — toPng aplati tout en pixels, un lien
        // "affiché" dans l'image ne serait pas cliquable sans cette
        // annotation ajoutée séparément par-dessus, aux mêmes coordonnées.
        const containerRect = ref.current.getBoundingClientRect();
        const linkRects = Array.from(ref.current.querySelectorAll<HTMLAnchorElement>("a[href]")).map((el) => ({
          url: el.getAttribute("href") || "",
          rect: el.getBoundingClientRect(),
        }));

        // Un premier rendu "à blanc" avant le vrai : contournement connu de
        // html-to-image pour son bug intermittent d'images manquantes (le
        // premier appel amorce le cache interne de la lib, le second est
        // fiable — sans ce doublon, la capture "entre proches" ressortait
        // parfois vide malgré des <img> bien décodées juste avant).
        await toPng(ref.current, { width: DOC_WIDTH, pixelRatio: 2 });
        const dataUrl = await toPng(ref.current, { width: DOC_WIDTH, pixelRatio: 2 });
        const filename = `confirmation-${(client.nom || "client").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`;
        if (format === "png") {
          const link = document.createElement("a");
          link.href = dataUrl;
          link.download = `${filename}.png`;
          link.click();
        } else {
          const img = new Image();
          await new Promise((resolve) => {
            img.onload = resolve;
            img.src = dataUrl;
          });
          // jsPDF embarque son propre décodeur PNG (pas les décodeurs natifs
          // du navigateur) qui échoue silencieusement sur certains PNG
          // composites — ici, celui produit en combinant plusieurs <img>
          // JPEG dans un même canvas via toPng : le PNG s'affiche
          // parfaitement dans le navigateur, mais les captures "entre
          // proches" ressortaient blanches une fois collées dans le PDF.
          // Repasser par un canvas en JPEG contourne ce décodeur PNG limité.
          const canvas = document.createElement("canvas");
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext("2d");
          ctx?.drawImage(img, 0, 0);
          const jpegDataUrl = canvas.toDataURL("image/jpeg", 0.92);
          const pageWidth = 210;
          const pageHeight = (img.height / img.width) * pageWidth;
          const doc = new jsPDF({ unit: "mm", format: [pageWidth, pageHeight] });
          doc.addImage(jpegDataUrl, "JPEG", 0, 0, pageWidth, pageHeight);
          const scale = pageWidth / containerRect.width;
          linkRects.forEach(({ url, rect }) => {
            if (!url) return;
            doc.link(
              (rect.left - containerRect.left) * scale,
              (rect.top - containerRect.top) * scale,
              rect.width * scale,
              rect.height * scale,
              { url }
            );
          });
          doc.save(`${filename}.pdf`);
        }
      } finally {
        if (!cancelled) onDone();
      }
    };
    run();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, format, qrDataUrl, qrDataUrlSolde, activitesAffichees]);

  if (!client || !format) return null;

  return (
    <div style={{ position: "fixed", top: 0, left: 0, opacity: 0, zIndex: -1, pointerEvents: "none" }} aria-hidden>
      <div ref={ref}>
        <ConfirmationTemplate
          client={client}
          reservations={reservations}
          resaOptions={resaOptions}
          resaTarifs={resaTarifs}
          paiementsEtapes={paiementsEtapes}
          hotelVille={hotelVille}
          qrDataUrl={qrDataUrl}
          qrDataUrlSolde={qrDataUrlSolde}
          activitesAffichees={activitesAffichees}
        />
      </div>
    </div>
  );
}
