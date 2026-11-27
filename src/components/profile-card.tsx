"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type AccountState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; user: User };

export function ProfileCard() {
  const router = useRouter();
  const [account, setAccount] = useState<AccountState>({ status: "loading" });
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  useEffect(() => {
    let active = true;
    try {
      void createSupabaseBrowserClient()
        .auth.getUser()
        .then(({ data, error }) => {
          if (!active) return;
          if (error) {
            setAccount({ status: "error", message: error.message });
          } else if (data.user) {
            setAccount({ status: "ready", user: data.user });
          } else {
            setAccount({ status: "error", message: "No signed-in account was found." });
          }
        })
        .catch((error: unknown) => {
          if (active) {
            setAccount({
              status: "error",
              message: error instanceof Error ? error.message : "Could not load account details.",
            });
          }
        });
    } catch (error) {
      setAccount({
        status: "error",
        message: error instanceof Error ? error.message : "Could not load account details.",
      });
    }
    return () => {
      active = false;
    };
  }, []);

  async function signOut() {
    setSigningOut(true);
    setSignOutError("");
    try {
      const { error } = await createSupabaseBrowserClient().auth.signOut();
      if (error) throw error;
      router.replace("/login");
      router.refresh();
    } catch (error) {
      setSignOutError(error instanceof Error ? error.message : "Could not sign out.");
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="rounded-2xl border border-ink-100 bg-surface p-5 shadow-lg shadow-black/10">
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-accent-600">Account</p>
      <h2 className="mt-1 text-lg font-semibold text-ink-900">Your profile</h2>
      {account.status === "loading" ? (
        <div className="skeleton mt-4 h-12 w-full" aria-label="Loading profile" />
      ) : account.status === "error" ? (
        <p role="alert" className="mt-3 text-sm text-alert-700">{account.message}</p>
      ) : (
        <div className="mt-4 rounded-xl bg-ink-50 px-4 py-3">
          <p className="text-[11px] text-ink-500">Signed in with</p>
          <p className="mt-1 break-all text-sm font-medium text-ink-900">
            {account.user.phone ?? account.user.email ?? "Verified account"}
          </p>
        </div>
      )}
      <button
        type="button"
        onClick={signOut}
        disabled={signingOut}
        className="mt-4 min-h-11 w-full rounded-xl border border-ink-200 px-4 text-sm font-semibold text-ink-800 transition hover:bg-ink-50 disabled:opacity-60"
      >
        {signingOut ? "Signing out…" : "Sign out"}
      </button>
      {signOutError ? <p role="alert" className="mt-2 text-xs text-alert-700">{signOutError}</p> : null}
    </div>
  );
}
