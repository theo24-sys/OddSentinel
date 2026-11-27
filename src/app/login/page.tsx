import { PhoneOtpForm } from "@/components/phone-otp-form";
import Image from "next/image";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const returnTo = next?.startsWith("/") && !next.startsWith("//") ? next : "/";
  const configured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10">
      <div aria-hidden className="pointer-events-none absolute -left-32 -top-32 h-80 w-80 rounded-full bg-accent-600/10 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-40 -right-32 h-96 w-96 rounded-full bg-verify-600/[0.08] blur-3xl" />
      <div className="relative w-full max-w-md">
        <div className="mx-auto mb-4 w-52 overflow-hidden rounded-3xl shadow-2xl shadow-black/25 sm:w-60">
          <Image
            alt="ODDSINTEL — Analyze. Predict. Win."
            className="h-auto w-full"
            height={768}
            priority
            src="/oddsintel-logo.png"
            width={768}
          />
        </div>
        <section className="w-full rounded-3xl border border-ink-100 bg-surface/95 p-5 shadow-2xl shadow-black/25 backdrop-blur sm:p-8">
          <div className="mb-6">
            <p className="eyebrow text-accent-600">Secure access</p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink-900">Sign in with your phone</h1>
            <p className="mt-2 text-sm leading-relaxed text-ink-500">
              We’ll text you a one-time code to sign in or create your account.
            </p>
          </div>
          <PhoneOtpForm configured={configured} returnTo={returnTo} />
          <p className="mt-6 border-t border-ink-100 pt-4 text-[11px] leading-relaxed text-ink-500">
            SMS delivery and verification are handled by your configured Supabase Auth phone provider.
          </p>
        </section>
        <p className="mt-5 text-center text-[10px] text-ink-500">
          Probabilities are estimates, not guarantees. For analysis only.
        </p>
      </div>
    </div>
  );
}
