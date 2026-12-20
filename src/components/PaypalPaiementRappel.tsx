"use client";

import { useEffect, useState } from "react";
import { Client, PaypalPaiement } from "@/lib/types";
import { paypalRappelDueKey } from "@/lib/paypalRappel";
import { deaccent } from "@/lib/deaccent";
import { montantFrais, peutOffrirFrais } from "@/lib/fraisPaypal";

function euros(n: number) {
  return (Number(n) || 0).toLocaleString("fr-FR");
}

// Prévient toute l'équipe qu'un paiement PayPal reçu n'est pas encore
// rattaché à un client — premier pop-up dans l'heure qui suit la
// réception, puis toutes les 3h tant qu'il traîne (même cadence que
// BilletEnvoiRappels). Le rattachement se fait directement depuis le
// pop-up, pas besoin d'aller chercher Suivis > Paiements PayPal.
export default function PaypalPaiementRappel({
  paypalPaiements,
  clients,
  onRattacher,
}: {
  paypalPaiements: PaypalPaiement[];
  clients: Client[];
  onRattacher: (
    paiementId: string,
    clientId: string,
    type: "acompte" | "etape" | "solde" | "reprise",
    fraisOfferts: boolean
  ) => void;
}) {
  const [alert, setAlert] = useState<{ p: PaypalPaiement; key: string } | null>(null);
  const [query, setQuery] = useState("");
  // Un paiement PayPal en cours de dossier n'est pas toujours l'acompte —
  // ça peut être un règlement en cours de séjour ou le solde. On demande à
  // l'employée de trancher une fois le client identifié, plutôt que de
  // toujours le compter comme acompte.
  const [clientChoisi, setClientChoisi] = useState<Client | null>(null);
  // Même question que dans Suivis > Paiements PayPal : des frais prélevés
  // doivent être arbitrés avant d'enregistrer, sinon la différence reste
  // due au séjour (voir lib/fraisPaypal.ts).
  const [typeEnAttente, setTypeEnAttente] = useState<
    "acompte" | "etape" | "solde" | "reprise" | null
  >(null);

  useEffect(() => {
    const check = () => {
      const now = new Date();
      for (const p of paypalPaiements) {
        const storageKey = "paypal-rappel-" + p.id;
        const lastShown = localStorage.getItem(storageKey);
        const due = paypalRappelDueKey(p, lastShown, now);
        if (due) {
          setAlert({ p, key: due });
          return; // un seul pop-up à la fois ; le suivant apparaît au prochain check
        }
      }
    };

    check();
    const id = setInterval(check, 60000);
    return () => clearInterval(id);
  }, [paypalPaiements]);

  if (!alert) return null;

  const { p } = alert;
  const dismiss = () => {
    localStorage.setItem("paypal-rappel-" + p.id, alert.key);
    setAlert(null);
    setQuery("");
    setClientChoisi(null);
  };

  const rattacher = (type: "acompte" | "etape" | "solde" | "reprise") => {
    if (!clientChoisi) return;
    if (peutOffrirFrais(p)) {
      setTypeEnAttente(type);
      return;
    }
    valider(type, false);
  };

  const valider = (type: "acompte" | "etape" | "solde" | "reprise", fraisOfferts: boolean) => {
    if (!clientChoisi) return;
    onRattacher(p.id, clientChoisi.id, type, fraisOfferts);
    setAlert(null);
    setQuery("");
    setClientChoisi(null);
    setTypeEnAttente(null);
  };

  const matches =
    query.trim().length >= 2
      ? clients
          .filter((c) => deaccent((c.nom || "").toLowerCase()).includes(deaccent(query.trim().toLowerCase())))
          .slice(0, 6)
      : [];

  // Un acompte/solde déjà RÉGLÉ ne doit jamais être écrasé — désactivé ici
  // plutôt que de laisser cliquer pour échouer (voir garde-fou côté
  // rattacherPaypalPaiement dans AppShell). acompte_montant/acompte_valide
  // sont posés dès qu'un montant est prévu (avant tout encaissement) : les
  // exclure d'ici évite de bloquer à tort le rattachement d'un PayPal qui
  // sert justement à encaisser cet acompte prévu.
  const acompteDejaPris =
    !!clientChoisi &&
    (clientChoisi.acompte_paye ||
      (!!clientChoisi.paiement_type && clientChoisi.paiement_type !== "acompte"));
  const soldeDejaPris = !!clientChoisi && clientChoisi.solde_paye;
  // Une reprise en cours (nouvelle activité ajoutée après un solde déjà
  // clôturé) n'était rattachable qu'en "étape" — sans bouton dédié, le
  // paiement était bien enregistré mais reprise_montant/mode restaient tels
  // quels : le bandeau "En attente de règlement" continuait d'afficher un
  // argent pourtant déjà reçu, avec le risque qu'on le fasse redemander au
  // client, ou qu'un second passage par "Marquer réglé" double-compte le
  // même montant (voir marquerRepriseReglee, client-steps.tsx).
  const repriseEnCours = !!clientChoisi && Number(clientChoisi.reprise_montant) > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="flex max-h-[85dvh] w-full max-w-md flex-col rounded-lg bg-white shadow-xl">
        <div className="min-h-0 overflow-y-auto p-5 pb-0">
        <h2 className="font-heading text-base font-semibold text-[#171717]">💰 Paiement PayPal à rattacher</h2>
        <p className="mt-3 text-sm text-[#171717]">
          <strong>{p.payeur_nom || "Un client"}</strong> a envoyé{" "}
          <strong>{euros(p.montant_net)} €</strong> via PayPal
          {p.entre_proches ? " (entre proches)" : " (frais prélevés)"} — à quel client le rattacher ?
        </p>
        {!clientChoisi ? (
          <div className="mt-3">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Chercher un client…"
              autoFocus
              className="input text-sm"
            />
            {matches.length > 0 && (
              <div className="mt-1.5 divide-y divide-neutral-100 overflow-hidden rounded-md border border-neutral-200">
                {matches.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => setClientChoisi(c)}
                    className="block w-full px-3 py-1.5 text-left text-sm hover:bg-[#fafafa]"
                  >
                    {c.nom || "Sans nom"}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : typeEnAttente ? (
          <div className="mt-3">
            <p className="text-sm text-neutral-600">
              PayPal a prélevé <strong>{euros(montantFrais(p))} €</strong> de frais (
              {euros(p.montant)} € envoyés, {euros(p.montant_net)} € reçus). Qui les prend à sa
              charge ?
            </p>
            <div className="mt-2 flex flex-col gap-1.5">
              <button
                onClick={() => valider(typeEnAttente, true)}
                className="rounded-md border border-[#0F5C56] bg-[#0F5C56]/10 px-3 py-2 text-left text-sm font-medium text-[#0F5C56] hover:bg-[#0F5C56]/20"
              >
                Frais offerts par l&apos;agence
              </button>
              <button
                onClick={() => valider(typeEnAttente, false)}
                className="rounded-md border border-neutral-300 px-3 py-2 text-left text-sm hover:bg-[#fafafa]"
              >
                Frais à la charge du client
              </button>
            </div>
            <button
              onClick={() => setTypeEnAttente(null)}
              className="mt-2 text-xs text-neutral-400 hover:underline"
            >
              ‹ Retour
            </button>
          </div>
        ) : (
          <div className="mt-3">
            <p className="text-sm text-neutral-600">
              Pour <strong>{clientChoisi.nom || "Sans nom"}</strong>, ce paiement correspond à :
            </p>
            <div className="mt-2 flex flex-col gap-1.5">
              <button
                onClick={() => rattacher("acompte")}
                disabled={acompteDejaPris}
                title={acompteDejaPris ? "Un acompte est déjà réglé — ne peut pas être écrasé" : undefined}
                className="rounded-md border border-neutral-300 px-3 py-2 text-left text-sm hover:bg-[#fafafa] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
              >
                L&apos;acompte{acompteDejaPris ? " — déjà réglé" : ""}
              </button>
              <button
                onClick={() => rattacher("etape")}
                className="rounded-md border border-neutral-300 px-3 py-2 text-left text-sm hover:bg-[#fafafa]"
              >
                Un paiement en cours de séjour
              </button>
              <button
                onClick={() => rattacher("solde")}
                disabled={soldeDejaPris}
                title={soldeDejaPris ? "Le solde est déjà réglé — ne peut pas être écrasé" : undefined}
                className="rounded-md border border-neutral-300 px-3 py-2 text-left text-sm hover:bg-[#fafafa] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
              >
                Le solde{soldeDejaPris ? " — déjà réglé" : ""}
              </button>
              {repriseEnCours && (
                <button
                  onClick={() => rattacher("reprise")}
                  className="rounded-md border border-orange-300 bg-orange-50 px-3 py-2 text-left text-sm text-orange-700 hover:bg-orange-100"
                >
                  La reprise en attente ({euros(clientChoisi.reprise_montant)} €, nouvelle activité)
                </button>
              )}
            </div>
            <button
              onClick={() => setClientChoisi(null)}
              className="mt-2 text-xs text-neutral-400 hover:underline"
            >
              ‹ Choisir un autre client
            </button>
          </div>
        )}
        </div>
        <div className="flex-shrink-0 p-5 pt-4">
          <button
            onClick={dismiss}
            className="w-full rounded-md border border-[#171717]/20 px-3 py-2 text-sm font-medium text-[#171717] hover:bg-[#fafafa]"
          >
            Plus tard
          </button>
        </div>
      </div>
    </div>
  );
}
