import { CANAL_A_PRECISER } from "./constants";
// Décodage des payloads webhook Kommo. Kommo envoie du
// application/x-www-form-urlencoded avec des clés en notation crochets
// (ex: "leads[status][0][id]=123"), qu'il faut reconstruire en objet
// imbriqué avant de pouvoir le lire normalement.

export function parseKommoFormBody(body: string): Record<string, unknown> {
    const params = new URLSearchParams(body);
    const root: Record<string, unknown> = {};

  for (const [rawKey, value] of params.entries()) {
        const path = rawKey
          .replace(/\]/g, "")
          .split("[")
          .map((segment) => segment.trim());

      let node: Record<string, unknown> = root;
        for (let i = 0; i < path.length - 1; i++) {
                const key = path[i];
                const nextKeyIsIndex = /^\d+$/.test(path[i + 1]);
                if (node[key] === undefined) {
                          node[key] = nextKeyIsIndex ? [] : {};
                }
                node = node[key] as Record<string, unknown>;
        }
        const lastKey = path[path.length - 1];
        (node as Record<string, unknown>)[lastKey] = value;
  }

  return root;
}

function capitalize(word: string): string {
    return word ? word[0].toUpperCase() + word.slice(1).toLowerCase() : word;
}

// Les employées ajoutent parfois un ✅ (ou variante) devant le nom dans
// Kommo pour se signaler à elles-mêmes qu'une fiche a été vérifiée — utile
// sur Kommo, mais ça ne doit jamais apparaître côté CRM. On applique aussi
// la convention "Prénom NOM" : prénom avec une majuscule initiale, nom de
// famille tout en majuscules — quelle que soit la casse saisie sur Kommo.
export function cleanKommoName(raw: string): string {
    const name = raw.replace(/[✅✔️✔☑️☑]/g, "").trim().replace(/\s+/g, " ");
    if (!name) return name;
    const parts = name.split(" ");
    if (parts.length < 2) return capitalize(parts[0]);
    const [prenom, ...reste] = parts;
    return `${capitalize(prenom)} ${reste.join(" ").toUpperCase()}`;
}

// Un nom Kommo (contact/lead) est souvent juste un prénom ou un pseudo
// WhatsApp/Instagram ("Kika", "Camcam") jamais mis à jour, alors que
// l'équipe tape le nom complet "Prénom NOM" à la main dans le CRM une fois
// le client identifié. Sans ce garde-fou, chaque nouveau message Kommo
// réécrasait ce nom complet par le pseudo — perte constatée le 30/09 sur
// 257 fiches. Un nom "déjà complet" (2 mots ou plus, pas un nom provisoire
// "Lead/Contact Kommo #...") ne doit plus jamais être réécrasé par la
// resynchro automatique, seulement complété quand il est vide/provisoire.
export function nomSembleComplet(nom: string | null | undefined): boolean {
    if (!nom) return false;
    if (nomProvisoire(nom)) return false;
    return nom.trim().split(/\s+/).length >= 2;
}

// Un nom de carte qui ne désigne personne. Deux familles : celle que ce
// code pose lui-même ("Lead Kommo #123") et celle que Kommo donne par
// défaut à un lead jamais renommé ("Lead #25248470" — 588 des 600
// derniers événements). La seconde manquait : comptée comme un "nom
// complet" (deux mots), elle n'était jamais resynchronisée, la carte
// restait nommée "Lead #xxx" et la recherche par nom ne la trouvait
// jamais (relevé par Mélanie le 2026-12-26).
export function nomProvisoire(nom: string | null | undefined): boolean {
    const n = (nom || "").trim();
    if (!n) return true;
    return /^(lead|contact|deal|сделка)\s*(kommo)?\s*#\s*\d+$/i.test(n);
}

// Correspondance entre les étapes du pipeline Kommo (compte
// autourdesdunes, pipeline "Pipeline" id 14220187) et le statut CRM.
// Ids récupérés via GET /api/v4/leads/pipelines le 2026-08-08 — à mettre
// à jour si les étapes du pipeline changent côté Kommo.
export const KOMMO_STATUS_MAP: Record<number, { nom: string; statutCrm: string }> = {
      109792979: { nom: "Incoming leads", statutCrm: "Prospect" },
      109792983: { nom: "Prospect", statutCrm: "Prospect" },
      109792987: { nom: "À relancer", statutCrm: "À relancer" },
      109792991: { nom: "Programme envoyé", statutCrm: "Programme envoyé" },
      109792995: { nom: "Demande d'infos envoyée", statutCrm: "Demande d'infos envoyée" },
      142: { nom: "Réservé", statutCrm: "Client confirmé" },
      143: { nom: "Client perdu", statutCrm: "Client perdu" },
      // Étape ajoutée côté Kommo après la table d'origine : sans elle, un
      // lead posé là n'était jamais rattrapé et sa fiche restait
      // "Prospect", donc relancée indéfiniment (demande de Mélanie,
      // 2026-12-26).
      111067379: { nom: "Client annulé", statutCrm: "Client annulé" },
};

// Sens inverse (écriture CRM → Kommo) : un statut CRM ne pointe jamais vers
// "Incoming leads" (109792979) — c'est une étape d'accueil transitoire côté
// Kommo, on ne veut jamais y renvoyer un lead manuellement depuis le CRM.
export const CRM_STATUT_TO_KOMMO_STATUS_ID: Record<string, number> = {
    "Prospect": 109792983,
    "À relancer": 109792987,
    "Programme envoyé": 109792991,
    "Demande d'infos envoyée": 109792995,
    "Client confirmé": 142,
    "Client perdu": 143,
};

export type KommoEventType =
    | "lead_status_changed"
  | "lead_added"
  | "contact_added_or_updated"
  | "task_added_or_updated"
  | "talk"
  | "inconnu";

export function detectKommoEventType(payload: Record<string, unknown>): KommoEventType {
    const leads = payload.leads as Record<string, unknown> | undefined;
    if (leads?.status) return "lead_status_changed";
    if (leads?.add) return "lead_added";

  const contacts = payload.contacts as Record<string, unknown> | undefined;
    if (contacts?.add || contacts?.update) return "contact_added_or_updated";

  if (payload.task) return "task_added_or_updated";
    if (payload.talks || payload.message) return "talk";

  return "inconnu";
}

function asArray(value: unknown): Record<string, unknown>[] {
    if (!value) return [];
    if (Array.isArray(value)) return value as Record<string, unknown>[];
    if (typeof value === "object") return Object.values(value as object) as Record<string, unknown>[];
    return [];
}

export function extractLeadEntries(payload: Record<string, unknown>): Record<string, unknown>[] {
    const leads = payload.leads as Record<string, unknown> | undefined;
    if (!leads) return [];
    return [...asArray(leads.status), ...asArray(leads.add)];
}

export function extractContactEntries(payload: Record<string, unknown>): Record<string, unknown>[] {
    const contacts = payload.contacts as Record<string, unknown> | undefined;
    if (!contacts) return [];
    return [...asArray(contacts.add), ...asArray(contacts.update)];
}

// Les custom_fields Kommo classiques arrivent en forme
// custom_fields[0][code]=PHONE / custom_fields[0][values][0][value]=...
export function extractCustomFieldValue(
    entry: Record<string, unknown>,
    code: string
  ): string | undefined {
    const fields = asArray(entry.custom_fields);
    const field = fields.find((f) => f.code === code || f.id === code);
    if (!field) return undefined;
    const values = asArray(field.values);
    const first = values[0]?.value;
    return typeof first === "string" ? first : undefined;
}

// Le payload du webhook Salesbot ("message reçu") porte le contact
// complet du lead, mais à trois endroits selon les cas :
// additional_data.main_contact_phones, additional_data.main_contact
// .all_phones, ou additional_data.contacts[].all_phones. Le code ne
// lisait que le premier — vide sur 261 des 600 derniers événements —, si
// bien qu'aucun rapprochement par téléphone n'était tenté et qu'une
// carte prospect était créée en doublon du dossier confirmé (relevé le
// 2026-12-26). On regarde donc les trois.
export type PayloadKommoAdditionalData = {
  name?: string;
  main_contact?: ContactKommo;
  main_contact_phones?: { simple_value?: string };
  contacts?: ContactKommo[];
};

// custom_fields_values est un OBJET indexé par code de champ côté
// Salesbot ({ username: { simple_value } }), pas le tableau que rend
// l'API v4 — les deux formes existent selon la source.
type ContactKommo = {
  id?: number;
  name?: string;
  all_phones?: { simple_value?: string };
  custom_fields_values?: Record<string, { simple_value?: string }> | null;
};

// Déduit le canal du contact Kommo : un téléphone, c'est WhatsApp ; un
// pseudo Instagram (champ "username"), c'est Instagram ; sinon on le dit
// (règle de Mélanie, 2026-12-26). Le champ username existe bien dans les
// payloads mais Kommo ne le remplit jamais aujourd'hui (0 fois sur 1000
// messages relus) : la branche Instagram est donc écrite pour le jour où
// il le sera, et en attendant ces contacts tombent honnêtement sur
// "À préciser" au lieu d'être étiquetés WhatsApp à tort.
export function canalDuContact(contact: {
  telephone?: string;
  username?: string;
}): string {
  if (contact.username && contact.username.trim()) return "Instagram";
  if (contact.telephone && contact.telephone.replace(/\D/g, "").length >= 6) return "WhatsApp";
  return CANAL_A_PRECISER;
}

export function contactDuPayload(additionalData: unknown): {
  telephone: string;
  contactId: number | null;
  nomContact: string;
  nomLead: string;
  username: string;
  canal: string;
} {
  const ad = (additionalData || {}) as PayloadKommoAdditionalData;
  const contacts = [ad.main_contact, ...(ad.contacts || [])].filter(Boolean) as NonNullable<
    PayloadKommoAdditionalData["main_contact"]
  >[];
  const telephone =
    ad.main_contact_phones?.simple_value ||
    contacts.map((c) => c.all_phones?.simple_value).find((t) => !!t && t.replace(/\D/g, "").length >= 6) ||
    "";
  const avecId = contacts.find((c) => c.id);
  const username =
    contacts
      .map((c) => c.custom_fields_values?.username?.simple_value)
      .find((v) => !!v && v.trim()) || "";
  return {
    telephone: telephone || "",
    contactId: avecId?.id ?? null,
    nomContact: cleanKommoName(avecId?.name || ""),
    nomLead: cleanKommoName(typeof ad.name === "string" ? ad.name : ""),
    username: username.trim(),
    canal: canalDuContact({ telephone, username }),
  };
}
