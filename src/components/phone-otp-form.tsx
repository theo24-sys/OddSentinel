"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

interface PhoneOtpFormProps {
  configured: boolean;
  returnTo: string;
}

export function PhoneOtpForm({ configured, returnTo }: PhoneOtpFormProps) {
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [token, setToken] = useState("");
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function sendOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");

    const normalizedPhone = phone.trim().replace(/[\s().-]/g, "");
    if (!/^\+[1-9]\d{7,14}$/.test(normalizedPhone)) {
      setError("Enter a valid phone number in international format, including + and country code.");
      return;
    }

    setBusy(true);
    try {
      const { error: authError } = await createSupabaseBrowserClient().auth.signInWithOtp({
        phone: normalizedPhone,
        options: { shouldCreateUser: true },
      });
      if (authError) throw authError;
      setPhone(normalizedPhone);
      setStep("otp");
      setNotice("A verification code has been sent if this number can receive SMS.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not send the verification code.");
    } finally {
      setBusy(false);
    }
  }

  async function resendOtp() {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const { error: authError } = await createSupabaseBrowserClient().auth.signInWithOtp({
        phone,
        options: { shouldCreateUser: true },
      });
      if (authError) throw authError;
      setNotice("A new verification code has been requested.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not resend the verification code.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");

    const submittedToken = token.trim();
    if (!/^\d{6,8}$/.test(submittedToken)) {
      setError("Enter the numeric verification code from the SMS.");
      return;
    }

    setBusy(true);
    try {
      const { error: authError } = await createSupabaseBrowserClient().auth.verifyOtp({
        phone,
        token: submittedToken,
        type: "sms",
      });
      if (authError) throw authError;

      const destination = returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/";
      router.replace(destination);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not verify the code.");
    } finally {
      setBusy(false);
    }
  }

  if (!configured) {
    return (
      <div className="rounded-lg border border-caution-500/30 bg-caution-500/[0.07] px-4 py-3 text-sm text-caution-700">
        Phone sign-in is unavailable. Check that the Supabase URL is a valid HTTP(S) URL and the public anon key is configured.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {step === "phone" ? (
        <form className="space-y-4" onSubmit={sendOtp}>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-ink-700">Mobile number</span>
            <input
              autoComplete="tel"
              className="min-h-12 w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm text-ink-900 outline-none transition placeholder:text-ink-500 focus:border-accent-600 focus:ring-2 focus:ring-accent-600/15"
              inputMode="tel"
              onChange={(event) => setPhone(event.target.value)}
              placeholder="+14155552671"
              required
              type="tel"
              value={phone}
            />
            <span className="block text-[11px] text-ink-500">Use international format with + and country code.</span>
          </label>
          <button
            className="min-h-12 w-full rounded-xl bg-accent-600 px-4 py-2.5 text-sm font-semibold text-paper transition hover:bg-accent-500 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={busy}
            type="submit"
          >
            {busy ? "Sending code..." : "Send verification code"}
          </button>
        </form>
      ) : (
        <form className="space-y-4" onSubmit={verifyOtp}>
          <div className="rounded-lg bg-ink-50 px-3 py-2.5 text-xs text-ink-600">
            Enter the SMS code sent to <span className="font-medium text-ink-900">{phone}</span>.
          </div>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-ink-700">Verification code</span>
            <input
              autoComplete="one-time-code"
              className="min-h-12 w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2.5 font-mono text-lg tracking-[0.3em] text-ink-900 outline-none transition focus:border-accent-600 focus:ring-2 focus:ring-accent-600/15"
              inputMode="numeric"
              maxLength={8}
              onChange={(event) => setToken(event.target.value.replace(/\D/g, ""))}
              required
              type="text"
              value={token}
            />
          </label>
          <button
            className="min-h-12 w-full rounded-xl bg-accent-600 px-4 py-2.5 text-sm font-semibold text-paper transition hover:bg-accent-500 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={busy}
            type="submit"
          >
            {busy ? "Verifying..." : "Verify and sign in"}
          </button>
          <button
            className="min-h-12 w-full rounded-xl border border-ink-200 px-4 py-2.5 text-xs font-medium text-ink-700 transition hover:bg-ink-50 disabled:opacity-60"
            disabled={busy}
            onClick={() => {
              setStep("phone");
              setToken("");
              setNotice("");
              setError("");
            }}
            type="button"
          >
            Use a different number
          </button>
          <button
            className="min-h-11 w-full text-xs font-medium text-accent-700 hover:text-accent-600 disabled:opacity-60"
            disabled={busy}
            onClick={resendOtp}
            type="button"
          >
            Request another code
          </button>
        </form>
      )}

      {notice ? <p aria-live="polite" className="text-xs text-verify-700">{notice}</p> : null}
      {error ? <p aria-live="assertive" className="rounded-lg bg-alert-600/[0.08] px-3 py-2 text-xs text-alert-700">{error}</p> : null}
    </div>
  );
}
