import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json | undefined };

interface Database {
  public: {
    Tables: {
      live_dataset_snapshots: {
        Row: { id: string; payload: Json; provider_status: Json; updated_at: string };
        Insert: { id: string; payload: Json; provider_status?: Json; updated_at?: string };
        Update: { id?: string; payload?: Json; provider_status?: Json; updated_at?: string };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

let adminClient: SupabaseClient<Database> | null = null;

export function getAdminSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error("Supabase server configuration is missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
  }

  if (!adminClient) {
    adminClient = createClient<Database>(url, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return adminClient;
}
