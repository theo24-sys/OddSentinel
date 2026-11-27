"use client";

import { createBrowserClient } from "@supabase/ssr";
import { getSupabaseAuthConfig } from "./config";

export function createSupabaseBrowserClient() {
  const config = getSupabaseAuthConfig();
  if (!config) {
    throw new Error("Supabase URL must be a valid HTTP(S) URL and the public anon key must be configured.");
  }
  return createBrowserClient(config.url, config.anonKey);
}
