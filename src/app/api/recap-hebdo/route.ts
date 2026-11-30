import { createClient as createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { RECAP_EMPLOYEES, RecapEmployee, construireRecap } from "@/lib/recapHebdo";

// Données complètes du récap hebdo de motivation pour l'employée connectée
// (popup RecapHebdoAssistant.tsx) — demande de Mélanie, 2026-11-30. Appelé
// une seule fois par semaine (au moment où le popup doit s'afficher), pas
// en polling : le composant vérifie recap_hebdo_etat (léger) et n'appelle
// cette route que quand il doit réellement afficher quelque chose.
export async function GET() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "Non authentifié." }, { status: 401 });

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("prenom").eq("id", user.id).single();
  const prenom = profile?.prenom as RecapEmployee | undefined;
  if (!prenom || !RECAP_EMPLOYEES.includes(prenom)) {
    return Response.json({ error: "Récap non disponible pour ce compte." }, { status: 403 });
  }

  const data = await construireRecap(admin, prenom);
  return Response.json(data);
}
