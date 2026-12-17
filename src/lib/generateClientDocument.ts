import jsPDF from "jspdf";
import autoTable, { type CellHookData } from "jspdf-autotable";
import { CatalogueItem, CatalogueJour, Client, PaiementEtape, Reservation, ReservationOption, ReservationTarif } from "@/lib/types";
import {
  participantsFor,
  isGrandEgyptianMuseum,
  resaTotalMontant,
  reservationsActives,
  avoirUtiliseTotal,
} from "@/lib/resa";
import { noteBoissonsNonIncluses, parseProgrammeLignes } from "@/lib/generatorProgram";
import { addDays, todayStr } from "@/lib/dates";

// La police "helvetica" standard de jsPDF n'a pas de glyphe pour l'espace
// fine insécable (U+202F) que toLocaleString("fr-FR") insère comme séparateur
// de milliers — elle la remplace par un espace beaucoup trop large, ce qui
// donnait un texte visiblement "trop espacé" sur toute ligne dépassant 999.
function frNombre(n: number, options: Intl.NumberFormatOptions) {
  return (Number(n) || 0).toLocaleString("fr-FR", options).replace(/ /g, " ");
}
function euros(n: number) {
  return `${frNombre(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}
function fmtDate(dateStr: string | null) {
  if (!dateStr) return "—";
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
}

const MARGIN = 20;
const PAGE_WIDTH = 210;
const PAGE_HEIGHT = 297;

// Infos légales de la société (registre du commerce égyptien + ETA, voir
// documents fournis par Mélanie le 31/08/2026) — à corriger ici seulement
// si la société change de forme, d'adresse ou de TRN.
const RAISON_SOCIALE = "Autour Des Dunes Hurghada for Tourism Management and Marketing";
const ADRESSE_LEGALE = "Red Sea – Hurghada, Flat No. 17, 3rd Floor, Aldau Heights, Elmohamady Square, Égypte";
const TRN_EGYPTIEN = "758172326";

// Durée de validité affichée sur un devis — au-delà, les tarifs/
// disponibilités ne sont plus garantis. 15 jours (retour de Mélanie du
// 31/08/2026) jugé trop court à l'usage, passé à 1 mois, demande de
// Mélanie, 2026-11-30.
const DEVIS_VALIDITE_JOURS = 30;

// Numéro de document lisible (ex. F26-08-473) : année-mois + un suffixe basé
// sur l'heure de génération. Pas de compteur séquentiel en base aujourd'hui
// (voir brief section 6) — ce numéro sert d'identifiant à peu près unique
// et daté, pas d'un vrai numéro de facturation comptable.
function numeroDocument(docType: "devis" | "facture") {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const suffixe = String((now.getHours() * 60 + now.getMinutes()) % 1000).padStart(3, "0");
  return `${docType === "devis" ? "D" : "F"}${yy}-${mm}-${suffixe}`;
}

type LigneMontant = { label: string; quantite: number; puVente: number; montantHT: number };

// Découpe chaque activité en une ligne par tranche de prix (adulte / enfant
// / bébé / accompagnateur, ou une seule ligne "Forfait" pour le tarif
// groupe), puis une ligne par poste additionnel (options, tarifs
// complémentaires, transfert, suppléments île/GEM) — la somme de ces
// lignes reconstitue exactement le total du séjour. La date et le nom de
// l'activité sont gérés à part (voir generateClientDocument) : ce ne sont
// plus des lignes chiffrées mais un en-tête au-dessus de ce bloc.
function lignesPourReservation(
  r: Reservation,
  client: Client,
  options: ReservationOption[],
  tarifs: ReservationTarif[]
): LigneMontant[] {
  const lignes: LigneMontant[] = [];
  const { nbAd, nbEnf, nbBebe, nbAcc, nbEnf3 } = participantsFor(r, client);

  if (r.tarif_mode === "groupe") {
    const base =
      (Number(r.prix_groupe_base) || 0) +
      (Number(r.participants_extra1) || 0) * (Number(r.prix_groupe_extra1) || 0) +
      (Number(r.participants_extra_enfants) || 0) * (Number(r.prix_groupe_extra_enfant) || 0) +
      (Number(r.participants_extra_bebes) || 0) * (Number(r.pu_bebe) || 0);
    lignes.push({ label: "Forfait", quantite: 1, puVente: base, montantHT: base });
  } else {
    // "Bébé" (nbBebe/pu_bebe, déduit du séjour) et "Enfant 3 ans"
    // (nbEnf3/pu_enfant_3ans, saisi au cas par cas sur la réservation — voir
    // participantsFor) sont deux tranches tarifaires distinctes. Avant ce
    // correctif, la ligne "Bébé" affichait en réalité le tarif enfant 3 ans
    // et le vrai bébé n'avait aucune ligne dédiée (rattrapé silencieusement
    // par la ligne "Ajustement" plus bas) — trompeur sur un document envoyé
    // au client.
    const tranches = [
      { label: "Adulte", nb: nbAd, pu: Number(r.pu_adulte) || 0 },
      { label: "Enfant", nb: nbEnf, pu: Number(r.pu_enfant) || 0 },
      { label: "Bébé", nb: nbBebe, pu: Number(r.pu_bebe) || 0 },
      {
        label: r.pu_enfant_3ans_age ? `Enfant ${r.pu_enfant_3ans_age}` : "Enfant 3 ans",
        nb: nbEnf3,
        pu: Number(r.pu_enfant_3ans) || 0,
      },
      { label: "Accompagnateur", nb: nbAcc, pu: Number(r.pu_accompagnateur) || 0 },
    ].filter((t) => t.nb > 0);

    if (tranches.length === 0) {
      lignes.push({ label: "Forfait", quantite: 1, puVente: 0, montantHT: 0 });
    } else {
      tranches.forEach((t) => {
        lignes.push({ label: t.label, quantite: t.nb, puVente: t.pu, montantHT: t.nb * t.pu });
      });
    }
  }

  options.forEach((o) => {
    // Une option "comptée ailleurs" (ex. Montgolfière déjà facturée sur sa
    // propre carte) ne doit jamais s'ajouter ici — même exclusion que
    // resaTotalMontant, sinon elle serait facturée deux fois.
    if (o.prix_compte_ailleurs) return;
    const quantite = Number(o.quantite) || 1;
    const pu = Number(o.prix) || 0;
    if (pu <= 0) return;
    lignes.push({ label: `Option : ${o.nom}`, quantite, puVente: pu, montantHT: quantite * pu });
  });

  tarifs.forEach((t) => {
    if (Number(t.quantite) || 0) {
      lignes.push({
        label: t.label || "Tarif complémentaire",
        quantite: Number(t.quantite) || 0,
        puVente: Number(t.pu) || 0,
        montantHT: (Number(t.quantite) || 0) * (Number(t.pu) || 0),
      });
    }
  });

  const transfert = r.transfert_inclus ? 0 : Number(r.transfert_montant) || 0;
  if (transfert > 0) {
    lignes.push({ label: "Transfert", quantite: 1, puVente: transfert, montantHT: transfert });
  }

  // Deux lignes distinctes nommément plutôt qu'un total "Suppléments (île /
  // site)" — ce raccourci ne disait rien de concret au client (vécu :
  // Mélanie elle-même ne comprenait plus à quoi ça correspondait en
  // relisant un devis, 2026-11-30). Même intitulé que le message WhatsApp
  // (buildRedactionText/Detaille), par adulte/enfant comme les autres
  // lignes de prix du tableau.
  const supplementIle = r.ile_selectionnee === "Oziréa" ? nbAd * 30 + nbEnf * 15 : 0;
  const supplementGEM = isGrandEgyptianMuseum(r.site_caire) ? nbAd * 20 + nbEnf * 10 : 0;
  if (supplementGEM > 0) {
    if (nbAd > 0) {
      lignes.push({ label: "Supplément Grand Egyptian Museum — adulte", quantite: nbAd, puVente: 20, montantHT: nbAd * 20 });
    }
    if (nbEnf > 0) {
      lignes.push({ label: "Supplément Grand Egyptian Museum — enfant", quantite: nbEnf, puVente: 10, montantHT: nbEnf * 10 });
    }
  }
  if (supplementIle > 0) {
    const nomIle = r.ile_selectionnee ? ` ${r.ile_selectionnee}` : "";
    if (nbAd > 0) {
      lignes.push({ label: `Supplément île${nomIle} — adulte`, quantite: nbAd, puVente: 30, montantHT: nbAd * 30 });
    }
    if (nbEnf > 0) {
      lignes.push({ label: `Supplément île${nomIle} — enfant`, quantite: nbEnf, puVente: 15, montantHT: nbEnf * 15 });
    }
  }

  // Garde-fou définitif contre tout écart entre la facture et le vrai
  // montant dû (résaTotalMontant fait référence partout ailleurs dans le
  // CRM — fiche client, paiements...) : une activité offerte ou une
  // réduction commerciale (reduction_montant/activite_offerte) n'était pas
  // du tout prise en compte ici, la facture a réellement surfacturé une
  // activité offerte à une cliente. Plutôt que de dupliquer cette règle (et
  // risquer un nouvel oubli le jour où une autre règle de prix change),
  // on recale la somme des lignes sur le vrai total avec une ligne visible
  // — le jour où resaTotalMontant évolue, la facture suit automatiquement.
  const brut = lignes.reduce((s, l) => s + l.montantHT, 0);
  const montantReel = resaTotalMontant(r, client, options, tarifs);
  const ecart = montantReel - brut;
  if (Math.abs(ecart) >= 0.01) {
    lignes.push({
      label: ecart < 0 ? (r.activite_offerte ? "Activité offerte" : "Réduction commerciale") : "Ajustement",
      quantite: 1,
      puVente: ecart,
      montantHT: ecart,
    });
  }

  return lignes;
}

// Une ligne du tableau final : un en-tête d'activité (date, puis nom,
// chacun sur sa propre ligne pleine largeur, sans chiffres), le déroulé
// détaillé en dessous (devis seulement), ou une ligne de prix normale
// (tranche, option, transfert...).
type RowKind = "date" | "nom" | "programme" | "ligne";

// Déroulé détaillé d'une réservation — CatalogueItem.programme (format
// "HH:MM⎟étape" déjà parsé en lignes horaires + puces par parseProgrammeLignes,
// voir generatorProgram.ts) pour une activité d'un seul jour, ou un bloc
// "Jour N" par ligne de catalogue_jours (triées par ordre) pour une activité
// sur plusieurs jours (date_fin renseignée) — même logique que
// buildRedactionTextDetaille (Rédaction de programme), pour que le devis
// montre le même déroulé déjà rédigé là-bas plutôt qu'une simple liste de
// prix sans contexte.
function itineraireLignes(
  r: Reservation,
  catalogue: CatalogueItem[],
  catalogueJours: Record<string, CatalogueJour[]>
): string[] {
  const item = catalogue.find((a) => a.id === r.catalogue_item_id);
  if (!item) return [];
  const estMultiJours = !!(r.date_fin && r.date_fin !== r.date_debut);
  const jours = [...(catalogueJours[item.id] || [])].sort((a, b) => a.ordre - b.ordre);
  // "*texte" (puce, voir parseProgrammeLignes) devient "• texte" — plus
  // lisible qu'un astérisque brut sur un document PDF.
  const puce = (ligne: string) => (ligne.startsWith("*") ? `• ${ligne.slice(1)}` : ligne);
  if (estMultiJours && jours.length > 0) {
    const lignes: string[] = [];
    jours.forEach((j, i) => {
      lignes.push(`Jour ${i + 1}${j.titre ? ` — ${j.titre}` : ""}`);
      lignes.push(...noteBoissonsNonIncluses(parseProgrammeLignes(j.description), item.nom).map(puce));
    });
    return lignes;
  }
  if (item.programme?.trim()) {
    return noteBoissonsNonIncluses(parseProgrammeLignes(item.programme), item.nom).map(puce);
  }
  return [];
}

export function generateClientDocument(
  docType: "devis" | "facture",
  client: Client,
  reservations: Reservation[],
  resaOptions: Record<string, ReservationOption[]>,
  resaTarifs: Record<string, ReservationTarif[]> = {},
  paiementsEtapes: PaiementEtape[] = [],
  // Déroulé détaillé de chaque activité (catalogue + catalogue_jours pour
  // le multi-jours) — uniquement affiché sur un devis (jamais une facture,
  // document transactionnel qui n'a pas besoin de l'itinéraire). Optionnels
  // pour ne rien casser chez un appelant qui ne les aurait pas encore
  // branchés — le devis reste alors juste la liste de prix, comme avant.
  // Demande de Mélanie, 2026-11-30 : rendre le devis plus parlant avec le
  // programme déjà rédigé dans la Rédaction de programme, pas juste des
  // lignes de prix sans contexte.
  catalogue: CatalogueItem[] = [],
  catalogueJours: Record<string, CatalogueJour[]> = {}
) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  let y = MARGIN;

  // -- En-tête : société (gauche) / client (droite) ----------------------
  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.setTextColor(92, 42, 29); // terracotta
  doc.text("AUTOUR DES DUNES", MARGIN, y);

  const rightColX = PAGE_WIDTH - MARGIN;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(20, 20, 20);
  doc.text(client.nom || "Sans nom", rightColX, y, { align: "right" });
  y += 6.5;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(90, 90, 90);
  const legalLines = doc.splitTextToSize(RAISON_SOCIALE, 95);
  legalLines.forEach((line: string) => {
    doc.text(line, MARGIN, y);
    y += 3.8;
  });
  const adresseLines = doc.splitTextToSize(ADRESSE_LEGALE, 95);
  adresseLines.forEach((line: string) => {
    doc.text(line, MARGIN, y);
    y += 3.8;
  });
  doc.text(`Tax Registration Number (ETA) : ${TRN_EGYPTIEN}`, MARGIN, y);
  y += 3.8;
  doc.text("autourdesduneshurghada.com · WhatsApp +20 155 622 1115", MARGIN, y);

  // Bloc client, aligné à droite en vis-à-vis du bloc société
  let yRight = MARGIN + 6.5;
  doc.setFontSize(8.5);
  doc.setTextColor(60, 60, 60);
  const infoLinesClient = [
    client.telephone && `Tél. : ${client.telephone}`,
    client.email && `Email : ${client.email}`,
    (client.date_debut || client.date_fin) && `Séjour : ${fmtDate(client.date_debut)} - ${fmtDate(client.date_fin)}`,
    client.hotel && `Hôtel : ${client.hotel}${client.chambre ? ` — Ch. ${client.chambre}` : ""}`,
    `Voyageurs : ${client.adultes} adulte(s)${client.enfants ? `, ${client.enfants} enfant(s)` : ""}`,
  ].filter(Boolean) as string[];
  infoLinesClient.forEach((line) => {
    doc.text(line, rightColX, yRight, { align: "right" });
    yRight += 4.2;
  });

  y = Math.max(y, yRight) + 10;

  // -- Titre + numéro/date -------------------------------------------------
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(20, 20, 20);
  doc.text(docType === "devis" ? "DEVIS" : "FACTURE", MARGIN, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(90, 90, 90);
  doc.text(`N° ${numeroDocument(docType)}`, rightColX, y - 3, { align: "right" });
  doc.text(`Le ${fmtDate(todayStr())}`, rightColX, y + 2, { align: "right" });
  y += 10;

  if (docType === "devis") {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(7.5);
    doc.setTextColor(120, 110, 100);
    doc.text(`Valable jusqu'au ${fmtDate(addDays(todayStr(), DEVIS_VALIDITE_JOURS))}`, MARGIN, y);
    y += 7;
  }

  if (docType === "facture") {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(7.5);
    doc.setTextColor(120, 110, 100);
    doc.text("e-Invoicing (ETA) — document conforme au système de facturation électronique égyptien.", MARGIN, y);
    y += 7;
  }

  // -- Tableau des activités -----------------------------------------------
  // Une activité annulée ne doit jamais apparaître ni compter dans un total
  // (devis ou facture) — reservationsActives() est la même règle utilisée
  // partout ailleurs (fiche client, paiements).
  const relevantResas = reservationsActives(
    docType === "facture" ? reservations.filter((r) => r.statut_resa === "Confirmée") : reservations
  );

  const rowKinds: RowKind[] = [];
  const body: (string | { content: string; colSpan: number })[][] = [];
  let totalHT = 0;

  relevantResas.forEach((r) => {
    rowKinds.push("date");
    body.push([{ content: fmtDate(r.date_debut), colSpan: 4 }]);
    rowKinds.push("nom");
    body.push([{ content: r.nom_activite || "Activité sans nom", colSpan: 4 }]);

    if (docType === "devis") {
      const itineraire = itineraireLignes(r, catalogue, catalogueJours);
      if (itineraire.length > 0) {
        rowKinds.push("programme");
        body.push([{ content: itineraire.join("\n"), colSpan: 4 }]);
      }
    }

    const lignes = lignesPourReservation(r, client, resaOptions[r.id] || [], resaTarifs[r.id] || []);
    lignes.forEach((l) => {
      totalHT += l.montantHT;
      rowKinds.push("ligne");
      body.push([
        l.label,
        frNombre(l.quantite, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        euros(l.puVente),
        euros(l.montantHT),
      ]);
    });
  });

  if (body.length === 0) {
    rowKinds.push("ligne");
    body.push(["Aucune activité.", "", "", ""]);
  }

  autoTable(doc, {
    startY: y,
    margin: { left: MARGIN, right: MARGIN },
    head: [["Désignation", "Quantité", "PU Vente", "Montant HT"]],
    body,
    theme: "grid",
    styles: { font: "helvetica", fontSize: 8.5, cellPadding: 2.6, textColor: [30, 30, 30], lineColor: [230, 220, 200] },
    headStyles: { fillColor: [245, 240, 230], textColor: [92, 42, 29], fontStyle: "bold" },
    columnStyles: {
      0: { cellWidth: "auto" },
      1: { cellWidth: 24, halign: "right" },
      2: { cellWidth: 30, halign: "right" },
      3: { cellWidth: 32, halign: "right" },
    },
    didParseCell: (data: CellHookData) => {
      if (data.section !== "body") return;
      const kind = rowKinds[data.row.index];
      if (kind === "date") {
        // Demande de Mélanie, 2026-10-20 : la date passait trop inaperçue
        // (gris clair, petite, italique) à côté du nom de l'activité juste
        // en dessous — même poids visuel que l'en-tête du tableau (gras,
        // couleur terracotta de la marque) pour qu'elle saute aux yeux.
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.textColor = [92, 42, 29];
        data.cell.styles.fontSize = 10;
        data.cell.styles.lineWidth = 0;
        data.cell.styles.cellPadding = { top: 3, right: 2.6, bottom: 0.5, left: 2.6 };
      } else if (kind === "nom") {
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.textColor = [20, 20, 20];
        data.cell.styles.fontSize = 9.5;
        data.cell.styles.lineWidth = 0;
        data.cell.styles.cellPadding = { top: 0.3, right: 2.6, bottom: 1.8, left: 2.6 };
      } else if (kind === "programme") {
        // Déroulé détaillé : plus petit, grisé, légèrement en retrait sous
        // le nom de l'activité — se distingue du nom (gras, noir) et des
        // lignes de prix (fond blanc, bordures) sans attirer plus l'œil
        // que les montants, qui restent l'information principale du devis.
        data.cell.styles.fontStyle = "normal";
        data.cell.styles.textColor = [110, 100, 90];
        data.cell.styles.fontSize = 7.8;
        data.cell.styles.lineWidth = 0;
        data.cell.styles.cellPadding = { top: 0, right: 2.6, bottom: 2.4, left: 6 };
      } else if (kind === "ligne" && data.column.index === 0) {
        data.cell.styles.cellPadding = { top: 2.6, right: 2.6, bottom: 2.6, left: 7 };
        data.cell.styles.textColor = [70, 70, 70];
      }
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = (doc as any).lastAutoTable.finalY + 10;

  // -- Paiements : tout calculer d'abord (rien n'est encore dessiné) -------
  // Le montant de l'acompte fait toujours partie du total, encaissé ou pas
  // — sinon "Acompte à régler" + "Solde à payer" additionnent deux fois le
  // même argent. Seul le statut "payé" détermine ce qui compte dans "Payé".
  // Les règlements partiels (paiements_etapes — espèces/CB remis en main
  // propre au fil du séjour) sont listés un par un avec leur vrai mode et
  // leur vraie date, plutôt qu'un unique "Modes différents" qui ne dit rien
  // de concret : mêmes montants que soldeRestantFor (SuivisView), donc la
  // facture reste cohérente avec ce que l'équipe voit ailleurs dans le CRM.
  const etapesClient = paiementsEtapes
    // mode "Annulation" = trace interne d'un règlement jamais encaissé (voir
    // AnnulerActiviteModal, montant toujours 0) — ne doit jamais apparaître
    // sur un document envoyé au client ("0 € payé (Annulation)" n'aurait
    // aucun sens côté client).
    .filter((e) => e.client_id === client.id && e.mode !== "Annulation")
    .sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const etapesSum = etapesClient.reduce((s, e) => s + (Number(e.montant) || 0), 0);
  // Un avoir (crédit d'un séjour précédent) dépensé sur une activité compte
  // comme un règlement au même titre qu'un acompte ou une étape — oublié
  // jusqu'ici, ce qui aurait affiché un "reste à payer" gonflé pour tout
  // client ayant utilisé un avoir. Même formule que ClientDetail (en-tête).
  const avoirUtilise = avoirUtiliseTotal(relevantResas);
  // Ligne "Acompte" affichée dans le récapitulatif — reflète le type de
  // paiement actuellement choisi (montre "à régler" tant qu'il ne l'est pas).
  const acompteMontant = client.paiement_type === "acompte" ? Number(client.acompte_montant) || 0 : 0;
  // Montant réellement encaissé, indépendant du type affiché aujourd'hui —
  // sert au total payé, pour que rebasculer "Type de paiement" sur
  // "intégral" après coup ne fasse jamais disparaître un acompte pourtant
  // bien reçu de la facture.
  const acompteReelPaye = client.acompte_paye ? Number(client.acompte_montant) || 0 : 0;
  const soldeMontant = Math.max(totalHT - acompteReelPaye, 0);
  const soldeApresEtapes = Math.max(soldeMontant - etapesSum - avoirUtilise, 0);
  // Même correctif que paiementProgress() dans resa.ts — si le montant
  // réellement encaissé (solde_montant_recu) diffère de ce qui était dû
  // (oubli "Entre proches"), c'est ce montant qui doit compter comme payé
  // sur la facture, jamais le solde théorique en entier.
  const soldeDuDocument =
    client.solde_montant_recu > 0
      ? Math.min(Number(client.solde_montant_recu) || 0, soldeApresEtapes)
      : soldeApresEtapes;
  // Sans ce garde-fou (même logique que paiementProgress() dans resa.ts,
  // jamais reprise ici jusqu'à maintenant), une activité ajoutée après que
  // le solde a déjà été marqué payé (reprise en cours, réglée ou pas)
  // faisait bêtement recalculer soldeApresEtapes sur le nouveau totalHT
  // grossi, et solde_paye=true suffisait à la compter payée en entier —
  // la facture affichait "Reste à payer : 0 €" alors qu'une reprise de
  // 50 € restait due. client.solde_montant fige le total au moment du
  // règlement du solde ; toute croissance au-delà n'est jamais couverte
  // par lui, seulement par un vrai règlement de reprise (étapesSum).
  // soldeDuDocument est déjà un fait figé (encaissé réel plafonné, ou
  // soldeApresEtapes calculé sur soldeMontant) : une croissance de totalHT
  // après coup (reprise en cours) se répercute déjà entièrement sur "reste"
  // via totalHT lui-même — la soustraire ici en plus comptait cette
  // croissance deux fois (même bug que resa.ts, vécu : Marion FERRANTE,
  // 2026-11-11). La ligne "Reprise en cours" ci-dessous reste le seul
  // endroit où cette croissance est expliquée au client.
  const soldeCouvertDocument = client.solde_paye ? soldeDuDocument : 0;
  const totalPaye = acompteReelPaye + etapesSum + avoirUtilise + soldeCouvertDocument;
  const reste = Math.max(totalHT - totalPaye, 0);

  const conditions: string[] = [];
  if (acompteMontant > 0) {
    conditions.push(
      `${euros(acompteMontant)} ${client.acompte_paye ? `payé (${client.acompte_mode}) le ${fmtDate(client.acompte_date_encaissement)}` : `à régler (${client.acompte_mode})`}`
    );
  }
  etapesClient.forEach((e) => {
    conditions.push(`${euros(Number(e.montant) || 0)} payé (${e.mode})${e.date ? ` le ${fmtDate(e.date)}` : ""}`);
  });
  if (avoirUtilise > 0) {
    conditions.push(`${euros(avoirUtilise)} réglé par avoir`);
  }
  // Le mode de règlement n'a de sens qu'une fois le solde effectivement
  // encaissé — tant qu'il est "à payer", solde_mode peut contenir une valeur
  // périmée (ex. un paiement marqué "modes différents" puis annulé sans que
  // ce champ soit remis à zéro), donc on ne l'affiche jamais dans ce cas.
  // Rien à ajouter si les étapes/avoir ont déjà tout couvert.
  if (soldeApresEtapes > 0 || (etapesClient.length === 0 && avoirUtilise === 0)) {
    // Un solde encaissé en mixte €+EGP (client.solde_mode = "Modes
    // différents") ne dit rien de la répartition réelle si on se contente
    // du libellé générique — la facture affichait alors juste "encaissé
    // (Modes différents)" sans jamais mentionner solde_mixte_eur/
    // solde_mixte_egp, alors que ces montants existent déjà sur le client.
    const detailMixte =
      client.solde_paye && client.solde_mode === "Modes différents" && client.solde_mixte_egp > 0
        ? ` (${euros(client.solde_mixte_eur)} € + ${client.solde_mixte_egp.toLocaleString("fr-FR")} EGP)`
        : "";
    conditions.push(
      client.solde_paye
        ? `${euros(soldeCouvertDocument)} encaissé${client.solde_mode ? ` (${client.solde_mode})` : ""}${detailMixte}${client.solde_date ? ` le ${fmtDate(client.solde_date)}` : ""}`
        : `${euros(soldeApresEtapes)} à payer`
    );
  }
  // Reprise en cours (nouvelle activité ajoutée après que le solde a déjà
  // été marqué payé) — jusqu'ici totalement absente des documents. Sans
  // cette ligne, le "reste à payer" ci-dessus apparaissait sans aucune
  // explication.
  if (Number(client.reprise_montant) > 0) {
    const detailMixteReprise =
      client.reprise_mode === "Modes différents" && client.reprise_mixte_egp > 0
        ? ` (${euros(client.reprise_mixte_eur)} € + ${client.reprise_mixte_egp.toLocaleString("fr-FR")} EGP)`
        : client.reprise_mode
          ? ` (${client.reprise_mode})`
          : "";
    conditions.push(`${euros(Number(client.reprise_montant) || 0)} à payer — activité ajoutée en cours de séjour${detailMixteReprise}`);
  }

  const footerText =
    docType === "devis"
      ? `Ce devis est indicatif et ne constitue pas une facture. Valable jusqu'au ${fmtDate(addDays(todayStr(), DEVIS_VALIDITE_JOURS))}.`
      : "MERCI DE VOTRE CONFIANCE";

  // -- Place disponible avant de dessiner quoi que ce soit -----------------
  // Tout ce bloc (total + conditions + payé/reste + pied de page) avançait
  // un simple compteur "y" sans jamais vérifier la hauteur de page — avec
  // plusieurs activités ou plusieurs étapes de paiement, le bas (Payé, Reste
  // à payer, pied de page) se retrouvait dessiné sous le bord de la page,
  // donc invisible dans n'importe quelle visionneuse PDF. On mesure la
  // hauteur réellement nécessaire et on saute de page si besoin, en un bloc.
  const hauteurNecessaire = 28 + 6 + conditions.length * 5 + 4 + 7 + 5.5 + 5.5 + 12 + 8;
  if (y + hauteurNecessaire > PAGE_HEIGHT - MARGIN) {
    doc.addPage();
    y = MARGIN;
  }

  // -- Total HT / TVA / TTC (0 % — activités touristiques hors TVA) --------
  // Largeur mesurée dynamiquement (label le plus large + montant le plus
  // large de chaque police utilisée) plutôt qu'une constante figée : un
  // total à beaucoup de chiffres (gros groupe, séjour long) débordait sinon
  // du cadre, aucune vérification ne l'empêchait.
  const totalTTCStr = euros(totalHT);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const boxWNormal =
    Math.max(doc.getTextWidth("Total HT"), doc.getTextWidth("TVA (0 %)")) +
    Math.max(doc.getTextWidth(totalTTCStr), doc.getTextWidth("0,00 €"));
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  const boxWBold = doc.getTextWidth("Total TTC") + doc.getTextWidth(totalTTCStr);
  const boxW = Math.max(72, boxWNormal + 10, boxWBold + 10);
  const boxX = rightColX - boxW;
  doc.setDrawColor(230, 220, 200);
  doc.setFillColor(250, 247, 240);
  doc.rect(boxX, y - 5, boxW, 22, "FD");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(60, 60, 60);
  doc.text("Total HT", boxX + 3.5, y);
  doc.text(totalTTCStr, rightColX - 3.5, y, { align: "right" });
  doc.text("TVA (0 %)", boxX + 3.5, y + 5.5);
  doc.text("0,00 €", rightColX - 3.5, y + 5.5, { align: "right" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(20, 20, 20);
  doc.text("Total TTC", boxX + 3.5, y + 13);
  doc.text(totalTTCStr, rightColX - 3.5, y + 13, { align: "right" });
  y += 28;

  // -- Paiements : dessin -----------------------------------------------
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(20, 20, 20);
  doc.text("Conditions de paiement", MARGIN, y);
  y += 6;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(60, 60, 60);
  conditions.forEach((c) => {
    doc.text(`•  ${c}`, MARGIN, y);
    y += 5;
  });
  y += 4;

  doc.setDrawColor(230, 220, 200);
  doc.line(MARGIN, y, rightColX, y);
  y += 7;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(20, 20, 20);
  doc.text("Payé", MARGIN, y);
  doc.text(euros(totalPaye), rightColX, y, { align: "right" });
  y += 5.5;
  doc.text("Reste à payer", MARGIN, y);
  doc.text(euros(reste), rightColX, y, { align: "right" });
  y += 12;

  // -- Pied de page -----------------------------------------------------
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(140, 140, 140);
  doc.text(footerText, MARGIN, y);

  // -- Numérotation des pages ---------------------------------------------
  // Un séjour avec plusieurs activités (ou un solde payé en plusieurs fois)
  // peut désormais s'étaler sur plusieurs pages depuis le correctif du bas
  // de page invisible — sans numéro, impossible de savoir si une page manque
  // à l'impression ou dans un e-mail.
  const nbPages = doc.internal.pages.length - 1;
  if (nbPages > 1) {
    for (let i = 1; i <= nbPages; i++) {
      doc.setPage(i);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(140, 140, 140);
      doc.text(`Page ${i} / ${nbPages}`, rightColX, PAGE_HEIGHT - 10, { align: "right" });
    }
  }

  const filename = `${docType}-${(client.nom || "client").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.pdf`;
  doc.save(filename);
}
