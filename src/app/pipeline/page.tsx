import { getProviderStatus } from "@/lib/providers";
import { getDatasetMeta } from "@/lib/data/store";
import type { ProviderSnapshot } from "@/lib/providers/limits";
import { Badge, Card, CardBody, CardHead } from "@/components/ui";

export const dynamic = "force-dynamic";

const STATE_TONE: Record<ProviderSnapshot["state"], string> = {
  healthy: "border-verify-600/40 bg-verify-600/10 text-verify-700",
  throttled: "border-caution-500/40 bg-caution-500/10 text-caution-700",
  cooling: "border-alert-600/40 bg-alert-600/10 text-alert-700",
  exhausted: "border-ink-900/30 bg-ink-900/[0.06] text-ink-700",
};

const STATE_LABEL: Record<ProviderSnapshot["state"], string> = {
  healthy: "Serving",
  throttled: "Minute cap reached",
  cooling: "Cooling down",
  exhausted: "Quota spent",
};

function quotaWidth(used: number, limit: number): string {
  if (limit <= 0) return "0%";
  return `${Math.min(100, Math.round((used / limit) * 100))}%`;
}

function ProviderCard({ provider, configured }: { provider: ProviderSnapshot; configured: boolean }) {
  return (
    <div className="rounded-md border border-ink-900/12 bg-surface px-4 py-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-2 font-display text-[15px] text-ink-900">
            <span className="font-mono text-[10px] text-ink-400">{String(provider.priority).padStart(2, "0")}</span>
            {provider.name}
          </p>
          <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-500">
            {provider.capability} · {provider.envKeys.join(", ") || "no key"}
            {provider.keyCount > 1 ? ` · ${provider.keyCount} keys (using ${provider.activeKey + 1})` : ""}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {!configured ? <Badge className="border-ink-900/20 bg-ink-900/[0.05] text-ink-500">No key</Badge> : null}
          <Badge className={STATE_TONE[provider.state]}>{STATE_LABEL[provider.state]}</Badge>
        </div>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
        <div>
          <dt className="text-ink-500">This minute</dt>
          <dd className="font-mono text-ink-800">
            {provider.usedMinute}/{provider.limits.perMinute}
          </dd>
          <div className="mt-1 h-1 w-full bg-ink-100">
            <div className="h-1 bg-accent-600" style={{ width: quotaWidth(provider.usedMinute, provider.limits.perMinute) }} />
          </div>
        </div>
        <div>
          <dt className="text-ink-500">Today (UTC)</dt>
          <dd className="font-mono text-ink-800">
            {provider.usedDay}/{provider.limits.perDay}
          </dd>
          <div className="mt-1 h-1 w-full bg-ink-100">
            <div className="h-1 bg-ink-100" style={{ width: quotaWidth(provider.usedDay, provider.limits.perDay) }} />
          </div>
        </div>
      </dl>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10px] text-ink-500">
        <span>calls {provider.calls}</span>
        <span>ok {provider.successes}</span>
        <span>fail {provider.failures}</span>
        {provider.lastLatencyMs !== null ? <span>{provider.lastLatencyMs} ms</span> : null}
        {provider.cooldownSeconds > 0 ? <span className="text-alert-700">cooldown {provider.cooldownSeconds}s</span> : null}
      </div>

      {provider.lastError ? (
        <p className="mt-2 border-t border-ink-900/10 pt-2 font-mono text-[10px] leading-relaxed text-alert-700">
          {provider.lastError}
        </p>
      ) : null}

      <a
        href={provider.docsUrl}
        target="_blank"
        rel="noreferrer"
        className="mt-2 inline-block text-[10px] text-accent-700 underline decoration-accent-600/40 underline-offset-2"
      >
        API documentation
      </a>
    </div>
  );
}

export default async function PipelinePage() {
  const status = getProviderStatus();
  const data = await getDatasetMeta();
  const football = status.providers.filter((provider) => provider.capability === "football");
  const odds = status.providers.filter((provider) => provider.capability === "odds");
  const footballConfigured = new Set(status.configured.football);
  const oddsConfigured = new Set(status.configured.odds);

  return (
    <div className="space-y-6">
      <header className="border-b border-ink-900/20 pb-4">
        <p className="eyebrow">Data acquisition</p>
        <h1 className="mt-1.5 text-3xl leading-tight text-ink-950 md:text-[38px]">Provider pipeline</h1>
        <p className="mt-2 max-w-3xl text-[13px] leading-relaxed text-ink-600">
          Three football APIs and three odds APIs sit behind one interface. Each key has its own quota, and the chain
          fails over automatically when a provider rate-limits, runs out of requests or goes down. Synthetic fallback
          data is disabled.
        </p>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="border-l-2 border-ink-900 bg-surface/60 px-4 py-3">
          <p className="eyebrow">Mode</p>
          <p className="mt-1 font-display text-lg text-ink-900">
            {status.isLive ? "Live providers configured" : "Live providers unavailable"}
          </p>
          <p className="mt-1 text-[11px] leading-snug text-ink-500">
            {status.configured.football.length}/3 football · {status.configured.odds.length}/3 odds configured
          </p>
        </div>
        <div className="border-l-2 border-ink-900 bg-surface/60 px-4 py-3">
          <p className="eyebrow">Failover order</p>
          <p className="mt-1 font-mono text-[11px] leading-relaxed text-ink-800">
            {football.length > 0 ? football.map((provider) => provider.id).join(" → ") : "none configured"}
          </p>
          <p className="mt-1 font-mono text-[11px] leading-relaxed text-ink-500">
            {odds.length > 0 ? odds.map((provider) => provider.id).join(" → ") : "none configured"}
          </p>
        </div>
        <div className="border-l-2 border-ink-900 bg-surface/60 px-4 py-3">
          <p className="eyebrow">Outage handling</p>
          <p className="mt-1 font-display text-lg text-ink-900">Bounded cooldowns</p>
          <p className="mt-1 text-[11px] leading-snug text-ink-500">
            Outline: 429 honours Retry-After, three consecutive outages open the circuit.
          </p>
        </div>
        <div className="border-l-2 border-ink-900 bg-surface/60 px-4 py-3">
          <p className="eyebrow">Supabase snapshot</p>
          <p className="mt-1 font-display text-lg text-ink-900">
            {data.dataError ? "Unavailable" : data.hasSnapshot ? "Loaded" : "Not ingested"}
          </p>
          <p className="mt-1 text-[11px] leading-snug text-ink-500">
            {data.hasSnapshot
              ? `${data.fixtures} fixtures · ${data.historicalMatches} results · ${data.oddsSnapshots} prices`
              : data.dataError ?? "Run the protected ingestion endpoint to fetch live data."}
          </p>
        </div>
      </div>

      <div className="border-l-2 border-caution-500 bg-caution-500/[0.07] px-4 py-3 text-[11px] leading-relaxed text-ink-700">
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-caution-700">Current notice</span>{" "}
        {status.notice}
      </div>
      {data.lastIngestionWarnings.length > 0 ? (
        <div className="border-l-2 border-caution-500 bg-caution-500/[0.07] px-4 py-3 text-[11px] leading-relaxed text-ink-700">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-caution-700">Last ingestion</span>{" "}
          {data.lastIngestionWarnings.slice(0, 3).join(" ")}
        </div>
      ) : null}

      <Card>
        <CardHead
          title="Football providers"
          hint="Tried top to bottom. A skipped provider has an exhausted budget or an active cooldown, so the next one answers instead."
        />
        <CardBody className="grid gap-3 md:grid-cols-3">
          {football.map((provider) => (
            <ProviderCard key={provider.id} provider={provider} configured={footballConfigured.has(provider.id)} />
          ))}
        </CardBody>
      </Card>

      <Card>
        <CardHead
          title="Odds providers"
          hint="Prices carry the name of the API that served them. A chain result also records every attempt, so a price can never claim a source it did not use."
        />
        <CardBody className="grid gap-3 md:grid-cols-3">
          {odds.map((provider) => (
            <ProviderCard key={provider.id} provider={provider} configured={oddsConfigured.has(provider.id)} />
          ))}
        </CardBody>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHead title="Live provider failure behavior" />
          <CardBody className="space-y-2 text-[12px] leading-relaxed text-ink-700">
            <p>
              <span className="text-ink-900">1. Budget check.</span> Each provider tracks a per-minute and per-day
              allowance plus a reserve. Once a window is spent, the chain skips it instead of wasting the call.
            </p>
            <p>
              <span className="text-ink-900">2. Header reconciliation.</span> API-Football, football-data.org and The
              Odds API report their own remaining quota. When a header says less than our local count, the header wins.
            </p>
            <p>
              <span className="text-ink-900">3. Classified failures.</span> 429 → cooldown (honouring Retry-After); 401/403
              → 30-minute pause; 5xx/timeouts → exponential backoff, circuit open after three; malformed JSON → short
              pause. Each of these moves to the next provider.
            </p>
            <p>
              <span className="text-ink-900">4. No synthetic fallback.</span> If every live provider is exhausted, the
              operation reports an error. The last Supabase snapshot remains available with its original sync time;
              generated data is never substituted.
            </p>
          </CardBody>
        </Card>

        <Card>
          <CardHead title="Configuration" hint="Set keys in .env, never in the browser." />
          <CardBody className="space-y-2 text-[12px] leading-relaxed text-ink-700">
            <p className="font-mono text-[11px] text-ink-800">API_FOOTBALL_KEY · SPORTMONKS_API_TOKEN · FOOTBALL_DATA_TOKEN</p>
            <p className="font-mono text-[11px] text-ink-800">ODDS_API_KEY (The Odds API)</p>
            <p>
              Quotas default to each free tier and are overridable per provider, for example{" "}
              <span className="font-mono text-[11px]">API_FOOTBALL_DAILY_LIMIT=100</span> and{" "}
              <span className="font-mono text-[11px]">SPORTMONKS_MINUTE_LIMIT=30</span>.
            </p>
            <p className="border-t border-ink-900/10 pt-2 text-[11px] text-ink-500">
              The quota ledger lives in process memory. A multi-instance deployment should share it through Postgres or
              Redis; the repository layer is already the single place that reads it.
            </p>
            <a
              href="/api/providers"
              className="inline-block font-mono text-[10px] uppercase tracking-[0.12em] text-accent-700 underline decoration-accent-600/40 underline-offset-2"
            >
              Provider status as JSON →
            </a>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
