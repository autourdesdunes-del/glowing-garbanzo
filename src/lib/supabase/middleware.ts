import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // getUser() interroge le serveur d'auth Supabase à chaque requête. Un
  // échec passager — réseau, 429, 5xx, ou le jeton en pleine rotation
  // parce qu'un AUTRE onglet vient de le rafraîchir — renvoyait user:null
  // exactement comme une vraie absence de session, et l'onglet partait sur
  // /login alors que les autres restaient connectés (vécu le 2026-12-27
  // avec cinq onglets ouverts). On distingue maintenant les deux : une
  // erreur passagère vaut un second essai, et si elle persiste alors
  // qu'un cookie de session est bien là, on laisse passer la requête — les
  // données restent protégées par la RLS, et c'est l'application qui
  // gérera une session réellement invalide.
  const estPassagere = (statut?: number) =>
    statut === undefined || statut === 429 || statut >= 500;

  let { data: { user }, error } = await supabase.auth.getUser();
  if (!user && error && estPassagere((error as { status?: number }).status)) {
    await new Promise((r) => setTimeout(r, 300));
    ({ data: { user }, error } = await supabase.auth.getUser());
  }

  const isAuthRoute = request.nextUrl.pathname.startsWith("/login");
  const aUnCookieDeSession = request.cookies
    .getAll()
    .some((c) => c.name.startsWith("sb-") && c.name.includes("auth-token"));
  const echecPassager =
    !user && !!error && estPassagere((error as { status?: number }).status) && aUnCookieDeSession;

  if (!user && !isAuthRoute && !echecPassager) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  if (user && isAuthRoute) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}
