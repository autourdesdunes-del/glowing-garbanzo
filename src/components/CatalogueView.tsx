"use client";

import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import CatalogueFlyerStage from "@/components/CatalogueFlyer";
import {
  CatalogueFaq,
  CatalogueItem,
  CatalogueJour,
  CatalogueOption,
  CatalogueTarif,
  CatalogueTransfertTarif,
} from "@/lib/types";
import {
  A_PREVOIR_PRESETS,
  CATALOGUE_CATEGORIES,
  CATALOGUE_TAGS_PRESETS,
    CHAMPS_REQUIS_PRESETS,
  DUREE_OPTIONS,
  DUREE_OPTIONS_TRANSFERT,
  GUIDE_OPTIONS,
  INCLUS_PRESETS,
  JOURS_SEMAINE,
  NON_INCLUS_PRESETS,
  REGLES_ANNULATION,
  TYPE_MODIFICATION_OPTIONS,
  VEHICULES_TRANSFERT,
  ZONES_TRANSFERT,
} from "@/lib/constants";
import { Field } from "@/components/client-steps";
import PhotoUpload from "@/components/PhotoUpload";
import FlyerPickupUpload from "@/components/FlyerPickupUpload";
import CatalogueModificationRequestModal from "@/components/CatalogueModificationRequestModal";
import { useToast } from "@/components/ToastProvider";
import { chevalOuChameauMot, isChevalOuChameau } from "@/lib/resa";
import { euros, isMontgolfiereActivity, isQuadActivity, isSpaActivity, JOUR_ABREV } from "@/lib/catalogueFormat";
import { IconAdulte, IconBag, IconBebe, IconCheck, IconCross, IconEnfant, IconGuide, IconPin, IconTag, RowIcon } from "@/components/catalogue/CatalogueIcons";
import {
  AvailabilityCalendar,
  CardPhoto,
  ChipMultiSelect,
  InfoRow,
  PriceSummary,
  ViewToggle,
} from "@/components/catalogue/CataloguePrimitives";

export default function CatalogueView({
  items: itemsAll,
  onAdd,
  onUpdate,
  onReorder,
  onDelete,
  onDuplicate,
  tarifs,
  onAddTarif,
  onUpdateTarif,
  onDeleteTarif,
  transfertTarifs,
  onAddTransfertTarif,
  onUpdateTransfertTarif,
  onDeleteTransfertTarif,
  options,
  onAddOption,
  onUpdateOption,
  onDeleteOption,
  faq,
  onAddFaq,
  onUpdateFaq,
  onDeleteFaq,
  jours,
  onAddJour,
  onUpdateJour,
  onDeleteJour,
  onMoveJour,
  topVenteIds,
  topRentabiliteIds,
  canSeeMargins,
}: {
  items: CatalogueItem[];
  onAdd: () => void;
  onUpdate: (id: string, patch: Partial<CatalogueItem>) => void;
  onReorder: (draggedId: string, targetId: string) => void;
  onDelete: (id: string) => void;
  onDuplicate: (item: CatalogueItem) => void;
  tarifs: Record<string, CatalogueTarif[]>;
  onAddTarif: (catalogueItemId: string) => void;
  onUpdateTarif: (catalogueItemId: string, tarifId: string, patch: Partial<CatalogueTarif>) => void;
  onDeleteTarif: (catalogueItemId: string, tarifId: string) => void;
  transfertTarifs: Record<string, CatalogueTransfertTarif[]>;
  onAddTransfertTarif: (catalogueItemId: string) => void;
  onUpdateTransfertTarif: (
    catalogueItemId: string,
    tarifId: string,
    patch: Partial<CatalogueTransfertTarif>
  ) => void;
  onDeleteTransfertTarif: (catalogueItemId: string, tarifId: string) => void;
  options: Record<string, CatalogueOption[]>;
  onAddOption: (catalogueItemId: string) => void;
  onUpdateOption: (catalogueItemId: string, optionId: string, patch: Partial<CatalogueOption>) => void;
  onDeleteOption: (catalogueItemId: string, optionId: string) => void;
  faq: Record<string, CatalogueFaq[]>;
  onAddFaq: (catalogueItemId: string) => void;
  onUpdateFaq: (catalogueItemId: string, faqId: string, patch: Partial<CatalogueFaq>) => void;
  onDeleteFaq: (catalogueItemId: string, faqId: string) => void;
  jours: Record<string, CatalogueJour[]>;
  onAddJour: (catalogueItemId: string) => void;
  onUpdateJour: (catalogueItemId: string, jourId: string, patch: Partial<CatalogueJour>) => void;
  onDeleteJour: (catalogueItemId: string, jourId: string) => void;
  onMoveJour: (catalogueItemId: string, jourId: string, direction: -1 | 1) => void;
  topVenteIds: Set<string>;
  topRentabiliteIds: Set<string>;
  canSeeMargins: boolean;
}) {
  const supabase = useMemo(() => createClient(), []);
  const toast = useToast();
  const [categoryFilter, setCategoryFilter] = useState<string>("Toutes");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [selectedActivityId, setSelectedActivityId] = useState<string | null>(null);
  // "✎ Modifier" sur une activité déjà validée doit juste ouvrir son
  // formulaire d'édition — avant ce correctif, il faisait passer
  // valide:false en base, ce qui masquait aussitôt l'activité de tout le
  // catalogue réservable (pour toute l'équipe) tant que personne ne
  // recliquait explicitement "Valider cette activité", même pour un simple
  // changement d'info logistique jamais allé au bout.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [tagViewMode, setTagViewMode] = useState<"cards" | "rows">("cards");
  const [activityViewMode, setActivityViewMode] = useState<"cards" | "rows">("cards");
  const [newInclus, setNewInclus] = useState<Record<string, string>>({});
  const [newNonInclus, setNewNonInclus] = useState<Record<string, string>>({});
  const [newAPrevoir, setNewAPrevoir] = useState<Record<string, string>>({});
  const [newTag, setNewTag] = useState<Record<string, string>>({});
  const [newChampsRequis, setNewChampsRequis] = useState<Record<string, string>>({});
  const [searchQuery, setSearchQuery] = useState("");
  const [draggedId, setDraggedId] = useState<string | null>(null);
  // Le glisser-déposer normal se marie mal avec un clic simple sur le même
  // élément (un léger mouvement de souris pendant le clic déclenche un
  // drag au lieu d'ouvrir la fiche) — d'où ce mode dédié, explicite, plutôt
  // que rendre chaque carte/ligne draggable en permanence.
  const [reorderMode, setReorderMode] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);
  const [flyerItem, setFlyerItem] = useState<CatalogueItem | null>(null);
  // Réordonner le catalogue est réservé à la Direction — l'ordre choisi
  // pilote aussi bien cet affichage que la liste de choix de l'assistant
  // "Ajouter une activité" côté équipe.
  const canReorder = canSeeMargins;
  // Le catalogue n'est modifiable que par la Direction — l'équipe le
  // consulte en lecture seule et ne voit que les activités validées (les
  // brouillons n'ont pas leur place dans un usage client/réservation).
  const items = canSeeMargins ? itemsAll : itemsAll.filter((a) => a.valide);

  const submitModificationRequest = async (payload: {
    catalogueItemIds: string[];
    typeModification: (typeof TYPE_MODIFICATION_OPTIONS)[number];
    autreDetail: string;
    explication: string;
  }) => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    const { data: prof } = await supabase
      .from("profiles")
      .select("prenom, email")
      .eq("id", user.id)
      .single();
    const demandeurNom = prof?.prenom || (prof?.email || "").split("@")[0] || "Quelqu'un de l'équipe";
    const noms = payload.catalogueItemIds
      .map((id) => itemsAll.find((a) => a.id === id)?.nom)
      .filter((n): n is string => !!n);
    const { error } = await supabase.from("catalogue_modification_requests").insert({
      catalogue_item_ids: payload.catalogueItemIds,
      catalogue_item_noms: noms,
      type_modification: payload.typeModification,
      autre_detail: payload.autreDetail,
      explication: payload.explication,
      demandeur_id: user.id,
      demandeur_nom: demandeurNom,
    });
    if (error) {
      toast("Échec de l'envoi de la demande.");
      return;
    }
    toast("Demande envoyée à la Direction.");
    setRequestOpen(false);
  };

  const allTags = Array.from(
    new Set([...CATALOGUE_TAGS_PRESETS, ...items.flatMap((a) => a.tags || [])])
  );
  const tagCounts = allTags.map((tag) => ({
    tag,
    count: items.filter((a) => (a.tags || []).includes(tag)).length,
  }));
  const sansCategorieCount = items.filter((a) => !(a.tags && a.tags.length)).length;
  const filtered = items
    .filter((a) => categoryFilter === "Toutes" || a.categorie === categoryFilter)
    .filter((a) => {
      if (!selectedTag || selectedTag === "__ALL__") return true;
      if (selectedTag === "__SANS__") return !(a.tags && a.tags.length);
      return (a.tags || []).includes(selectedTag);
    });
  const normalize = (s: string) =>
    (s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  const searchResults = searchQuery.trim()
    ? items.filter((a) => normalize(a.nom).includes(normalize(searchQuery)))
    : [];

  const toggleJour = (a: CatalogueItem, j: string) => {
    const jours = a.jours_disponibles || [];
    const has = jours.includes(j);
    onUpdate(a.id, {
      jours_disponibles: has ? jours.filter((d) => d !== j) : [...jours, j],
    });
  };

  const toggleListField = (
    a: CatalogueItem,
    field: "inclus_liste" | "non_inclus_liste" | "a_prevoir_liste" | "tags" | "champs_requis_liste",
    label: string
  ) => {
    const liste = a[field] || [];
    const has = liste.includes(label);
    onUpdate(a.id, {
      [field]: has ? liste.filter((d) => d !== label) : [...liste, label],
    });
  };

  const addCustomListField = (
    a: CatalogueItem,
    field: "inclus_liste" | "non_inclus_liste" | "a_prevoir_liste" | "tags" | "champs_requis_liste",
    value: string,
    clear: () => void
  ) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    const liste = a[field] || [];
    if (!liste.includes(trimmed)) onUpdate(a.id, { [field]: [...liste, trimmed] });
    clear();
  };

  const renderBrouillon = (a: CatalogueItem) => (
    <div className="rounded-[6px] border border-[#f5a623]/40 bg-white p-4">
              <div className="mb-3 flex items-center justify-between">
                {a.valide ? (
                  <span className="rounded-full bg-[#0070f3]/10 px-3 py-1 text-xs text-[#0070f3]">
                    ✎ Édition
                  </span>
                ) : (
                  <span className="rounded-full bg-[#f5a623]/20 px-3 py-1 text-xs text-[#666666]">
                    ✎ Brouillon
                  </span>
                )}
                {a.valide ? (
                  <button
                    onClick={() => setEditingId(null)}
                    className="rounded-md bg-[#171717] px-3 py-1.5 text-sm text-white hover:opacity-90"
                  >
                    ✓ Terminer
                  </button>
                ) : (
                  <button
                    onClick={() => onUpdate(a.id, { valide: true })}
                    className="rounded-md bg-[#171717] px-3 py-1.5 text-sm text-white hover:opacity-90"
                  >
                    ✓ Valider cette activité
                  </button>
                )}
              </div>

              <div className="mb-2 flex items-center gap-2">
                <input
                  placeholder="Nom de l'activité"
                  value={a.nom}
                  onChange={(e) => onUpdate(a.id, { nom: e.target.value })}
                  className="input flex-1"
                />
                <button
                  onClick={() => onDuplicate(a)}
                  className="text-xs text-[#171717] hover:underline"
                >
                  Dupliquer
                </button>
                <button
                  onClick={() => onDelete(a.id)}
                  className="text-xs text-red-600 hover:underline"
                >
                  Retirer
                </button>
              </div>

              <div className="mb-3">
                <Field label="Nom affiché sur le site (vide = reprend le nom interne ci-dessus)">
                  <input
                    placeholder={a.nom}
                    value={a.nom_affichage}
                    onChange={(e) => onUpdate(a.id, { nom_affichage: e.target.value })}
                    className="input w-full"
                  />
                </Field>
              </div>

              <div className="mb-3">
                <Field label="Description (pour une employée qui ne connaît pas l'activité)">
                  <textarea
                    value={a.description}
                    onChange={(e) => onUpdate(a.id, { description: e.target.value })}
                    placeholder="Explique en quelques phrases ce que c'est, comment ça se passe, ce qui rend l'activité intéressante…"
                    className="input min-h-[90px] resize-y"
                  />
                </Field>
              </div>

              <div className="mb-3">
                <Field label="Programme complet">
                  <textarea
                    value={a.programme}
                    onChange={(e) => onUpdate(a.id, { programme: e.target.value })}
                    placeholder={"ex. 8h Départ hôtel\n10h Arrivée au site\n12h Déjeuner\n…"}
                    className="input min-h-[110px] resize-y"
                  />
                </Field>
              </div>

              <div className="mb-3">
                <p className="mb-1 text-sm font-medium text-neutral-700">
                  Programme jour par jour (circuits sur plusieurs jours)
                </p>
                <p className="mb-1.5 text-xs text-neutral-400">
                  Pour un circuit comme Le Caire 2 jours ou Abu Simbel — laisse vide si
                  l&apos;activité tient dans le champ &quot;Programme complet&quot; ci-dessus.
                </p>
                {[...(jours[a.id] || [])]
                  .sort((x, y) => x.ordre - y.ordre)
                  .map((j, idx, arr) => (
                    <div key={j.id} className="mb-2 rounded-md border border-neutral-200 p-2">
                      <div className="mb-1.5 flex items-center gap-2">
                        <span className="text-xs font-semibold text-neutral-500">
                          Jour {idx + 1}
                        </span>
                        <input
                          placeholder="Titre (ex. Arrivée au Caire)"
                          value={j.titre}
                          onChange={(e) => onUpdateJour(a.id, j.id, { titre: e.target.value })}
                          className="input flex-1"
                        />
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => onMoveJour(a.id, j.id, -1)}
                          className="text-neutral-500 disabled:opacity-30"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          disabled={idx === arr.length - 1}
                          onClick={() => onMoveJour(a.id, j.id, 1)}
                          className="text-neutral-500 disabled:opacity-30"
                        >
                          ↓
                        </button>
                        <button
                          onClick={() => onDeleteJour(a.id, j.id)}
                          className="text-red-600"
                        >
                          ✕
                        </button>
                      </div>
                      <textarea
                        placeholder="Programme de ce jour…"
                        value={j.description}
                        onChange={(e) => onUpdateJour(a.id, j.id, { description: e.target.value })}
                        className="input min-h-[70px] resize-y"
                      />
                    </div>
                  ))}
                <button
                  onClick={() => onAddJour(a.id)}
                  className="rounded-md bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
                >
                  + Ajouter un jour
                </button>
              </div>

              <div className="mb-3">
                <p className="mb-1.5 text-sm font-medium text-neutral-700">
                  Jours où l&apos;activité a lieu
                </p>
                <div className="flex flex-wrap gap-2">
                  {JOURS_SEMAINE.map((j) => {
                    const active = (a.jours_disponibles || []).includes(j);
                    return (
                      <button
                        key={j}
                        type="button"
                        onClick={() => toggleJour(a, j)}
                        className={`rounded-full border px-3 py-1 text-xs font-medium ${
                          active
                            ? "border-[#171717] bg-[#171717] text-white"
                            : "border-neutral-300 text-neutral-600"
                        }`}
                      >
                        {j}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-xs text-neutral-400">
                  Le calendrier du mois (visible une fois l&apos;activité validée) surlignera
                  automatiquement en bleu toutes les dates correspondant aux jours cochés
                  ci-dessus.
                </p>
              </div>

              <div className="mb-3">
                <p className="mb-1.5 text-sm font-medium text-neutral-700">
                  Délai minimum de réservation en ligne
                </p>
                <div className="flex items-end gap-3">
                  <Field label="Jours avant le départ">
                    <input
                      type="number"
                      min={1}
                      max={14}
                      value={a.delai_reservation_jours}
                      onChange={(e) =>
                        onUpdate(a.id, { delai_reservation_jours: Number(e.target.value) })
                      }
                      className="input w-20"
                    />
                  </Field>
                  <Field label="Heure limite (heure d'Égypte)">
                    <select
                      value={a.delai_reservation_heure_limite}
                      onChange={(e) =>
                        onUpdate(a.id, {
                          delai_reservation_heure_limite: Number(e.target.value),
                        })
                      }
                      className="input w-28"
                    >
                      {Array.from({ length: 24 }, (_, h) => h).map((h) => (
                        <option key={h} value={h}>
                          {h}h
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <p className="mt-1.5 text-xs text-neutral-400">
                  Le site arrête de proposer le prochain jour possible après cette heure —
                  ex. 1 jour / 20h : réservable la veille jusqu&apos;à 20h, après quoi la
                  première date devient le surlendemain.
                </p>
              </div>

              <div className="mb-3">
                <label className="flex cursor-pointer items-center gap-2 text-sm text-neutral-700">
                  <input
                    type="checkbox"
                    checked={a.disponibilite_sur_demande}
                    onChange={(e) =>
                      onUpdate(a.id, { disponibilite_sur_demande: e.target.checked })
                    }
                  />
                  Disponibilité sur demande
                </label>
                <p className="mt-1.5 text-xs text-neutral-400">
                  Le client choisit librement sa date (dans la limite du délai ci-dessus) —
                  le site affiche une mention « disponibilité à vérifier » et la demande
                  arrive marquée « À confirmer – sur demande » dans Suivis &gt; Demandes du
                  site, sans jamais dire « réservation confirmée ».
                </p>
              </div>

              <div className="mb-3">
                <p className="mb-1.5 text-sm font-medium text-neutral-700">
                  Tags (pour trier le catalogue par thème)
                </p>
                <ChipMultiSelect
                  values={a.tags || []}
                  presets={CATALOGUE_TAGS_PRESETS}
                  onToggle={(label) => toggleListField(a, "tags", label)}
                  newValue={newTag[a.id] || ""}
                  onNewValueChange={(v) => setNewTag((prev) => ({ ...prev, [a.id]: v }))}
                  onAddCustom={() =>
                    addCustomListField(a, "tags", newTag[a.id] || "", () =>
                      setNewTag((prev) => ({ ...prev, [a.id]: "" }))
                    )
                  }
                  placeholder="Autre thème…"
                />
              </div>

              <div className="mb-3">
                <p className="mb-1.5 text-sm font-medium text-neutral-700">Tarification</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => onUpdate(a.id, { tarif_mode: "personne" })}
                    className={`rounded-full border px-3 py-1 text-xs font-medium ${
                      a.tarif_mode !== "groupe"
                        ? "border-[#171717] bg-[#171717] text-white"
                        : "border-neutral-300 text-neutral-600"
                    }`}
                  >
                    Par personne
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdate(a.id, { tarif_mode: "groupe" })}
                    className={`rounded-full border px-3 py-1 text-xs font-medium ${
                      a.tarif_mode === "groupe"
                        ? "border-[#C9973E] bg-[#C9973E] text-white"
                        : "border-neutral-300 text-neutral-600"
                    }`}
                  >
                    Forfait groupe
                  </button>
                </div>
                <p className="mt-1.5 text-xs text-neutral-400">
                  Forfait groupe : pour les activités comme un speedboat ou un yacht, où le prix
                  n&apos;est pas par personne mais un forfait de base pour un nombre de
                  personnes, plus un tarif par personne supplémentaire.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <Field label="Catégorie">
                  <select
                    value={a.categorie}
                    onChange={(e) => onUpdate(a.id, { categorie: e.target.value })}
                    className="input"
                  >
                    {CATALOGUE_CATEGORIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Durée">
                  <select
                    value={a.duree}
                    onChange={(e) => onUpdate(a.id, { duree: e.target.value })}
                    className="input"
                  >
                    {(a.categorie === "Transfert" ? DUREE_OPTIONS_TRANSFERT : DUREE_OPTIONS).map(
                      (d) => (
                        <option key={d || "vide"} value={d}>
                          {d || "—"}
                        </option>
                      )
                    )}
                  </select>
                </Field>
                <Field label="Disponibilités (précisions libres)">
                  <input
                    placeholder="ex. sauf jours fériés, sur réservation 48h avant…"
                    value={a.disponibilites}
                    onChange={(e) => onUpdate(a.id, { disponibilites: e.target.value })}
                    className="input"
                  />
                </Field>
                <Field label="Guide">
                  <select
                    value={a.guide}
                    onChange={(e) => onUpdate(a.id, { guide: e.target.value })}
                    className="input"
                  >
                    {GUIDE_OPTIONS.map((g) => (
                      <option key={g}>{g}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Règle d'annulation">
                  <select
                    value={a.regle_annulation}
                    onChange={(e) =>
                      onUpdate(a.id, {
                        regle_annulation: e.target.value as CatalogueItem["regle_annulation"],
                      })
                    }
                    className="input"
                  >
                    {REGLES_ANNULATION.map((r) => (
                      <option key={r.key} value={r.key}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="flex items-end pb-1.5">
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-neutral-700">
                    <input
                      type="checkbox"
                      checked={a.guide_francophone_sur_demande}
                      onChange={(e) =>
                        onUpdate(a.id, { guide_francophone_sur_demande: e.target.checked })
                      }
                    />
                    ⭐ Guide francophone sur demande
                  </label>
                </div>
                <div className="flex items-end pb-1.5">
                  <button
                    type="button"
                    onClick={() => onUpdate(a.id, { guide_egyptologue: !a.guide_egyptologue })}
                    className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                      a.guide_egyptologue
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "border-neutral-300 text-neutral-600 hover:border-blue-400"
                    }`}
                  >
                    ★ Guide francophone égyptologue
                  </button>
                </div>
                <div className="flex items-end gap-2 pb-1.5">
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-neutral-700">
                    <input
                      type="checkbox"
                      checked={a.guide_supplement}
                      onChange={(e) => onUpdate(a.id, { guide_supplement: e.target.checked })}
                    />
                    Guide en supplément
                  </label>
                  {a.guide_supplement && (
                    <input
                      type="number"
                      value={a.guide_supplement_prix}
                      onChange={(e) =>
                        onUpdate(a.id, { guide_supplement_prix: Number(e.target.value) })
                      }
                      className="input w-20"
                      placeholder="€"
                    />
                  )}
                </div>
                <div className="flex items-end gap-2 pb-1.5">
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-neutral-700">
                    <input
                      type="checkbox"
                      checked={a.supplement_solo_actif}
                      onChange={(e) => onUpdate(a.id, { supplement_solo_actif: e.target.checked })}
                    />
                    Supplément client seul (transfert organisé par l&apos;agence)
                  </label>
                  {a.supplement_solo_actif && (
                    <input
                      type="number"
                      value={a.supplement_solo_prix}
                      onChange={(e) =>
                        onUpdate(a.id, { supplement_solo_prix: Number(e.target.value) })
                      }
                      className="input w-20"
                      placeholder="€"
                    />
                  )}
                </div>
                {a.tarif_mode !== "groupe" ? (
                  <>
                    <Field label="PU adulte (€)">
                      <div className="flex gap-2">
                        <input
                          type="number"
                          value={a.pu_adulte}
                          onChange={(e) => onUpdate(a.id, { pu_adulte: Number(e.target.value) })}
                          className="input w-20"
                        />
                        <input
                          value={a.pu_adulte_age}
                          onChange={(e) => onUpdate(a.id, { pu_adulte_age: e.target.value })}
                          className="input min-w-[120px] flex-1"
                          placeholder="ex. 11 ans et +"
                        />
                      </div>
                    </Field>
                    {isSpaActivity(a) ? (
                      <Field label="Âge minimum">
                        <p className="mt-1.5 text-xs font-medium text-[#0F5C56]">
                          ℹ️ À partir de 10 ans uniquement
                        </p>
                      </Field>
                    ) : (
                      <Field label="PU enfant (€)">
                        <div className="flex gap-2">
                          <input
                            type="number"
                            value={a.pu_enfant}
                            onChange={(e) => onUpdate(a.id, { pu_enfant: Number(e.target.value) })}
                            className="input w-20"
                          />
                          <input
                            value={a.pu_enfant_age}
                            onChange={(e) => onUpdate(a.id, { pu_enfant_age: e.target.value })}
                            className="input min-w-[120px] flex-1"
                            placeholder="ex. 4 à 10 ans"
                          />
                        </div>
                        {isQuadActivity(a) && (
                          <p className="mt-1 text-xs font-medium text-red-600">
                            ⚠ Interdit aux enfants de moins de 6 ans
                          </p>
                        )}
                        {isMontgolfiereActivity(a) && (
                          <p className="mt-1 text-xs font-medium text-red-600">
                            ⚠ Montgolfière interdite aux enfants de moins de 7 ans
                          </p>
                        )}
                      </Field>
                    )}
                    {!isQuadActivity(a) && !isSpaActivity(a) && (
                      <Field label="PU bébé (€)">
                        <div className="flex gap-2">
                          <input
                            type="number"
                            value={a.pu_bebe}
                            onChange={(e) => onUpdate(a.id, { pu_bebe: Number(e.target.value) })}
                            className="input w-20"
                          />
                          <input
                            value={a.pu_bebe_age}
                            onChange={(e) => onUpdate(a.id, { pu_bebe_age: e.target.value })}
                            className="input min-w-[120px] flex-1"
                            placeholder="ex. 0 à 3 ans"
                          />
                        </div>
                      </Field>
                    )}
                    <Field label="PU accompagnateur (€)">
                      <div className="flex gap-2">
                          <input
                                  type="number"
                                  value={a.pu_accompagnateur}
                                  onChange={(e) => onUpdate(a.id, { pu_accompagnateur: Number(e.target.value) })}
                                  className="input w-20"
                                />
                          <input
                                  value={a.pu_accompagnateur_age}
                                  onChange={(e) => onUpdate(a.id, { pu_accompagnateur_age: e.target.value })}
                                  className="input min-w-[120px] flex-1"
                                  placeholder="ex. accompagnant non-plongeur"
                                />
                      </div>
                      {isChevalOuChameau(a.nom) && (
                        <p className="mt-1 text-xs text-[#8B4531]">
                          💡 Cheval/chameau : un enfant qui monte seul paie le tarif adulte (prix par
                          cheval/chameau) — mets ce tarif accompagnateur à 0 €, un enfant derrière un
                          adulte est compté ici mais ne paie rien.
                        </p>
                      )}
                    </Field>
                    <Field
                      label={
                        isMontgolfiereActivity(a)
                          ? "PU 4-7 ans, visites sans montgolfière (€)"
                          : "PU enfant 2-3 ans (€)"
                      }
                    >
                      <div className="flex gap-2">
                        <input
                          type="number"
                          value={a.pu_enfant_3ans}
                          onChange={(e) =>
                            onUpdate(a.id, { pu_enfant_3ans: Number(e.target.value) })
                          }
                          className="input w-20"
                        />
                        <input
                          value={a.pu_enfant_3ans_age}
                          onChange={(e) =>
                            onUpdate(a.id, { pu_enfant_3ans_age: e.target.value })
                          }
                          className="input min-w-[120px] flex-1"
                          placeholder={
                            isMontgolfiereActivity(a) ? "ex. 4 à 7 ans" : "ex. 2 à 3 ans"
                          }
                        />
                      </div>
                      {isMontgolfiereActivity(a) && (
                        <p className="mt-1 text-xs font-medium text-[#0F5C56]">
                          ℹ️ Les 0-3 ans ne paient rien et ne montent pas ; les 4-7 ans ne montent
                          pas non plus mais peuvent être du voyage à ce tarif.
                        </p>
                      )}
                    </Field>
                    <div className="col-span-3 rounded-md border border-neutral-200 p-3">
                      <p className="mb-2 text-sm font-medium text-neutral-700">
                        Haute saison (période récurrente chaque année, ex. Noël/Nouvel An)
                      </p>
                      <div className="grid grid-cols-4 gap-2">
                        <Field label="Début (MM-JJ)">
                          <input
                            value={a.haute_saison_debut}
                            onChange={(e) => onUpdate(a.id, { haute_saison_debut: e.target.value })}
                            placeholder="ex. 12-20"
                            className="input"
                          />
                        </Field>
                        <Field label="Fin (MM-JJ)">
                          <input
                            value={a.haute_saison_fin}
                            onChange={(e) => onUpdate(a.id, { haute_saison_fin: e.target.value })}
                            placeholder="ex. 01-07"
                            className="input"
                          />
                        </Field>
                        <Field label="PU adulte haute saison (€)">
                          <input
                            type="number"
                            value={a.haute_saison_pu_adulte}
                            onChange={(e) =>
                              onUpdate(a.id, { haute_saison_pu_adulte: Number(e.target.value) })
                            }
                            className="input"
                          />
                        </Field>
                        <Field label="PU enfant haute saison (€)">
                          <input
                            type="number"
                            value={a.haute_saison_pu_enfant}
                            onChange={(e) =>
                              onUpdate(a.id, { haute_saison_pu_enfant: Number(e.target.value) })
                            }
                            className="input"
                          />
                        </Field>
                      </div>
                      <p className="mt-1.5 text-xs text-neutral-400">
                        Laisse vide si cette activité n&apos;a pas de tarif haute saison. Si une date
                        choisie tombe dans cette période, l&apos;employée doit utiliser ce tarif — sinon
                        un message d&apos;erreur l&apos;empêche de continuer.
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <Field label="Prix forfait de base (€)">
                      <input
                        type="number"
                        value={a.prix_groupe_base}
                        onChange={(e) => onUpdate(a.id, { prix_groupe_base: Number(e.target.value) })}
                        className="input"
                      />
                    </Field>
                    <Field label="Nombre de personnes incluses">
                      <input
                        type="number"
                        min={0}
                        value={a.prix_groupe_base_pax}
                        onChange={(e) => onUpdate(a.id, { prix_groupe_base_pax: Number(e.target.value) })}
                        className="input"
                      />
                    </Field>
                    <Field label="Note tarif (si prix forfait à 0 = variable)">
                      <input
                        value={a.prix_groupe_note}
                        onChange={(e) => onUpdate(a.id, { prix_groupe_note: e.target.value })}
                        placeholder="ex. 25 €/quad, 110 €/buggy selon le nombre choisi"
                        className="input"
                      />
                    </Field>
                    <Field label="PU personne supp. (€)">
                      <div className="flex gap-2">
                        <input
                          type="number"
                          value={a.prix_groupe_extra1}
                          onChange={(e) => onUpdate(a.id, { prix_groupe_extra1: Number(e.target.value) })}
                          className="input w-20"
                        />
                        <input
                          value={a.prix_groupe_extra1_age}
                          onChange={(e) => onUpdate(a.id, { prix_groupe_extra1_age: e.target.value })}
                          className="input min-w-[120px] flex-1"
                          placeholder="ex. 11 ans et +"
                        />
                      </div>
                    </Field>
                    <Field label="PU enfant supp. (€)">
                      <div className="flex gap-2">
                        <input
                          type="number"
                          value={a.prix_groupe_extra_enfant}
                          onChange={(e) => onUpdate(a.id, { prix_groupe_extra_enfant: Number(e.target.value) })}
                          className="input w-20"
                        />
                        <input
                          value={a.prix_groupe_extra_enfant_age}
                          onChange={(e) => onUpdate(a.id, { prix_groupe_extra_enfant_age: e.target.value })}
                          className="input min-w-[120px] flex-1"
                          placeholder="ex. 4 à 10 ans"
                        />
                      </div>
                    </Field>
                    <Field label="PU bébé (€)">
                      <div className="flex gap-2">
                        <input
                          type="number"
                          value={a.pu_bebe}
                          onChange={(e) => onUpdate(a.id, { pu_bebe: Number(e.target.value) })}
                          className="input w-20"
                        />
                        <input
                          value={a.pu_bebe_age}
                          onChange={(e) => onUpdate(a.id, { pu_bebe_age: e.target.value })}
                          className="input min-w-[120px] flex-1"
                          placeholder="ex. 0 à 3 ans"
                        />
                      </div>
                    </Field>
                    <p className="col-span-3 text-xs text-neutral-400">
                      Ex. speedboat : forfait 150 € pour 2 personnes, puis 10 €/personne
                      supplémentaire. Ex. yacht : forfait 700 € pour 10 personnes, puis
                      10 €/adulte supp. et 5 €/enfant supp.
                    </p>
                  </>
                )}
                <div className="col-span-3">
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-neutral-700">
                    <input
                      type="checkbox"
                      checked={a.mis_en_avant}
                      onChange={(e) => onUpdate(a.id, { mis_en_avant: e.target.checked })}
                    />
                    Mettre en avant sur la page d&apos;accueil du site
                  </label>
                </div>
                <div className="col-span-3">
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-neutral-700">
                    <input
                      type="checkbox"
                      checked={a.decharge_requise}
                      onChange={(e) => onUpdate(a.id, { decharge_requise: e.target.checked })}
                    />
                    Décharge de responsabilité à signer sur place
                  </label>
                </div>
                <div className="col-span-3 rounded-md border border-neutral-200 p-3">
                  <p className="mb-2 text-sm font-medium text-neutral-700">
                    Options supplémentaires (vitrine)
                  </p>
                  <p className="mb-3 text-xs text-neutral-400">
                    Ex. "Spa privé" — nom, description, prix et unité.
                  </p>
                  <div className="space-y-3">
                    {a.options_supplementaires.map((opt, i) => (
                      <div key={i} className="rounded-md bg-neutral-50 p-3 space-y-2">
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={opt.nom}
                            onChange={(e) => {
                              const liste = [...a.options_supplementaires];
                              liste[i] = { ...opt, nom: e.target.value };
                              onUpdate(a.id, { options_supplementaires: liste });
                            }}
                            className="input flex-1"
                            placeholder="Nom (ex. Spa privé)"
                          />
                          <input
                            type="number"
                            min={0}
                            value={opt.prix}
                            onChange={(e) => {
                              const liste = [...a.options_supplementaires];
                              liste[i] = { ...opt, prix: Number(e.target.value) };
                              onUpdate(a.id, { options_supplementaires: liste });
                            }}
                            className="input w-24"
                            placeholder="€"
                          />
                          <select
                            value={opt.unite}
                            onChange={(e) => {
                              const liste = [...a.options_supplementaires];
                              liste[i] = {
                                ...opt,
                                unite: e.target.value as "par_personne" | "par_groupe",
                              };
                              onUpdate(a.id, { options_supplementaires: liste });
                            }}
                            className="input w-32"
                          >
                            <option value="par_personne">€/pers.</option>
                            <option value="par_groupe">€ (groupe)</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              const liste = a.options_supplementaires.filter((_, j) => j !== i);
                              onUpdate(a.id, { options_supplementaires: liste });
                            }}
                            className="text-xs text-red-600 hover:underline"
                          >
                            Supprimer
                          </button>
                        </div>
                        <input
                          type="text"
                          value={opt.description}
                          onChange={(e) => {
                            const liste = [...a.options_supplementaires];
                            liste[i] = { ...opt, description: e.target.value };
                            onUpdate(a.id, { options_supplementaires: liste });
                          }}
                          className="input w-full"
                          placeholder="Description courte"
                        />
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdate(a.id, {
                        options_supplementaires: [
                          ...a.options_supplementaires,
                          { nom: "", description: "", prix: 0, unite: "par_personne" },
                        ],
                      })
                    }
                    className="mt-3 text-sm text-neutral-600 hover:underline"
                  >
                    + Ajouter une option
                  </button>
                </div>
                <div className="col-span-3 rounded-md border border-neutral-200 p-3">
                  <p className="mb-2 text-sm font-medium text-neutral-700">
                    Créneaux proposés (vitrine)
                  </p>
                  <p className="mb-3 text-xs text-neutral-400">
                    N&apos;a d&apos;effet que si "Créneau souhaité" est dans les champs requis
                    ci-dessous.
                  </p>
                  <div className="flex gap-3">
                    {["Matin", "Début d'après-midi", "Fin d'après-midi"].map((c) => (
                      <label key={c} className="flex items-center gap-1.5 text-sm text-neutral-700">
                        <input
                          type="checkbox"
                          checked={a.creneaux_disponibles.includes(c)}
                          onChange={(e) => {
                            const liste = e.target.checked
                              ? [...a.creneaux_disponibles, c]
                              : a.creneaux_disponibles.filter((x) => x !== c);
                            onUpdate(a.id, { creneaux_disponibles: liste });
                          }}
                        />
                        {c}
                      </label>
                    ))}
                  </div>
                </div>
                <div className="col-span-3 rounded-md border border-neutral-200 p-3">
                  <p className="mb-2 text-sm font-medium text-neutral-700">
                    Suppléments par zone d&apos;hôtel (vitrine)
                  </p>
                  <p className="mb-3 text-xs text-neutral-400">
                    Laisse vide tant que le barème exact n&apos;est pas confirmé — rien ne
                    s&apos;affiche côté public tant qu&apos;aucune zone n&apos;est ajoutée.
                  </p>
                  <div className="space-y-2">
                    {Object.entries(a.supplements_zones).map(([zone, montant]) => (
                      <div key={zone} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={zone}
                          onChange={(e) => {
                            const { [zone]: ancien, ...reste } = a.supplements_zones;
                            onUpdate(a.id, {
                              supplements_zones: { ...reste, [e.target.value]: ancien },
                            });
                          }}
                          className="input flex-1"
                          placeholder="Zone (ex. Sahl Hasheesh)"
                        />
                        <input
                          type="number"
                          min={0}
                          value={montant}
                          onChange={(e) => {
                            onUpdate(a.id, {
                              supplements_zones: {
                                ...a.supplements_zones,
                                [zone]: Number(e.target.value),
                              },
                            });
                          }}
                          className="input w-24"
                          placeholder="€"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const { [zone]: _supprime, ...reste } = a.supplements_zones;
                            onUpdate(a.id, { supplements_zones: reste });
                          }}
                          className="text-xs text-red-600 hover:underline"
                        >
                          Supprimer
                        </button>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdate(a.id, {
                        supplements_zones: { ...a.supplements_zones, "": 0 },
                      })
                    }
                    className="mt-3 text-sm text-neutral-600 hover:underline"
                  >
                    + Ajouter une zone
                  </button>
                </div>
                <div className="col-span-3 rounded-md border border-neutral-200 p-3">
                  <p className="mb-2 text-sm font-medium text-neutral-700">
                    Avis clients (vitrine, onglet "Avis")
                  </p>
                  <p className="mb-3 text-xs text-neutral-400">
                    Collez de vraies citations Google/TripAdvisor pour cette
                    activité — jamais inventées.
                  </p>
                  <div className="space-y-3">
                    {a.avis_verbatims.map((avis, i) => (
                      <div key={i} className="rounded-md bg-neutral-50 p-3">
                        <div className="mb-2 flex gap-2">
                          <input
                            type="text"
                            value={avis.prenom}
                            onChange={(e) => {
                              const liste = [...a.avis_verbatims];
                              liste[i] = { ...avis, prenom: e.target.value };
                              onUpdate(a.id, { avis_verbatims: liste });
                            }}
                            className="input w-32"
                            placeholder="Prénom"
                          />
                          <select
                            value={avis.source}
                            onChange={(e) => {
                              const liste = [...a.avis_verbatims];
                              liste[i] = { ...avis, source: e.target.value };
                              onUpdate(a.id, { avis_verbatims: liste });
                            }}
                            className="input w-36"
                          >
                            <option value="Google">Google</option>
                            <option value="TripAdvisor">TripAdvisor</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              const liste = a.avis_verbatims.filter((_, j) => j !== i);
                              onUpdate(a.id, { avis_verbatims: liste });
                            }}
                            className="ml-auto text-xs text-red-600 hover:underline"
                          >
                            Supprimer
                          </button>
                        </div>
                        <textarea
                          value={avis.texte}
                          onChange={(e) => {
                            const liste = [...a.avis_verbatims];
                            liste[i] = { ...avis, texte: e.target.value };
                            onUpdate(a.id, { avis_verbatims: liste });
                          }}
                          className="input w-full"
                          rows={2}
                          placeholder="Texte de l'avis, copié tel quel"
                        />
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdate(a.id, {
                        avis_verbatims: [
                          ...a.avis_verbatims,
                          { prenom: "", texte: "", source: "Google" },
                        ],
                      })
                    }
                    className="mt-3 text-sm text-neutral-600 hover:underline"
                  >
                    + Ajouter un avis
                  </button>
                </div>
                <div className="col-span-3 rounded-md border border-neutral-200 p-3">
                  <p className="mb-2 text-sm font-medium text-neutral-700">
                    Capacité physique (vitrine publique)
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <Field label="Max personnes (adultes + enfants, bébés non comptés)">
                      <input
                        type="number"
                        min={0}
                        value={a.capacite_max_personnes ?? ""}
                        onChange={(e) =>
                          onUpdate(a.id, {
                            capacite_max_personnes:
                              e.target.value === "" ? null : Number(e.target.value),
                          })
                        }
                        placeholder="ex. 2 pour un Buggy"
                        className="input"
                      />
                    </Field>
                    <Field label="Si dépassée, proposer en remplacement">
                      <select
                        value={a.activite_alternative_id ?? ""}
                        onChange={(e) =>
                          onUpdate(a.id, {
                            activite_alternative_id: e.target.value || null,
                          })
                        }
                        className="input"
                      >
                        <option value="">—</option>
                        {itemsAll
                          .filter((i) => i.id !== a.id)
                          .map((i) => (
                            <option key={i.id} value={i.id}>
                              {i.nom}
                            </option>
                          ))}
                      </select>
                    </Field>
                    <Field label="Si dépassée, proposer en complément">
                      <select
                        value={a.activite_complement_id ?? ""}
                        onChange={(e) =>
                          onUpdate(a.id, {
                            activite_complement_id: e.target.value || null,
                          })
                        }
                        className="input"
                      >
                        <option value="">—</option>
                        {itemsAll
                          .filter((i) => i.id !== a.id)
                          .map((i) => (
                            <option key={i.id} value={i.id}>
                              {i.nom}
                            </option>
                          ))}
                      </select>
                    </Field>
                  </div>
                  <p className="mt-1.5 text-xs text-neutral-400">
                    Laisse "Max personnes" vide si cette activité n&apos;a pas de limite
                    physique. Ex. Buggy : 2 personnes, remplacement = Safari Buggy
                    Famille, complément = Safari quad.
                  </p>
                </div>

                <div className="col-span-3 rounded-md border border-neutral-200 p-3">
                  <p className="mb-2 text-sm font-medium text-neutral-700">
                    Vente additionnelle (vitrine publique)
                  </p>
                  <p className="mb-2 text-xs text-neutral-500">
                    « Pour compléter votre voyage » — choisi à la main, logique d&apos;itinéraire
                    (ex. Le Caire 1 jour → transfert Hurghada, croisière, Louxor). Vide = bloc
                    masqué sur la fiche, aucun repli automatique.
                  </p>
                  <div className="space-y-1.5">
                    {a.complements.map((id, i) => {
                      const item = itemsAll.find((it) => it.id === id);
                      return (
                        <div
                          key={id}
                          className="flex items-center gap-2 rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 text-sm"
                        >
                          <span className="flex-1 truncate">{item?.nom || "(activité supprimée)"}</span>
                          <button
                            type="button"
                            disabled={i === 0}
                            onClick={() => {
                              const next = [...a.complements];
                              [next[i - 1], next[i]] = [next[i], next[i - 1]];
                              onUpdate(a.id, { complements: next });
                            }}
                            className="text-neutral-400 hover:text-neutral-700 disabled:opacity-30"
                            title="Monter"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            disabled={i === a.complements.length - 1}
                            onClick={() => {
                              const next = [...a.complements];
                              [next[i + 1], next[i]] = [next[i], next[i + 1]];
                              onUpdate(a.id, { complements: next });
                            }}
                            className="text-neutral-400 hover:text-neutral-700 disabled:opacity-30"
                            title="Descendre"
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdate(a.id, { complements: a.complements.filter((c) => c !== id) })
                            }
                            className="text-xs text-red-600 hover:underline"
                          >
                            Retirer
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  <select
                    value=""
                    onChange={(e) => {
                      if (!e.target.value) return;
                      onUpdate(a.id, { complements: [...a.complements, e.target.value] });
                    }}
                    className="input mt-2"
                  >
                    <option value="">+ Ajouter une activité…</option>
                    {itemsAll
                      .filter((i) => i.id !== a.id && !a.complements.includes(i.id))
                      .map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.nom}
                        </option>
                      ))}
                  </select>

                  <label className="mt-3 flex items-center gap-2 text-sm text-neutral-700">
                    <input
                      type="checkbox"
                      checked={a.exclu_suggestions}
                      onChange={(e) => onUpdate(a.id, { exclu_suggestions: e.target.checked })}
                    />
                    Exclure des suggestions automatiques (« À découvrir »)
                  </label>
                  <p className="mt-1 text-xs text-neutral-400">
                    Reste réservable et visible au catalogue normalement — juste jamais
                    suggérée automatiquement (versions bus, circuits, croisières, transferts…).
                  </p>
                </div>

                {canSeeMargins && (
                  <Field label="Marge cible (%)">
                    <input
                      type="number"
                      value={a.marge_pct}
                      onChange={(e) => onUpdate(a.id, { marge_pct: Number(e.target.value) })}
                      className="input"
                    />
                  </Field>
                )}
                <Field label="Horaire approximatif">
                  <input
                    value={a.horaire_approx}
                    onChange={(e) => onUpdate(a.id, { horaire_approx: e.target.value })}
                    className="input"
                  />
                </Field>
                <Field label="Point de RDV">
                  <input
                    value={a.point_rdv}
                    onChange={(e) => onUpdate(a.id, { point_rdv: e.target.value })}
                    className="input"
                  />
                </Field>
                <Field label="Zone de l'activité (exonère la taxe de transfert si identique à la zone de l'hôtel)">
                  <select
                    value={a.zone_activite}
                    onChange={(e) => onUpdate(a.id, { zone_activite: e.target.value })}
                    className="input"
                  >
                    <option value="">— Aucune (taxe toujours applicable) —</option>
                    {["Hurghada", "Sahl Hasheesh", "Makadi Bay", "El Gouna", "Safaga", "Soma Bay"].map(
                      (z) => (
                        <option key={z} value={z}>
                          {z}
                        </option>
                      )
                    )}
                  </select>
                </Field>
              </div>

              <div className="mt-3 rounded-md border border-red-200 bg-red-50 p-3">
                <Field label="🔒 Spécificités — USAGE INTERNE UNIQUEMENT, jamais visible par le client">
                  <textarea
                    value={a.specificites}
                    onChange={(e) => onUpdate(a.id, { specificites: e.target.value })}
                    placeholder={
                      "ex. Uniquement pour les familles avec enfants\nex. Nécessite un acompte de 120€ par personne à la réservation\nex. 2 adultes minimum\nex. Ne pas recommander cette activité, renvoyer vers Le Caire en mini-bus"
                    }
                    className="input min-h-[70px] resize-y"
                  />
                </Field>
                <p className="mt-1.5 text-xs text-red-700">
                  Pour qu&apos;une info apparaisse côté client, utilise le champ
                  ci-dessous ("Information importante pour le client") — jamais
                  celui-ci.
                </p>
              </div>

              <div className="mt-3 rounded-md border border-green-200 bg-green-50 p-3">
                <Field label="✓ Information importante pour le client — VISIBLE sur la vitrine publique">
                  <textarea
                    value={a.info_importante}
                    onChange={(e) => onUpdate(a.id, { info_importante: e.target.value })}
                    placeholder={
                      "ex. Minimum 2 personnes requises\nex. Réservation 48h à l'avance obligatoire"
                    }
                    className="input min-h-[50px] resize-y"
                  />
                </Field>
              </div>

              <div className="mt-3">
                <label className="flex cursor-pointer items-center gap-2 text-sm text-neutral-700">
                  <input
                    type="checkbox"
                    checked={a.necessite_verif_hebergement_assouan}
                    onChange={(e) =>
                      onUpdate(a.id, { necessite_verif_hebergement_assouan: e.target.checked })
                    }
                  />
                  Concerne Assouan : demander au client de vérifier la localisation de son hôtel
                  (rive/île/presqu&apos;île/Village Nubien)
                </label>
                {a.necessite_verif_hebergement_assouan && (
                  <p className="mt-1.5 pl-6 text-xs text-neutral-400">
                    ℹ️ Une employée devra confirmer avoir informé le client, puis Sylvie/Direction
                    devra vérifier avant que l&apos;activité puisse être validée.
                  </p>
                )}
              </div>

              <div className="mt-3">
                <p className="mb-1.5 text-sm font-medium text-neutral-700">Inclus</p>
                <ChipMultiSelect
                  values={a.inclus_liste || []}
                  presets={INCLUS_PRESETS}
                  onToggle={(label) => toggleListField(a, "inclus_liste", label)}
                  newValue={newInclus[a.id] || ""}
                  onNewValueChange={(v) => setNewInclus((prev) => ({ ...prev, [a.id]: v }))}
                  onAddCustom={() =>
                    addCustomListField(a, "inclus_liste", newInclus[a.id] || "", () =>
                      setNewInclus((prev) => ({ ...prev, [a.id]: "" }))
                    )
                  }
                  placeholder="Autre chose d'inclus…"
                />
              </div>

              <div className="mt-3">
                <p className="mb-1.5 text-sm font-medium text-neutral-700">Non inclus</p>
                <ChipMultiSelect
                  values={a.non_inclus_liste || []}
                  presets={NON_INCLUS_PRESETS}
                  onToggle={(label) => toggleListField(a, "non_inclus_liste", label)}
                  newValue={newNonInclus[a.id] || ""}
                  onNewValueChange={(v) => setNewNonInclus((prev) => ({ ...prev, [a.id]: v }))}
                  onAddCustom={() =>
                    addCustomListField(a, "non_inclus_liste", newNonInclus[a.id] || "", () =>
                      setNewNonInclus((prev) => ({ ...prev, [a.id]: "" }))
                    )
                  }
                  placeholder="Autre chose de non inclus…"
                />
              </div>

              <div className="mt-3">
                <p className="mb-1.5 text-sm font-medium text-neutral-700">À prévoir</p>
                <ChipMultiSelect
                  values={a.a_prevoir_liste || []}
                  presets={A_PREVOIR_PRESETS}
                  onToggle={(label) => toggleListField(a, "a_prevoir_liste", label)}
                  newValue={newAPrevoir[a.id] || ""}
                  onNewValueChange={(v) => setNewAPrevoir((prev) => ({ ...prev, [a.id]: v }))}
                  onAddCustom={() =>
                    addCustomListField(a, "a_prevoir_liste", newAPrevoir[a.id] || "", () =>
                      setNewAPrevoir((prev) => ({ ...prev, [a.id]: "" }))
                    )
                  }
                  placeholder="Autre chose à prévoir…"
                />
              </div>

              <div className="mt-3">
                <p className="mb-1 text-sm font-medium text-neutral-700">
                  Message spécial (remplace &quot;À prévoir&quot; dans le message client)
                </p>
                <p className="mb-1.5 text-xs text-neutral-400">
                  À utiliser seulement si cette activité a besoin d&apos;instructions particulières
                  (ex. Louxor : breakfast box, late dinner) plutôt qu&apos;une simple liste d&apos;objets
                  à prévoir. Laisser vide sinon.
                </p>
                <textarea
                  value={a.message_special || ""}
                  onChange={(e) => onUpdate(a.id, { message_special: e.target.value })}
                  placeholder="Ex. Le petit-déjeuner et le dîner ne sont pas inclus…"
                  className="input min-h-[80px] w-full resize-y"
                />
              </div>

              <div className="mt-3">
                <p className="mb-1.5 text-sm font-medium text-neutral-700">
                  Champs obligatoires pour réserver cette activité
                </p>
                <p className="mb-1.5 text-xs text-neutral-400">
                  Tant que ces informations ne sont pas remplies sur une réservation de ce type,
                  l&apos;employée ne pourra pas la valider. Un champ personnalisé apparaît comme une
                  case à cocher sur la réservation.
                </p>
                <ChipMultiSelect
                  values={a.champs_requis_liste || []}
                  presets={CHAMPS_REQUIS_PRESETS}
                  onToggle={(label) => toggleListField(a, "champs_requis_liste", label)}
                  newValue={newChampsRequis[a.id] || ""}
                  onNewValueChange={(v) => setNewChampsRequis((prev) => ({ ...prev, [a.id]: v }))}
                  onAddCustom={() =>
                    addCustomListField(a, "champs_requis_liste", newChampsRequis[a.id] || "", () =>
                      setNewChampsRequis((prev) => ({ ...prev, [a.id]: "" }))
                    )
                  }
                  placeholder="Autre champ obligatoire…"
                />
              </div>
              <div className="mt-3">
                <p className="mb-1 text-sm font-medium text-neutral-700">
                  Options proposées (privatif, dîner spectacle, visite supplémentaire…)
                </p>
                {(options[a.id] || []).map((o) => (
                  <div key={o.id} className="mb-2 rounded-md border border-neutral-200 p-2">
                    <div className="flex items-center gap-2">
                      <input
                        placeholder="Nom de l'option (ex. Privatif)"
                        value={o.nom}
                        onChange={(e) => onUpdateOption(a.id, o.id, { nom: e.target.value })}
                        className="input flex-1"
                      />
                      <input
                        type="number"
                        placeholder="Prix €"
                        value={o.prix}
                        onChange={(e) => onUpdateOption(a.id, o.id, { prix: Number(e.target.value) })}
                        className="input w-24"
                      />
                      <button onClick={() => onDeleteOption(a.id, o.id)} className="text-red-600">
                        ✕
                      </button>
                    </div>
                    <div className="mt-1.5 flex gap-2">
                      <button
                        type="button"
                        onClick={() => onUpdateOption(a.id, o.id, { mode: "personne" })}
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                          o.mode !== "groupe"
                            ? "border-[#171717] bg-[#171717] text-white"
                            : "border-neutral-300 text-neutral-600"
                        }`}
                      >
                        Prix par personne
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateOption(a.id, o.id, { mode: "groupe" })}
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                          o.mode === "groupe"
                            ? "border-[#C9973E] bg-[#C9973E] text-white"
                            : "border-neutral-300 text-neutral-600"
                        }`}
                      >
                        Prix groupe (forfait)
                      </button>
                    </div>
                  </div>
                ))}
                <button
                  onClick={() => onAddOption(a.id)}
                  className="rounded-md bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
                >
                  + Ajouter une option
                </button>
              </div>
              {a.categorie === "Transfert" && (
                <div className="mt-3">
                  <p className="mb-1 text-sm font-medium text-neutral-700">
                    Tarifs de transfert par zone
                  </p>
                  <p className="mb-1.5 text-xs text-neutral-400">
                    Le prix d&apos;un transfert n&apos;est jamais par personne : c&apos;est un
                    forfait pour le trajet, qui dépend de la zone de l&apos;hôtel (plus ou moins
                    loin) et du véhicule utilisé (voiture ou van selon le nombre de personnes).
                  </p>
                  {(transfertTarifs[a.id] || []).map((t) => (
                    <div key={t.id} className="mb-2 flex flex-wrap items-center gap-2">
                      <select
                        value={t.zone}
                        onChange={(e) =>
                          onUpdateTransfertTarif(a.id, t.id, { zone: e.target.value })
                        }
                        className="input min-w-[140px] flex-1"
                      >
                        <option value="">— Zone —</option>
                        {ZONES_TRANSFERT.map((z) => (
                          <option key={z}>{z}</option>
                        ))}
                      </select>
                      <select
                        value={t.vehicule}
                        onChange={(e) =>
                          onUpdateTransfertTarif(a.id, t.id, { vehicule: e.target.value })
                        }
                        className="input min-w-[160px] flex-1"
                      >
                        <option value="">— Véhicule —</option>
                        {VEHICULES_TRANSFERT.map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        placeholder="Prix forfait €"
                        value={t.prix}
                        onChange={(e) =>
                          onUpdateTransfertTarif(a.id, t.id, { prix: Number(e.target.value) })
                        }
                        className="input w-28"
                      />
                      <button
                        onClick={() => onDeleteTransfertTarif(a.id, t.id)}
                        className="text-red-600"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                  <button
                    onClick={() => onAddTransfertTarif(a.id)}
                    className="rounded-md bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
                  >
                    + Ajouter un tarif de transfert
                  </button>
                </div>
              )}
              <div className="mt-3">
                <p className="mb-1 text-sm font-medium text-neutral-700">
                  FAQ (questions fréquentes des clients)
                </p>
                {(faq[a.id] || []).map((f) => (
                  <div key={f.id} className="mb-2 rounded-md border border-neutral-200 p-2">
                    <div className="mb-1.5 flex items-center gap-2">
                      <input
                        placeholder="Question"
                        value={f.question}
                        onChange={(e) => onUpdateFaq(a.id, f.id, { question: e.target.value })}
                        className="input flex-1"
                      />
                      <button onClick={() => onDeleteFaq(a.id, f.id)} className="text-red-600">
                        ✕
                      </button>
                    </div>
                    <textarea
                      placeholder="Réponse"
                      value={f.reponse}
                      onChange={(e) => onUpdateFaq(a.id, f.id, { reponse: e.target.value })}
                      className="input min-h-[60px] resize-y"
                    />
                  </div>
                ))}
                <button
                  onClick={() => onAddFaq(a.id)}
                  className="rounded-md bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
                >
                  + Ajouter une question
                </button>
              </div>

              <div className="mt-3">
                <PhotoUpload
                  path={a.photo_path}
                  onPathChange={(photo_path) => onUpdate(a.id, { photo_path })}
                />
              </div>

              <div className="mt-3">
                <FlyerPickupUpload
                  path={a.flyer_pickup_path}
                  onChange={(flyer_pickup_path) => onUpdate(a.id, { flyer_pickup_path: flyer_pickup_path ?? "" })}
                />
              </div>
    </div>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-3 p-6">
      {requestOpen && (
        <CatalogueModificationRequestModal
          items={items}
          onSubmit={submitModificationRequest}
          onClose={() => setRequestOpen(false)}
        />
      )}
      <CatalogueFlyerStage item={flyerItem} onDone={() => setFlyerItem(null)} />
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-heading text-xl font-semibold text-[#171717]">
            Catalogue d&apos;activités
          </h2>
          <p className="mt-1 text-sm text-neutral-500">
            Rempli une fois, réutilisé pour chaque réservation — pense à une nouvelle employée qui
            découvre l&apos;activité : sois précise et complète.
          </p>
        </div>
        {canSeeMargins ? (
          <button
            onClick={() => {
              onAdd();
              setSelectedTag("__ALL__");
              setSelectedActivityId(null);
            }}
            className="whitespace-nowrap rounded-md bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
          >
            + Nouvelle activité
          </button>
        ) : (
          <button
            onClick={() => setRequestOpen(true)}
            className="whitespace-nowrap rounded-md bg-[#C9973E] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
          >
            Demander une modification
          </button>
        )}
      </div>

      <div className="relative">
        <input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Rechercher une activité par nom…"
          className="input w-full"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery("")}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600"
          >
            ✕
          </button>
        )}
      </div>

      {searchQuery.trim() ? (
        <div className="space-y-3">
          {searchResults.length === 0 && (
            <p className="text-sm text-neutral-400">
              Aucune activité ne correspond à &laquo; {searchQuery} &raquo;.
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {searchResults.map((a) => (
              <button
                key={a.id}
                onClick={() => {
                  setSelectedTag("__ALL__");
                  setSelectedActivityId(a.id);
                  setSearchQuery("");
                }}
                className="rounded-[6px] border border-[#eaeaea] bg-white p-4 text-left hover:border-[#171717]"
              >
                <p className="font-heading text-base font-semibold text-[#171717]">
                  {a.nom || "Sans nom"}
                </p>
                <p className="mt-0.5 text-xs text-neutral-400">{a.categorie}</p>
                {!a.valide ? (
                  <span className="mt-1.5 inline-block rounded-full bg-[#f5a623]/20 px-2 py-0.5 text-[11px] text-[#666666]">
                    ✎ Brouillon
                  </span>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-3 text-xs text-neutral-600">
                    <PriceSummary a={a} />
                  </div>
                )}
              </button>
            ))}
          </div>
        </div>
      ) : !selectedTag ? (
        <>
          <div className="flex items-center justify-end">
            <ViewToggle mode={tagViewMode} onChange={setTagViewMode} />
          </div>
          {tagViewMode === "cards" ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <button
                onClick={() => setSelectedTag("__ALL__")}
                className="rounded-[6px] border border-[#eaeaea] bg-white p-4 text-left hover:border-[#171717]"
              >
                <p className="font-heading text-base font-semibold text-[#171717]">
                  Toutes les activités
                </p>
                <p className="mt-1 text-xs text-neutral-400">{items.length} activité(s)</p>
              </button>
              {tagCounts.map(({ tag, count }) => (
                <button
                  key={tag}
                  onClick={() => setSelectedTag(tag)}
                  className="rounded-[6px] border border-[#eaeaea] bg-white p-4 text-left hover:border-[#171717]"
                >
                  <p className="font-heading text-base font-semibold text-[#171717]">{tag}</p>
                  <p className="mt-1 text-xs text-neutral-400">{count} activité(s)</p>
                </button>
              ))}
              {sansCategorieCount > 0 && (
                <button
                  onClick={() => setSelectedTag("__SANS__")}
                  className="rounded-[6px] border border-[#eaeaea] bg-white p-4 text-left hover:border-[#171717]"
                >
                  <p className="font-heading text-base font-semibold text-[#171717]">
                    Sans catégorie
                  </p>
                  <p className="mt-1 text-xs text-neutral-400">{sansCategorieCount} activité(s)</p>
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-neutral-100 overflow-hidden rounded-[6px] border border-[#eaeaea] bg-white">
              <button
                onClick={() => setSelectedTag("__ALL__")}
                className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#fafafa]"
              >
                <p className="font-heading text-sm font-semibold text-[#171717]">
                  Toutes les activités
                </p>
                <p className="text-xs text-neutral-400">{items.length} activité(s)</p>
              </button>
              {tagCounts.map(({ tag, count }) => (
                <button
                  key={tag}
                  onClick={() => setSelectedTag(tag)}
                  className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#fafafa]"
                >
                  <p className="font-heading text-sm font-semibold text-[#171717]">{tag}</p>
                  <p className="text-xs text-neutral-400">{count} activité(s)</p>
                </button>
              ))}
              {sansCategorieCount > 0 && (
                <button
                  onClick={() => setSelectedTag("__SANS__")}
                  className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#fafafa]"
                >
                  <p className="font-heading text-sm font-semibold text-[#171717]">
                    Sans catégorie
                  </p>
                  <p className="text-xs text-neutral-400">{sansCategorieCount} activité(s)</p>
                </button>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <button
            onClick={() => {
              setSelectedTag(null);
              setSelectedActivityId(null);
              setReorderMode(false);
            }}
            className="text-sm font-medium text-[#171717] hover:underline"
          >
            ← Toutes les catégories
          </button>

          <div className="flex flex-wrap gap-2">
            {["Toutes", ...CATALOGUE_CATEGORIES].map((cat) => (
              <button
                key={cat}
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${
                  categoryFilter === cat
                    ? "border-[#171717] bg-[#171717] text-white"
                    : "border-neutral-300 text-neutral-600"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {selectedActivityId ? (
            (() => {
              const a = items.find((i) => i.id === selectedActivityId);
              if (!a) return null;
              if (!a.valide || editingId === a.id) {
                return (
                  <div>
                    <button
                      onClick={() => {
                        setSelectedActivityId(null);
                        setEditingId(null);
                      }}
                      className="mb-3 text-sm font-medium text-[#171717] hover:underline"
                    >
                      ← Toutes les activités
                    </button>
                    {renderBrouillon(a)}
                  </div>
                );
              }
              return (
                <div>
                  <button
                    onClick={() => setSelectedActivityId(null)}
                    className="mb-3 text-sm font-medium text-[#171717] hover:underline"
                  >
                    ← Toutes les activités
                  </button>
            <div
              key={a.id}
              className="overflow-hidden rounded-[6px] border border-[#eaeaea] bg-white"
            >
              <div className="grid grid-cols-1 lg:grid-cols-[1fr_300px]">
                {/* LEFT: photo + description + details */}
                <div className="p-5">
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-heading text-lg font-semibold text-[#171717]">
                        {a.nom || "Sans nom"}
                      </h3>
                      <p className="text-xs text-neutral-400">{a.categorie}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {(a.tags || []).map((tag) => (
                          <span
                            key={tag}
                            className="rounded-full bg-[#171717]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#171717]"
                          >
                            {tag}
                          </span>
                        ))}
                        {topVenteIds.has(a.id) && (
                          <span className="rounded-full bg-[#171717]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#666666]">
                            🏆 Top des ventes
                          </span>
                        )}
                        {canSeeMargins && topRentabiliteIds.has(a.id) && (
                          <span className="rounded-full bg-[#0070f3]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#0070f3]">
                            💰 Top rentabilité
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-shrink-0 items-center gap-2">
                      <button
                        onClick={() => setFlyerItem(a)}
                        disabled={flyerItem?.id === a.id}
                        className="rounded-md border border-[#171717]/20 px-2.5 py-1 text-xs font-medium text-[#171717] hover:bg-[#fafafa]/60 disabled:opacity-50"
                      >
                        {flyerItem?.id === a.id ? "Génération…" : "⬇ Flyer"}
                      </button>
                      {canSeeMargins && (a.marge_pct ?? 0) > 0 && (
                        <span className="rounded-full bg-[#0070f3]/10 px-2.5 py-1 text-[11px] font-medium text-[#0070f3]">
                          Marge cible {a.marge_pct}%
                        </span>
                      )}
                      {canSeeMargins && (
                        <>
                          <button
                            onClick={() => onDuplicate(a)}
                            className="rounded-md border border-[#171717]/20 px-2.5 py-1 text-xs font-medium text-[#171717] hover:bg-[#fafafa]/60"
                          >
                            ⧉ Dupliquer
                          </button>
                          <button
                            onClick={() => setEditingId(a.id)}
                            className="rounded-md border border-[#171717]/20 px-2.5 py-1 text-xs font-medium text-[#171717] hover:bg-[#fafafa]/60"
                          >
                            ✎ Modifier
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="relative mb-4">
                    <CardPhoto path={a.photo_path} alt={a.nom} />
                    <div className="absolute left-3 top-3 flex flex-wrap gap-2">
                      {a.duree && (
                        <span className="rounded-full border border-[#eaeaea] bg-white/90 px-3 py-1 text-[11px] font-medium text-[#171717] backdrop-blur">
                          ⏱ {a.duree}
                        </span>
                      )}
                      {a.horaire_approx && (
                        <span className="rounded-full border border-[#eaeaea] bg-white/90 px-3 py-1 text-[11px] font-medium text-[#171717] backdrop-blur">
                          🕐 {a.horaire_approx}
                        </span>
                      )}
                      {a.point_rdv && (
                        <span className="rounded-full border border-[#eaeaea] bg-white/90 px-3 py-1 text-[11px] font-medium text-[#171717] backdrop-blur">
                          📍 {a.point_rdv}
                        </span>
                      )}
                    </div>
                  </div>

                  {a.specificites && (
                    <div className="mb-4 whitespace-pre-line rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
                      ⚠ {a.specificites}
                    </div>
                  )}

                  {a.necessite_verif_hebergement_assouan && (
                    <div className="mb-4 rounded-md border border-[#0F5C56]/30 bg-[#0F5C56]/5 px-3 py-2 text-sm font-medium text-[#0F5C56]">
                      ℹ️ Concerne Assouan : vérifier avec le client la localisation de son hôtel
                      (rive de la ville → chauffeur direct ; île/presqu&apos;île/Village Nubien →
                      compter 1h de route, navette bateau gratuite à réserver auprès de
                      l&apos;hôtel).
                    </div>
                  )}

                  <h4 className="mb-2 text-sm font-semibold text-[#171717]">Description</h4>
                  <p className="mb-3 whitespace-pre-line text-sm leading-relaxed text-neutral-600">
                    {a.description || (
                      <span className="italic text-neutral-400">
                        Pas encore de description — ajoute-la en modifiant l&apos;activité.
                      </span>
                    )}
                  </p>
                  <div className="mb-5">
                    <div className="flex gap-1.5">
                      {JOURS_SEMAINE.map((j) => {
                        const active = (a.jours_disponibles || []).includes(j);
                        return (
                          <div
                            key={j}
                            title={j}
                            className={`flex h-8 w-8 flex-1 items-center justify-center rounded-full text-xs font-medium ${
                              active
                                ? "border-2 border-[#171717] text-[#171717]"
                                : "border border-neutral-200 text-neutral-300"
                            }`}
                          >
                            {JOUR_ABREV[j]}
                          </div>
                        );
                      })}
                    </div>
                    {a.disponibilites && (
                      <p className="mt-2 text-xs text-neutral-500">ℹ️ {a.disponibilites}</p>
                    )}
                  </div>

                  {a.programme && (
                    <>
                      <h4 className="mb-2 text-sm font-semibold text-[#171717]">
                        Programme complet
                      </h4>
                      <p className="mb-5 whitespace-pre-line text-sm leading-relaxed text-neutral-600">
                        {a.programme}
                      </p>
                    </>
                  )}

                  {(() => {
                    const sortedJours = [...(jours[a.id] || [])].sort((x, y) => x.ordre - y.ordre);
                    if (sortedJours.length === 0) return null;
                    return (
                      <>
                        <h4 className="mb-2 text-sm font-semibold text-[#171717]">
                          Programme jour par jour
                        </h4>
                        <div className="mb-5 space-y-3">
                          {sortedJours.map((j, idx) => (
                            <div key={j.id}>
                              <p className="text-sm font-semibold text-[#171717]">
                                Jour {idx + 1}
                                {j.titre ? ` — ${j.titre}` : ""}
                              </p>
                              <p className="whitespace-pre-line text-sm leading-relaxed text-neutral-600">
                                {j.description}
                              </p>
                            </div>
                          ))}
                        </div>
                      </>
                    );
                  })()}

                  <h4 className="mb-1 text-sm font-semibold text-[#171717]">
                    Ce qu&apos;il faut savoir
                  </h4>
                  <div className="mb-5">
                    <InfoRow icon={<IconGuide />} label="Guide">
                      <p className="text-sm text-neutral-700">
                    {a.guide && a.guide !== "Aucun" ? a.guide : "Pas de guide dédié"}
                        {a.guide_francophone_sur_demande && (
                          <span className="ml-1.5 text-[#f5a623]">
                            ⭐ Guide francophone sur demande
                          </span>
                        )}
                        {a.guide_egyptologue && (
                          <span className="ml-1.5 font-medium text-blue-600">
                            ★ Guide francophone égyptologue
                          </span>
                        )}
                        {a.guide_supplement && (
                          <span className="ml-1.5 text-neutral-500">
                            + Guide en supplément ({a.guide_supplement_prix} €)
                          </span>
                        )}
                      </p>
                    </InfoRow>
                    <InfoRow icon={<IconPin />} label="Point de RDV" value={a.point_rdv} />
                    <InfoRow icon={<IconCheck />} label="Inclus">
                      {(a.inclus_liste || []).length > 0 ? (
                        <ul className="space-y-0.5 text-sm text-neutral-700">
                          {(a.inclus_liste || []).map((i) => (
                            <li key={i}>✓ {i}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-sm text-neutral-400 italic">Rien de précisé</p>
                      )}
                    </InfoRow>
                    <InfoRow icon={<IconCross />} label="Non inclus">
                      {(a.non_inclus_liste || []).length > 0 ? (
                        <ul className="space-y-0.5 text-sm text-neutral-700">
                          {(a.non_inclus_liste || []).map((i) => (
                            <li key={i}>✕ {i}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-sm text-neutral-400 italic">Rien de précisé</p>
                      )}
                    </InfoRow>
                    <InfoRow icon={<IconBag />} label="À prévoir">
                      {(a.a_prevoir_liste || []).length > 0 ? (
                        <ul className="space-y-0.5 text-sm text-neutral-700">
                          {(a.a_prevoir_liste || []).map((i) => (
                            <li key={i}>• {i}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-sm text-neutral-400 italic">Rien de précisé</p>
                      )}
                    </InfoRow>
                  </div>

                  {(faq[a.id] || []).length > 0 && (
                    <>
                      <h4 className="mb-1 text-sm font-semibold text-[#171717]">FAQ</h4>
                      <div className="divide-y divide-neutral-100">
                        {(faq[a.id] || []).map((f) => (
                          <details key={f.id} className="group py-2">
                            <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium text-neutral-700">
                              {f.question || "Question sans titre"}
                              <svg
                                viewBox="0 0 20 20"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.5"
                                className="h-3.5 w-3.5 flex-shrink-0 text-neutral-400 transition-transform group-open:rotate-180"
                              >
                                <path d="M5 7.5 10 12.5 15 7.5" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                            </summary>
                            <p className="mt-1.5 text-sm text-neutral-600">{f.reponse}</p>
                          </details>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                {/* RIGHT: tarifs sidebar */}
                <div className="border-t border-neutral-100 bg-[#fafafa]/30 p-5 lg:border-l lg:border-t-0">
                  <h4 className="mb-3 text-sm font-semibold text-[#171717]">Tarifs</h4>
                  <div className="mb-5 space-y-2">
                    {a.tarif_mode !== "groupe" ? (
                      <>
                        <div className="flex items-center gap-3">
                          <RowIcon>
                            <IconAdulte />
                          </RowIcon>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm text-neutral-700">Adulte</p>
                            <p className="text-[11px] text-neutral-400">{a.pu_adulte_age}</p>
                            {chevalOuChameauMot(a.nom) && (
                              <p className="text-[11px] font-medium text-[#0F5C56]">
                                ℹ️ Tarif par {chevalOuChameauMot(a.nom)}
                              </p>
                            )}
                          </div>
                          <span className="font-amounts text-sm text-[#171717]">
                            {euros(a.pu_adulte)}€
                          </span>
                        </div>
                        {isSpaActivity(a) ? (
                          <p className="text-[11px] font-medium text-[#0F5C56]">
                            ℹ️ À partir de 10 ans uniquement
                          </p>
                        ) : (
                          <div className="flex items-center gap-3">
                            <RowIcon>
                              <IconEnfant />
                            </RowIcon>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm text-neutral-700">Enfant</p>
                              <p className="text-[11px] text-neutral-400">{a.pu_enfant_age}</p>
                              {isQuadActivity(a) && (
                                <p className="text-[11px] font-medium text-red-600">
                                  ⚠ Interdit aux enfants de moins de 6 ans
                                </p>
                              )}
                              {isMontgolfiereActivity(a) && (
                                <p className="text-[11px] font-medium text-red-600">
                                  ⚠ Interdit aux enfants de moins de 7 ans
                                </p>
                              )}
                            </div>
                            <span className="font-amounts text-sm text-[#171717]">
                              {euros(a.pu_enfant)}€
                            </span>
                          </div>
                        )}
                        {!isQuadActivity(a) && !isSpaActivity(a) && (
                          <div className="flex items-center gap-3">
                            <RowIcon>
                              <IconBebe />
                            </RowIcon>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm text-neutral-700">Bébé</p>
                              <p className="text-[11px] text-neutral-400">{a.pu_bebe_age}</p>
                              {isMontgolfiereActivity(a) && (
                                <p className="text-[11px] font-medium text-red-600">
                                  ⚠ Ne montent pas en montgolfière
                                </p>
                              )}
                            </div>
                            <span className="font-amounts text-sm text-[#171717]">
                              {euros(a.pu_bebe)}€
                            </span>
                          </div>
                        )}
                        {a.pu_accompagnateur > 0 && (
                    <div className="flex items-center gap-3">
                        <RowIcon>
                              <IconAdulte />
                        </RowIcon>
                        <div className="min-w-0 flex-1">
                              <p className="text-sm text-neutral-700">Accompagnateur</p>
                              <p className="text-[11px] text-neutral-400">{a.pu_accompagnateur_age}</p>
                        </div>
                        <span className="font-amounts text-sm text-[#171717]">
                          {euros(a.pu_accompagnateur)}€
                        </span>
                    </div>
                  )}
                        {a.pu_enfant_3ans > 0 && (
                          <div className="flex items-center gap-3">
                            <RowIcon>
                              <IconEnfant />
                            </RowIcon>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm text-neutral-700">
                                {a.pu_enfant_3ans_age
                                  ? `Enfant ${a.pu_enfant_3ans_age}`
                                  : isMontgolfiereActivity(a)
                                    ? "4 à 7 ans"
                                    : "Enfant 2-3 ans"}
                              </p>
                              {isMontgolfiereActivity(a) && (
                                <p className="text-[11px] font-medium text-red-600">
                                  ⚠ Ne montent pas en montgolfière — visites uniquement
                                </p>
                              )}
                            </div>
                            <span className="font-amounts text-sm text-[#171717]">
                              {euros(a.pu_enfant_3ans)}€
                            </span>
                          </div>
                        )}
                        {a.haute_saison_debut && a.haute_saison_fin && (
                          <div className="flex items-center gap-3">
                            <RowIcon>
                              <IconAdulte />
                            </RowIcon>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm text-neutral-700">
                                Haute saison ({a.haute_saison_debut} au {a.haute_saison_fin})
                              </p>
                              <p className="text-[11px] text-neutral-400">
                                Adulte {euros(a.haute_saison_pu_adulte)}€ · Enfant{" "}
                                {euros(a.haute_saison_pu_enfant)}€
                              </p>
                            </div>
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="flex items-center gap-3">
                          <RowIcon>
                            <IconAdulte />
                          </RowIcon>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm text-neutral-700">Forfait de base</p>
                            <p className="text-[11px] text-neutral-400">
                              jusqu&apos;à {a.prix_groupe_base_pax} personne(s)
                            </p>
                          </div>
                          {a.prix_groupe_base ? (
                            <span className="font-amounts text-sm text-[#171717]">
                              {euros(a.prix_groupe_base)}€
                            </span>
                          ) : (
                            !a.prix_groupe_note && (
                              <span className="text-sm text-neutral-500">Sur demande</span>
                            )
                          )}
                        </div>
                        {!a.prix_groupe_base && a.prix_groupe_note && (
                          <p className="pl-11 text-sm text-neutral-600">{a.prix_groupe_note}</p>
                        )}
                        {a.prix_groupe_extra1 > 0 && (
                          <div className="flex items-center gap-3">
                            <RowIcon>
                              <IconAdulte />
                            </RowIcon>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm text-neutral-700">Personne supp.</p>
                              <p className="text-[11px] text-neutral-400">{a.prix_groupe_extra1_age}</p>
                            </div>
                            <span className="font-amounts text-sm text-[#171717]">
                              {euros(a.prix_groupe_extra1)}€
                            </span>
                          </div>
                        )}
                        {a.prix_groupe_extra_enfant > 0 && (
                          <div className="flex items-center gap-3">
                            <RowIcon>
                              <IconEnfant />
                            </RowIcon>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm text-neutral-700">Enfant supp.</p>
                              <p className="text-[11px] text-neutral-400">{a.prix_groupe_extra_enfant_age}</p>
                            </div>
                            <span className="font-amounts text-sm text-[#171717]">
                              {euros(a.prix_groupe_extra_enfant)}€
                            </span>
                          </div>
                        )}
                        {a.pu_bebe > 0 && (
                          <div className="flex items-center gap-3">
                            <RowIcon>
                              <IconBebe />
                            </RowIcon>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm text-neutral-700">Bébé</p>
                              <p className="text-[11px] text-neutral-400">{a.pu_bebe_age}</p>
                            </div>
                            <span className="font-amounts text-sm text-[#171717]">
                              {euros(a.pu_bebe)}€
                            </span>
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {(() => {
                    const filledTarifs = (tarifs[a.id] || []).filter((t) => t.label.trim());
                    if (filledTarifs.length === 0) return null;
                    return (
                      <>
                        <h4 className="mb-3 text-sm font-semibold text-[#171717]">
                          Tarifs supplémentaires
                        </h4>
                        <div className="mb-3 space-y-2">
                          {filledTarifs.map((t) => (
                            <div key={t.id} className="flex items-center gap-3">
                              <RowIcon>
                                <IconTag />
                              </RowIcon>
                              <div className="min-w-0 flex-1">
                                <p className="text-sm text-neutral-700">{t.label}</p>
                              </div>
                              <span className="font-amounts text-sm text-[#171717]">
                                {euros(t.pu)}€
                              </span>
                            </div>
                          ))}
                        </div>
                      </>
                    );
                  })()}

                  {(() => {
                    const filledTransfertTarifs = (transfertTarifs[a.id] || []).filter(
                      (t) => t.zone.trim() && t.vehicule.trim()
                    );
                    if (filledTransfertTarifs.length === 0) return null;
                    return (
                      <>
                        <h4 className="mb-3 text-sm font-semibold text-[#171717]">
                          Tarifs de transfert par zone
                        </h4>
                        <div className="mb-3 space-y-2">
                          {filledTransfertTarifs.map((t) => (
                            <div key={t.id} className="flex items-center gap-3">
                              <RowIcon>
                                <IconTag />
                              </RowIcon>
                              <div className="min-w-0 flex-1">
                                <p className="text-sm text-neutral-700">{t.zone}</p>
                                <p className="text-[11px] text-neutral-400">{t.vehicule}</p>
                              </div>
                              <span className="font-amounts text-sm text-[#171717]">
                                {euros(t.prix)}€
                              </span>
                            </div>
                          ))}
                        </div>
                      </>
                    );
                  })()}

                  {(() => {
                    const filledOptions = (options[a.id] || []).filter((o) => o.nom.trim());
                    if (filledOptions.length === 0) return null;
                    return (
                      <>
                        <h4 className="mb-3 text-sm font-semibold text-[#171717]">Options</h4>
                        <div className="mb-3 space-y-2">
                          {filledOptions.map((o) => (
                            <div key={o.id} className="flex items-center gap-3">
                              <RowIcon>
                                <IconTag />
                              </RowIcon>
                              <div className="min-w-0 flex-1">
                                <p className="text-sm text-neutral-700">{o.nom}</p>
                                <p className="text-[11px] text-neutral-400">
                                  {o.mode === "groupe" ? "Prix groupe (forfait)" : "Prix par personne"}
                                </p>
                              </div>
                              <span className="font-amounts text-sm text-[#171717]">
                                {euros(o.prix)}€
                              </span>
                            </div>
                          ))}
                        </div>
                      </>
                    );
                  })()}
                  {canSeeMargins && (
                    <button
                      onClick={() => {
                        setEditingId(a.id);
                        onAddTarif(a.id);
                      }}
                      className="w-full rounded-full bg-[#171717] px-4 py-2 text-sm font-medium text-white hover:opacity-90"
                    >
                      + Ajouter un tarif
                    </button>
                  )}

                  <h4 className="mb-3 mt-6 text-sm font-semibold text-[#171717]">
                    Disponibilités
                  </h4>
                  <AvailabilityCalendar
                    jours={a.jours_disponibles}
                    dates={a.prochaines_dispo_dates}
                    editable={false}
                  />
                </div>
              </div>
            </div>
                </div>
              );
            })()
          ) : reorderMode ? (
            <>
              <div className="mb-3 flex items-center justify-between">
                <p className="text-xs text-neutral-400">
                  ⠿ Glisse-dépose une activité pour changer son ordre d&apos;affichage, puis valide.
                </p>
                <button
                  type="button"
                  onClick={() => setReorderMode(false)}
                  className="rounded-md bg-[#171717] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
                >
                  ✓ Valider l&apos;ordre
                </button>
              </div>
              {filtered.length === 0 && (
                <div className="text-sm text-neutral-400">
                  Aucune activité dans cette catégorie pour l&apos;instant.
                </div>
              )}
              <div className="space-y-2">
                {filtered.map((a) => (
                  <div
                    key={a.id}
                    draggable
                    onDragStart={() => setDraggedId(a.id)}
                    onDragEnd={() => setDraggedId(null)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (draggedId && draggedId !== a.id) onReorder(draggedId, a.id);
                      setDraggedId(null);
                    }}
                    className={`flex cursor-move items-center gap-2 rounded-[6px] border border-[#eaeaea] bg-white px-4 py-3 ${
                      draggedId === a.id ? "opacity-40" : ""
                    }`}
                  >
                    <span className="text-neutral-300">⠿</span>
                    <span className="min-w-0 flex-1 text-sm font-medium text-[#171717]">
                      {a.nom || "Sans nom"}
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="mb-3 flex items-center justify-between">
                {canReorder ? (
                  <button
                    type="button"
                    onClick={() => setReorderMode(true)}
                    className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-600 hover:border-[#171717] hover:text-[#171717]"
                  >
                    ↕ Réordonner
                  </button>
                ) : (
                  <span />
                )}
                <ViewToggle mode={activityViewMode} onChange={setActivityViewMode} />
              </div>
              {filtered.length === 0 && (
                <div className="text-sm text-neutral-400">
                  Aucune activité dans cette catégorie pour l&apos;instant.
                </div>
              )}
              <div
                className={
                  activityViewMode === "cards"
                    ? "grid grid-cols-1 gap-3 sm:grid-cols-2"
                    : "divide-y divide-neutral-100 overflow-hidden rounded-[6px] border border-[#eaeaea] bg-white"
                }
              >
                {filtered.map((a) =>
                  !a.valide || editingId === a.id ? (
                    <div key={a.id} className={activityViewMode === "cards" ? "sm:col-span-2" : ""}>
                      {renderBrouillon(a)}
                    </div>
                  ) : activityViewMode === "cards" ? (
                    <button
                      key={a.id}
                      onClick={() => setSelectedActivityId(a.id)}
                      className="rounded-[6px] border border-[#eaeaea] bg-white p-4 text-left hover:border-[#171717]"
                    >
                      <p className="font-heading text-base font-semibold text-[#171717]">
                        {a.nom || "Sans nom"}
                      </p>
                      <p className="mt-0.5 text-xs text-neutral-400">{a.categorie}</p>
                      <div className="mt-2 flex flex-wrap gap-3 text-xs text-neutral-600">
                        <PriceSummary a={a} />
                      </div>
                    </button>
                  ) : (
                    <button
                      key={a.id}
                      onClick={() => setSelectedActivityId(a.id)}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[#fafafa]"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#171717]">
                          {a.nom || "Sans nom"}
                        </p>
                        <p className="text-xs text-neutral-400">{a.categorie}</p>
                      </div>
                      <div className="flex flex-shrink-0 gap-3 text-xs text-neutral-600">
                        <PriceSummary a={a} />
                      </div>
                    </button>
                  )
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
