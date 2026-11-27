import { PhoneOtpForm } from "@/components/phone-otp-form";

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
    <div className="mx-auto flex min-h-[65vh] w-full max-w-md items-center">
      <section className="w-full rounded-xl border border-ink-200 bg-surface p-6 shadow-sm shadow-ink-900/[0.04] sm:p-8">
        <p className="eyebrow">ODDSINTEL access</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink-900">Sign in with your phone</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-500">
          We’ll text you a one-time code to sign in or create your account.
        </p>
        <div className="mt-6">
          <PhoneOtpForm configured={configured} returnTo={returnTo} />
        </div>
        <p className="mt-6 border-t border-ink-100 pt-4 text-[11px] leading-relaxed text-ink-500">
          SMS delivery and verification are handled by your configured Supabase Auth phone provider.
        </p>
      </section>
    </div>
  );
}
