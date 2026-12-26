"use client";

import { useState } from "react";
import { Client } from "@/lib/types";
import { indiceCanal } from "@/lib/canal";
import { CANAL_A_PRECISER, PROSPECT_STATUTS, STATUT_COLORS } from "@/lib/constants";
import { todayStr } from "@/lib/dates";
import { joursSansReponseProspect, prospectStagnant, urgenceProspect } from "@/lib/resa";

function fmtDate(dateStr: string | null) {
  if (!dateStr) return "—";
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

function daysUntil(dateStr: string): number {
  const target = new Date(dateStr + "T00:00:00");
  const today = new Date(todayStr() + "T00:00:00");
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

function monthYearLabel(dateStr: string) {
  const d = new Date(dateStr + "T00:00:00");
  const label = d.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

// Même repli que la mini-info affichée sur la carte (date réelle, sinon
// l'estimation IA déduite de la conversation Kommo) — pour que le
// sous-classement par mois corresponde à ce que l'utilisatrice voit sur
// chaque carte plutôt que de diverger silencieusement.
function moisSejour(c: Client): string | null {
  return c.date_debut || c.kommo_sejour_debut_estime || null;
}

function groupByMonth(items: Client[]): { key: string; label: string; items: Client[] }[] {
  const groups = new Map<string, { label: string; items: Client[] }>();
  for (const c of items) {
    const mois = moisSejour(c);
    const key = mois ? mois.slice(0, 7) : "9999-99";
    const label = mois ? monthYearLabel(mois) : "Date à définir";
    if (!groups.has(key)) groups.set(key, { label, items: [] });
    groups.get(key)!.items.push(c);
  }
  return Array.from(groups.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, v]) => ({ key, ...v }));
}

// Pour les clients confirmés, le statut seul (Confirmé/Perdu) ne distingue
// rien d'utile — tout le monde termine dans la même colonne. On regroupe
// plutôt par proximité du séjour : c'est ce qui détermine l'urgence
// opérationnelle (pick-up, solde, billets…), pas le statut administratif.
const TIMING_BUCKETS = [
  {
    key: "en_egypte",
    label: "En Égypte",
    match: (c: Client) =>
      !!c.date_debut &&
      !!c.date_fin &&
      todayStr() >= c.date_debut &&
      todayStr() <= c.date_fin,
  },
  {
    key: "j7",
    label: "J-7",
    match: (c: Client) => {
      if (!c.date_debut) return false;
      if (c.date_fin && todayStr() >= c.date_debut && todayStr() <= c.date_fin) return false;
      const d = daysUntil(c.date_debut);
      return d >= 0 && d <= 7;
    },
  },
  {
    key: "j30",
    label: "J-30",
    match: (c: Client) => !!c.date_debut && daysUntil(c.date_debut) > 7 && daysUntil(c.date_debut) <= 30,
  },
  {
    key: "j90",
    label: "J-90",
    match: (c: Client) => !!c.date_debut && daysUntil(c.date_debut) > 30 && daysUntil(c.date_debut) <= 90,
  },
  {
    key: "plus_tard",
    label: "Plus tard / date à définir",
    match: (c: Client) => !c.date_debut || daysUntil(c.date_debut) > 90,
  },
  {
    key: "termine",
    label: "Séjour terminé",
    match: (c: Client) => {
      if (!c.date_debut) return false;
      if (c.date_fin && todayStr() >= c.date_debut && todayStr() <= c.date_fin) return false;
      return daysUntil(c.date_debut) < 0;
    },
  },
] as const;

function ClientCard({
  client: c,
  draggable,
  dragging,
  onDragStart,
  onDragEnd,
  onOpenClient,
  showIncompleteBadge,
  syncedFromKommo,
  selectable,
  selected,
  onToggleSelect,
  onArchiverClient,
}: {
  client: Client;
  draggable: boolean;
  dragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onOpenClient: (id: string) => void;
  showIncompleteBadge: boolean;
  syncedFromKommo?: boolean;
  // Sélection multiple (page Prospects uniquement, voir `selectable` sur
  // PipelineView) — undefined partout ailleurs, aucun changement visuel ou
  // comportemental pour Clients > Pipeline.
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: (id: string) => void;
  onArchiverClient?: (id: string) => void;
}) {
  const missingInfos = showIncompleteBadge
    ? (c.infos_manquantes || []).filter((s) => s !== "Complet")
    : [];
  const incomplete = missingInfos.length > 0;

  // Pour un prospect, ces champs "officiels" ne sont souvent pas encore
  // remplis — on retombe alors sur les estimations déduites par l'IA de la
  // conversation Kommo, plutôt que de n'afficher rien du tout.
  const moisSource = c.date_debut || c.kommo_sejour_debut_estime;
  const moisLabel = moisSource ? monthYearLabel(moisSource) : null;
  const paxAdultes = c.adultes || c.kommo_nb_adultes_estime || 0;
  const paxEnfants = c.enfants || c.kommo_nb_enfants_estime || 0;
  const paxLabel = paxAdultes || paxEnfants ? `${paxAdultes}${paxEnfants ? `+${paxEnfants}` : ""} pax` : null;
  const hotelLabel = c.hotel || c.kommo_hotel_estime || null;
  const hasMiniInfo = moisLabel || paxLabel || hotelLabel;
  const stagnant = prospectStagnant(c);
  const jours = stagnant ? joursSansReponseProspect(c) : null;

  return (
    <div
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={() => onOpenClient(c.id)}
      className={`rounded-md border border-[#eaeaea] bg-white p-3 text-sm ${
        draggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
      } ${dragging ? "opacity-40" : ""}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-1.5">
          {selectable && (
            <input
              type="checkbox"
              checked={!!selected}
              onClick={(e) => e.stopPropagation()}
              onChange={() => onToggleSelect?.(c.id)}
              className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 cursor-pointer"
            />
          )}
          <div className="truncate font-medium text-[#171717]">{c.nom || "Sans nom"}</div>
        </div>
        <div className="flex flex-shrink-0 items-center gap-1.5">
          {incomplete && (
            <span
              title={missingInfos.join(", ")}
              className="h-2 w-2 flex-shrink-0 rounded-full bg-red-500"
            />
          )}
          {selectable && onArchiverClient && (
            <button
              type="button"
              title="Archiver cette carte prospect"
              onClick={(e) => {
                e.stopPropagation();
                onArchiverClient(c.id);
              }}
              className="flex-shrink-0 text-neutral-300 hover:text-[#171717]"
            >
              📦
            </button>
          )}
        </div>
      </div>
      {c.date_debut && (
        <div className="font-amounts mt-1 text-xs text-neutral-400">{fmtDate(c.date_debut)}</div>
      )}
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-neutral-400">
        {/* "À préciser" se voit, pour appeler la correction — c'est
            tout l'intérêt de ne plus écrire "WhatsApp" par défaut. Sans
            numéro de téléphone, l'indice penche vers Instagram. */}
        <span className={c.canal === CANAL_A_PRECISER ? "rounded bg-amber-100 px-1 text-amber-800" : ""}>
          {c.canal}
          {indiceCanal(c) ? ` · ${indiceCanal(c)}` : ""}
        </span>
        {c.telephone && <span>{c.telephone}</span>}
        {c.kommo_lead_id && (
          <a
            href={`https://autourdesdunes.kommo.com/leads/detail/${c.kommo_lead_id}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="font-medium text-[#0F5C56] hover:underline"
          >
            Kommo →
          </a>
        )}
      </div>
      {stagnant && jours !== null && (
        <div className="mt-1 inline-block rounded-full bg-[#8B4531]/10 px-2 py-0.5 text-[11px] font-medium text-[#8B4531]">
          {jours} j sans réponse
        </div>
      )}
      {syncedFromKommo && (
        <div
          title="La colonne de ce prospect suit automatiquement sa vraie étape dans Kommo — un déplacement manuel ici serait annulé au prochain sync."
          className="mt-1 inline-block rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-medium text-neutral-500"
        >
          🔄 Suit Kommo automatiquement
        </div>
      )}
      {hasMiniInfo && (
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-neutral-400">
          {moisLabel && <span>📅 {moisLabel}</span>}
          {paxLabel && <span>👥 {paxLabel}</span>}
          {hotelLabel && <span className="truncate">🏨 {hotelLabel}</span>}
        </div>
      )}
      {incomplete && (
        <div className="mt-1 inline-flex max-w-full items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-600">
          <span>⚠</span>
          <span>{missingInfos.join(", ")}</span>
        </div>
      )}
      {(c.tags || []).length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {(c.tags || []).map((tag) => (
            <span
              key={tag}
              className="rounded-full bg-[#fafafa] px-1.5 py-0.5 text-[10px] text-[#171717]"
            >
              {tag}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export default function PipelineView({
  clients,
  statuts,
  groupBy = "statut",
  onUpdateStatut,
  onOpenClient,
  selectable = false,
  onArchiverClient,
  onArchiverClients,
}: {
  clients: Client[];
  statuts: readonly string[];
  groupBy?: "statut" | "timing";
  onUpdateStatut: (id: string, statut: string) => void;
  onOpenClient: (id: string) => void;
  // Sélection multiple + actions groupées — page Prospects uniquement
  // (demande de Mélanie, 2026-12-13). `undefined`/`false` partout ailleurs
  // (Clients > Pipeline) : aucun changement de comportement là-bas.
  selectable?: boolean;
  onArchiverClient?: (id: string) => void;
  onArchiverClients?: (ids: string[]) => void;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [overStatut, setOverStatut] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const toggleSelect = (id: string) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const selectMany = (ids: string[]) =>
    setSelectedIds((prev) => {
      const allIn = ids.every((id) => prev.has(id));
      const next = new Set(prev);
      ids.forEach((id) => (allIn ? next.delete(id) : next.add(id)));
      return next;
    });
  const clearSelection = () => setSelectedIds(new Set());

  // Barre d'actions groupées, affichée dès qu'une sélection existe (vues
  // "statut" uniquement, jamais en groupBy="timing"). Fixe en bas de la
  // FENÊTRE (pas du conteneur) : la page n'est pas réellement contrainte en
  // hauteur (des centaines de cartes non virtualisées la rendent bien plus
  // haute que l'écran), un simple élément en fin de flux se retrouvait donc
  // à des dizaines de milliers de pixels plus bas, invisible en pratique.
  // `md:left-56` évite de recouvrir la barre latérale (w-56) sur desktop.
  const bulkBar = selectable && selectedIds.size > 0 && (
    <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-2 border-t border-[#666666]/15 bg-white px-4 py-2 shadow-[0_-2px_8px_rgba(0,0,0,0.08)] md:left-56">
      <span className="text-xs font-medium text-[#171717]">
        {selectedIds.size} sélectionné{selectedIds.size > 1 ? "s" : ""}
      </span>
      <button
        type="button"
        onClick={() => {
          selectedIds.forEach((id) => onUpdateStatut(id, "Client perdu"));
          clearSelection();
        }}
        className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-600 hover:bg-neutral-50"
      >
        Marquer perdu
      </button>
      <button
        type="button"
        onClick={() => {
          selectedIds.forEach((id) => onUpdateStatut(id, "Client confirmé"));
          clearSelection();
        }}
        className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-[#0F5C56] hover:bg-neutral-50"
      >
        ✓ Passer en client confirmé
      </button>
      {onArchiverClients && (
        <button
          type="button"
          onClick={() => {
            onArchiverClients(Array.from(selectedIds));
            clearSelection();
          }}
          className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-[#171717] hover:bg-neutral-50"
        >
          📦 Archiver
        </button>
      )}
      <button
        type="button"
        onClick={clearSelection}
        className="ml-auto text-xs text-neutral-400 hover:text-neutral-600"
      >
        Annuler la sélection
      </button>
    </div>
  );

  // Lien "Tout sélectionner"/"Tout désélectionner" scopé à un sous-ensemble
  // de cartes (colonne entière ou sous-groupe par mois) — même logique de
  // bascule que selectMany ci-dessus. Fonction normale (pas un composant
  // imbriqué défini pendant le rendu, qui réinitialiserait son état à
  // chaque rendu) : s'utilise comme `{renderSelectAll(ids)}`.
  const renderSelectAll = (ids: string[]) => {
    if (!selectable || ids.length === 0) return null;
    const allSelected = ids.every((id) => selectedIds.has(id));
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          selectMany(ids);
        }}
        className="text-[10px] font-medium text-[#0F5C56] hover:underline"
      >
        {allSelected ? "Tout désélectionner" : "Tout sélectionner"}
      </button>
    );
  };

  const q = query.trim().toLowerCase();
  const filteredClients = q
    ? clients.filter(
        (c) =>
          c.nom.toLowerCase().includes(q) ||
          c.hotel.toLowerCase().includes(q) ||
          (c.tags || []).some((tag) => tag.toLowerCase().includes(q))
      )
    : clients;

  const searchBar = (
    <div className="border-b border-[#666666]/15 bg-white px-6 py-2.5">
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Rechercher par nom, hôtel ou tag…"
        className="input w-full max-w-xs text-sm"
      />
    </div>
  );

  if (groupBy === "timing") {
    // Un client annulé ou un prospect perdu n'a plus rien à voir avec la
    // proximité d'un séjour (souvent déjà passée, sans intérêt, ou jamais
    // fixée) — colonnes à part plutôt que mélangés aux clients actifs dans
    // "Plus tard / date à définir".
    const clientsAnnules = filteredClients.filter((c) => c.statut === "Client annulé");
    const clientsPerdus = filteredClients.filter((c) => c.statut === "Client perdu");
    const clientsActifs = filteredClients.filter(
      (c) => c.statut !== "Client annulé" && c.statut !== "Client perdu"
    );
    const renderColumn = (key: string, label: string, items: Client[]) => (
      <div
        key={key}
        className="flex w-64 flex-shrink-0 flex-col rounded-lg border border-[#666666]/15 bg-[#fafafa]/30 p-2"
      >
        <div className="mb-2 flex items-center gap-2 px-1">
          <span className="text-xs font-semibold text-[#171717]">{label}</span>
          <span className="ml-auto text-xs text-neutral-400">{items.length}</span>
        </div>
        <div className="flex flex-1 flex-col gap-2 overflow-y-auto">
          {items.map((c) => (
            <ClientCard
              key={c.id}
              client={c}
              draggable={false}
              dragging={false}
              onDragStart={() => {}}
              onDragEnd={() => {}}
              onOpenClient={onOpenClient}
              showIncompleteBadge
            />
          ))}
          {items.length === 0 && <div className="p-2 text-center text-xs text-neutral-300">Vide</div>}
        </div>
      </div>
    );
    return (
      <div className="flex h-full flex-col">
        {searchBar}
        <div className="flex flex-1 gap-4 overflow-x-auto p-6">
          {TIMING_BUCKETS.map((bucket) =>
            renderColumn(bucket.key, bucket.label, clientsActifs.filter(bucket.match))
          )}
          {renderColumn("perdu", "Client perdu", clientsPerdus)}
          {renderColumn("annule", "Client annulé", clientsAnnules)}
        </div>
      </div>
    );
  }

  // Vue "une seule étape" (sidebar : un statut précis plutôt que "Toutes les
  // étapes") — une seule colonne à l'écran, donc la place gagnée sert à
  // étaler les mois côte à côte plutôt qu'à les empiler en sous-titres.
  if (statuts.length === 1) {
    const statut = statuts[0];
    const items = filteredClients
      .filter((c) => c.statut === statut)
      .sort((a, b) => urgenceProspect(b) - urgenceProspect(a));
    const groups = groupByMonth(items);
    return (
      <div className="flex h-full flex-col">
        {searchBar}
        <div className="flex-1 overflow-x-auto p-6">
          <div className="mb-3 flex items-center gap-2 px-1">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: STATUT_COLORS[statut] }}
            />
            <span className="text-sm font-semibold text-[#171717]">{statut}</span>
            <span className="text-xs text-neutral-400">{items.length}</span>
            <span className="ml-auto">
              {renderSelectAll(items.map((c) => c.id))}
            </span>
          </div>
          <div className="flex gap-3">
            {groups.map((g) => {
              const syncedParKommo = (c: Client) =>
                !!c.kommo_lead_id && PROSPECT_STATUTS.includes(c.statut);
              return (
                <div
                  key={g.key}
                  className="flex w-56 flex-shrink-0 flex-col gap-2 rounded-lg border border-[#666666]/15 bg-[#fafafa]/30 p-2"
                >
                  <div className="flex items-baseline justify-between border-b border-dashed border-[#666666]/20 px-1 pb-1">
                    <span className="font-amounts text-[10px] font-semibold uppercase tracking-wide text-[#0F5C56]">
                      {g.label}
                    </span>
                    <span className="flex items-baseline gap-1.5">
                      <span className="text-[10px] text-neutral-400">{g.items.length}</span>
                      {renderSelectAll(g.items.map((c) => c.id))}
                    </span>
                  </div>
                  {g.items.map((c) => (
                    <ClientCard
                      key={c.id}
                      client={c}
                      draggable={false}
                      dragging={false}
                      onDragStart={() => {}}
                      onDragEnd={() => {}}
                      onOpenClient={onOpenClient}
                      showIncompleteBadge={false}
                      syncedFromKommo={syncedParKommo(c)}
                      selectable={selectable}
                      selected={selectedIds.has(c.id)}
                      onToggleSelect={toggleSelect}
                      onArchiverClient={onArchiverClient}
                    />
                  ))}
                </div>
              );
            })}
            {groups.length === 0 && (
              <div className="p-2 text-center text-xs text-neutral-300">Vide</div>
            )}
          </div>
        </div>
        {bulkBar}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {searchBar}
      <div className="flex flex-1 gap-4 overflow-x-auto p-6">
      {statuts.map((statut) => {
        // Les plus urgents en premier — combine l'ancienneté du silence et
        // la proximité du départ (voir urgenceProspect, resa.ts) plutôt
        // qu'un tri par date de création qui ne dit rien de l'urgence.
        const items = filteredClients
          .filter((c) => c.statut === statut)
          .sort((a, b) => urgenceProspect(b) - urgenceProspect(a));
        // "Toutes les étapes" affiche déjà 5+ colonnes côte à côte : les mois
        // sont ici de simples sous-titres à l'intérieur de la colonne plutôt
        // que de nouvelles colonnes, pour ne pas multiplier la largeur.
        const groups = groupByMonth(items);
        return (
          <div
            key={statut}
            onDragOver={(e) => {
              e.preventDefault();
              setOverStatut(statut);
            }}
            onDragLeave={() => setOverStatut((s) => (s === statut ? null : s))}
            onDrop={() => {
              if (dragId) onUpdateStatut(dragId, statut);
              setDragId(null);
              setOverStatut(null);
            }}
            className={`flex w-64 flex-shrink-0 flex-col rounded-lg border p-2 ${
              overStatut === statut
                ? "border-[#171717] bg-[#fafafa]/60"
                : "border-[#666666]/15 bg-[#fafafa]/30"
            }`}
          >
            <div className="mb-2 flex items-center gap-2 px-1">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: STATUT_COLORS[statut] }}
              />
              <span className="text-xs font-semibold text-[#171717]">{statut}</span>
              <span className="text-xs text-neutral-400">{items.length}</span>
              <span className="ml-auto">
                {renderSelectAll(items.map((c) => c.id))}
              </span>
            </div>

            <div className="flex flex-1 flex-col gap-2 overflow-y-auto">
              {groups.map((g) => (
                <div key={g.key} className="flex flex-col gap-2">
                  <div className="flex items-baseline justify-between px-1 pt-1">
                    <span className="font-amounts text-[10px] font-semibold uppercase tracking-wide text-[#0F5C56]">
                      {g.label}
                    </span>
                    {renderSelectAll(g.items.map((c) => c.id))}
                  </div>
                  {g.items.map((c) => {
                    // Un prospect lié à Kommo a son statut déjà auto-synchronisé
                    // (webhook + cron kommo-reconcile) depuis sa vraie étape
                    // Kommo — le déplacer manuellement ici serait sans effet
                    // durable, annulé au prochain sync. Uniquement pour les
                    // statuts actifs suivis par ce sync (voir ACTIVE_STATUSES
                    // dans kommo-reconcile) : "Client perdu" est une décision
                    // manuelle jamais touchée par le sync, donc reste déplaçable.
                    const syncedParKommo = !!c.kommo_lead_id && PROSPECT_STATUTS.includes(c.statut);
                    return (
                      <ClientCard
                        key={c.id}
                        client={c}
                        draggable={!syncedParKommo}
                        dragging={dragId === c.id}
                        onDragStart={() => setDragId(c.id)}
                        onDragEnd={() => setDragId(null)}
                        onOpenClient={onOpenClient}
                        showIncompleteBadge={false}
                        syncedFromKommo={syncedParKommo}
                        selectable={selectable}
                        selected={selectedIds.has(c.id)}
                        onToggleSelect={toggleSelect}
                        onArchiverClient={onArchiverClient}
                      />
                    );
                  })}
                </div>
              ))}
              {items.length === 0 && (
                <div className="p-2 text-center text-xs text-neutral-300">Vide</div>
              )}
            </div>
          </div>
        );
      })}
      </div>
      {bulkBar}
    </div>
  );
}
