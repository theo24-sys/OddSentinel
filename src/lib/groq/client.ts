/**
 * Groq client for structured JSON output.
 *
 * The model interprets verified numbers; it never computes probabilities. Every response
 * is parsed and validated by the caller's Zod schema, retried on transient failures with
 * exponential backoff, and logged with model version and token usage.
 */

const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";

// gpt-oss-120b is the current Groq model that supports strict json_schema output.
export const GROQ_MODEL = process.env.GROQ_MODEL ?? "openai/gpt-oss-120b";

/**
 * Every Groq key configured for this deployment, in rotation order. Set a pool as a
 * comma-separated list (`GROQ_API_KEY=key1,key2,key3`) or with numbered extras
 * (`GROQ_API_KEY_2`, `_3`, ...) so each key's own daily limit can be used before giving up.
 */
export function groqKeys(): string[] {
  const names = ["GROQ_API_KEY", "GROQ_API_KEY_2", "GROQ_API_KEY_3", "GROQ_API_KEY_4", "GROQ_API_KEY_5"];
  const keys = names
    .flatMap((name) => (process.env[name] ?? "").split(/[,\s]+/))
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  return [...new Set(keys)];
}

/** Rotation cursor survives hot reload so a limited key is not retried first every time. */
const globalForGroq = globalThis as unknown as { __oddsintelGroqKey?: number };

export function isGroqConfigured(): boolean {
  return groqKeys().length > 0;
}

export interface StructuredRequest {
  system: string;
  user: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  maxAttempts?: number;
}

export interface GroqUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface GroqSuccess<T> {
  ok: true;
  data: T;
  model: string;
  usage: GroqUsage;
  latencyMs: number;
  attempts: number;
}

export interface GroqFailure {
  ok: false;
  reason: string;
  attempts: number;
  retryable: boolean;
}

interface GroqResponseBody {
  model?: string;
  choices?: { message?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  error?: { message?: string };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function groqStructured<T>(
  request: StructuredRequest,
  validate: (value: unknown) => T,
): Promise<GroqSuccess<T> | GroqFailure> {
  const keys = groqKeys();
  if (keys.length === 0) {
    return { ok: false, reason: "GROQ_API_KEY is not configured.", attempts: 0, retryable: false };
  }

  const maxAttempts = request.maxAttempts ?? 3;
  const timeoutMs = request.timeoutMs ?? 20_000;
  let lastReason = "Unknown Groq failure.";
  let cursor = globalForGroq.__oddsintelGroqKey ?? 0;
  // Reasoning models spend part of the completion budget thinking, so a report schema can fail
  // strict validation with an empty generation. json_object mode is the documented fallback;
  // the Zod validator still decides whether the output is usable.
  let useJsonObject = false;
  const reasoningModel = /gpt-oss|qwen3|deepseek/i.test(GROQ_MODEL);
  const maxTokens = reasoningModel
    ? Math.max(request.maxTokens ?? 1400, 3000)
    : (request.maxTokens ?? 1400);

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const apiKey = keys[cursor % keys.length] as string;
    const startedAt = Date.now();
    try {
      const response = await fetch(GROQ_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: GROQ_MODEL,
          temperature: request.temperature ?? 0.1,
          max_tokens: maxTokens,
          ...(reasoningModel ? { reasoning_effort: "low" } : {}),
          response_format: useJsonObject
            ? { type: "json_object" }
            : {
                type: "json_schema",
                json_schema: {
                  name: request.schemaName,
                  strict: true,
                  schema: request.jsonSchema,
                },
              },
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.user },
            ...(useJsonObject
              ? [
                  {
                    role: "user",
                    content: `Reply with a single JSON object matching exactly this JSON Schema, and nothing else:\n${JSON.stringify(request.jsonSchema)}`,
                  },
                ]
              : []),
          ],
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      const latencyMs = Date.now() - startedAt;

      if (!response.ok) {
        const bodyText = await response.text().catch(() => "");
        lastReason = `Groq returned HTTP ${response.status}: ${bodyText.slice(0, 300)}`;
        // Groq could not satisfy the strict schema: switch to json_object and try again.
        if (response.status === 400 && /json_validate_failed/.test(bodyText) && !useJsonObject) {
          useJsonObject = true;
          if (attempt < maxAttempts) continue;
        }
        const retryable = response.status === 429 || response.status >= 500;
        if (!retryable) {
          return { ok: false, reason: lastReason, attempts: attempt, retryable: false };
        }
        // A 429 belongs to this key's limit, not the plan's: move to the next key before backing off.
        if (response.status === 429 && keys.length > 1) {
          cursor = (cursor + 1) % keys.length;
          globalForGroq.__oddsintelGroqKey = cursor;
        }
        if (attempt < maxAttempts) {
          await sleep(400 * 2 ** (attempt - 1) + Math.random() * 250);
          continue;
        }
        return { ok: false, reason: lastReason, attempts: attempt, retryable: true };
      }

      const body = (await response.json()) as GroqResponseBody;
      const content = body.choices?.[0]?.message?.content;
      if (!content) {
        lastReason = "Groq response contained no message content.";
        if (attempt < maxAttempts) {
          await sleep(400 * 2 ** (attempt - 1));
          continue;
        }
        return { ok: false, reason: lastReason, attempts: attempt, retryable: true };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(content);
      } catch {
        lastReason = "Groq returned content that was not valid JSON.";
        if (attempt < maxAttempts) {
          await sleep(400 * 2 ** (attempt - 1));
          continue;
        }
        return { ok: false, reason: lastReason, attempts: attempt, retryable: true };
      }

      let data: T;
      try {
        data = validate(parsed);
      } catch (error) {
        lastReason = `Groq output failed schema validation: ${(error as Error).message.slice(0, 300)}`;
        if (attempt < maxAttempts) {
          await sleep(400 * 2 ** (attempt - 1));
          continue;
        }
        return { ok: false, reason: lastReason, attempts: attempt, retryable: false };
      }

      const usage: GroqUsage = {
        promptTokens: body.usage?.prompt_tokens ?? 0,
        completionTokens: body.usage?.completion_tokens ?? 0,
        totalTokens: body.usage?.total_tokens ?? 0,
      };

      // Token accounting only; prompt content is never logged.
      console.info(
        `[groq] schema=${request.schemaName} model=${body.model ?? GROQ_MODEL} tokens=${usage.totalTokens} latency=${latencyMs}ms attempts=${attempt}`,
      );

      return {
        ok: true,
        data,
        model: body.model ?? GROQ_MODEL,
        usage,
        latencyMs,
        attempts: attempt,
      };
    } catch (error) {
      lastReason = `Groq request failed: ${(error as Error).message}`;
      if (attempt < maxAttempts) {
        await sleep(400 * 2 ** (attempt - 1));
        continue;
      }
      return { ok: false, reason: lastReason, attempts: attempt, retryable: true };
    }
  }

  return { ok: false, reason: lastReason, attempts: maxAttempts, retryable: true };
}
