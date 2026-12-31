"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  ActivityLogEntry,
  AssouanVerification,
  Avoir,
  BusEscalation,
  CatalogueItem,
  CatalogueOption,
  CatalogueTarif,
  CatalogueTransfertTarif,
  Client,
  ClientHotel,
  HotelReference,
  Incident,
  PaiementEtape,
  PaiementPrevu,
  Pack,
  PaypalPaiement,
  Remboursement,
  Reservation,
  ReservationOption,
  ReservationTarif,
  TransfertTaxe,
  Verification,
} from "@/lib/types";
import {
  CANAUX,
  MODES_PAIEMENT,
  NOTES_ETAPE_PAIEMENT_PRESETS,
  RAISONS_REMBOURSEMENT,
  RELATIONS,
  STATUTS,
} from "@/lib/constants";
import {
  acompteMinimumCaireEnAvion,
  billetRequisEffectif,
  cleanActivityTitle,
  fmtEncaisseLe,
  hossamBilletMessage,
  isLeCaireEnAvion,
  MODE_TO_PAIEMENT_STATUT_KEY,
  paiementBadge,
  paiementProgress,
  participantsFor,
  paxSummary,
  reservationsActives,
  STATUT_PAIEMENT_OPTIONS,
} from "@/lib/resa";
import { clientEstAirbnb, infosManquantesAuto, INFO_MANQUANTE_AUTO_CHAMBRE } from "@/lib/infosManquantes";
import { matchHotel, hotelDisplayForEgypt, hotelsEgyptLines, hotelDuRdv } from "@/lib/hotelHelp";
import { estEtapeFraisOfferts, peutOffrirFrais, montantFrais } from "@/lib/fraisPaypal";
import {
  BADGE_TERMINAL_CB,
  estPaiementCb,
  libelleModeRdvCourt,
  montantAEncaisser,
} from "@/lib/paiementRdv";
import { nomClientPourEgypte } from "@/lib/egyptBlock";
import { getEurToEgpRate } from "@/lib/exchangeRate";
import { todayStr, localDateStr, anneeDatePlausible } from "@/lib/dates";
import MarquerRembourseModal from "@/components/MarquerRembourseModal";
import ItineraryView from "@/components/ItineraryView";
import AddPackModal from "@/components/AddPackModal";
import { Field, PropertyRow } from "@/components/Field";
import MontantEgpField from "@/components/MontantEgpField";
import AddActivityWizard from "@/components/AddActivityWizard";
import PassportPhotosUpload from "@/components/PassportPhotosUpload";
import RibScreenshotUpload from "@/components/RibScreenshotUpload";
import { useConfirm } from "@/components/ConfirmProvider";
import { useToast } from "@/components/ToastProvider";
import SoldePayeConfirmModal from "@/components/SoldePayeConfirmModal";
import RemboursementSummaryCard from "@/components/RemboursementSummaryCard";
import HebergementSection from "@/components/clientSteps/HebergementSection";
import { contactViaSummary, datesSummary, euros, fmtDateDMY, whatsappSummary } from "@/lib/contactStepFormat";
import { AgeChips, parseAges, PropIcon, SearchableSelect } from "@/components/clientSteps/ContactStepPrimitives";
import { EncaisseButton, INTEGRAL_MODES, PaiementResteFlow } from "@/components/clientSteps/PaiementResteFlow";
import { getCurrentUserNom } from "@/lib/currentUser";
import {
  ACTION_ICONS,
  ACTION_STYLES,
  actionLabel,
  ANNULATION_TYPE_PAR,
  fmtDate,
  fmtDateTime,
  tableLabel,
} from "@/lib/suiviStepFormat";

export function extractAges(text: string | null | undefined): string[] {
  return (text || "").match(/\d+/g) || [];
}
export function joinAnd(nums: string[]) {
  if (nums.length === 0) return "";
  if (nums.length === 1) return nums[0];
  return `${nums.slice(0, -1).join(", ")} and ${nums[nums.length - 1]}`;
}
export function buildPaxEnglish(client: Client) {
  const parts = [`${client.adultes || 0} adults`];
  if (client.enfants > 0) {
    const ages = extractAges(client.ages_enfants);
    const word = client.enfants > 1 ? "children" : "child";
    parts.push(`${client.enfants} ${word}${ages.length ? ` (${joinAnd(ages)} yo)` : ""}`);
  }
  if (client.bebes > 0) {
    const ages = extractAges(client.ages_bebes);
    const unit = client.ages_bebes_unite === "mois" ? "mo" : "yo";
    parts.push(`${client.bebes} baby${ages.length ? ` (${joinAnd(ages)} ${unit})` : ""}`);
  }
  return parts.join(" + ");
}

// Même chose que buildPaxEnglish, mais pour UNE activité précise plutôt que
// le séjour entier — respecte pax_override et le sous-groupe de
// participants (participants_mode "personnalisé", ex. pack, retrait de
// participants) comme paxLine() le fait déjà côté français (resa.ts). Sans
// ça, le bloc équipe Égypte affichait toujours le total du séjour, même
// pour une activité dont seule une partie des voyageurs participe.
export function buildPaxEnglishForReservation(r: Reservation, client: Client) {
  if (r.pax_override) return r.pax_override;
  const { nbAd, nbEnf, nbBebe } = participantsFor(r, client);
  const showAges = r.participants_mode === "tous";
  const parts = [`${nbAd} adult${nbAd > 1 ? "s" : ""}`];
  if (nbEnf > 0) {
    const ages = showAges ? extractAges(client.ages_enfants) : [];
    const word = nbEnf > 1 ? "children" : "child";
    parts.push(`${nbEnf} ${word}${ages.length ? ` (${joinAnd(ages)} yo)` : ""}`);
  }
  if (nbBebe > 0) {
    const ages = showAges ? extractAges(client.ages_bebes) : [];
    const unit = client.ages_bebes_unite === "mois" ? "mo" : "yo";
    parts.push(`${nbBebe} baby${ages.length ? ` (${joinAnd(ages)} ${unit})` : ""}`);
  }
  return parts.join(" + ");
}

export { Field };

type StepProps = {
  client: Client;
  onChange: (patch: Partial<Client>) => void;
};

export function ContactStep({
  client,
  onChange,
  onNeedsField,
  reservations,
  totalSejour,
  dataLoaded = true,
  hotelsRef,
  taxesRef,
  onOpenHelp,
  onAddHotelRef,
  onJumpToPaiements,
  onClientHotelsChange,
  soldeRestant = 0,
}: StepProps & {
  onNeedsField: (message: string, focusId: string) => void;
  reservations: Reservation[];
  // ClientDetail garde sa propre copie de client_hotels (pour le badge
  // "Hôtel" tout en haut de la fiche, hors de ce step) — sans ce callback,
  // ajouter/modifier/retirer un hôtel du circuit ici ne se reflétait pas
  // là-haut avant un rechargement complet de la page.
  onClientHotelsChange?: (hotels: ClientHotel[]) => void;
  totalSejour?: number;
  // Reste à régler du séjour — sert à afficher, sur la ligne « RDV
  // paiement » de la fiche, le montant réellement attendu le jour du
  // rendez-vous (frais carte compris quand c'est une carte).
  soldeRestant?: number;
  // false pendant que ClientDetail charge encore reservations/hotelsRef —
  // le total et le statut hôtel affichent alors un squelette plutôt que
  // "0 €"/"non répertorié" (montants réels pas encore arrivés, pas
  // vraiment nuls). Par défaut true : QuickAddClient (création d'un
  // nouveau client, où 0 €/aucun hôtel est la vraie valeur de départ) ne
  // passe pas cette prop.
  dataLoaded?: boolean;
  hotelsRef: HotelReference[];
  taxesRef: TransfertTaxe[];
  onOpenHelp: () => void;
  onAddHotelRef: (nom: string, ville: string) => Promise<void>;
  onJumpToPaiements: () => void;
}) {
  const supabase = createClient();
  const toast = useToast();
  const [infoOptions, setInfoOptions] = useState<string[]>([]);
  const [newInfoLabel, setNewInfoLabel] = useState("");
  const [infoManquanteOpen, setInfoManquanteOpen] = useState(false);
  // Câblé à HebergementSection via onClientHotelsChange ci-dessous —
  // gardé ici aussi pour infosManquantesAuto et le bloc équipe Égypte
  // (hotelLines), qui en ont besoin en dehors de ce composant.
  const [clientHotels, setClientHotels] = useState<ClientHotel[]>([]);
  const [paxModalOpen, setPaxModalOpen] = useState(false);
  const [datesModalOpen, setDatesModalOpen] = useState(false);
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [whatsappModalOpen, setWhatsappModalOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [egypteOpen, setEgypteOpen] = useState(false);

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from("client_hotels")
        .select("*")
        .eq("client_id", client.id)
        .order("ordre", { ascending: true });
      setClientHotels((data as ClientHotel[]) || []);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client.id]);

  // Répercute toute mutation locale du circuit vers la copie que garde
  // ClientDetail (badge "Hôtel" en haut de la fiche) — voir onClientHotelsChange.
  useEffect(() => {
    onClientHotelsChange?.(clientHotels);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientHotels]);

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase
        .from("infos_manquantes_options")
        .select("label")
        .order("created_at", { ascending: true });
      if (error) {
        console.error("infos_manquantes_options", error);
        toast("Impossible de charger la liste — vérifie que la migration 0011 est bien passée.");
      }
      const fetched = ((data as { label: string }[]) || []).map((d) => d.label);
      setInfoOptions(
        fetched.length
          ? fetched
          : ["Complet", "Room number", "Date de RDV", "Numéro WhatsApp", "Billets d'avion", "Passeport", "Acompte PayPal", "Localisation", "Ticket de train"]
      );
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Déduites des vraies données (hôtel/chambre/téléphone/acompte/billet/
  // passeport) plutôt que cochées à la main — toujours à jour, jamais
  // oubliées ni laissées cochées une fois l'info complétée.
  const autoTags = infosManquantesAuto(client, reservations, hotelsRef, clientHotels);
  const manualTagsAffichees = client.infos_manquantes.filter(
    (s) =>
      !autoTags.includes(s) &&
      // Même correctif que ClientDetail.tsx : un "Room number" coché à la
      // main (ou auto-ajouté avant ce correctif) ne doit plus s'afficher
      // une fois l'hébergement reconnu comme Airbnb (Mélanie, 2026-12-31).
      !(s === INFO_MANQUANTE_AUTO_CHAMBRE && clientEstAirbnb(client))
  );

  const toggleInfoManquante = (opt: string) => {
    const has = client.infos_manquantes.includes(opt);
    onChange({
      infos_manquantes: has
        ? client.infos_manquantes.filter((o) => o !== opt)
        : [...client.infos_manquantes, opt],
    });
  };

  const addCustomInfo = async () => {
    const clean = newInfoLabel.trim();
    if (!clean) return;
    if (!infoOptions.includes(clean)) {
      const { error } = await supabase.from("infos_manquantes_options").insert({ label: clean });
      if (error) {
        toast("Impossible d'ajouter cette option.");
        return;
      }
      setInfoOptions((prev) => [...prev, clean]);
    }
    if (!client.infos_manquantes.includes(clean)) {
      onChange({ infos_manquantes: [...client.infos_manquantes, clean] });
    }
    setNewInfoLabel("");
  };

  // Utilisé uniquement pour le bloc équipe Égypte ci-dessous (hotelLines) —
  // le reste de l'affichage/validation de l'hôtel vit dans HebergementSection.
  const hotelMatch = matchHotel(client.hotel, hotelsRef);

  const nbAutresInfos = 4;

  // Séjour multi-hôtels (circuit) : une ligne par étape plutôt qu'un
  // "Hotel : —" qui resterait vide (le champ hotel du client n'est jamais
  // rempli quand le circuit passe par plusieurs hôtels).
  const hotelLines =
    clientHotels.length > 0
      ? hotelsEgyptLines(clientHotels)
      : [`Hotel : ${hotelDisplayForEgypt(client.hotel, hotelMatch?.ville)}`];

  const egyptCopyBlock = `Name : ${nomClientPourEgypte(client)}\n${buildPaxEnglish(client)}\n${hotelLines.join(
    "\n"
  )}\nRoom Number : ${client.chambre || "—"}\nWhat's app : ${client.telephone || "—"}`;
  const doCopyEgypt = async () => {
    try {
      await navigator.clipboard.writeText(egyptCopyBlock);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable, ignore
    }
  };

  return (
    <div className="space-y-1.5">
      <HebergementSection
        client={client}
        onChange={onChange}
        hotelsRef={hotelsRef}
        hotelsRefLoaded={dataLoaded}
        taxesRef={taxesRef}
        onOpenHelp={onOpenHelp}
        onAddHotelRef={onAddHotelRef}
        onClientHotelsChange={setClientHotels}
        reservations={reservations}
      />

      <PropertyRow label="Voyageurs" icon={<PropIcon name="person" />}>
        <button
          type="button"
          onClick={() => setPaxModalOpen(true)}
          className="text-left text-sm text-[#171717] hover:underline"
        >
          {paxSummary(client)}
        </button>
      </PropertyRow>

      {paxModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-md rounded-[6px] border border-[#eaeaea] bg-white p-6">
            <h2 className="font-heading mb-4 text-lg font-semibold text-[#171717]">Voyageurs</h2>
            <div className="space-y-1.5">
              <PropertyRow label="Adultes" icon={<PropIcon name="person" />}>
                <input
                  type="number"
                  min={0}
                  value={client.adultes}
                  onChange={(e) => onChange({ adultes: Number(e.target.value) })}
                  className="input-flat max-w-[140px]"
                />
              </PropertyRow>
              {client.enfants > 0 && (
                <PropertyRow label="Enfants (3-10 ans)" icon={<PropIcon name="person" />}>
                  <AgeChips
                    ages={parseAges(client.ages_enfants)}
                    min={3}
                    max={10}
                    onChange={(ages) => onChange({ enfants: ages.length, ages_enfants: ages.join(", ") })}
                  />
                </PropertyRow>
              )}
              {client.bebes > 0 && (
                <PropertyRow label="Bébés" icon={<PropIcon name="person" />}>
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-1 text-xs">
                      {(["ans", "mois"] as const).map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() =>
                            u !== client.ages_bebes_unite &&
                            onChange({ ages_bebes_unite: u, ages_bebes: "" })
                          }
                          className={`rounded-full px-2 py-0.5 ${
                            (client.ages_bebes_unite || "ans") === u
                              ? "bg-[#171717] text-white"
                              : "border border-neutral-200 text-neutral-500 hover:border-neutral-400"
                          }`}
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                    <AgeChips
                      ages={parseAges(client.ages_bebes)}
                      min={0}
                      max={client.ages_bebes_unite === "mois" ? 35 : 3}
                      unit={client.ages_bebes_unite || "ans"}
                      onChange={(ages) => onChange({ bebes: ages.length, ages_bebes: ages.join(", ") })}
                    />
                  </div>
                </PropertyRow>
              )}
              {client.ados_presents && (
                <PropertyRow label="Ados (11-17 ans)" icon={<PropIcon name="person" />}>
                  <AgeChips
                    ages={parseAges(client.ages_ados)}
                    min={11}
                    max={17}
                    onChange={(ages) =>
                      onChange({ ados_presents: ages.length > 0, ages_ados: ages.join(", ") })
                    }
                  />
                </PropertyRow>
              )}
              <div className="flex gap-3 pl-[26px] pt-0.5 text-xs text-neutral-400">
                {client.enfants === 0 && (
                  <button
                    type="button"
                    onClick={() => onChange({ enfants: 1, ages_enfants: "3" })}
                    className="hover:text-neutral-600"
                  >
                    + Enfant
                  </button>
                )}
                {client.bebes === 0 && (
                  <button
                    type="button"
                    onClick={() => onChange({ bebes: 1, ages_bebes: "0" })}
                    className="hover:text-neutral-600"
                  >
                    + Bébé
                  </button>
                )}
                {!client.ados_presents && (
                  <button
                    type="button"
                    onClick={() => onChange({ ados_presents: true, ages_ados: "11" })}
                    className="hover:text-neutral-600"
                  >
                    + Ado
                  </button>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPaxModalOpen(false)}
              className="mt-5 w-full rounded-md bg-[#171717] py-2 text-sm font-medium text-white hover:opacity-90"
            >
              Valider
            </button>
          </div>
        </div>
      )}

      <PropertyRow label="Dates du séjour" icon={<PropIcon name="calendar" />} shaded>
        <button
          type="button"
          onClick={() => setDatesModalOpen(true)}
          className="text-left text-sm text-[#171717] hover:underline"
        >
          {datesSummary(client)}
        </button>
      </PropertyRow>

      {datesModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-sm rounded-[6px] border border-[#eaeaea] bg-white p-6">
            <h2 className="font-heading mb-4 text-lg font-semibold text-[#171717]">Dates du séjour</h2>
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={client.date_debut ?? ""}
                onChange={(e) => {
                  const v = e.target.value || null;
                  if (anneeDatePlausible(v)) onChange({ date_debut: v });
                }}
                className="input w-full"
              />
              <span className="text-neutral-400">→</span>
              <input
                type="date"
                value={client.date_fin ?? ""}
                onChange={(e) => {
                  const v = e.target.value || null;
                  if (anneeDatePlausible(v)) onChange({ date_fin: v });
                }}
                className="input w-full"
              />
            </div>
            <button
              type="button"
              onClick={() => setDatesModalOpen(false)}
              className="mt-5 w-full rounded-md bg-[#171717] py-2 text-sm font-medium text-white hover:opacity-90"
            >
              Valider
            </button>
          </div>
        </div>
      )}

      {typeof totalSejour === "number" && (
        <PropertyRow label="Total du séjour" icon={<PropIcon name="wallet" />}>
          {dataLoaded ? (
            <span className="font-heading text-sm font-semibold text-[#171717]">
              {totalSejour.toLocaleString("fr-FR")} €
            </span>
          ) : (
            <span className="inline-block h-4 w-14 animate-pulse rounded bg-neutral-200" />
          )}
        </PropertyRow>
      )}

      <PropertyRow label="What's app" icon={<PropIcon name="phone" />} shaded>
        <button
          type="button"
          onClick={() => setWhatsappModalOpen(true)}
          className="flex w-full items-center justify-between gap-2 text-left text-sm text-[#171717] hover:underline"
        >
          <span>{whatsappSummary(client)}</span>
          {client.email &&
            client.canal !== "Email" &&
            client.canal_secondaire !== "Email" &&
            client.canal_tertiaire !== "Email" && (
            <span className="text-[#666666]">Email : {client.email}</span>
          )}
        </button>
      </PropertyRow>

      {whatsappModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-sm rounded-[6px] border border-[#eaeaea] bg-white p-6">
            <h2 className="font-heading mb-4 text-lg font-semibold text-[#171717]">
              What&apos;s app / Email
            </h2>
            <div className="space-y-1.5">
              <PropertyRow label="What's app" icon={<PropIcon name="phone" />}>
                <input
                  value={client.telephone}
                  onChange={(e) => onChange({ telephone: e.target.value })}
                  className="input-flat w-full"
                />
              </PropertyRow>
              <PropertyRow label="What's app 2" icon={<PropIcon name="phone" />}>
                <input
                  value={client.telephone_2}
                  onChange={(e) => onChange({ telephone_2: e.target.value })}
                  placeholder="Deuxième numéro (optionnel)"
                  className="input-flat w-full"
                />
              </PropertyRow>
              <PropertyRow label="Email" icon={<PropIcon name="mail" />}>
                <input
                  type="email"
                  value={client.email}
                  onChange={(e) => onChange({ email: e.target.value })}
                  placeholder="Email"
                  className="input-flat w-full"
                />
              </PropertyRow>
              <PropertyRow label="Email 2" icon={<PropIcon name="mail" />}>
                <input
                  type="email"
                  value={client.email_2}
                  onChange={(e) => onChange({ email_2: e.target.value })}
                  placeholder="Deuxième email (optionnel)"
                  className="input-flat w-full"
                />
              </PropertyRow>
            </div>
            <button
              type="button"
              onClick={() => setWhatsappModalOpen(false)}
              className="mt-5 w-full rounded-md bg-[#171717] py-2 text-sm font-medium text-white hover:opacity-90"
            >
              Valider
            </button>
          </div>
        </div>
      )}

      <PropertyRow label="Contact via" icon={<PropIcon name="megaphone" />}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <button
            type="button"
            onClick={() => setContactModalOpen(true)}
            className="text-left text-sm text-[#171717] hover:underline"
          >
            {contactViaSummary(client)}
          </button>
          {client.kommo_lead_id && (
            <a
              href={`https://autourdesdunes.kommo.com/leads/detail/${client.kommo_lead_id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm font-medium text-[#0F5C56] hover:underline"
            >
              Kommo →
            </a>
          )}
        </div>
      </PropertyRow>

      {contactModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-sm rounded-[6px] border border-[#eaeaea] bg-white p-6">
            <h2 className="font-heading mb-4 text-lg font-semibold text-[#171717]">Contact via</h2>
            <div className="space-y-1.5">
              <PropertyRow label="Canal">
                <select
                  value={client.canal}
                  onChange={(e) => {
                    const canal = e.target.value;
                    // Si le canal principal devient identique au second
                    // canal déjà choisi, ce dernier n'a plus de sens (et
                    // disparaîtrait du menu déroulant du second canal sans
                    // que sa valeur ne soit effacée) — on le retire.
                    if (canal === client.canal_secondaire) {
                      onChange({ canal, canal_secondaire: "", canal_secondaire_autre: "", pseudo_contact_secondaire: "" });
                    } else {
                      onChange({ canal });
                    }
                  }}
                  className="input-flat w-full"
                >
                  {CANAUX.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </PropertyRow>
              {(client.canal === "Instagram" || client.canal === "TikTok") && (
                <>
                  <PropertyRow label="Pseudo">
                    <input
                      value={client.pseudo_contact}
                      onChange={(e) => onChange({ pseudo_contact: e.target.value })}
                      placeholder="pseudo"
                      className="input-flat w-full"
                    />
                  </PropertyRow>
                  <PropertyRow label="Pseudo 2">
                    <input
                      value={client.pseudo_contact_2}
                      onChange={(e) => onChange({ pseudo_contact_2: e.target.value })}
                      placeholder="deuxième pseudo (optionnel)"
                      className="input-flat w-full"
                    />
                  </PropertyRow>
                </>
              )}
              {client.canal === "Email" && (
                <>
                  <PropertyRow label="Email">
                    <input
                      type="email"
                      value={client.email}
                      onChange={(e) => onChange({ email: e.target.value })}
                      placeholder="email"
                      className="input-flat w-full"
                    />
                  </PropertyRow>
                  <PropertyRow label="Email 2">
                    <input
                      type="email"
                      value={client.email_2}
                      onChange={(e) => onChange({ email_2: e.target.value })}
                      placeholder="deuxième email (optionnel)"
                      className="input-flat w-full"
                    />
                  </PropertyRow>
                </>
              )}
              {client.canal === "Autre" && (
                <PropertyRow label="Préciser">
                  <input
                    value={client.canal_autre}
                    onChange={(e) => onChange({ canal_autre: e.target.value })}
                    className="input-flat w-full"
                  />
                </PropertyRow>
              )}

              {/* Certains clients arrivent par deux canaux à la fois (ex.
                  WhatsApp + Email, WhatsApp + Instagram) — un second canal
                  optionnel plutôt qu'un vrai multi-choix, pour rester simple
                  et ne rien casser dans le reste de la fiche. */}
              {client.canal_secondaire ? (
                <>
                  <PropertyRow label="+ Canal">
                    <div className="flex items-center gap-2">
                      <select
                        value={client.canal_secondaire}
                        onChange={(e) => onChange({ canal_secondaire: e.target.value })}
                        className="input-flat flex-1"
                      >
                        {CANAUX.filter((c) => c !== client.canal).map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          onChange({ canal_secondaire: "", canal_secondaire_autre: "", pseudo_contact_secondaire: "" })
                        }
                        className="text-xs text-red-600 hover:underline"
                      >
                        Retirer
                      </button>
                    </div>
                  </PropertyRow>
                  {client.canal_secondaire === "Autre" && (
                    <PropertyRow label="Préciser (2e canal)">
                      <input
                        value={client.canal_secondaire_autre}
                        onChange={(e) => onChange({ canal_secondaire_autre: e.target.value })}
                        className="input-flat w-full"
                      />
                    </PropertyRow>
                  )}
                  {(client.canal_secondaire === "Instagram" || client.canal_secondaire === "TikTok") && (
                    <PropertyRow label={`Pseudo ${client.canal_secondaire}`}>
                      <input
                        value={client.pseudo_contact_secondaire}
                        onChange={(e) => onChange({ pseudo_contact_secondaire: e.target.value })}
                        placeholder="pseudo"
                        className="input-flat w-full"
                      />
                    </PropertyRow>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    onChange({ canal_secondaire: CANAUX.find((c) => c !== client.canal) || CANAUX[0] })
                  }
                  className="text-xs text-[#171717] hover:underline"
                >
                  + Ajouter un second canal
                </button>
              )}

              {/* Troisième canal optionnel — plus rare, mais un client peut
                  arriver par trois canaux à la fois (ex. WhatsApp + Email +
                  Instagram). Proposé seulement une fois le second canal déjà
                  renseigné, jamais avant. */}
              {client.canal_secondaire &&
                (client.canal_tertiaire ? (
                  <>
                    <PropertyRow label="+ Canal">
                      <div className="flex items-center gap-2">
                        <select
                          value={client.canal_tertiaire}
                          onChange={(e) => onChange({ canal_tertiaire: e.target.value })}
                          className="input-flat flex-1"
                        >
                          {CANAUX.filter((c) => c !== client.canal && c !== client.canal_secondaire).map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            onChange({ canal_tertiaire: "", canal_tertiaire_autre: "", pseudo_contact_tertiaire: "" })
                          }
                          className="text-xs text-red-600 hover:underline"
                        >
                          Retirer
                        </button>
                      </div>
                    </PropertyRow>
                    {client.canal_tertiaire === "Autre" && (
                      <PropertyRow label="Préciser (3e canal)">
                        <input
                          value={client.canal_tertiaire_autre}
                          onChange={(e) => onChange({ canal_tertiaire_autre: e.target.value })}
                          className="input-flat w-full"
                        />
                      </PropertyRow>
                    )}
                    {(client.canal_tertiaire === "Instagram" || client.canal_tertiaire === "TikTok") && (
                      <PropertyRow label={`Pseudo ${client.canal_tertiaire}`}>
                        <input
                          value={client.pseudo_contact_tertiaire}
                          onChange={(e) => onChange({ pseudo_contact_tertiaire: e.target.value })}
                          placeholder="pseudo"
                          className="input-flat w-full"
                        />
                      </PropertyRow>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        canal_tertiaire:
                          CANAUX.find((c) => c !== client.canal && c !== client.canal_secondaire) || CANAUX[0],
                      })
                    }
                    className="text-xs text-[#171717] hover:underline"
                  >
                    + Ajouter un troisième canal
                  </button>
                ))}
            </div>
            <button
              type="button"
              onClick={() => setContactModalOpen(false)}
              className="mt-5 w-full rounded-md bg-[#171717] py-2 text-sm font-medium text-white hover:opacity-90"
            >
              Valider
            </button>
          </div>
        </div>
      )}

      {!client.solde_activite_id && (client.solde_rdv_heure || client.solde_rdv_lieu) && (
        <PropertyRow label="RDV paiement" icon={<PropIcon name="wallet" />} shaded>
          <button
            type="button"
            onClick={onJumpToPaiements}
            className="text-left text-sm text-[#171717] hover:underline"
          >
            {[
              client.solde_date ? fmtDateDMY(client.solde_date) : null,
              client.solde_rdv_heure,
              // L'hôtel du jour du RDV, pas un client.hotel vide quand le
              // séjour passe par plusieurs hôtels.
              hotelDuRdv(clientHotels, client) || null,
              client.solde_rdv_lieu,
              libelleModeRdvCourt(client.solde_mode) || null,
              soldeRestant > 0
                ? `${euros(montantAEncaisser(soldeRestant, client.solde_mode))} €`
                : null,
            ]
              .filter(Boolean)
              .join(" — ")}
            {estPaiementCb(client.solde_mode) && soldeRestant > 0 && (
              <span className="ml-1.5 rounded-full bg-amber-400 px-1.5 py-0.5 text-[11px] font-bold text-[#171717]">
                {BADGE_TERMINAL_CB}
              </span>
            )}
          </button>
        </PropertyRow>
      )}

      <button
        type="button"
        onClick={() => setMoreOpen((o) => !o)}
        className="flex items-center gap-1.5 pt-1 text-xs text-neutral-400 hover:text-neutral-600"
      >
        <span className={`transition-transform ${moreOpen ? "rotate-90" : ""}`}>›</span>
        {nbAutresInfos} autres informations
      </button>

      {moreOpen && (
        <div className="space-y-1.5 border-t border-[#666666]/10 pt-1.5">
          <PropertyRow label="Passeports" icon={<PropIcon name="idcard" />}>
            <PassportPhotosUpload
              paths={client.passeport_photos || []}
              onChange={(passeport_photos) => onChange({ passeport_photos })}
            />
          </PropertyRow>

          <PropertyRow label="Relation grâce à" icon={<PropIcon name="megaphone" />}>
            <SearchableSelect
              value={client.relation_grace_a}
              options={RELATIONS}
              onChange={(v) => onChange({ relation_grace_a: v })}
            />
          </PropertyRow>
          {client.relation_grace_a === "Autre" && (
            <PropertyRow label="Préciser la relation">
              <input
                value={client.relation_autre}
                onChange={(e) => onChange({ relation_autre: e.target.value })}
                className="input-flat"
              />
            </PropertyRow>
          )}

          <PropertyRow label="Infos manquantes" icon={<PropIcon name="alert" />}>
            <div className="flex flex-1 flex-wrap items-center gap-1.5">
              {autoTags.map((s) => (
                <span
                  key={`auto-${s}`}
                  title="Détecté automatiquement depuis la fiche — se retire tout seul une fois complété"
                  className="flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700"
                >
                  🔒 {s}
                </span>
              ))}
              {manualTagsAffichees.map((s) => (
                <span
                  key={s}
                  className="flex items-center gap-1 rounded-full bg-[#C9973E]/15 px-2 py-0.5 text-xs text-[#666666]"
                >
                  {s}
                  <button
                    type="button"
                    onClick={() => toggleInfoManquante(s)}
                    className="text-[#666666]/60 hover:text-[#666666]"
                  >
                    ✕
                  </button>
                </span>
              ))}
              {autoTags.length === 0 && manualTagsAffichees.length === 0 && !infoManquanteOpen && (
                <span className="text-sm text-neutral-400">Aucune info manquante</span>
              )}
              <button
                type="button"
                onClick={() => setInfoManquanteOpen((o) => !o)}
                className="rounded-full border border-neutral-300 px-2 py-0.5 text-xs text-neutral-600 hover:bg-[#fafafa]"
              >
                {infoManquanteOpen ? "Fermer" : "+ Modifier"}
              </button>
            </div>
          </PropertyRow>
          {infoManquanteOpen && (
            <div className="w-full rounded-md border border-neutral-300 bg-white p-2">
              <div className="max-h-48 space-y-0.5 overflow-y-auto">
                {infoOptions.map((opt) => (
                  <label
                    key={opt}
                    className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-[#fafafa]"
                  >
                    <input
                      type="checkbox"
                      checked={client.infos_manquantes.includes(opt)}
                      onChange={() => toggleInfoManquante(opt)}
                    />
                    {opt}
                  </label>
                ))}
              </div>
              <div className="mt-2 flex gap-1 border-t border-neutral-100 pt-2">
                <input
                  value={newInfoLabel}
                  onChange={(e) => setNewInfoLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCustomInfo();
                    }
                  }}
                  placeholder="+ Nouvelle option"
                  className="input flex-1 text-sm"
                />
                <button
                  type="button"
                  onClick={addCustomInfo}
                  className="rounded-md bg-[#C9973E] px-2 text-sm text-white"
                >
                  +
                </button>
              </div>
              <button
                type="button"
                onClick={() => setInfoManquanteOpen(false)}
                className="mt-2 w-full rounded-md bg-[#171717] py-1.5 text-xs font-medium text-white hover:opacity-90"
              >
                Fermer
              </button>
            </div>
          )}

          <div className="overflow-hidden rounded-md border border-[#666666]/20 bg-white">
            <button
              type="button"
              onClick={() => setEgypteOpen((o) => !o)}
              className="flex w-full items-center justify-between px-4 py-3 text-left"
            >
              <span className="font-heading text-sm font-semibold text-[#171717]">
                Bloc pour l&apos;équipe Égypte
              </span>
              <span className={`text-neutral-400 transition-transform ${egypteOpen ? "rotate-180" : ""}`}>
                ⌄
              </span>
            </button>
            {egypteOpen && (
              <div className="border-t border-[#666666]/10 p-4 pt-3">
                <p dir="rtl" className="text-xs text-neutral-500">
                  يرجى التحقق من صحة جميع الحقول قبل الإرسال
                </p>
                <pre className="font-amounts mt-2 whitespace-pre-wrap rounded-md bg-[#fafafa] p-3 text-xs">
                  {egyptCopyBlock}
                </pre>
                <button
                  onClick={doCopyEgypt}
                  className="mt-2 rounded-md bg-[#C9973E] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
                >
                  {copied ? "Copié ✓" : "Copier"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function ActivitesStep({
  client,
  onChange,
  reservations,
  resaOptions,
  resaTarifs,
  onAddReservation,
  onUpdateReservation,
  onDeleteReservation,
  onAddOption,
  onUpdateOption,
  onDeleteOption,
  onAddTarif,
  onUpdateTarif,
  onDeleteTarif,
  catalogue,
  catalogueTarifs,
  transfertTarifs,
  catalogueOptions,
  packs,
  canSeeMargins,
  hotelHorsHurghada,
  hotelVille,
  clientHotels = [],
  hotelsRef = [],
  taxesRef = [],
  coutsMap,
  onUpdateCoutReel,
  onRequestAdd,
  onAddingNewChange,
  onActivityFinished,
  onBusEscalation,
  busEscalations,
  onJourEscalation,
  onAssouanVerification,
  assouanVerifications,
  paiementsEtapes = [],
  paiementsPrevus = [],
  avoirs = [],
  onAddPaiementEtape,
  autoExpandReservationId,
  onAutoExpandHandled,
  onSuggestAcompte,
}: StepProps & {
  reservations: Reservation[];
  avoirs?: Avoir[];
  onAddPaiementEtape?: (
    montant: number,
    mode: string,
    date: string,
    note: string,
    activiteNom: string
  ) => void | Promise<void>;
  resaOptions: Record<string, ReservationOption[]>;
  resaTarifs: Record<string, ReservationTarif[]>;
  onAddReservation: (opts?: { skipAvoirPrompt?: boolean }) => Promise<string | null>;
  onUpdateReservation: (id: string, patch: Partial<Reservation>) => void;
  onDeleteReservation: (id: string) => void;
  onAddOption: (resaId: string, seed?: { nom: string; prix: number; quantite?: number; prix_compte_ailleurs?: boolean; verrouille?: boolean }) => void;
  onUpdateOption: (resaId: string, optId: string, patch: Partial<ReservationOption>) => void;
  onDeleteOption: (resaId: string, optId: string) => void;
  onAddTarif: (resaId: string, seed?: { label: string; pu: number; quantite?: number }) => void;
  onUpdateTarif: (resaId: string, tarifId: string, patch: Partial<ReservationTarif>) => void;
  onDeleteTarif: (resaId: string, tarifId: string) => void;
  catalogue: CatalogueItem[];
  catalogueTarifs: Record<string, CatalogueTarif[]>;
  transfertTarifs: Record<string, CatalogueTransfertTarif[]>;
  catalogueOptions: Record<string, CatalogueOption[]>;
  packs: Pack[];
  canSeeMargins: boolean;
  hotelHorsHurghada?: boolean;
  hotelVille?: string;
  clientHotels?: ClientHotel[];
  hotelsRef?: HotelReference[];
  taxesRef?: TransfertTaxe[];
  coutsMap: Record<string, { value: number; source: "manuel" | "estime" }>;
  onUpdateCoutReel: (id: string, value: number, source?: "manuel" | "estime") => void;
  // Dans le dossier normal, ce bouton doit rouvrir la petite fenêtre
  // guidée plutôt que dérouler l'éditeur inline — mais le pas-à-pas de
  // création et la fenêtre guidée elle-même veulent garder le comportement
  // inline d'origine, d'où ce prop optionnel plutôt qu'un changement de
  // comportement global.
  onRequestAdd?: () => void;
  // Signale au parent (ex. GuidedActivityModal) qu'un pas-à-pas de création
  // est en cours, pour qu'il masque son propre bouton de fermeture pendant
  // ce temps — le fermer par-dessus laisserait une réservation "Brouillon"
  // vide en base (déjà créée dès le choix de l'activité dans le catalogue,
  // avant même que l'employée ait rempli quoi que ce soit), au lieu de
  // passer par "Annuler" du pas-à-pas qui la supprime proprement.
  onAddingNewChange?: (adding: boolean) => void;
  // Appelé uniquement quand l'activité est effectivement ajoutée (bouton
  // "Ajouter cette activité" au bout du wizard) — jamais sur "Annuler", ni
  // en direct pendant qu'on la configure (voir checkRepriseApresAjout).
  // L'id transmis (nouvelle activité seulement, pas une édition) sert côté
  // ClientDetail à proposer l'avoir dispo une fois le prix final connu.
  onActivityFinished?: (reservationId?: string) => void;
  onBusEscalation: (nomActivite: string, reservationId: string | null) => Promise<void>;
  busEscalations: BusEscalation[];
  onJourEscalation: (
    nomActivite: string,
    reservationId: string,
    dateChoisie: string,
    jourChoisi: string,
    joursDisponibles: string[]
  ) => Promise<void>;
  onAssouanVerification: (nomActivite: string, reservationId: string) => Promise<void>;
  assouanVerifications: AssouanVerification[];
  paiementsEtapes?: PaiementEtape[];
  paiementsPrevus?: PaiementPrevu[];
  // Ouvre directement une activité précise (depuis "Historique des
  // modifications" dans Suivi) au lieu de laisser l'employée la rechercher
  // à la main dans la liste.
  autoExpandReservationId?: string | null;
  onAutoExpandHandled?: () => void;
  // Pré-remplit l'acompte avec le minimum requis quand "Le Caire en avion"
  // vient d'être ajouté (voir AddActivityWizard) — undefined si l'acompte
  // est déjà validé (jamais réécrire un montant sur lequel l'employée s'est
  // déjà engagée).
  onSuggestAcompte?: (montant: number) => void;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  // Lecture seule ici, dupliquée volontairement de l'état géré par
  // SuiviStep (qui garde la main sur le CRUD complet) — juste pour que le
  // badge d'une activité annulée (badgeAnnulation, resa.ts) sache si le
  // remboursement associé est réellement "Effectué" ou seulement planifié,
  // au lieu d'afficher "Payée — remboursée" dès le choix fait à
  // l'annulation, avant même que l'argent ne soit parti. Même compromis
  // "fetch dupliqué, pas cher, sans risque" que client_hotels dans
  // HebergementSection.
  const [remboursementsPourBadge, setRemboursementsPourBadge] = useState<Remboursement[]>([]);
  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const { data } = await supabase.from("remboursements").select("*").eq("client_id", client.id);
      setRemboursementsPourBadge((data as Remboursement[]) || []);
    })();
  }, [client.id]);
  // Comparaison en render (pas de useEffect) pour éviter
  // react-hooks/set-state-in-effect — même pattern que lastSub dans
  // PlanningView.tsx.
  const [lastAutoExpandId, setLastAutoExpandId] = useState<string | null | undefined>(undefined);
  if (autoExpandReservationId && autoExpandReservationId !== lastAutoExpandId) {
    setLastAutoExpandId(autoExpandReservationId);
    setExpandedId(autoExpandReservationId);
  }
  useEffect(() => {
    if (autoExpandReservationId) onAutoExpandHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoExpandReservationId]);
  const [addingNew, setAddingNewState] = useState(false);
  const [addingPack, setAddingPack] = useState(false);
  const setAddingNew = (v: boolean) => {
    setAddingNewState(v);
    onAddingNewChange?.(v);
  };

  if (addingNew) {
    return (
      <AddActivityWizard
        client={client}
        catalogue={catalogue}
        catalogueTarifs={catalogueTarifs}
        transfertTarifs={transfertTarifs}
        catalogueOptions={catalogueOptions}
        hotelHorsHurghada={hotelHorsHurghada}
        hotelVille={hotelVille}
        clientHotels={clientHotels}
        hotelsRef={hotelsRef}
        taxesRef={taxesRef}
        onAddReservation={onAddReservation}
        onUpdateReservation={onUpdateReservation}
        onDeleteReservation={onDeleteReservation}
        onAddOption={onAddOption}
        onUpdateOption={onUpdateOption}
        onDeleteOption={onDeleteOption}
        onAddTarif={onAddTarif}
        onUpdateTarif={onUpdateTarif}
        onDeleteTarif={onDeleteTarif}
        reservations={reservations}
        resaOptions={resaOptions}
        resaTarifs={resaTarifs}
        onFinish={(reservationId) => {
          setAddingNew(false);
          onActivityFinished?.(reservationId);
        }}
        onCancel={() => setAddingNew(false)}
        onBusEscalation={onBusEscalation}
        onJourEscalation={onJourEscalation}
        onAssouanVerification={onAssouanVerification}
        onSuggestAcompte={onSuggestAcompte}
      />
    );
  }

  const clientAnnule = client.statut === "Client annulé";

  return (
    <div className="space-y-3">
      {!onRequestAdd && (
        <div className="flex justify-end gap-2">
          {clientAnnule ? (
            <p className="text-xs text-neutral-400">Client annulé — impossible d&apos;ajouter une activité.</p>
          ) : (
            <>
              {packs.some((p) => p.valide) && (
                <button
                  onClick={() => setAddingPack(true)}
                  className="rounded-md border border-[#C9973E] px-3 py-1.5 text-sm font-medium text-[#C9973E] hover:bg-[#C9973E]/10"
                >
                  + Ajouter un pack
                </button>
              )}
              <button
                onClick={() => setAddingNew(true)}
                className="rounded-md bg-[#C9973E] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
              >
                + Ajouter une activité
              </button>
            </>
          )}
        </div>
      )}

      {addingPack && (
        <AddPackModal
          client={client}
          catalogue={catalogue}
          packs={packs}
          hotelHorsHurghada={hotelHorsHurghada}
          hotelVille={hotelVille}
          taxesRef={taxesRef}
          onAddReservation={onAddReservation}
          onUpdateReservation={onUpdateReservation}
          onClose={() => setAddingPack(false)}
          onAdded={onActivityFinished}
        />
      )}

      <ItineraryView
        client={client}
        reservations={reservations}
        resaOptions={resaOptions}
        resaTarifs={resaTarifs}
        paiementsEtapes={paiementsEtapes}
        paiementsPrevus={paiementsPrevus}
        remboursements={remboursementsPourBadge}
        avoirs={avoirs}
        expandedId={expandedId}
        onToggleExpand={setExpandedId}
        onSetPickup={(id, pickup_reel) => onUpdateReservation(id, { pickup_reel })}
        onUpdateReservation={onUpdateReservation}
        coutsMap={coutsMap}
        onUpdateCoutReel={onUpdateCoutReel}
        onDeleteReservation={(id) => {
          onDeleteReservation(id);
          setExpandedId((cur) => (cur === id ? null : cur));
        }}
        onAddOption={onAddOption}
        onUpdateOption={onUpdateOption}
        onDeleteOption={onDeleteOption}
        onAddTarif={onAddTarif}
        onUpdateTarif={onUpdateTarif}
        onDeleteTarif={onDeleteTarif}
        onUpdateClient={onChange}
        onAddPaiementEtape={onAddPaiementEtape}
        catalogue={catalogue}
        catalogueTarifs={catalogueTarifs}
        transfertTarifs={transfertTarifs}
        catalogueOptions={catalogueOptions}
        canSeeMargins={canSeeMargins}
        hotelHorsHurghada={hotelHorsHurghada}
        hotelVille={hotelVille}
        busEscalations={busEscalations}
        onBusEscalation={onBusEscalation}
        onJourEscalation={onJourEscalation}
        onAssouanVerification={onAssouanVerification}
        assouanVerifications={assouanVerifications}
      />
    </div>
  );
}


// Champ montant qui accepte la virgule française (200,93) en plus du
// point — un <input type="number"> contrôlé directement par un nombre
// perdait la virgule tapée (re-rendu à chaque frappe avec la valeur déjà
// arrondie), empêchant de taper des centimes (Mélanie, 2026-09-20). Le
// texte tapé est gardé tel quel localement ; seule la valeur numérique
// remontée au parent est convertie.
function MontantDecimalInput({
  value,
  onChange,
  className = "input w-32",
}: {
  value: number;
  onChange: (montant: number) => void;
  className?: string;
}) {
  const [texte, setTexte] = useState(String(value).replace(".", ","));
  return (
    <input
      type="text"
      inputMode="decimal"
      value={texte}
      onChange={(e) => {
        const brut = e.target.value.replace(/[^0-9,.]/g, "");
        setTexte(brut);
        const num = Number(brut.replace(",", "."));
        if (!Number.isNaN(num)) onChange(num);
      }}
      className={className}
    />
  );
}

export function PaiementsStep({
  client,
  onChange,
  reservations,
  clientHotels = [],
  resaOptions,
  resaTarifs,
  onUpdateReservation,
  paiementsEtapes = [],
  onAddPaiementEtape = () => {},
  onDeletePaiementEtape = () => {},
  isDirection = false,
  onAcompteAlerte,
  onAdjustAvoir,
  paypalPaiements = [],
  paiementsPrevus = [],
  onAddPaiementPrevu = async () => {},
  onMarquerPaiementPrevuRegle = async () => {},
  onSupprimerPaiementPrevu = () => {},
  onOffrirFraisPaypal,
  onAnnulerFraisPaypal,
}: StepProps & {
  reservations: Reservation[];
  // Étapes du circuit multi-hôtels, pour afficher sur le RDV paiement
  // l'hôtel du jour plutôt qu'un client.hotel vide.
  clientHotels?: ClientHotel[];
  // Frais PayPal pris en charge par l'agence sur un paiement déjà
  // rattaché, et le retour en arrière (voir lib/fraisPaypal.ts).
  onOffrirFraisPaypal?: (paiement: PaypalPaiement) => void | Promise<void>;
  onAnnulerFraisPaypal?: (paiement: PaypalPaiement) => void | Promise<void>;
  resaOptions: Record<string, ReservationOption[]>;
  resaTarifs: Record<string, ReservationTarif[]>;
  onUpdateReservation: (id: string, patch: Partial<Reservation>) => void;
  // Réduit ou retire (montant 0) l'avoir auto-appliqué sur une activité — la
  // part libérée revient sous forme d'un nouvel avoir utilisable ailleurs.
  onAdjustAvoir?: (reservationId: string, nouveauMontant: number) => void;
  paiementsEtapes?: PaiementEtape[];
  onAddPaiementEtape?: (
    montant: number,
    mode: string,
    date: string,
    note: string,
    activiteNom: string,
    montantEgp?: number
  ) => void;
  onDeletePaiementEtape?: (id: string) => void;
  isDirection?: boolean;
  // Prévient Sylvie/Direction quand l'acompte validé reste sous le minimum
  // requis pour "Le Caire en avion" — voir validerAcompte plus bas.
  onAcompteAlerte?: (
    montantMinimum: number,
    montantSaisi: number,
    nomActivite: string,
    reservationId: string | null
  ) => Promise<void>;
  // Paiements PayPal rattachés à ce client — sert à retrouver, pour une
  // ligne du "Résumé des paiements" réglée en PayPal, l'heure exacte de
  // réception et l'identité du payeur (voir matchPaypalPaiement plus bas).
  paypalPaiements?: PaypalPaiement[];
  // Paiements à venir, en nombre libre (voir migration 0155 et
  // ClientDetail.tsx) — plusieurs tranches futures distinctes peuvent
  // coexister (ex. 825€ le 17/10, 1355€ le 20/10), contrairement à l'ancien
  // bouton "+ Ajouter un paiement à effectuer" qui ne gardait qu'une seule
  // case (demande de Mélanie, 2026-10-16).
  paiementsPrevus?: PaiementPrevu[];
  onAddPaiementPrevu?: (patch: {
    montant: number;
    mode: string;
    datePrevue: string;
    activiteId: string;
    activiteNom: string;
    note?: string;
  }) => Promise<void>;
  onMarquerPaiementPrevuRegle?: (p: PaiementPrevu, montantReel?: number, modeReel?: string) => Promise<void>;
  onSupprimerPaiementPrevu?: (id: string) => void;
}) {
  const confirm = useConfirm();
  const toast = useToast();
  const [acompteDateModal, setAcompteDateModal] = useState<{
    step: "choix" | "date";
    date: string;
    time: string;
    montant: string;
    montantDifferent: boolean;
    entreProchesOublie: boolean;
  } | null>(null);
  // Frais standards PayPal (paiement "biens et services", pas "Entre
  // proches") : 2,9 % + 0,35 € — vérifié sur un cas réel (135€ envoyés,
  // 130,73€ reçus).
  const calculerMontantSansEntreProches = (montant: number) =>
    Math.round((montant - (montant * 0.029 + 0.35)) * 100) / 100;
  const [billetHossamReminder, setBilletHossamReminder] = useState<Reservation | null>(null);
  const [copiedHossamReminder, setCopiedHossamReminder] = useState(false);
  const [addingEtape, setAddingEtape] = useState(false);
  const [addingPrevu, setAddingPrevu] = useState(false);
  const [prevuMontant, setPrevuMontant] = useState("");
  const [prevuMode, setPrevuMode] = useState<string>(MODES_PAIEMENT[0] || "");
  const [prevuDate, setPrevuDate] = useState("");
  const [prevuActiviteId, setPrevuActiviteId] = useState("");
  // Ligne du "Résumé des paiements" dont on affiche le détail du payeur
  // PayPal (voir matchPaypalPaiement plus bas) — un seul dépliage à la
  // fois, refermé en recliquant la même ligne.
  const [paypalDetailOuvert, setPaypalDetailOuvert] = useState<string | null>(null);
  // Repliable pour désencombrer une fois le type de paiement réglé — le
  // Résumé des paiements, lui, reste toujours visible (voir plus bas).
  const [repriseDateModal, setRepriseDateModal] = useState<string | null>(null);
  // Corrige le montant/mode d'une reprise déjà en attente — sans repasser
  // par "Annuler" (efface tout, y compris le lien à l'activité) ni
  // "Marquer réglé" (clôture comme payé) : juste réviser la prévision, ex.
  // le client dit finalement PayPal au lieu d'espèces (demande de Mélanie,
  // 14/09).
  const [repriseEditModal, setRepriseEditModal] = useState<{ montant: string; mode: string } | null>(null);
  const [typeDePaiementOpen, setTypeDePaiementOpen] = useState(true);
  const typeDePaiementAutoReplieRef = useRef(false);
  const [etapeMontant, setEtapeMontant] = useState("");
  const [etapeMode, setEtapeMode] = useState<string>(MODES_PAIEMENT[0] || "");
  const [etapeDate, setEtapeDate] = useState(todayStr());
  const [etapeNotePreset, setEtapeNotePreset] = useState("");
  const [etapeNoteLibre, setEtapeNoteLibre] = useState("");
  // Taux EGP pour le formulaire "+ Ajouter une étape" — permet de saisir le
  // montant réellement remis en livres égyptiennes plutôt que de forcer à
  // convertir de tête avant de taper dans un champ resté étiqueté "(€)".
  const [etapeEgpRate, setEtapeEgpRate] = useState(client.egp_taux || 0);
  useEffect(() => {
    if (etapeMode !== "Espèces EGP" || etapeEgpRate > 0) return;
    let cancelled = false;
    getEurToEgpRate().then((rate) => {
      if (!cancelled && rate) setEtapeEgpRate(rate);
    });
    return () => {
      cancelled = true;
    };
  }, [etapeMode, etapeEgpRate]);
  // Même principe pour l'acompte réglé en espèces EGP.
  const [acompteEgpRate, setAcompteEgpRate] = useState(client.egp_taux || 0);
  useEffect(() => {
    if (client.acompte_mode !== "Espèces EGP" || acompteEgpRate > 0) return;
    let cancelled = false;
    getEurToEgpRate().then((rate) => {
      if (!cancelled && rate) setAcompteEgpRate(rate);
    });
    return () => {
      cancelled = true;
    };
  }, [client.acompte_mode, acompteEgpRate]);
  // Remis en main propre (espèces/CB) : on demande toujours où, jamais pour
  // PayPal/virement qui ne passent par aucune activité précise.
  const [etapeActiviteConfirm, setEtapeActiviteConfirm] = useState<{
    montant: number;
    mode: string;
    date: string;
    note: string;
    candidats: Reservation[];
    choix: string;
    libre: string;
    // Espèces EGP : le montant de référence (montant) reste toujours en €
    // (comme partout ailleurs dans le CRM), mais on permet de saisir
    // directement la somme en livres égyptiennes réellement remise —
    // rate sert à convertir entre les deux (voir egpModal, même principe).
    rate: number;
  } | null>(null);
  // Si le taux n'était pas déjà connu (client.egp_taux vide) à l'ouverture
  // de la modale, on va chercher le taux du jour plutôt que de laisser 0 —
  // sinon la conversion €/EGP serait impossible (division par zéro).
  useEffect(() => {
    if (!etapeActiviteConfirm || etapeActiviteConfirm.mode !== "Espèces EGP" || etapeActiviteConfirm.rate > 0) {
      return;
    }
    let cancelled = false;
    getEurToEgpRate().then((rate) => {
      if (!cancelled && rate) {
        setEtapeActiviteConfirm((prev) => (prev ? { ...prev, rate } : prev));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [etapeActiviteConfirm]);
  // Marque qu'une étape en cours d'ajout vient du bouton "Réglé
  // différemment" — sert uniquement à savoir si, une fois cette étape
  // ajoutée, il faut proposer la suite (préparer le prochain paiement /
  // enregistrer un autre paiement déjà effectué).
  const encaissementDifferentEnCours = useRef(false);
  const [apresEtapeChoix, setApresEtapeChoix] = useState(false);
  // Petit résiduel (≤1€, souvent des frais/arrondis) : propose de le laisser
  // à la charge de l'agence plutôt que de relancer le client pour si peu —
  // une seule fois par montant vu, pour ne pas re-proposer en boucle si
  // l'employée ferme le pop-up sans répondre.
  const [residuelAgencePropose, setResiduelAgencePropose] = useState<number | null>(null);
  const residuelAgenceVuRef = useRef<number | null>(null);
  // Même garde-fou que partout ailleurs (voir SoldePayeConfirmModal) : ce
  // "Oui" marque aussi tout le séjour payé, donc on montre ce qui va
  // changer avant d'appliquer, au lieu de l'appliquer dès le premier clic.
  const [residuelAgenceConfirm, setResiduelAgenceConfirm] = useState<number | null>(null);

  // Le texte inclut le montant réel — recalculé au moment d'enregistrer
  // (voir ajouterEtape/confirmerEtapeActivite) pour rester juste même si le
  // montant est ajusté après ouverture de ce flux.
  const noteEncaissementDifferent = (montant: number) =>
    `Règlement du solde ajusté à ${euros(montant)} € par rapport à ce qui était prévu initialement`;

  const ouvrirEncaissementDifferent = (prefill: {
    montant: number;
    mode: string;
    date?: string;
    activiteId?: string | null;
  }) => {
    encaissementDifferentEnCours.current = true;
    if (prefill.activiteId) {
      const resa = reservations.find((r) => r.id === prefill.activiteId);
      // Ce règlement rattrape presque toujours un écart déjà survenu (ex.
      // l'écart "170,78 € prévu le 29-08-2026" affiché juste au-dessus) —
      // par défaut la date de l'activité elle-même, pas le jour où
      // l'employée pense enfin à l'enregistrer dans le CRM. Reste modifiable.
      const date = prefill.date || resa?.date_debut || todayStr();
      setEtapeActiviteConfirm({
        montant: prefill.montant,
        mode: prefill.mode,
        date,
        note: noteEncaissementDifferent(prefill.montant),
        candidats: resa ? [resa] : [],
        choix: resa?.id || "autre",
        libre: "",
        rate: client.egp_taux || 0,
      });
      return;
    }
    const date = prefill.date || todayStr();
    setEtapeMontant(String(prefill.montant));
    setEtapeMode(prefill.mode);
    setEtapeDate(date);
    setEtapeNotePreset("Autre");
    setEtapeNoteLibre(noteEncaissementDifferent(prefill.montant));
    setAddingEtape(true);
  };

  // Après avoir enregistré l'étape "réglé différemment", propose la suite
  // s'il reste encore un montant dû — jamais pour un ajout d'étape normal.
  const apresAjoutEncaissementDifferent = (montantAjoute: number, soldeAvant: number) => {
    if (!encaissementDifferentEnCours.current) return;
    encaissementDifferentEnCours.current = false;
    const restant = Math.max(soldeAvant - montantAjoute, 0);
    // Un résiduel ≤1€ propose déjà sa propre popup (voir useEffect
    // résiduelAgencePropose) — inutile de demander "prépare le prochain
    // paiement" pour quelques centimes.
    if (restant > 1) setApresEtapeChoix(true);
  };

  // Après avoir marqué l'acompte encaissé, si un billet d'avion attend
  // encore d'être signalé à Hossam, on le rappelle tout de suite — c'est
  // exactement le moment où l'équipe doit relancer Hossam pour qu'il
  // réserve, et l'endroit le plus fréquent où cet oubli se produit.
  const checkBilletHossamReminder = () => {
    const pending = reservations.find(
      (r) =>
        billetRequisEffectif(r) &&
        (r.billet_etape === "attente_acompte" || r.billet_etape === "a_envoyer_hossam")
    );
    if (pending) setBilletHossamReminder(pending);
  };

  // Même calcul que paiementBadge/Dashboard/Suivis (paiementProgress dans
  // resa.ts) — une version locale recalculée à part avait dérivé : elle ne
  // clampait pas "reste" à 0 (pouvait passer négatif), comptait l'acompte
  // seulement une fois réellement encaissé au lieu de dès qu'il est validé
  // (contradiction visible avec resteApresAcompte ci-dessous, qui lui utilise
  // déjà acompte_valide), et sommait avoir_utilise sur des réservations
  // annulées.
  const { totalSejour, totalPaye, reste, soldeRestant, soldeMontantRegle } = paiementProgress(
    client,
    reservations,
    resaOptions,
    resaTarifs,
    paiementsEtapes
  );
  const avoirsUtilises = reservationsActives(reservations).filter((r) => Number(r.avoir_utilise) > 0);
  const avoirUtilise = avoirsUtilises.reduce((s, r) => s + (Number(r.avoir_utilise) || 0), 0);
  // Étapes de paiement libres entre l'acompte et le solde (ex. plusieurs
  // PayPal, puis espèces, puis CB) — voir migration 0094.
  const etapesTriees = [...paiementsEtapes].sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const etapesSum = etapesTriees.reduce((s, e) => s + (Number(e.montant) || 0), 0);

  // Le pop-up qui propose le règlement (montant/mode/activité) est déclenché
  // plus haut, dans ClientDetail — cette étape "Paiements" n'est pas
  // forcément montée au moment où l'activité est ajoutée depuis "Activités",
  // le déclencheur doit donc vivre au niveau du composant toujours monté.
  // Ici on ne gère que la résolution, une fois le règlement choisi.
  const marquerRepriseReglee = (date: string) => {
    const activiteLiee = reservations.find((r) => r.id === client.reprise_activite_id);
    // Mixte €+EGP : paiements_etapes porte déjà les deux montants sur une
    // seule ligne (montant en €, montant_egp à part — voir addPaiementEtape
    // dans ClientDetail.tsx) ; sans ce cas, la part EGP de la reprise
    // n'était jamais tracée nulle part une fois "marquée réglée".
    const estMixte = client.reprise_mode === "Modes différents";
    onAddPaiementEtape(
      estMixte ? client.reprise_mixte_eur : client.reprise_montant,
      client.reprise_mode,
      date,
      "Activité réservée ultérieurement — nouveau règlement du solde",
      activiteLiee?.nom_activite || "",
      estMixte ? client.reprise_mixte_egp : 0
    );
    onChange({
      reprise_montant: 0,
      reprise_mode: "",
      reprise_activite_id: null,
      reprise_activite_ids: [],
      reprise_mixte_eur: 0,
      reprise_mixte_egp: 0,
      // Reclôture le séjour au total actuel — sert de nouvelle base pour
      // détecter une prochaine activité ajoutée après coup.
      solde_montant: totalSejour,
    });
    // Sans ça, l'argent était bien encaissé et tracé (étape de paiement
    // ci-dessus) mais le badge de CETTE activité restait "à régler" pour
    // toujours — rien dans ce flux (contrairement au solde classique, voir
    // SoldePayeConfirmModal) ne mettait à jour paiement_statut (vécu sur
    // Camille MANCHERON / Balade à cheval, demande de Mélanie, 2026-10-12).
    if (activiteLiee) {
      const key = MODE_TO_PAIEMENT_STATUT_KEY[client.reprise_mode] || "paye_eur";
      onUpdateReservation(activiteLiee.id, { paiement_statut: key });
    }
  };

  // Contrepartie de marquerRepriseReglee pour le cas où ce reste n'a en
  // réalité jamais été dû (erreur de saisie, activité retirée par erreur
  // puis abandonnée) — jusqu'ici la seule action possible depuis ce
  // bandeau était "Marquer réglé", qui enregistre à tort un paiement
  // réellement encaissé. Trace quand même l'annulation dans l'historique
  // des paiements (montant 0) pour qu'on retrouve pourquoi ce reste a
  // disparu.
  const annulerRepriseNonPercue = async () => {
    const ok = await confirm({
      title: "Annuler ce règlement en attente ?",
      message: `${euros(client.reprise_montant)} € ne seront plus comptés comme dus — à utiliser seulement si cet argent n'a jamais été payé et ne le sera pas.`,
      confirmLabel: "Annuler ce règlement",
      danger: true,
    });
    if (!ok) return;
    const activiteLiee = reservations.find((r) => r.id === client.reprise_activite_id);
    onAddPaiementEtape(
      0,
      "Annulation",
      todayStr(),
      `Règlement annulé — ${euros(client.reprise_montant)} € jamais perçus`,
      activiteLiee?.nom_activite || ""
    );
    onChange({
      reprise_montant: 0,
      reprise_mode: "",
      reprise_activite_id: null,
      reprise_activite_ids: [],
      reprise_mixte_eur: 0,
      reprise_mixte_egp: 0,
    });
  };

  // Dès que l'acompte + les étapes libres couvrent tout le séjour (avant
  // même que le solde ne soit explicitement marqué "payé"), on propose de
  // passer toutes les activités en payé d'un coup — y compris à l'ouverture
  // de la fiche si c'était déjà le cas avant (ex. Romuald : plusieurs étapes
  // ajoutées au fil du temps ont couvert le séjour sans jamais passer par ce
  // popup) et pas seulement sur une transition vue en direct. On ne repropose
  // pas dans la foulée si l'employée clique "Plus tard" (soldeCompletVuRef),
  // jusqu'à ce que le solde repasse au-dessus de 0€ ou que la fiche soit
  // rouverte (nouveau montage du composant).
  const [showSoldeCompletPopup, setShowSoldeCompletPopup] = useState(false);
  const soldeCompletVuRef = useRef(false);
  useEffect(() => {
    const estComplet = totalSejour > 0 && reste <= 0;
    if (estComplet && !client.solde_paye && !soldeCompletVuRef.current) {
      setShowSoldeCompletPopup(true);
      soldeCompletVuRef.current = true;
    }
    if (!estComplet) {
      soldeCompletVuRef.current = false;
    }
  }, [reste, totalSejour, client.solde_paye]);

  // Suggère le mode unique quand tous les paiements encaissés (acompte +
  // étapes) ont utilisé le même mode — sinon (cas Romuald : acompte PayPal +
  // étape espèces...) aucune suggestion, l'employée choisit "modes différents".
  const modesUtilises = new Set<string>();
  if (client.acompte_paye && client.acompte_mode) modesUtilises.add(client.acompte_mode);
  etapesTriees.forEach((e) => e.mode && modesUtilises.add(e.mode));
  const modeSuggere = modesUtilises.size === 1 ? [...modesUtilises][0] : null;
  const MODE_TO_STATUT_KEY: Record<string, string> = {
    "Espèces EUR": "paye_eur",
    "Espèces EGP": "paye_egp",
    "Carte bleue": "paye_cb",
    "Virement bancaire": "paye_virement",
    PayPal: "paye_paypal",
  };
  const soldeCompletOptions = STATUT_PAIEMENT_OPTIONS.filter((o) =>
    ["paye_eur", "paye_egp", "paye_cb", "paye_virement", "paye_paypal", "paye_mixte"].includes(o.key)
  );
  // Étape de confirmation avant d'appliquer un mode "Payé - ..." — sans ça,
  // un seul clic changeait le badge de TOUTES les activités d'un coup, sans
  // jamais montrer lesquelles, et pouvait effacer une reprise encore due sur
  // l'une d'elles sans prévenir (vécu sur Carine LELOIR, demande de Mélanie
  // le 14/09 : "le crm ne doit jamais changer un badge de paiement sans
  // demander l'accord via un pop up").
  const [soldeCompletConfirm, setSoldeCompletConfirm] = useState<(typeof soldeCompletOptions)[number] | null>(null);

  // Résumé chronologique de tout ce qui a été effectivement encaissé
  // (acompte, étapes libres, solde) — mélange trois sources différentes
  // dans une seule liste triée par date, plutôt que de laisser l'équipe
  // recomposer l'historique à la main entre plusieurs blocs.
  type PaiementLigne = {
    id: string;
    label: string;
    montant: number;
    montantEgp?: number;
    when: string;
    sortKey: string;
    etapeId?: string;
    note?: string;
    activite?: string;
    mode?: string;
    // Qui a effectué le règlement (RDV paiement uniquement pour l'instant —
    // solde_assigne_a) — affiché dans le résumé pour tracer qui a encaissé.
    assigneA?: string;
    // Ligne qui n'est pas un règlement d'activité (frais bancaires
    // refacturés) : jamais comptée dans le total payé ni dans le CA, et
    // pas supprimable séparément — elle suit le solde auquel elle est
    // attachée.
    horsCa?: boolean;
    // Frais PayPal pris en charge par l'agence : de l'argent que la
    // cliente ne doit plus, mais que l'agence n'a jamais reçu.
    offertParAgence?: boolean;
  };
  const paiementsChronologiques: PaiementLigne[] = [];
  if (client.acompte_paye) {
    paiementsChronologiques.push({
      id: "acompte",
      label: `Acompte — ${client.acompte_mode}`,
      montant: Number(client.acompte_montant) || 0,
      montantEgp: client.acompte_mode === "Espèces EGP" ? Number(client.acompte_egp_montant) || 0 : 0,
      when: fmtEncaisseLe(client.acompte_date_encaissement, client.acompte_encaisse_ts) || "—",
      sortKey: client.acompte_date_encaissement || "",
      note: "Acompte prévu pour valider la réservation",
      mode: client.acompte_mode,
    });
  }
  etapesTriees.forEach((e) => {
    // Un règlement (solde/reprise) annulé avant d'avoir été encaissé — voir
    // AnnulerActiviteModal — est tracé ici avec un montant à 0 (rien n'a
    // réellement été reçu, ne doit pas fausser etapesSum/soldeRestant
    // ci-dessus) ; le montant réel concerné reste lisible dans la note.
    const estAnnulation = e.mode === "Annulation";
    // Les frais pris en charge par l'agence ne sont pas un règlement reçu
    // de la cliente : ils ont leur propre libellé et leur propre encadré,
    // pour qu'on voie d'un coup d'œil ce que le geste a coûté.
    const estFraisOfferts = estEtapeFraisOfferts(e);
    paiementsChronologiques.push({
      id: `etape-${e.id}`,
      label: estFraisOfferts
        ? "Frais PayPal offerts"
        : estAnnulation
          ? "Annulation de règlement"
          : `Étape — ${e.mode || "—"}`,
      montant: Number(e.montant) || 0,
      // Pas seulement "Espèces EGP" : une étape mixte €+EGP (reprise ou
      // solde réglés en "Modes différents") porte elle aussi un montant_egp
      // sur la même ligne — sans ce cas, sa part EGP disparaissait
      // silencieusement du résumé chronologique des paiements.
      montantEgp: e.mode === "Espèces EGP" || e.mode === "Modes différents" ? Number(e.montant_egp) || 0 : 0,
      when: e.date ? fmtDateDMY(e.date) : "—",
      sortKey: e.date || "",
      etapeId: e.id,
      note: e.note,
      activite: e.activite_nom,
      mode: e.mode,
      offertParAgence: estFraisOfferts,
    });
  });
  // Si l'acompte + les étapes couvraient déjà tout le séjour au moment où le
  // solde a été marqué "payé" (ex. via le popup "solde réglé"), il n'y a
  // aucun règlement réel à ajouter à la liste — une ligne "Solde — 0 €" ne
  // ferait que semer la confusion sur ce qui s'est vraiment passé.
  if (client.solde_paye && soldeRestant > 0) {
    const soldeActivite = client.solde_activite_id
      ? reservations.find((r) => r.id === client.solde_activite_id)
      : null;
    // Le RDV paiement finalisé (PaiementResteFlow.tsx > finaliserRdv) pose
    // solde_paye/solde_rdv_finalise mais ne crée aucune ligne dans
    // paiements_etapes — sans ce cas, il ne ressortait ici que sous le
    // libellé générique "Solde — {mode}", sans dire que c'était un RDV ni
    // qui l'a effectué (Mélanie, 2026-09-19).
    const estRdvFinalise = client.solde_rdv_finalise;
    paiementsChronologiques.push({
      id: "solde",
      label: estRdvFinalise
        ? "RDV paiement"
        : client.solde_mode === "Modes différents"
          ? `Solde — ${euros(client.solde_mixte_eur)} € + ${client.solde_mixte_egp.toLocaleString("fr-FR")} EGP`
          : `Solde — ${client.solde_mode}`,
      // Fait historique : une fois le solde marqué payé, le montant
      // réellement encaissé (solde_montant_recu) ne doit jamais être
      // remplacé par soldeRestant, qui lui bouge dès qu'une activité est
      // supprimée/ajoutée après coup (vécu : Ethan Hayoz, Camille
      // Mancheron — un montant déjà payé ne doit jamais s'ajuster tout
      // seul, demande de Mélanie, 2026-10-15).
      montant: soldeMontantRegle,
      montantEgp:
        client.solde_mode === "Espèces EGP"
          ? Number(client.egp_montant) || 0
          : client.solde_mode === "Modes différents"
            ? Number(client.solde_mixte_egp) || 0
            : 0,
      when: client.solde_date ? fmtDateDMY(client.solde_date) : "—",
      sortKey: client.solde_date || "",
      activite: soldeActivite?.nom_activite,
      note:
        (estRdvFinalise
          ? `Rendez-vous paiement — réglé en ${(client.solde_mode || "").toLowerCase() || "—"}`
          : soldeActivite
            ? `Solde récolté à l'activité "${soldeActivite.nom_activite}"`
            : "Solde du séjour") +
        (client.solde_entre_proches_oublie ? " — oubli « Entre proches »" : ""),
      mode: client.solde_mode,
      assigneA: estRdvFinalise ? client.solde_assigne_a : undefined,
    });
  }
  // Frais de carte bancaire refacturés au client : leur propre ligne, pour
  // qu'on voie ce qui a été encaissé en plus sans jamais le mélanger au
  // prix des activités (sinon le CA et la marge seraient faux — demande
  // de Mélanie, 2026-12-16).
  if (Number(client.solde_frais_cb) > 0) {
    paiementsChronologiques.push({
      id: "frais-cb",
      label: "Frais carte bancaire (3 %)",
      montant: Number(client.solde_frais_cb) || 0,
      when: client.solde_date ? fmtDateDMY(client.solde_date) : "—",
      // Même date que le solde : le tri garde les deux lignes côte à côte.
      sortKey: client.solde_date || "",
      note: "Encaissés en plus du solde, au terminal — hors chiffre d'affaires des activités",
      horsCa: true,
    });
  }
  paiementsChronologiques.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  // Retrouve, pour une ligne réglée en PayPal, le paiement PayPal rattaché
  // correspondant (payeur_nom/payeur_email/heure exacte de réception,
  // déjà connus dans paypal_paiements depuis le rattachement mais jamais
  // affichés une fois absorbés dans acompte_*/solde_*/paiements_etapes —
  // demandé par Mélanie le 2026-09-14). Apparié par montant net (fiable :
  // les frais PayPal rendent ce montant quasi unique) puis, s'il y a
  // ambiguïté, par la date la plus proche de celle affichée sur la ligne.
  const matchPaypalPaiement = (ligne: PaiementLigne) => {
    if (ligne.mode !== "PayPal") return null;
    const candidats = paypalPaiements.filter((p) => Math.abs((p.montant_net || 0) - ligne.montant) < 0.01);
    if (candidats.length === 0) return null;
    if (candidats.length === 1) return candidats[0];
    const ancre = ligne.sortKey ? Date.parse(`${ligne.sortKey}T12:00:00`) : Date.now();
    return [...candidats].sort(
      (a, b) => Math.abs(Date.parse(a.paypal_recu_le) - ancre) - Math.abs(Date.parse(b.paypal_recu_le) - ancre)
    )[0];
  };
  const formatHeurePaypal = (ts: string) => {
    const dt = new Date(ts);
    return `${String(dt.getHours()).padStart(2, "0")}h${String(dt.getMinutes()).padStart(2, "0")}`;
  };
  // Replie automatiquement "Type de paiement" dès que le résumé compte 2
  // lignes ou plus, pour désencombrer — une seule fois (si l'employée le
  // rouvre ensuite, on ne le referme plus tout seul dans son dos).
  useEffect(() => {
    if (paiementsChronologiques.length >= 2 && !typeDePaiementAutoReplieRef.current) {
      typeDePaiementAutoReplieRef.current = true;
      setTypeDePaiementOpen(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paiementsChronologiques.length]);

  // Espèces/CB : l'argent est remis en main propre sur une activité — on
  // demande toujours laquelle (PayPal/virement ne passent par aucune
  // activité, inutile de demander).
  const MODES_AVEC_ACTIVITE = ["Espèces EUR", "Espèces EGP", "Carte bleue"];

  const resetPrevuForm = () => {
    setPrevuMontant("");
    setPrevuMode(MODES_PAIEMENT[0] || "");
    setPrevuDate("");
    setPrevuActiviteId("");
    setAddingPrevu(false);
  };

  const ajouterPrevu = async () => {
    const montant = Number(prevuMontant);
    if (!montant || montant <= 0) {
      toast("Indique un montant valide pour cette tranche.");
      return;
    }
    const activite = prevuActiviteId ? reservations.find((r) => r.id === prevuActiviteId) : undefined;
    await onAddPaiementPrevu({
      montant,
      mode: prevuMode,
      datePrevue: prevuDate,
      activiteId: prevuActiviteId,
      activiteNom: activite ? cleanActivityTitle(activite.nom_activite) || "" : "",
    });
    resetPrevuForm();
  };

  const resetEtapeForm = () => {
    setEtapeMontant("");
    setEtapeMode(MODES_PAIEMENT[0] || "");
    setEtapeDate(todayStr());
    setEtapeNotePreset("");
    setEtapeNoteLibre("");
    setEtapeEgpRate(client.egp_taux || 0);
    setAddingEtape(false);
  };

  const ajouterEtape = () => {
    const montant = Number(etapeMontant);
    if (!montant || montant <= 0) {
      toast("Indique un montant valide pour cette étape.");
      return;
    }
    const note = encaissementDifferentEnCours.current
      ? noteEncaissementDifferent(montant)
      : etapeNotePreset === "Autre"
        ? etapeNoteLibre.trim()
        : etapeNotePreset;
    if (!note) {
      toast("Indique pourquoi ce paiement arrive (choisis une raison ou écris-la).");
      return;
    }
    if (!MODES_AVEC_ACTIVITE.includes(etapeMode)) {
      onAddPaiementEtape(montant, etapeMode, etapeDate, note, "");
      apresAjoutEncaissementDifferent(montant, client.paiement_type === "acompte" ? resteApresAcompte : reste);
      resetEtapeForm();
      return;
    }
    // Activités du même jour proposées en premier — c'est le cas le plus
    // fréquent (payé sur place, le jour même de l'activité).
    const candidats = reservationsActives(reservations).filter((r) => r.date_debut === etapeDate);
    setEtapeActiviteConfirm({
      montant,
      mode: etapeMode,
      date: etapeDate,
      note,
      candidats,
      choix: candidats[0]?.id || "autre",
      libre: "",
      rate: etapeEgpRate || client.egp_taux || 0,
    });
  };

  const confirmerEtapeActivite = () => {
    if (!etapeActiviteConfirm) return;
    const { montant, mode, date, note, candidats, choix, libre, rate } = etapeActiviteConfirm;
    // PayPal/virement : réglés à distance, jamais rattachés à une activité
    // précise (le picker est masqué dans le pop-up, voir ci-dessous).
    const sansActivite = mode === "PayPal" || mode === "Virement bancaire";
    const activiteNom = sansActivite
      ? ""
      : choix === "autre"
        ? libre.trim()
        : cleanActivityTitle(candidats.find((r) => r.id === choix)?.nom_activite || "");
    if (!sansActivite && choix === "autre" && !activiteNom) {
      toast("Indique où ce paiement a été récolté.");
      return;
    }
    const noteFinale = encaissementDifferentEnCours.current ? noteEncaissementDifferent(montant) : note;
    const montantEgp = mode === "Espèces EGP" && rate > 0 ? Math.round(montant * rate) : 0;
    onAddPaiementEtape(montant, mode, date, noteFinale, activiteNom, montantEgp);
    apresAjoutEncaissementDifferent(montant, client.paiement_type === "acompte" ? resteApresAcompte : reste);
    setEtapeActiviteConfirm(null);
    resetEtapeForm();
  };

  const validerAcompte = async () => {
    if (!client.acompte_montant) {
      toast("Renseigne le montant de l'acompte avant de valider.");
      return;
    }
    // "Le Caire en avion" : le billet est acheté immédiatement et n'est
    // pas remboursable, d'où ce minimum (120€/adulte, 120€/enfant, 60€ pour
    // un bébé de 0 à 1 an — voir acompteMinimumCaireEnAvion, resa.ts).
    // Jamais bloquant — l'employée peut valider quand même — mais Sylvie/
    // Direction sont alors prévenues pour pouvoir relancer le client.
    const caireEnAvion = reservations.find(
      (r) => isLeCaireEnAvion(r.nom_activite) && r.statut_resa !== "Annulée"
    );
    if (caireEnAvion) {
      const minimum = acompteMinimumCaireEnAvion(client);
      const montant = Number(client.acompte_montant) || 0;
      if (montant < minimum) {
        const ok = await confirm({
          title: "Acompte sous le minimum requis",
          message: `"Le Caire en avion" exige un acompte d'au moins ${euros(minimum)} € (120€ par adulte, 120€ par enfant, 60€ pour un bébé de 0 à 1 an) — le billet est acheté immédiatement et n'est pas remboursable. Ici : ${euros(montant)} €. Continuer quand même ?`,
          confirmLabel: "Continuer quand même",
          cancelLabel: "Annuler, je corrige le montant",
        });
        if (!ok) return;
        await onAcompteAlerte?.(minimum, montant, caireEnAvion.nom_activite, caireEnAvion.id);
      }
    }
    onChange({ acompte_valide: true, acompte_montant_prevu: Number(client.acompte_montant) || 0 });
  };

  // Ouvert à toute l'équipe (pas seulement direction) depuis le 2026-09-23 —
  // retirer n'importe quelle ligne du "Résumé des paiements" — et la
  // retirer veut dire l'annuler, pas la masquer. Un acompte ou un solde
  // effacé ici redevient "à encaisser" (le montant prévu, le RDV et
  // l'activité de collecte restent, seul l'encaissement disparaît), une
  // étape est supprimée comme avant. Sans ça, une erreur de saisie sur
  // l'acompte ou le solde ne se corrigeait que depuis la carte
  // correspondante, invisible pour qui regardait le résumé. Double
  // confirmation (deux pop-up successifs) demandée par Mélanie en ouvrant ce
  // geste à toute l'équipe, pour limiter les clics accidentels.
  const supprimerLignePaiement = async (ligne: PaiementLigne) => {
    const quoi =
      ligne.id === "acompte"
        ? `l'acompte de ${euros(ligne.montant)} €`
        : ligne.etapeId
          ? `l'étape de paiement "${ligne.label}"`
          : `le solde de ${euros(ligne.montant)} €`;
    const ok1 = await confirm({
      title: "Supprimer ce règlement ?",
      message: ligne.etapeId
        ? `Retirer ${quoi} ? Cette action est irréversible.`
        : `Annuler ${quoi} ? Il repassera en attente d'encaissement — le montant prévu et le rendez-vous de paiement, eux, sont conservés.`,
      confirmLabel: "Continuer",
      danger: true,
    });
    if (!ok1) return;
    const ok2 = await confirm({
      title: "Confirme une seconde fois",
      message: `Es-tu sûre de vouloir supprimer ${quoi} ? Cette action ne peut pas être annulée.`,
      confirmLabel: ligne.etapeId ? "Oui, retirer" : "Oui, annuler le règlement",
      danger: true,
    });
    if (!ok2) return;
    if (ligne.etapeId) {
      onDeletePaiementEtape(ligne.etapeId);
      return;
    }
    if (ligne.id === "acompte") {
      onChange({
        acompte_paye: false,
        acompte_date_encaissement: null,
        acompte_encaisse_ts: null,
        acompte_entre_proches_oublie: false,
      });
      toast("Acompte annulé — il redevient à encaisser.");
    } else {
      onChange({
        solde_paye: false,
        solde_date: null,
        solde_encaisse_ts: null,
        solde_montant_recu: 0,
        solde_entre_proches_oublie: false,
        // Les frais carte n'existent que parce que ce solde a été réglé
        // au terminal : annuler l'un efface l'autre.
        solde_frais_cb: 0,
      });
      toast("Solde annulé — il redevient à encaisser.");
    }
  };

  // Ouvert à toute l'équipe (pas seulement direction) depuis le 2026-09-23,
  // à la demande de Mélanie : sert quand le montant demandé au client change
  // finalement, pour pouvoir tout ressaisir proprement plutôt que de laisser
  // un acompte figé sur un montant devenu faux. Confirmation ajoutée par
  // précaution (voir l'incident RDV paiement du 20/09 sur un geste similaire
  // resté jusque-là sans confirmation ni trace).
  const supprimerAcompte = async () => {
    const ok = await confirm({
      title: "Supprimer cet acompte ?",
      message: `L'acompte de ${euros(client.acompte_montant)} € (${client.acompte_mode}) sera entièrement effacé. Utile si le montant demandé au client a finalement changé.`,
      confirmLabel: "Oui, supprimer",
      cancelLabel: "Non",
    });
    if (!ok) return;
    onChange({
      acompte_valide: false,
      acompte_paye: false,
      acompte_date_encaissement: null,
      acompte_encaisse_ts: null,
      acompte_entre_proches_oublie: false,
      acompte_montant_prevu: null,
    });
  };

  const clickMarquerAcompteEncaisse = () => {
    if (client.acompte_paye) {
      onChange({ acompte_paye: false, acompte_date_encaissement: null, acompte_encaisse_ts: null });
      return;
    }
    const now = new Date();
    const defaultTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    setAcompteDateModal({
      step: "choix",
      date: todayStr(),
      time: defaultTime,
      montant: String(client.acompte_montant),
      montantDifferent: false,
      entreProchesOublie: false,
    });
  };

  const clickMontantAcompteDifferent = () => {
    const now = new Date();
    const defaultTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    setAcompteDateModal({
      step: "choix",
      date: todayStr(),
      time: defaultTime,
      montant: String(client.acompte_montant),
      montantDifferent: true,
      entreProchesOublie: false,
    });
  };

  const resteApresAcompte = Math.max(
    totalSejour -
      (client.acompte_valide ? Number(client.acompte_montant) || 0 : 0) -
      etapesSum -
      avoirUtilise,
    0
  );
  // Montant attendu à l'activité de collecte, SANS déduire les étapes déjà
  // réglées — contrairement à resteApresAcompte (qui vise "combien reste-
  // t-il à encaisser MAINTENANT" et retombe à 0 une fois tout réglé), ceci
  // reste un repère fixe pour signaler durablement l'écart dû à l'acompte
  // (ex. "604€ au lieu de 600€"), même après un règlement complet.
  const montantActiviteAttenduPrevu = Math.max(
    totalSejour -
      (client.acompte_valide ? Number(client.acompte_montant_prevu ?? client.acompte_montant) || 0 : 0) -
      avoirUtilise,
    0
  );
  // Un résiduel déjà pris en charge séparément par l'agence (voir
  // residuelAgencePropose) ne doit plus compter comme "attendu à
  // l'activité" — sinon l'écart affiché inclut encore ces quelques
  // centimes déjà réglés ailleurs (ex. "604,26€" au lieu de "604€" si les
  // 0,26€ restants ont déjà été pris en charge par l'agence).
  const agenceEtapesSum = paiementsEtapes
    .filter((e) => e.mode === "Agence")
    .reduce((s, e) => s + (Number(e.montant) || 0), 0);
  const montantActiviteAttenduReel = Math.max(
    totalSejour -
      (client.acompte_valide ? Number(client.acompte_montant) || 0 : 0) -
      avoirUtilise -
      agenceEtapesSum,
    0
  );

  useEffect(() => {
    if (client.solde_paye) {
      residuelAgenceVuRef.current = null;
      return;
    }
    const montantPertinent = client.paiement_type === "acompte" ? resteApresAcompte : reste;
    if (montantPertinent > 0 && montantPertinent <= 1) {
      if (residuelAgenceVuRef.current !== montantPertinent) {
        residuelAgenceVuRef.current = montantPertinent;
        setResiduelAgencePropose(montantPertinent);
      }
    } else {
      residuelAgenceVuRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client.solde_paye, client.paiement_type, resteApresAcompte, reste]);

  return (
    <div className="space-y-1.5">

      <div className="rounded-md bg-white p-3 text-sm text-neutral-600">
        Total séjour : <strong>{euros(totalSejour)} €</strong>
      </div>

      <div className="flex flex-wrap gap-2">
        <span className="rounded-full bg-green-100 px-3 py-1.5 text-xs font-medium text-green-700">
          Payé : {euros(totalPaye)} €
        </span>
        {avoirUtilise > 0 && (
          <span className="rounded-full bg-[#C9973E]/20 px-3 py-1.5 text-xs font-medium text-[#8B4531]">
            Dont avoir utilisé : {euros(avoirUtilise)} €
          </span>
        )}
        <span className="rounded-full bg-yellow-100 px-3 py-1.5 text-xs font-medium text-yellow-700">
          Reste à payer : {euros(reste)} €
        </span>
      </div>

      <div>
        <button
          type="button"
          onClick={() => setTypeDePaiementOpen((v) => !v)}
          className="mb-2 flex w-full items-center gap-1.5 text-left"
        >
          <span className={`text-neutral-400 transition-transform ${typeDePaiementOpen ? "" : "-rotate-90"}`}>
            ⌄
          </span>
          <h3 className="text-sm font-semibold text-[#171717]">
            Type de paiement{" "}
            <span className="text-xs font-normal text-neutral-400">
              (cliquez sur le déroulé pour voir le paiement prévu initialement)
            </span>
          </h3>
        </button>
        {typeDePaiementOpen && (
          <>
        <select
          value={client.paiement_type}
          onChange={async (e) => {
            const value = e.target.value;
            // Un acompte déjà encaissé compte toujours comme payé, même
            // après ce changement (voir paiementProgress dans resa.ts) —
            // mais sans ce message, l'équipe ne voit jamais que ce
            // changement a un effet sur un montant réel déjà en caisse.
            if (value !== client.paiement_type && client.acompte_paye && Number(client.acompte_montant) > 0) {
              const ok = await confirm({
                title: "Acompte déjà encaissé",
                message: `Un acompte de ${euros(client.acompte_montant)} € a déjà été encaissé sous « Acompte + règlement à l'arrivée ». Il continuera à compter comme payé même après ce changement.`,
                confirmLabel: "Continuer",
                cancelLabel: "Annuler",
              });
              if (!ok) return;
            }
            onChange({
              paiement_type: value,
              // Le tout premier choix jamais fait reste figé pour toujours,
              // même si paiement_type change ensuite — pour ne jamais perdre
              // ce qui avait été convenu au départ (voir commentaire sur le
              // champ dans types.ts). Le changement lui-même est tracé dans
              // l'historique du dossier (voir migration 0117).
              //
              // Priorité : paiement_type_prevu déjà connu > paiement_type
              // actuel (avant ce changement, pour les dossiers déjà en cours
              // au moment de la migration 0117) > la nouvelle valeur en tout
              // dernier recours (vraiment le tout premier choix jamais fait).
              paiement_type_prevu: client.paiement_type_prevu || client.paiement_type || value,
              // Un acompte jamais réellement encaissé (acompte_paye=false,
              // ex. un acompte PayPal prévu puis abandonné) ne devait plus
              // compter une fois le client passé sur un autre type de
              // paiement — sans ça, activitePaiementWarning (resa.ts)
              // continuait de le soustraire du montant à payer à l'activité
              // (acompte_valide ne regarde jamais paiement_type), ce qui
              // affichait un montant faux dans le bloc équipe Égypte alors
              // que la fiche client, elle, affichait le bon total (vécu sur
              // Thomas Bechu, 170€ réels vs 120€ affichés, 2026-10-28). Un
              // acompte déjà encaissé (confirmé juste au-dessus) n'est
              // jamais touché ici.
              ...(value !== client.paiement_type && client.acompte_valide && !client.acompte_paye
                ? { acompte_valide: false }
                : {}),
            });
          }}
          className="input"
        >
          <option value="">Choisir…</option>
          <option value="integral">Paiement intégral en une seule fois</option>
          <option value="acompte">Paiement acompte + règlement à l&apos;arrivée</option>
        </select>
        {client.paiement_type_prevu && client.paiement_type_prevu !== client.paiement_type && (
          <p className="mt-1 text-xs font-medium text-red-600">
            Initialement prévu :{" "}
            {client.paiement_type_prevu === "integral"
              ? "Paiement intégral en une seule fois"
              : "Paiement acompte + règlement à l'arrivée"}
          </p>
        )}

        {client.paiement_type === "integral" && (
          <PaiementResteFlow
            client={client}
            onChange={onChange}
            reservations={reservations}
            resaOptions={resaOptions}
            resaTarifs={resaTarifs}
            paiementsEtapes={paiementsEtapes}
            montantACouvrir={totalSejour}
            clientHotels={clientHotels}
            totalSejour={totalSejour}
            confirm={confirm}
            toast={toast}
            isDirection={isDirection}
            onEncaissementDifferent={ouvrirEncaissementDifferent}
            onUpdateReservation={onUpdateReservation}
          />
        )}

        {client.paiement_type === "acompte" && (
          <div className="mt-3 space-y-3">
            <div className="rounded-md border border-neutral-200 bg-white p-3">
              {!client.acompte_valide ? (
                <>
                  <p className="mb-2 text-sm font-medium text-neutral-700">Acompte</p>
                  <div className="grid grid-cols-2 gap-3">
                    {client.acompte_mode !== "Espèces EGP" && (
                      <Field label="Montant de l'acompte (€)">
                        <input
                          type="number"
                          value={client.acompte_montant}
                          onChange={(e) => onChange({ acompte_montant: Number(e.target.value) })}
                          className="input"
                        />
                      </Field>
                    )}
                    <Field label="Mode de paiement">
                      <select
                        value={client.acompte_mode}
                        onChange={(e) => onChange({ acompte_mode: e.target.value })}
                        className="input"
                      >
                        {MODES_PAIEMENT.map((m) => (
                          <option key={m}>{m}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  {client.acompte_mode === "Espèces EGP" && (
                    <MontantEgpField
                      rate={acompteEgpRate}
                      onRateChange={setAcompteEgpRate}
                      montantEur={Number(client.acompte_montant) || 0}
                      onMontantEurChange={(v) =>
                        onChange({
                          acompte_montant: v,
                          acompte_egp_montant: acompteEgpRate > 0 ? Math.round(v * acompteEgpRate) : 0,
                        })
                      }
                    />
                  )}
                  <button
                    onClick={validerAcompte}
                    className="mt-3 rounded-md bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
                  >
                    Valider
                  </button>
                </>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <div className="text-sm text-neutral-700">
                    <p className="font-medium text-[#171717]">
                      Acompte — {euros(client.acompte_montant)} € ({client.acompte_mode})
                      {client.acompte_paye && client.acompte_date_encaissement
                        ? ` — encaissé le ${fmtEncaisseLe(client.acompte_date_encaissement, client.acompte_encaisse_ts)}`
                        : ""}
                    </p>
                    {typeof client.acompte_montant_prevu === "number" &&
                      Number(client.acompte_montant_prevu) !== Number(client.acompte_montant) && (
                        <p className="mt-0.5 text-xs font-medium text-red-600">
                          au lieu de {euros(client.acompte_montant_prevu)} € → raison :{" "}
                          {client.acompte_entre_proches_oublie
                            ? "oubli « Entre proches »"
                            : "montant réel différent du prévu"}
                        </p>
                      )}
                  </div>
                  <div className="flex flex-shrink-0 items-center gap-2">
                    <EncaisseButton
                      paye={client.acompte_paye}
                      onMarquer={clickMarquerAcompteEncaisse}
                      onAnnuler={clickMarquerAcompteEncaisse}
                      onDifferent={!client.acompte_paye ? clickMontantAcompteDifferent : undefined}
                      differentLabel="Montant de l'acompte différent ?"
                    />
                    <button
                      onClick={supprimerAcompte}
                      title="Supprimer"
                      className="p-1 text-red-500 hover:text-red-600"
                    >
                      🗑
                    </button>
                  </div>
                </div>
              )}
            </div>

            {client.acompte_valide ? (
              <div>
                <h4 className="mb-1 text-xs font-medium text-neutral-500">
                  Reste à l&apos;arrivée : <strong>{euros(resteApresAcompte)} €</strong>
                </h4>
                <PaiementResteFlow
                  client={client}
                  onChange={onChange}
                  reservations={reservations}
                  resaOptions={resaOptions}
                  resaTarifs={resaTarifs}
                  paiementsEtapes={paiementsEtapes}
                  montantACouvrir={resteApresAcompte}
                  clientHotels={clientHotels}
                  totalSejour={totalSejour}
                  montantActiviteAttenduPrevu={montantActiviteAttenduPrevu}
                  montantActiviteAttenduReel={montantActiviteAttenduReel}
                  confirm={confirm}
                  toast={toast}
                  isDirection={isDirection}
                  onEncaissementDifferent={ouvrirEncaissementDifferent}
                  onUpdateReservation={onUpdateReservation}
                />
              </div>
            ) : (
              // Tant que l'acompte n'est pas validé, resteApresAcompte vaut
              // encore le total du séjour (voir plus haut) — choisir ici où
              // encaisser le solde afficherait un montant qui ne déduit pas
              // l'acompte en cours de saisie (ex. acompte 20€ saisi mais pas
              // validé + solde affiché à 60€ au lieu de 40€ sur un séjour à
              // 60€). On bloque donc ce choix tant que "Valider" ci-dessus
              // n'a pas été cliqué.
              <p className="text-xs italic text-neutral-500">
                Valide d&apos;abord l&apos;acompte ci-dessus pour choisir où encaisser le solde.
              </p>
            )}
          </div>
        )}
          </>
        )}

        {/* En dehors de {typeDePaiementOpen && ...} : reste visible même
            "Type de paiement" replié, pour enregistrer un paiement reçu ou
            en prévoir un futur sans devoir rouvrir tout le détail du
            paiement (demande de Mélanie, 16/09). */}
        <div className="mt-3">
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setAddingEtape((v) => !v)}
              className="rounded-md border border-[#C9973E]/40 px-2 py-0.5 text-xs font-medium text-[#8B4531] hover:bg-[#C9973E]/5"
            >
              + Ajouter un paiement effectué
            </button>
            <button
              type="button"
              onClick={() => setAddingPrevu((v) => !v)}
              className="rounded-md border border-red-300 px-2 py-0.5 text-xs font-medium text-red-600 hover:bg-red-50"
            >
              + Ajouter un paiement à effectuer
            </button>
          </div>
          {paiementsPrevus.filter((p) => p.statut === "en_attente").length > 0 && (
            <div className="mt-2 space-y-1.5">
              {paiementsPrevus
                .filter((p) => p.statut === "en_attente")
                .map((p) => {
                  // Une tranche prévue plus tard ne doit jamais pouvoir être
                  // marquée réglée avant sa date — sinon un clic sur la
                  // mauvaise ligne (plusieurs tranches en attente en même
                  // temps, ex. 825€ le 17/10 puis 1355€ le 20/10) encaisserait
                  // à tort un paiement pas encore reçu (demande de Mélanie,
                  // 2026-10-16 : "le paiement du 20 doit rester en attente
                  // jusqu'au 20").
                  const pasEncoreEligible = !!p.date_prevue && p.date_prevue > todayStr();
                  return (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-sm"
                    >
                      <div>
                        <span className="font-medium text-[#171717]">{euros(p.montant)} €</span>
                        <span className="text-neutral-500"> — {p.mode}</span>
                        {p.date_prevue && <span className="text-neutral-500"> · {fmtDateDMY(p.date_prevue)}</span>}
                        {p.activite_nom && <span className="text-neutral-500"> ({p.activite_nom})</span>}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={pasEncoreEligible}
                          title={
                            pasEncoreEligible
                              ? `Prévu pour le ${fmtDateDMY(p.date_prevue as string)} — pas encore encaissable`
                              : undefined
                          }
                          onClick={() => {
                            if (pasEncoreEligible) {
                              toast(
                                `Ce paiement est prévu pour le ${fmtDateDMY(p.date_prevue as string)}, pas avant.`
                              );
                              return;
                            }
                            onMarquerPaiementPrevuRegle(p);
                          }}
                          className="rounded-md bg-[#171717] px-2 py-1 text-xs font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-30"
                        >
                          Marquer réglé
                        </button>
                        <button
                          type="button"
                          onClick={() => onSupprimerPaiementPrevu(p.id)}
                          title="Supprimer"
                          className="text-red-500 hover:text-red-600"
                        >
                          🗑
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
          {addingPrevu && (
            <div className="mt-2 flex flex-col gap-2 rounded-md border border-red-200 bg-white p-2.5">
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Montant (€)">
                  <input
                    type="number"
                    value={prevuMontant}
                    onChange={(e) => setPrevuMontant(e.target.value)}
                    className="input w-28"
                  />
                </Field>
                <Field label="Mode">
                  <select value={prevuMode} onChange={(e) => setPrevuMode(e.target.value)} className="input">
                    {MODES_PAIEMENT.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Date prévue">
                  <input
                    type="date"
                    value={prevuDate}
                    onChange={(e) => anneeDatePlausible(e.target.value) && setPrevuDate(e.target.value)}
                    className="input"
                  />
                </Field>
              </div>
              <Field label="Activité liée (optionnel)">
                <select
                  value={prevuActiviteId}
                  onChange={(e) => setPrevuActiviteId(e.target.value)}
                  className="input"
                >
                  <option value="">—</option>
                  {reservationsActives(reservations).map((r) => (
                    <option key={r.id} value={r.id}>
                      {cleanActivityTitle(r.nom_activite)} ({fmtDateDMY(r.date_debut || "")})
                    </option>
                  ))}
                </select>
              </Field>
              <div>
                <button
                  onClick={ajouterPrevu}
                  className="rounded-md bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
                >
                  Ajouter
                </button>
              </div>
            </div>
          )}
          {addingEtape && (
            <div className="mt-2 flex flex-col gap-2 rounded-md border border-neutral-200 bg-white p-2.5">
              <div className="flex flex-wrap items-end gap-2">
                {etapeMode !== "Espèces EGP" && (
                  <Field label="Montant (€)">
                    <input
                      type="number"
                      value={etapeMontant}
                      onChange={(e) => setEtapeMontant(e.target.value)}
                      className="input w-28"
                    />
                  </Field>
                )}
                <Field label="Mode">
                  <select value={etapeMode} onChange={(e) => setEtapeMode(e.target.value)} className="input">
                    {MODES_PAIEMENT.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Date">
                  <input
                    type="date"
                    value={etapeDate}
                    onChange={(e) => anneeDatePlausible(e.target.value) && setEtapeDate(e.target.value)}
                    className="input"
                  />
                </Field>
              </div>
              {etapeMode === "Espèces EGP" && (
                <MontantEgpField
                  rate={etapeEgpRate}
                  onRateChange={setEtapeEgpRate}
                  montantEur={Number(etapeMontant) || 0}
                  onMontantEurChange={(v) => setEtapeMontant(String(Math.round(v * 100) / 100))}
                />
              )}
              <Field label="Pourquoi ce paiement ?">
                <div className="flex flex-wrap gap-1.5">
                  {NOTES_ETAPE_PAIEMENT_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setEtapeNotePreset(preset)}
                      className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
                        etapeNotePreset === preset
                          ? "border-[#171717] bg-[#171717] text-white"
                          : "border-neutral-300 text-neutral-600 hover:bg-neutral-50"
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </Field>
              {etapeNotePreset === "Autre" && (
                <input
                  type="text"
                  value={etapeNoteLibre}
                  onChange={(e) => setEtapeNoteLibre(e.target.value)}
                  placeholder="Explique en une phrase ce qui s'est passé"
                  className="input"
                />
              )}
              <div>
                <button
                  onClick={ajouterEtape}
                  className="rounded-md bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
                >
                  Ajouter
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {paiementsChronologiques.length > 0 && (
        <div className="rounded-md border border-neutral-200 bg-white p-3">
          <h3 className="mb-1.5 text-sm font-semibold text-[#171717]">Résumé des paiements</h3>
          <div className="space-y-1">
            {paiementsChronologiques.map((ligne) => {
              const paypalMatch = matchPaypalPaiement(ligne);
              const detailOuvert = paypalMatch && paypalDetailOuvert === ligne.id;
              return (
                <div
                  key={ligne.id}
                  className={`rounded-md px-2.5 py-1.5 text-sm ${
                    ligne.horsCa
                      ? "border border-dashed border-amber-300 bg-amber-50"
                      : ligne.offertParAgence
                        ? "border border-dashed border-[#0F5C56]/40 bg-[#0F5C56]/5"
                        : "bg-[#fafafa]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#171717]">
                      {ligne.label}
                      {ligne.montant !== 0 ? ` — ${euros(ligne.montant)} €` : ""}
                      {ligne.montantEgp ? (
                        <span className="text-neutral-400"> (≈ {euros(ligne.montantEgp)} EGP)</span>
                      ) : (
                        ""
                      )}
                    </span>
                    <div className="flex flex-col items-end gap-0.5 text-xs text-neutral-500">
                      <span className="flex items-center gap-2">
                        {ligne.when}
                        {paypalMatch && <span>à {formatHeurePaypal(paypalMatch.paypal_recu_le)}</span>}
                        <button
                          hidden={ligne.horsCa}
                          onClick={() => supprimerLignePaiement(ligne)}
                          title={
                            ligne.etapeId
                              ? "Retirer cette étape"
                              : ligne.id === "acompte"
                                ? "Annuler cet acompte — il repassera à encaisser"
                                : "Annuler ce solde — il repassera à encaisser"
                          }
                          className="text-red-500 hover:text-red-600"
                        >
                          🗑
                        </button>
                      </span>
                      {ligne.activite && <span>({ligne.activite})</span>}
                      {ligne.assigneA && <span>👤 {ligne.assigneA}</span>}
                    </div>
                  </div>
                  {ligne.note &&
                    (paypalMatch ? (
                      <button
                        type="button"
                        onClick={() => setPaypalDetailOuvert((id) => (id === ligne.id ? null : ligne.id))}
                        title="Voir qui a envoyé ce paiement PayPal"
                        className="mt-0.5 text-xs italic text-[#8B4531] underline decoration-dotted hover:no-underline"
                      >
                        {ligne.note}
                      </button>
                    ) : (
                      <div className="mt-0.5 text-xs italic text-[#8B4531]">{ligne.note}</div>
                    ))}
                  {detailOuvert && paypalMatch && (
                    <div className="mt-1 rounded-md bg-[#0F5C56]/10 px-2 py-1 text-xs text-[#0F5C56]">
                      Envoyé par {paypalMatch.payeur_nom || "un payeur non identifié"}
                      {paypalMatch.payeur_email ? ` — ${paypalMatch.payeur_email}` : ""}
                    </div>
                  )}
                  {/* Paiement amputé des frais PayPal : le geste se prend
                      (ou se reprend) directement sur la ligne concernée,
                      sans repasser par Suivis. */}
                  {paypalMatch && peutOffrirFrais(paypalMatch) && (
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                      {Number(paypalMatch.frais_offerts) > 0 ? (
                        <>
                          <span className="rounded-full bg-[#0F5C56]/10 px-2 py-0.5 font-medium text-[#0F5C56]">
                            Frais PayPal offerts : {euros(paypalMatch.frais_offerts)} €
                          </span>
                          {onAnnulerFraisPaypal && (
                            <button
                              type="button"
                              onClick={() => onAnnulerFraisPaypal(paypalMatch)}
                              className="text-neutral-400 underline hover:text-neutral-600"
                            >
                              Annuler
                            </button>
                          )}
                        </>
                      ) : (
                        onOffrirFraisPaypal && (
                          <button
                            type="button"
                            onClick={() => onOffrirFraisPaypal(paypalMatch)}
                            title={`PayPal a retenu ${montantFrais(paypalMatch)} € sur ce paiement — les mettre à la charge de l'agence`}
                            className="rounded-md border border-[#0F5C56]/40 px-2 py-0.5 font-medium text-[#0F5C56] hover:bg-[#0F5C56]/10"
                          >
                            Offrir les frais PayPal ({euros(montantFrais(paypalMatch))} €)
                          </button>
                        )
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {avoirsUtilises.length > 0 && (
        <div className="rounded-md border border-[#C9973E]/30 bg-[#C9973E]/10 p-3 text-sm">
          <h3 className="mb-1 text-sm font-semibold text-[#8B4531]">Avoirs déduits</h3>
          <div className="space-y-1.5">
            {avoirsUtilises.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center gap-2 text-[#8B4531]">
                <span>
                  Avoir de <strong>{euros(r.avoir_utilise)} €</strong> déduit sur{" "}
                  {r.nom_activite || "Activité sans nom"}
                </span>
                {onAdjustAvoir && (
                  <>
                    <input
                      key={`${r.id}-${r.avoir_utilise}`}
                      type="number"
                      defaultValue={r.avoir_utilise}
                      min={0}
                      max={r.avoir_utilise}
                      title="Réduire le montant d'avoir appliqué sur cette activité"
                      onBlur={(e) => {
                        const v = Math.max(0, Math.min(Number(e.target.value) || 0, r.avoir_utilise));
                        if (v !== r.avoir_utilise) onAdjustAvoir(r.id, v);
                      }}
                      className="w-20 rounded-md border border-[#C9973E]/40 bg-white px-2 py-0.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => onAdjustAvoir(r.id, 0)}
                      className="text-xs text-[#8B4531] hover:underline"
                    >
                      Retirer
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {reste > 0 &&
        (() => {
          // L'acompte et le solde sont deux règlements distincts, chacun
          // avec son propre mode/sa propre date — jamais un seul montant
          // fusionné. Sans cette séparation, un acompte de 390€ + un solde
          // de 2260€ à une activité affichait "2650€ à cette activité",
          // ce qui n'a jamais été le cas (l'acompte suit son propre mode).
          const lignes: string[] = [];
          if (client.paiement_type === "acompte" && !client.acompte_paye && Number(client.acompte_montant) > 0) {
            lignes.push(`${euros(client.acompte_montant)} € (acompte) — ${client.acompte_mode}`);
          }
          const mode = client.paiement_integral_mode;
          const montantSolde = client.paiement_type === "acompte" ? resteApresAcompte : reste;
          if (!client.solde_paye && mode && montantSolde > 0) {
            const modeInfo = INTEGRAL_MODES.find((m) => m.key === mode);
            const activiteLiee =
              mode === "activite_eur" || mode === "activite_egp"
                ? reservations.find((r) => r.id === client.solde_activite_id)
                : null;
            const dateLabel = activiteLiee?.date_debut
              ? fmtDateDMY(activiteLiee.date_debut)
              : client.solde_date
                ? fmtDateDMY(client.solde_date)
                : null;
            lignes.push(
              `${euros(montantSolde)} € (solde)${dateLabel ? ` prévu le ${dateLabel}` : ""}${
                modeInfo ? ` — ${modeInfo.label}` : ""
              }${activiteLiee ? ` (à l'activité "${activiteLiee.nom_activite}")` : ""}`
            );
          }
          if (lignes.length === 0) return null;
          return (
            <div className="space-y-1 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
              {lignes.map((l, i) => (
                <div key={i}>⚠️ En attente de règlement : {l}</div>
              ))}
            </div>
          );
        })()}

      {client.reprise_montant > 0 &&
        (() => {
          const activiteLiee = reservations.find((r) => r.id === client.reprise_activite_id);
          return (
            <div className="flex items-center justify-between gap-2 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
              <span>
                ⚠️ En attente de règlement : {euros(client.reprise_montant)} € (nouvelle activité) —{" "}
                {client.reprise_mode}
                {client.reprise_mode === "Modes différents"
                  ? ` (${euros(client.reprise_mixte_eur)} € + ${client.reprise_mixte_egp.toLocaleString("fr-FR")} EGP)`
                  : ""}
                {activiteLiee ? ` (à l'activité "${activiteLiee.nom_activite}")` : ""}
              </span>
              <div className="flex shrink-0 gap-2">
                <button
                  onClick={() =>
                    setRepriseEditModal({
                      montant: String(client.reprise_montant),
                      mode: client.reprise_mode || MODES_PAIEMENT[0] || "Espèces EUR",
                    })
                  }
                  className="rounded-md bg-white px-2 py-1 font-medium text-red-700 underline hover:no-underline"
                >
                  Modifier
                </button>
                <button
                  onClick={() => setRepriseDateModal(activiteLiee?.date_debut || todayStr())}
                  className="rounded-md bg-white px-2 py-1 font-medium text-red-700 underline hover:no-underline"
                >
                  Marquer réglé
                </button>
                <button
                  onClick={annulerRepriseNonPercue}
                  className="rounded-md bg-white px-2 py-1 font-medium text-neutral-500 underline hover:no-underline"
                >
                  Annuler
                </button>
              </div>
            </div>
          );
        })()}

      {repriseEditModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-sm rounded-[6px] border border-[#eaeaea] bg-white p-6">
            <h2 className="font-heading mb-2 text-lg font-semibold text-[#171717]">
              Modifier ce règlement prévu
            </h2>
            <p className="mb-4 text-sm text-neutral-600">
              Change juste le montant et/ou le mode — l&apos;activité liée reste la même.
            </p>
            <div className="mb-3">
              <label className="mb-1 block text-xs font-medium text-neutral-500">Montant</label>
              <input
                type="number"
                step="0.01"
                className="w-full rounded-md border border-neutral-300 px-3 py-2 text-sm"
                value={repriseEditModal.montant}
                onChange={(e) => setRepriseEditModal({ ...repriseEditModal, montant: e.target.value })}
              />
            </div>
            <div className="mb-4">
              <label className="mb-1 block text-xs font-medium text-neutral-500">Mode de règlement</label>
              <select
                className="w-full rounded-md border border-neutral-300 px-3 py-2 text-sm"
                value={repriseEditModal.mode}
                onChange={(e) => setRepriseEditModal({ ...repriseEditModal, mode: e.target.value })}
              >
                {MODES_PAIEMENT.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => {
                  const montant = Number(repriseEditModal.montant) || 0;
                  if (montant <= 0) {
                    toast("Renseigne un montant avant de valider.");
                    return;
                  }
                  onChange({ reprise_montant: montant, reprise_mode: repriseEditModal.mode });
                  setRepriseEditModal(null);
                }}
                className="rounded-md bg-[#171717] px-3 py-2 text-sm font-medium text-white hover:opacity-90"
              >
                Enregistrer
              </button>
              <button
                onClick={() => setRepriseEditModal(null)}
                className="rounded-md border border-neutral-300 px-3 py-2 text-sm text-neutral-600 hover:bg-neutral-50"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}

      {repriseDateModal !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-sm rounded-[6px] border border-[#eaeaea] bg-white p-6">
            <h2 className="font-heading mb-2 text-lg font-semibold text-[#171717]">
              Quand le client a-t-il payé ?
            </h2>
            <p className="mb-4 text-sm text-neutral-600">
              Renseigne la date où l&apos;argent a réellement été remis — pas forcément
              aujourd&apos;hui si tu rattrapes un paiement déjà reçu.
            </p>
            <input
              type="date"
              value={repriseDateModal}
              onChange={(e) => {
                const v = e.target.value || todayStr();
                if (anneeDatePlausible(v)) setRepriseDateModal(v);
              }}
              className="mb-4 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm"
            />
            <div className="flex flex-col gap-2">
              <button
                onClick={() => {
                  marquerRepriseReglee(repriseDateModal);
                  setRepriseDateModal(null);
                }}
                className="rounded-md bg-[#171717] px-3 py-2 text-sm font-medium text-white hover:opacity-90"
              >
                Valider
              </button>
              <button
                onClick={() => setRepriseDateModal(null)}
                className="rounded-md border border-neutral-300 px-3 py-2 text-sm text-neutral-600 hover:bg-neutral-50"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}

      {apresEtapeChoix && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-sm rounded-[6px] border border-[#eaeaea] bg-white p-6">
            <h2 className="font-heading mb-2 text-lg font-semibold text-[#171717]">
              Il reste un montant à régler
            </h2>
            <p className="mb-4 text-sm text-neutral-600">
              Que veux-tu faire pour la suite ?
            </p>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => {
                  setApresEtapeChoix(false);
                  onChange({
                    paiement_integral_mode: "",
                    solde_rdv_heure: "",
                    solde_rdv_lieu: "",
                    solde_rdv_valide: false,
                    solde_activite_id: null,
                  });
                  setTypeDePaiementOpen(true);
                }}
                className="rounded-md bg-[#171717] px-3 py-2 text-sm font-medium text-white hover:opacity-90"
              >
                Préparer le prochain paiement de ce client
              </button>
              <button
                onClick={() => {
                  setApresEtapeChoix(false);
                  resetEtapeForm();
                  setAddingEtape(true);
                }}
                className="rounded-md border border-neutral-300 px-3 py-2 text-sm text-neutral-600 hover:bg-neutral-50"
              >
                Enregistrer un autre paiement effectué par le client
              </button>
              <button
                onClick={() => setApresEtapeChoix(false)}
                className="rounded-md px-3 py-2 text-sm text-neutral-400 hover:text-neutral-600"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {residuelAgencePropose !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-sm rounded-[6px] border border-[#eaeaea] bg-white p-6">
            <h2 className="font-heading mb-2 text-lg font-semibold text-[#171717]">
              Il reste {euros(residuelAgencePropose)} € — presque rien
            </h2>
            <p className="mb-4 text-sm text-neutral-600">
              Ne pas comptabiliser pour le client : l&apos;agence prend en charge ces{" "}
              {euros(residuelAgencePropose)} € restants, mais on prévient le client.
            </p>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => {
                  const montant = residuelAgencePropose;
                  setResiduelAgencePropose(null);
                  setResiduelAgenceConfirm(montant);
                }}
                className="rounded-md bg-[#171717] px-3 py-2 text-sm font-medium text-white hover:opacity-90"
              >
                Oui, mettre le dossier à jour en payé
              </button>
              <button
                onClick={() => setResiduelAgencePropose(null)}
                className="rounded-md border border-neutral-300 px-3 py-2 text-sm text-neutral-600 hover:bg-neutral-50"
              >
                Non, garder tel quel
              </button>
            </div>
          </div>
        </div>
      )}

      {residuelAgenceConfirm !== null && (
        <SoldePayeConfirmModal
          client={client}
          reservations={reservations}
          resaOptions={resaOptions}
          resaTarifs={resaTarifs}
          paiementsEtapes={paiementsEtapes}
          newLabel="Payé - pris en charge par l'agence"
          onCancel={() => setResiduelAgenceConfirm(null)}
          onConfirm={(activiteIds) => {
            const montant = residuelAgenceConfirm;
            setResiduelAgenceConfirm(null);
            onChange({ solde_paye: true, solde_montant: totalSejour });
            activiteIds.forEach((id) => onUpdateReservation(id, { paiement_statut: "paye_agence" }));
            onAddPaiementEtape(
              montant,
              "Agence",
              todayStr(),
              "Pris en charge par l'agence (montant résiduel, client prévenu)",
              ""
            );
          }}
        />
      )}

      {etapeActiviteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-sm rounded-[6px] border border-[#eaeaea] bg-white p-6">
            <h2 className="font-heading mb-2 text-lg font-semibold text-[#171717]">
              Où ce paiement a-t-il été récolté ?
            </h2>
            <div className="mb-3">
              <Field label="Mode de paiement">
                <select
                  value={etapeActiviteConfirm.mode}
                  onChange={(e) => setEtapeActiviteConfirm({ ...etapeActiviteConfirm, mode: e.target.value })}
                  className="input"
                >
                  {MODES_PAIEMENT.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="mb-3">
              {etapeActiviteConfirm.mode === "Espèces EGP" ? (
                <MontantEgpField
                  rate={etapeActiviteConfirm.rate}
                  onRateChange={(rate) => setEtapeActiviteConfirm({ ...etapeActiviteConfirm, rate })}
                  montantEur={etapeActiviteConfirm.montant}
                  onMontantEurChange={(montant) => setEtapeActiviteConfirm({ ...etapeActiviteConfirm, montant })}
                />
              ) : (
                <>
                  <Field label="Montant (€)">
                    <MontantDecimalInput
                      value={etapeActiviteConfirm.montant}
                      onChange={(montant) => setEtapeActiviteConfirm({ ...etapeActiviteConfirm, montant })}
                    />
                  </Field>
                  <p className="mt-1 text-xs text-neutral-500">en {etapeActiviteConfirm.mode}.</p>
                </>
              )}
            </div>
            <div className="mb-3">
              <Field label="Date du paiement">
                <input
                  type="date"
                  value={etapeActiviteConfirm.date}
                  onChange={(e) => {
                    const v = e.target.value || todayStr();
                    if (anneeDatePlausible(v)) setEtapeActiviteConfirm({ ...etapeActiviteConfirm, date: v });
                  }}
                  className="input"
                />
              </Field>
            </div>
            {/* PayPal/virement sont réglés à distance, jamais "récoltés" à
                une activité précise — proposer une activité ici n'aurait
                aucun sens et risquerait de rattacher le paiement à la
                mauvaise activité (Mélanie, 2026-09-20). */}
            {etapeActiviteConfirm.mode !== "PayPal" && etapeActiviteConfirm.mode !== "Virement bancaire" && (
              <div className="flex flex-col gap-1.5">
                {etapeActiviteConfirm.candidats.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => setEtapeActiviteConfirm({ ...etapeActiviteConfirm, choix: r.id })}
                    className={`rounded-md border px-3 py-2 text-left text-sm ${
                      etapeActiviteConfirm.choix === r.id
                        ? "border-[#171717] bg-[#171717] text-white"
                        : "border-neutral-200 text-neutral-700 hover:bg-neutral-50"
                    }`}
                  >
                    {cleanActivityTitle(r.nom_activite) || "Activité sans nom"}
                  </button>
                ))}
                <button
                  onClick={() => setEtapeActiviteConfirm({ ...etapeActiviteConfirm, choix: "autre" })}
                  className={`rounded-md border px-3 py-2 text-left text-sm ${
                    etapeActiviteConfirm.choix === "autre"
                      ? "border-[#171717] bg-[#171717] text-white"
                      : "border-neutral-200 text-neutral-700 hover:bg-neutral-50"
                  }`}
                >
                  Autre
                </button>
                {etapeActiviteConfirm.choix === "autre" && (
                  <input
                    type="text"
                    value={etapeActiviteConfirm.libre}
                    onChange={(e) => setEtapeActiviteConfirm({ ...etapeActiviteConfirm, libre: e.target.value })}
                    placeholder="Où ce paiement a été récolté"
                    className="input"
                  />
                )}
              </div>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setEtapeActiviteConfirm(null)}
                className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-50"
              >
                Annuler
              </button>
              <button
                onClick={confirmerEtapeActivite}
                className="rounded-md bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
              >
                Confirmer
              </button>
            </div>
          </div>
        </div>
      )}

      {acompteDateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-sm rounded-[6px] border border-[#eaeaea] bg-white p-6">
            <h2 className="font-heading mb-2 text-lg font-semibold text-[#171717]">
              Marquer l&apos;acompte encaissé
            </h2>
            {acompteDateModal.step === "choix" ? (
              <>
                <p className="mb-4 text-sm text-neutral-600">
                  Marquer l&apos;acompte encaissé à la date d&apos;aujourd&apos;hui ?
                </p>
                <div className="mb-4">
                  {acompteDateModal.montantDifferent ? (
                    <>
                      {client.acompte_mode === "Espèces EGP" ? (
                        <MontantEgpField
                          rate={acompteEgpRate}
                          onRateChange={setAcompteEgpRate}
                          montantEur={Number(acompteDateModal.montant) || 0}
                          onMontantEurChange={(v) =>
                            setAcompteDateModal({ ...acompteDateModal, montant: String(v) })
                          }
                        />
                      ) : (
                        <Field label="Montant réellement reçu (€)">
                          <input
                            type="number"
                            value={acompteDateModal.montant}
                            onChange={(e) => setAcompteDateModal({ ...acompteDateModal, montant: e.target.value })}
                            className="input"
                          />
                        </Field>
                      )}
                      {client.acompte_mode === "PayPal" && (
                        <label className="mt-2 flex items-center gap-2 text-xs text-neutral-600">
                          <input
                            type="checkbox"
                            checked={acompteDateModal.entreProchesOublie}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setAcompteDateModal({
                                ...acompteDateModal,
                                entreProchesOublie: checked,
                                montant: checked
                                  ? String(calculerMontantSansEntreProches(Number(client.acompte_montant) || 0))
                                  : String(client.acompte_montant),
                              });
                            }}
                          />
                          Oubli &quot;Entre proches&quot; (frais PayPal déduits)
                        </label>
                      )}
                      {Number(acompteDateModal.montant) !== Number(client.acompte_montant) && (
                        <p className="mt-1 text-xs text-orange-600">
                          ⚠ Différent du montant prévu ({euros(client.acompte_montant)} €)
                          {acompteDateModal.entreProchesOublie ? " (frais PayPal estimés)" : ""} — la différence
                          sera reportée sur le solde restant dû.
                        </p>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setAcompteDateModal({ ...acompteDateModal, montantDifferent: true })}
                      className="text-xs font-medium text-neutral-500 underline hover:text-neutral-700"
                    >
                      Montant de l&apos;acompte différent ?
                    </button>
                  )}
                </div>
                {client.acompte_mode === "PayPal" && (
                  <div className="mb-4">
                    <Field label="Heure de l'encaissement">
                      <input
                        type="time"
                        value={acompteDateModal.time}
                        onChange={(e) => setAcompteDateModal({ ...acompteDateModal, time: e.target.value })}
                        className="input"
                      />
                    </Field>
                  </div>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    onClick={() => {
                      const isPaypal = client.acompte_mode === "PayPal";
                      const montantFinal = Number(acompteDateModal.montant) || client.acompte_montant;
                      onChange({
                        acompte_paye: true,
                        acompte_montant: montantFinal,
                        acompte_egp_montant:
                          client.acompte_mode === "Espèces EGP" && acompteEgpRate > 0
                            ? Math.round(montantFinal * acompteEgpRate)
                            : client.acompte_egp_montant,
                        acompte_entre_proches_oublie: acompteDateModal.entreProchesOublie,
                        acompte_date_encaissement: todayStr(),
                        acompte_encaisse_ts:
                          isPaypal && acompteDateModal.time
                            ? new Date(`${todayStr()}T${acompteDateModal.time}:00`).toISOString()
                            : null,
                      });
                      setAcompteDateModal(null);
                      checkBilletHossamReminder();
                    }}
                    className="rounded-md bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
                  >
                    Oui, encaissé aujourd&apos;hui
                  </button>
                  <button
                    onClick={() => setAcompteDateModal({ ...acompteDateModal, step: "date" })}
                    className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-50"
                  >
                    Non, une autre date
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="mb-4">
                  {acompteDateModal.montantDifferent ? (
                    <>
                      {client.acompte_mode === "Espèces EGP" ? (
                        <MontantEgpField
                          rate={acompteEgpRate}
                          onRateChange={setAcompteEgpRate}
                          montantEur={Number(acompteDateModal.montant) || 0}
                          onMontantEurChange={(v) =>
                            setAcompteDateModal({ ...acompteDateModal, montant: String(v) })
                          }
                        />
                      ) : (
                        <Field label="Montant réellement reçu (€)">
                          <input
                            type="number"
                            value={acompteDateModal.montant}
                            onChange={(e) => setAcompteDateModal({ ...acompteDateModal, montant: e.target.value })}
                            className="input"
                          />
                        </Field>
                      )}
                      {client.acompte_mode === "PayPal" && (
                        <label className="mt-2 flex items-center gap-2 text-xs text-neutral-600">
                          <input
                            type="checkbox"
                            checked={acompteDateModal.entreProchesOublie}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setAcompteDateModal({
                                ...acompteDateModal,
                                entreProchesOublie: checked,
                                montant: checked
                                  ? String(calculerMontantSansEntreProches(Number(client.acompte_montant) || 0))
                                  : String(client.acompte_montant),
                              });
                            }}
                          />
                          Oubli &quot;Entre proches&quot; (frais PayPal déduits)
                        </label>
                      )}
                      {Number(acompteDateModal.montant) !== Number(client.acompte_montant) && (
                        <p className="mt-1 text-xs text-orange-600">
                          ⚠ Différent du montant prévu ({euros(client.acompte_montant)} €)
                          {acompteDateModal.entreProchesOublie ? " (frais PayPal estimés)" : ""} — la différence
                          sera reportée sur le solde restant dû.
                        </p>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setAcompteDateModal({ ...acompteDateModal, montantDifferent: true })}
                      className="text-xs font-medium text-neutral-500 underline hover:text-neutral-700"
                    >
                      Montant de l&apos;acompte différent ?
                    </button>
                  )}
                </div>
                <div className="mb-4 flex gap-2">
                  <Field label="Date d'encaissement">
                    <input
                      type="date"
                      value={acompteDateModal.date}
                      onChange={(e) =>
                        anneeDatePlausible(e.target.value) &&
                        setAcompteDateModal({ ...acompteDateModal, date: e.target.value })
                      }
                      className="input"
                    />
                  </Field>
                  {client.acompte_mode === "PayPal" && (
                    <Field label="Heure">
                      <input
                        type="time"
                        value={acompteDateModal.time}
                        onChange={(e) => setAcompteDateModal({ ...acompteDateModal, time: e.target.value })}
                        className="input"
                      />
                    </Field>
                  )}
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    onClick={() => {
                      const isPaypal = client.acompte_mode === "PayPal";
                      const montantFinal = Number(acompteDateModal.montant) || client.acompte_montant;
                      onChange({
                        acompte_paye: true,
                        acompte_montant: montantFinal,
                        acompte_egp_montant:
                          client.acompte_mode === "Espèces EGP" && acompteEgpRate > 0
                            ? Math.round(montantFinal * acompteEgpRate)
                            : client.acompte_egp_montant,
                        acompte_entre_proches_oublie: acompteDateModal.entreProchesOublie,
                        acompte_date_encaissement: acompteDateModal.date,
                        acompte_encaisse_ts:
                          isPaypal && acompteDateModal.time
                            ? new Date(`${acompteDateModal.date}T${acompteDateModal.time}:00`).toISOString()
                            : null,
                      });
                      setAcompteDateModal(null);
                      checkBilletHossamReminder();
                    }}
                    className="rounded-md bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
                  >
                    Valider
                  </button>
                  <button
                    onClick={() => setAcompteDateModal(null)}
                    className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-50"
                  >
                    Annuler
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {showSoldeCompletPopup && !soldeCompletConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-sm rounded-[6px] border border-[#eaeaea] bg-white p-6">
            <h2 className="font-heading mb-2 text-lg font-semibold text-[#171717]">
              🎉 Le solde est réglé
            </h2>
            <p className="mb-4 text-sm text-neutral-600">
              Ce client a fini de payer son solde ({euros(totalSejour)} €). Passer toutes ses
              activités en &quot;Payé&quot; ?
            </p>
            <div className="flex flex-col gap-1.5">
              {soldeCompletOptions.map((o) => (
                <button
                  key={o.key}
                  onClick={() => setSoldeCompletConfirm(o)}
                  className={`rounded-md border px-3 py-2 text-left text-sm font-medium hover:opacity-90 ${
                    o.key === "paye_mixte"
                      ? "border-neutral-300 text-neutral-600"
                      : MODE_TO_STATUT_KEY[modeSuggere || ""] === o.key
                        ? "border-[#171717] bg-[#171717] text-white"
                        : "border-neutral-200 text-neutral-700"
                  }`}
                >
                  {o.label}
                  {MODE_TO_STATUT_KEY[modeSuggere || ""] === o.key ? " (suggéré)" : ""}
                </button>
              ))}
            </div>
            <div className="mt-3 flex justify-end">
              <button
                onClick={() => setShowSoldeCompletPopup(false)}
                className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-50"
              >
                Plus tard
              </button>
            </div>
          </div>
        </div>
      )}

      {showSoldeCompletPopup &&
        soldeCompletConfirm &&
        (() => {
          const o = soldeCompletConfirm;
          return (
            <SoldePayeConfirmModal
              client={client}
              reservations={reservations}
              resaOptions={resaOptions}
              resaTarifs={resaTarifs}
              paiementsEtapes={paiementsEtapes}
              newLabel={o.label}
              title={`Confirmer "${o.label}"`}
              onCancel={() => setSoldeCompletConfirm(null)}
              onConfirm={(activiteIds) => {
                const r = reservationsActives(reservations)[0] || reservations[0];
                // Le solde_montant doit toujours figer le total séjour
                // au moment où on marque payé — sinon une activité
                // ajoutée plus tard grossit le total sans que rien ne
                // détecte que ce surplus n'a jamais été réglé (voir
                // paiementProgress dans resa.ts).
                onChange({
                  ...o.patch(r),
                  solde_montant: totalSejour,
                  reprise_montant: 0,
                  reprise_mode: "",
                  reprise_activite_id: null,
                  reprise_activite_ids: [],
                  reprise_mixte_eur: 0,
                  reprise_mixte_egp: 0,
                });
                activiteIds.forEach((id) => onUpdateReservation(id, { paiement_statut: o.key }));
                setSoldeCompletConfirm(null);
                setShowSoldeCompletPopup(false);
              }}
            />
          );
        })()}

      {billetHossamReminder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-sm rounded-[6px] border border-[#eaeaea] bg-white p-6">
            <h2 className="font-heading mb-2 text-lg font-semibold text-[#171717]">
              ✈ Billet d&apos;avion à traiter
            </h2>
            <p className="mb-4 text-sm text-neutral-600">
              Ce client a un billet d&apos;avion : prévenez Hossam que l&apos;acompte a été payé
              et qu&apos;il peut réserver le billet d&apos;avion.
            </p>
            <div className="flex flex-col gap-2">
              <button
                onClick={async () => {
                  const r = billetHossamReminder;
                  try {
                    await navigator.clipboard.writeText(hossamBilletMessage(r, client));
                    setCopiedHossamReminder(true);
                    setTimeout(() => setCopiedHossamReminder(false), 1500);
                  } catch {
                    // clipboard indisponible, ignorer
                  }
                  onUpdateReservation(r.id, {
                    billet_etape: "attente_hossam",
                    billet_demande_envoyee_le: r.billet_demande_envoyee_le || todayStr(),
                  });
                  setBilletHossamReminder(null);
                }}
                className="rounded-md bg-[#171717] px-3 py-2 text-sm font-medium text-white hover:opacity-90"
              >
                {copiedHossamReminder ? "Copié ✓" : "Copier la demande pour Hossam"}
              </button>
              <button
                onClick={() => {
                  const r = billetHossamReminder;
                  onUpdateReservation(r.id, {
                    billet_etape: "attente_hossam",
                    billet_demande_envoyee_le: r.billet_demande_envoyee_le || todayStr(),
                  });
                  setBilletHossamReminder(null);
                }}
                className="rounded-md border border-neutral-300 px-3 py-2 text-sm text-neutral-600 hover:bg-neutral-50"
              >
                C&apos;est déjà fait
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


export function SuiviStep({
  client,
  reservations,
  avoirs,
  onAddAvoir,
  onUpdateAvoir,
  onDeleteAvoir,
  onUpdateReservation,
  onOpenReservation,
  isDirection = false,
  incidents,
  onResolveIncident,
}: StepProps & {
  reservations: Reservation[];
  avoirs: Avoir[];
  onAddAvoir: (patch?: Partial<Avoir>) => Promise<boolean>;
  onUpdateAvoir: (id: string, patch: Partial<Avoir>) => void;
  onDeleteAvoir: (id: string) => void;
  onUpdateReservation: (id: string, patch: Partial<Reservation>) => void;
  // Depuis une ligne "Historique des modifications" concernant une activité
  // — ouvre directement cette activité dans Activités au lieu de laisser
  // l'employée la rechercher à la main.
  onOpenReservation?: (id: string) => void;
  isDirection?: boolean;
  incidents: Incident[];
  onResolveIncident: (id: string, statut: "Ouvert" | "Résolu") => void;
}) {
  const supabase = createClient();
  const confirm = useConfirm();
  const toast = useToast();
  const [remboursements, setRemboursements] = useState<Remboursement[]>([]);
  const [verifications, setVerifications] = useState<Verification[]>([]);
  const [monNom, setMonNom] = useState("");
  const [expandedRembId, setExpandedRembId] = useState<string | null>(null);
  const [marquerRembourseId, setMarquerRembourseId] = useState<string | null>(null);
  const [expandedAvoirId, setExpandedAvoirId] = useState<string | null>(null);
  const [activityLog, setActivityLog] = useState<ActivityLogEntry[]>([]);
  const [transformerRembId, setTransformerRembId] = useState<string | null>(null);
  const [montantTransforme, setMontantTransforme] = useState(0);

  useEffect(() => {
    (async () => {
      const [{ data: rembs }, { data: verifs }, { data: log }] = await Promise.all([
        supabase
          .from("remboursements")
          .select("*")
          .eq("client_id", client.id)
          .order("created_at", { ascending: true }),
        supabase
          .from("verifications")
          .select("*")
          .eq("client_id", client.id)
          .order("created_at", { ascending: true }),
        supabase
          .from("activity_log")
          .select("*")
          .eq("client_id", client.id)
          .order("created_at", { ascending: false })
          .limit(30),
      ]);
      setRemboursements((rembs as Remboursement[]) || []);
      setVerifications((verifs as Verification[]) || []);
      setActivityLog((log as ActivityLogEntry[]) || []);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client.id]);

  useEffect(() => {
    getCurrentUserNom(supabase).then(setMonNom);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addRemboursement = async () => {
    const { data, error } = await supabase
      .from("remboursements")
      .insert({ client_id: client.id })
      .select()
      .single();
    if (!error && data) {
      setRemboursements((prev) => [...prev, data as Remboursement]);
    } else {
      toast("Impossible d'ajouter le remboursement.");
    }
  };

  const updateRemboursement = async (id: string, patch: Partial<Remboursement>) => {
    setRemboursements((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    const { error } = await supabase.from("remboursements").update(patch).eq("id", id);
    if (error) toast("Échec de l'enregistrement.");
  };

  const deleteRemboursement = async (id: string) => {
    const ok = await confirm({
      message: "Retirer ce remboursement ? Cette action est irréversible.",
      confirmLabel: "Retirer",
      danger: true,
    });
    if (!ok) return;
    setRemboursements((prev) => prev.filter((r) => r.id !== id));
    const { error } = await supabase.from("remboursements").delete().eq("id", id);
    if (error) toast("Échec de la suppression.");
  };

  // Convertit tout ou partie d'un remboursement "En attente" en avoir —
  // reprend raison/activité/date pour ne rien perdre du contexte. Si le
  // montant transformé couvre tout le remboursement, celui-ci disparaît
  // (remplacé par l'avoir) ; sinon son montant est réduit d'autant.
  const transformerRembEnAvoir = async (r: Remboursement, montant: number) => {
    if (montant <= 0 || montant > r.montant) {
      toast("Montant invalide.");
      return;
    }
    const ok = await onAddAvoir({
      montant,
      montant_restant: montant,
      raison: r.raison,
      raison_autre: r.raison_autre,
      activite_id: r.activite_id,
      date_probleme: r.date_probleme,
    });
    if (!ok) return;
    if (montant >= r.montant) {
      setRemboursements((prev) => prev.filter((x) => x.id !== r.id));
      await supabase.from("remboursements").delete().eq("id", r.id);
      // Le remboursement disparaît entièrement au profit de l'avoir — sinon
      // "Reprogrammer cette activité" continue de chercher un remboursement
      // (annulation_remb_avoir resté sur "rembourse") alors que la table est
      // maintenant vide, et ne proposerait jamais de supprimer l'avoir créé
      // à sa place.
      if (r.activite_id) {
        onUpdateReservation(r.activite_id, { annulation_remb_avoir: "avoir" });
      }
    } else {
      updateRemboursement(r.id, { montant: r.montant - montant });
    }
    setTransformerRembId(null);
    toast(`${euros(montant)} € transformés en avoir.`);
  };

  // Signe avec le compte réellement connecté (comme getCurrentUserNom
  // partout ailleurs, ex. ClientDetail.tsx) plutôt qu'un champ texte libre
  // — jusqu'ici n'importe qui pouvait taper/laisser traîner n'importe quel
  // nom, y compris celui d'une autre employée (demande de Mélanie,
  // 2026-10-19 : "tout le monde ne doit pas signer Mélanie, uniquement moi").
  const addVerification = async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const nom = await getCurrentUserNom(supabase);
    if (!nom) {
      toast("Impossible d'identifier le compte connecté.");
      return;
    }
    const today = todayStr();
    const { data, error } = await supabase
      .from("verifications")
      .insert({
        client_id: client.id,
        nom,
        date: today,
        verifie_par_id: user?.id || null,
      })
      .select()
      .single();
    if (!error && data) {
      setVerifications((prev) => [...prev, data as Verification]);
    } else {
      toast("Impossible d'enregistrer la vérification.");
    }
  };

  const incidentsTries = [...incidents].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

  return (
    <div className="space-y-1.5">

      {incidentsTries.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-semibold text-[#171717]">Incidents / réclamations</h3>
          <div className="space-y-2">
            {incidentsTries.map((incident) => (
              <div
                key={incident.id}
                className={`rounded-md border px-3 py-2.5 ${
                  incident.statut === "Ouvert" ? "border-red-200 bg-red-50" : "border-neutral-200 bg-[#fafafa]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-medium text-[#171717]">{incident.titre}</p>
                  <span
                    className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      incident.statut === "Ouvert" ? "bg-red-100 text-red-700" : "bg-[#0F5C56]/10 text-[#0F5C56]"
                    }`}
                  >
                    {incident.statut}
                  </span>
                </div>
                {incident.details && (
                  <p className="mt-1 whitespace-pre-wrap text-xs text-neutral-600">{incident.details}</p>
                )}
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-neutral-400">
                  <span>
                    {fmtDate(incident.date_incident)}
                    {incident.par ? ` · ${incident.par}` : ""}
                  </span>
                  <button
                    onClick={() =>
                      onResolveIncident(incident.id, incident.statut === "Ouvert" ? "Résolu" : "Ouvert")
                    }
                    className="text-[#171717] hover:underline"
                  >
                    {incident.statut === "Ouvert" ? "Marquer résolu" : "Rouvrir"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#171717]">Remboursements</h3>
          <button
            onClick={addRemboursement}
            className="rounded-md bg-[#C9973E] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
          >
            + Ajouter un remboursement
          </button>
        </div>
        {remboursements.length === 0 && (
          <div className="text-sm text-neutral-400">Aucun remboursement.</div>
        )}
        <div className="space-y-4">
          {remboursements.map((r) => {
            const activiteLiee = reservations.find((res) => res.id === r.activite_id);
            const isExpanded = expandedRembId === r.id;
            return (
              <div key={r.id} className="rounded-md border border-neutral-200 bg-white shadow-sm">
                <RemboursementSummaryCard
                  r={r}
                  client={client}
                  activiteLiee={activiteLiee}
                  onClick={() => setExpandedRembId(r.id)}
                  actions={
                    <>
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedRembId(r.id);
                        }}
                        title="Modifier"
                        className="flex h-6 w-6 items-center justify-center rounded-full bg-neutral-100 text-neutral-500 hover:bg-neutral-200 hover:text-[#171717]"
                      >
                        ✎
                      </span>
                      {isDirection && (
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteRemboursement(r.id);
                          }}
                          title="Supprimer"
                          className="flex h-6 w-6 items-center justify-center rounded-full bg-neutral-100 text-red-500 hover:bg-red-50"
                        >
                          🗑
                        </span>
                      )}
                    </>
                  }
                />

                {isExpanded && (
                <div
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
                  onClick={() => setExpandedRembId(null)}
                >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-lg border border-neutral-200 bg-white p-5 shadow-xl"
                >
                <div className="mb-3 flex items-start justify-between gap-3">
                  <h3 className="font-heading text-base font-semibold text-[#171717]">Remboursement — {client.nom}</h3>
                  <button
                    type="button"
                    onClick={() => setExpandedRembId(null)}
                    className="text-neutral-400 hover:text-[#171717]"
                  >
                    ✕
                  </button>
                </div>
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Montant (€)">
                      <input
                        type="number"
                        min="0"
                        value={r.montant}
                        onChange={(e) =>
                          updateRemboursement(r.id, { montant: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="input"
                      />
                    </Field>
                    <Field label="Statut">
                      {r.statut === "Effectué" ? (
                        <div className="flex items-center gap-2">
                          <span className="input flex-1 bg-neutral-100 text-neutral-600">Effectué</span>
                          {isDirection && (
                            <button
                              type="button"
                              onClick={async () => {
                                // Repasser "En attente" annule d'un clic la
                                // preuve photo + date/heure d'un remboursement
                                // déjà vérifié — même garde-fou (Direction +
                                // confirmation) que la suppression, sinon
                                // n'importe qui pouvait effacer la trace d'un
                                // remboursement effectué sans laisser de trace.
                                const ok = await confirm({
                                  message:
                                    "Repasser ce remboursement en attente ? La preuve photo et la date/heure enregistrées seront effacées.",
                                  confirmLabel: "Repasser en attente",
                                  danger: true,
                                });
                                if (!ok) return;
                                updateRemboursement(r.id, {
                                  statut: "En attente",
                                  date_remboursement: null,
                                  date_remboursement_ts: null,
                                  preuve_photo_path: null,
                                });
                              }}
                              className="text-xs text-neutral-500 hover:underline"
                            >
                              Annuler
                            </button>
                          )}
                        </div>
                      ) : (
                        // Même passage obligé que Suivis > Remboursements
                        // (photo justificative + infos de paiement complètes)
                        // — un simple menu déroulant permettait avant de
                        // marquer "Effectué" sans aucune preuve ni email
                        // PayPal/RIB renseigné.
                        <button
                          type="button"
                          onClick={() => setMarquerRembourseId(r.id)}
                          className="input w-full text-left text-[#8B4531] hover:bg-[#fafafa]"
                        >
                          En attente — marquer effectué…
                        </button>
                      )}
                    </Field>
                  </div>

                  {r.statut !== "Effectué" && (
                    <div className="rounded-md bg-[#fafafa] p-3">
                      {transformerRembId === r.id ? (
                        <div className="flex items-end gap-2">
                          <Field label="Montant à transformer en avoir (€)">
                            <input
                              type="number"
                              value={montantTransforme}
                              onChange={(e) => setMontantTransforme(Number(e.target.value))}
                              className="input"
                            />
                          </Field>
                          <button
                            type="button"
                            onClick={() => transformerRembEnAvoir(r, montantTransforme)}
                            className="rounded-md bg-[#0F5C56] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
                          >
                            Confirmer
                          </button>
                          <button
                            type="button"
                            onClick={() => setTransformerRembId(null)}
                            className="text-sm text-neutral-500 hover:underline"
                          >
                            Annuler
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setMontantTransforme(r.montant);
                            setTransformerRembId(r.id);
                          }}
                          className="text-sm font-medium text-[#8B4531] hover:underline"
                        >
                          ↔ Transformer (tout ou partie) en avoir
                        </button>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Raison">
                      <select
                        value={r.raison}
                        onChange={(e) => updateRemboursement(r.id, { raison: e.target.value })}
                        className="input"
                      >
                        {RAISONS_REMBOURSEMENT.map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    </Field>
                    {r.raison === "Autre" && (
                      <Field label="Préciser la raison">
                        <input
                          value={r.raison_autre}
                          onChange={(e) =>
                            updateRemboursement(r.id, { raison_autre: e.target.value })
                          }
                          className="input"
                        />
                      </Field>
                    )}
                    {r.raison === "Dédommagement" && isDirection && (
                      <Field label="Pris en charge par">
                        <select
                          value={r.prise_en_charge}
                          onChange={(e) =>
                            updateRemboursement(r.id, {
                              prise_en_charge: e.target.value as "agence" | "prestataire",
                            })
                          }
                          className="input"
                        >
                          <option value="prestataire">Prestataire (neutre pour l&apos;agence)</option>
                          <option value="agence">Agence (coût réel, réduit la marge)</option>
                        </select>
                      </Field>
                    )}
                  </div>

                  <Field label="Détails — pourquoi ce remboursement ?">
                    <textarea
                      value={r.details}
                      onChange={(e) => updateRemboursement(r.id, { details: e.target.value })}
                      placeholder="Explique en détail ce qui s'est passé et ce qui justifie le remboursement…"
                      rows={3}
                      className="input"
                    />
                  </Field>

                  <div className="grid grid-cols-2 gap-3 rounded-md bg-[#fafafa] p-3">
                    <Field label="Activité concernée">
                      <select
                        value={r.activite_id ?? ""}
                        onChange={(e) =>
                          updateRemboursement(r.id, { activite_id: e.target.value || null })
                        }
                        className="input"
                      >
                        <option value="">Non liée</option>
                        {reservations.map((res) => (
                          <option key={res.id} value={res.id}>
                            {res.nom_activite || "Activité sans nom"}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Date de l'activité">
                      <div className="input flex items-center bg-neutral-100 text-neutral-500">
                        {activiteLiee?.date_debut ? fmtDate(activiteLiee.date_debut) : "—"}
                      </div>
                    </Field>
                    <Field label="Date de l'annulation">
                      <input
                        type="date"
                        value={r.date_probleme ?? ""}
                        onChange={(e) => {
                          const v = e.target.value || null;
                          if (anneeDatePlausible(v)) updateRemboursement(r.id, { date_probleme: v });
                        }}
                        className="input"
                      />
                    </Field>
                    <Field label="Date du remboursement">
                      <input
                        type="date"
                        value={r.date_remboursement ?? ""}
                        onChange={(e) => {
                          const v = e.target.value || null;
                          if (anneeDatePlausible(v)) updateRemboursement(r.id, { date_remboursement: v });
                        }}
                        className="input"
                      />
                    </Field>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Mode de remboursement">
                      <select
                        value={r.mode}
                        onChange={(e) => updateRemboursement(r.id, { mode: e.target.value })}
                        className="input"
                      >
                        {MODES_PAIEMENT.map((m) => (
                          <option key={m}>{m}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Fait par">
                      <input
                        value={r.par}
                        onChange={(e) => updateRemboursement(r.id, { par: e.target.value })}
                        className="input"
                      />
                    </Field>
                    {r.mode === "PayPal" && (
                      <Field label="Adresse PayPal du client">
                        <input
                          value={r.paypal_email}
                          onChange={(e) =>
                            updateRemboursement(r.id, { paypal_email: e.target.value })
                          }
                          placeholder="prenom.nom@email.com"
                          className="input"
                        />
                      </Field>
                    )}
                    {r.mode === "Virement bancaire" && (
                      <Field label="RIB">
                        <RibScreenshotUpload
                          path={r.rib_photo_path}
                          onChange={(path) => updateRemboursement(r.id, { rib_photo_path: path })}
                        />
                      </Field>
                    )}
                  </div>
                </div>
                </div>
                </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {marquerRembourseId &&
        (() => {
          const cible = remboursements.find((r) => r.id === marquerRembourseId);
          if (!cible) return null;
          const infosManquantes =
            cible.mode === "PayPal" && !cible.paypal_email
              ? "Adresse PayPal manquante"
              : cible.mode === "Virement bancaire" && !cible.rib_photo_path
                ? "RIB manquant"
                : cible.raison === "Autre" && !cible.raison_autre.trim()
                  ? "Raison « Autre » à préciser"
                  : undefined;
          return (
            <MarquerRembourseModal
              clientNom={client.nom || "Sans nom"}
              montantTotal={cible.montant}
              nbRemboursements={1}
              infosManquantes={infosManquantes}
              onClose={() => setMarquerRembourseId(null)}
              onConfirm={async (photoPath) => {
                const nowIso = new Date().toISOString();
                updateRemboursement(cible.id, {
                  statut: "Effectué",
                  date_remboursement: localDateStr(new Date()),
                  date_remboursement_ts: nowIso,
                  preuve_photo_path: photoPath,
                });
                setMarquerRembourseId(null);
              }}
            />
          );
        })()}

      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#171717]">
            Avoirs <span className="font-normal text-neutral-500">— à utiliser pendant le séjour</span>
          </h3>
          <button
            onClick={() => onAddAvoir()}
            className="rounded-md bg-[#C9973E] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
          >
            + Ajouter un avoir
          </button>
        </div>
        {avoirs.length === 0 && <div className="text-sm text-neutral-400">Aucun avoir.</div>}
        <div className="space-y-3">
          {avoirs.map((a) => {
            const isExpandedAvoir = expandedAvoirId === a.id;
            const activiteLieeAvoir = reservations.find((res) => res.id === a.activite_id);
            const motifAvoir =
              activiteLieeAvoir?.annulation_raison || (a.raison === "Autre" ? a.raison_autre : a.raison) || "—";
            return (
            <div key={a.id} className="rounded-md border border-neutral-200 bg-white shadow-sm">
              <button
                type="button"
                onClick={() => setExpandedAvoirId(a.id)}
                className="flex w-full items-start justify-between gap-3 p-3 text-left hover:bg-[#fafafa]"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="text-sm font-medium text-[#171717]">{client.nom || "Sans nom"} — Avoir</p>
                  {activiteLieeAvoir && (
                    <p className="text-xs text-neutral-600">
                      Activité annulée ({ANNULATION_TYPE_PAR[activiteLieeAvoir.annulation_type] || "par le client"}) :{" "}
                      {activiteLieeAvoir.nom_activite || "Activité sans nom"}
                    </p>
                  )}
                  <p className="text-xs text-neutral-500">
                    Date prévue de l&apos;activité :{" "}
                    {activiteLieeAvoir?.date_debut ? fmtDate(activiteLieeAvoir.date_debut) : "—"}
                    {" — "}Date et heure d&apos;annulation : {fmtDateTime(a.created_at)}
                  </p>
                  <p className="text-xs text-neutral-500">Motif : {motifAvoir}</p>
                  {a.utilise_sur && (
                    <p className="text-xs font-medium text-[#0F5C56]">Utilisé sur : {a.utilise_sur}</p>
                  )}
                  {activiteLieeAvoir?.annulation_type === "client" && activiteLieeAvoir.annulation_delai_raison && (
                    <p
                      className={`text-xs font-medium ${
                        activiteLieeAvoir.annulation_delai_raison.includes("remboursable") &&
                        !activiteLieeAvoir.annulation_delai_raison.includes("non remboursable")
                          ? "text-emerald-600"
                          : "text-orange-600"
                      }`}
                    >
                      {activiteLieeAvoir.annulation_delai_raison.includes("remboursable") &&
                      !activiteLieeAvoir.annulation_delai_raison.includes("non remboursable")
                        ? `✅ ${activiteLieeAvoir.annulation_delai_raison} (selon la règle du catalogue)`
                        : `⚠️ ${activiteLieeAvoir.annulation_delai_raison} — exceptionnel/partiel, vérifié avec Hossam`}
                    </p>
                  )}
                  {client.date_fin && todayStr() > client.date_fin && Number(a.montant_restant) > 0 ? (
                    <p className="text-xs font-medium text-red-600">
                      ⚠️ Expiré depuis le {fmtDate(client.date_fin)} (fin de séjour) — ne peut plus être utilisé
                    </p>
                  ) : (
                    <p className="text-xs text-neutral-400">
                      À utiliser jusqu&apos;au {client.date_fin ? fmtDate(client.date_fin) : "—"} (fin de séjour)
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <span className="font-heading text-lg font-bold text-orange-600">
                    {euros(a.montant_restant)} € <span className="text-xs font-normal text-neutral-400">/ {euros(a.montant)} €</span>
                  </span>
                  {Number(a.montant_restant) <= 0 && Number(a.montant) > 0 ? (
                    <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-[11px] font-medium text-neutral-600">
                      Entièrement utilisé
                    </span>
                  ) : Number(a.montant_restant) < Number(a.montant) ? (
                    <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-medium text-orange-700">
                      Partiellement utilisé
                    </span>
                  ) : client.date_fin && todayStr() > client.date_fin ? (
                    // Sinon un avoir jamais consommé mais déjà expiré
                    // s'affichait "Disponible" en vert juste à côté de
                    // l'avertissement rouge "Expiré" — contradiction pure.
                    <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-medium text-red-700">
                      Expiré
                    </span>
                  ) : (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                      Disponible
                    </span>
                  )}
                  <div className="flex gap-1">
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedAvoirId(a.id);
                      }}
                      title="Modifier"
                      className="flex h-6 w-6 items-center justify-center rounded-full bg-neutral-100 text-neutral-500 hover:bg-neutral-200 hover:text-[#171717]"
                    >
                      ✎
                    </span>
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteAvoir(a.id);
                      }}
                      title="Supprimer"
                      className="flex h-6 w-6 items-center justify-center rounded-full bg-neutral-100 text-red-500 hover:bg-red-50"
                    >
                      🗑
                    </span>
                  </div>
                </div>
              </button>
              {isExpandedAvoir && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
                onClick={() => setExpandedAvoirId(null)}
              >
              <div
                onClick={(e) => e.stopPropagation()}
                className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-lg border border-neutral-200 bg-white p-5 shadow-xl"
              >
              <div className="mb-3 flex items-start justify-between gap-3">
                <h3 className="font-heading text-base font-semibold text-[#171717]">Avoir — {client.nom}</h3>
                <button
                  type="button"
                  onClick={() => setExpandedAvoirId(null)}
                  className="text-neutral-400 hover:text-[#171717]"
                >
                  ✕
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Montant de l'avoir (€)">
                  {(() => {
                    const consomme = a.montant - a.montant_restant;
                    if (consomme > 0) {
                      // Un avoir déjà utilisé (même partiellement) ne se
                      // modifie plus — sinon on peut discrètement changer le
                      // montant d'origine d'un avoir déjà consommé sur une
                      // ou plusieurs activités, rendant son historique
                      // incohérent. Pour un vrai changement, en créer un
                      // nouveau.
                      return (
                        <>
                          <span className="input block bg-neutral-100 text-neutral-500">
                            {euros(a.montant)} €
                          </span>
                          <p className="mt-1 text-xs text-neutral-400">
                            Déjà {euros(consomme)} € utilisés — montant verrouillé. Crée un nouvel avoir si besoin.
                          </p>
                        </>
                      );
                    }
                    return (
                      <input
                        type="number"
                        value={a.montant}
                        onChange={(e) => {
                          const montant = Math.max(Number(e.target.value) || 0, 0);
                          onUpdateAvoir(a.id, { montant, montant_restant: montant });
                        }}
                        className="input"
                      />
                    );
                  })()}
                </Field>
                <Field label="Raison">
                  <select
                    value={a.raison}
                    onChange={(e) => onUpdateAvoir(a.id, { raison: e.target.value })}
                    className="input"
                  >
                    {RAISONS_REMBOURSEMENT.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </Field>
                {a.raison === "Autre" && (
                  <Field label="Préciser la raison">
                    <input
                      value={a.raison_autre}
                      onChange={(e) => onUpdateAvoir(a.id, { raison_autre: e.target.value })}
                      className="input"
                    />
                  </Field>
                )}
                <Field label="Activité liée">
                  <select
                    value={a.activite_id ?? ""}
                    onChange={(e) => onUpdateAvoir(a.id, { activite_id: e.target.value || null })}
                    className="input"
                  >
                    <option value="">Non liée</option>
                    {reservations.map((res) => (
                      <option key={res.id} value={res.id}>
                        {res.nom_activite || "Activité sans nom"}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Date du problème">
                  <input
                    type="date"
                    value={a.date_probleme ?? ""}
                    onChange={(e) => {
                      const v = e.target.value || null;
                      if (anneeDatePlausible(v)) onUpdateAvoir(a.id, { date_probleme: v });
                    }}
                    className="input"
                  />
                </Field>
                <div className="col-span-2">
                  <Field label="Utilisé sur (facultatif)">
                    <input
                      value={a.utilise_sur ?? ""}
                      onChange={(e) => onUpdateAvoir(a.id, { utilise_sur: e.target.value })}
                      placeholder="Ex. : 25 € sur le transfert hôtel Sheraton"
                      className="input"
                    />
                  </Field>
                  <p className="mt-1 text-xs text-neutral-400">
                    Affiché sur la carte de l&apos;activité annulée qui a généré cet avoir.
                  </p>
                </div>
              </div>
              </div>
              </div>
              )}
            </div>
            );
          })}
        </div>
      </div>

      <div>
        <h3 className="mb-2 text-sm font-semibold text-[#171717]">Vérification du dossier</h3>
        <div className="flex gap-2">
          <button
            onClick={addVerification}
            className="whitespace-nowrap rounded-md bg-[#C9973E] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
          >
            Vérifié — signer {monNom || "…"}
          </button>
        </div>
        {verifications.length === 0 && (
          <div className="mt-2 text-sm text-neutral-400">Pas encore vérifié.</div>
        )}
        <div className="mt-2 space-y-1">
          {verifications.map((v) => (
            <div key={v.id} className="text-sm text-neutral-600">
              ✓ Vérifié par <strong>{v.nom}</strong> le {fmtDate(v.date)}
            </div>
          ))}
        </div>
      </div>

      <div className="flex justify-end">
        <details className="group w-fit max-w-full text-right">
          <summary className="cursor-pointer list-none text-xs text-neutral-400 hover:text-neutral-600">
            <span className="inline-flex items-center gap-1">
              Historique des modifications
              <svg
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                className="h-3 w-3 transition-transform group-open:rotate-180"
              >
                <path d="M5 7.5 10 12.5 15 7.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          </summary>
          <div className="mt-2 max-h-64 w-72 overflow-y-auto rounded-md border border-[#eaeaea] bg-white text-left">
            {activityLog.length === 0 ? (
              <div className="p-3 text-sm text-neutral-400">Aucune activité enregistrée.</div>
            ) : (
              activityLog.map((entry, i) => (
                <div
                  key={entry.id}
                  className={`flex items-start gap-2 px-3 py-2 text-xs ${
                    i > 0 ? "border-t border-neutral-100" : ""
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full text-[10px] ${ACTION_STYLES[entry.action]}`}
                  >
                    {ACTION_ICONS[entry.action]}
                  </span>
                  <div className="min-w-0">
                    <p className="text-neutral-700">
                      <span className="font-medium text-[#171717]">
                        {entry.actor_email ? entry.actor_email.split("@")[0] : "quelqu'un"}
                      </span>{" "}
                      {entry.description || `${actionLabel(entry.action)} ${tableLabel(entry.table_name)}`}
                    </p>
                    <p className="text-[10px] text-neutral-400">
                      {fmtDateTime(entry.created_at)}
                      {entry.table_name === "reservations" && entry.action !== "delete" && onOpenReservation && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            const details = (e.currentTarget as HTMLElement).closest("details");
                            if (details) details.open = false;
                            onOpenReservation(entry.record_id);
                          }}
                          className="ml-2 font-medium text-[#8B4531] hover:underline"
                        >
                          Voir l&apos;activité
                        </button>
                      )}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </details>
      </div>

      <div className="rounded-md bg-[#fafafa]/50 p-3 text-sm text-neutral-600">
        {client.prochain_appel_date ? (
          <>
            📞 Prochain appel — {fmtDate(client.prochain_appel_date)}
            {client.prochain_appel_heure ? ` à ${client.prochain_appel_heure}` : ""}
          </>
        ) : (
          "Aucun appel programmé."
        )}
        <span className="ml-1 text-xs text-neutral-400">(géré depuis Suivis → Appels)</span>
      </div>
    </div>
  );
}
