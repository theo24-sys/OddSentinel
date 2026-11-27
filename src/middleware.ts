import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAuthConfig } from "@/lib/supabase/config";

// Keep page and API authorization ahead of route handlers.
function safeDestination(value: string | null, origin: string): string {
  if (!value?.startsWith("/")) return "/";
  try {
    const destination = new URL(value, origin);
    if (destination.origin !== origin) return "/";
    return `${destination.pathname}${destination.search}${destination.hash}`;
  } catch {
    return "/";
  }
}

function copyCookies(from: NextResponse, to: NextResponse): void {
  for (const cookie of from.cookies.getAll()) to.cookies.set(cookie);
}

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (pathname === "/api/cron/ingest") return NextResponse.next();

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-oddsintel-pathname", pathname);
  let response = NextResponse.next({ request: { headers: requestHeaders } });

  const isLoginPage = pathname === "/login";
  const isApiRoute = pathname.startsWith("/api/");
  const supabaseConfig = getSupabaseAuthConfig();

  if (!supabaseConfig) {
    if (isLoginPage) return response;
    if (isApiRoute) {
      return NextResponse.json(
        { error: "Supabase authentication URL is invalid or the public anon key is not configured." },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
    const redirect = NextResponse.redirect(loginUrl);
    redirect.headers.set("Cache-Control", "no-store");
    return redirect;
  }

  const supabase = createServerClient(supabaseConfig.url, supabaseConfig.anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        requestHeaders.set("cookie", request.cookies.toString());
        response = NextResponse.next({ request: { headers: requestHeaders } });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  let user;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error && (error.status ?? 0) >= 500) throw error;
    user = data.user;
  } catch (error) {
    console.error("Supabase session check failed:", error instanceof Error ? error.message : "unknown error");
    const unavailable = NextResponse.json(
      { error: "Authentication service is unavailable." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
    copyCookies(response, unavailable);
    return unavailable;
  }

  response.headers.set("Cache-Control", "private, no-store");

  if (isLoginPage) {
    if (!user) return response;
    const destination = new URL(
      safeDestination(request.nextUrl.searchParams.get("next"), request.nextUrl.origin),
      request.nextUrl.origin,
    );
    const redirect = NextResponse.redirect(destination);
    redirect.headers.set("Cache-Control", "no-store");
    copyCookies(response, redirect);
    return redirect;
  }

  if (!user) {
    if (isApiRoute) {
      const unauthorized = NextResponse.json(
        { error: "Authentication required." },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
      copyCookies(response, unauthorized);
      return unauthorized;
    }
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
    const redirect = NextResponse.redirect(loginUrl);
    redirect.headers.set("Cache-Control", "no-store");
    copyCookies(response, redirect);
    return redirect;
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
