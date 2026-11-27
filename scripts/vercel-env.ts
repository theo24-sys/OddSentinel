/**
 * Copies this project's `.env` into a Vercel project's environment variables.
 *
 * Vercel's dashboard is the only place credentials should live in production, and typing 20
 * variables by hand is how a deployment ends up half-configured. This script upserts every
 * variable from `.env` into Production, Preview and Development in one pass, printing only the
 * variable names — never the values.
 *
 * Usage (token stays in the shell, never in a file):
 *   VERCEL_TOKEN=xxxxx bun run scripts/vercel-env.ts
 *   VERCEL_TOKEN=xxxxx VERCEL_PROJECT=oddsintel bun run scripts/vercel-env.ts
 *
 * Optional:
 *   VERCEL_PROJECT_ID   skip project lookup by name
 *   VERCEL_TEAM_ID      team that owns the project (needed for team accounts)
 *   ENV_FILE            read a different env file (default: .env)
 */

import { readFileSync } from "node:fs";

const API = "https://api.vercel.com";

interface EnvEntry {
  name: string;
  value: string;
}

interface VercelProject {
  id: string;
  name: string;
}

function parseEnvFile(path: string): EnvEntry[] {
  const text = readFileSync(path, "utf8");
  const entries: EnvEntry[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    const name = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue;
    if (value.length === 0) continue;
    entries.push({ name, value });
  }
  return entries;
}

function teamQuery(): string {
  const teamId = process.env.VERCEL_TEAM_ID?.trim();
  return teamId ? `teamId=${encodeURIComponent(teamId)}` : "";
}

async function call(path: string, init: RequestInit = {}): Promise<unknown> {
  const token = process.env.VERCEL_TOKEN as string;
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Vercel API ${init.method ?? "GET"} ${path} failed (${response.status}): ${text.slice(0, 400)}`);
  }
  return text.length > 0 ? (JSON.parse(text) as unknown) : null;
}

async function resolveProjectId(): Promise<string> {
  const explicit = process.env.VERCEL_PROJECT_ID?.trim();
  if (explicit) return explicit;

  const projectName = process.env.VERCEL_PROJECT?.trim() || "oddsintel";
  const query = teamQuery();
  const listed = (await call(`/v9/projects?limit=100${query ? `&${query}` : ""}`)) as {
    projects?: VercelProject[];
  };
  const projects = listed.projects ?? [];
  const match = projects.find((project) => project.name === projectName);
  if (!match) {
    const available = projects.map((project) => project.name).join(", ") || "none";
    throw new Error(
      `No Vercel project named "${projectName}". Set VERCEL_PROJECT=<name> (available: ${available}) or VERCEL_PROJECT_ID.`,
    );
  }
  return match.id;
}

async function main(): Promise<void> {
  if (!process.env.VERCEL_TOKEN?.trim()) {
    console.error(
      [
        "VERCEL_TOKEN is not set.",
        "",
        "Create a token at https://vercel.com/account/tokens, then run:",
        "  VERCEL_TOKEN=<your-token> bun run scripts/vercel-env.ts",
        "",
        "For a team project also pass VERCEL_TEAM_ID, and VERCEL_PROJECT if the project",
        "name differs from the package name.",
      ].join("\n"),
    );
    process.exit(1);
  }

  const file = process.env.ENV_FILE?.trim() || ".env";
  let entries: EnvEntry[];
  try {
    entries = parseEnvFile(file);
  } catch (error) {
    console.error(`Could not read ${file}: ${(error as Error).message}`);
    process.exit(1);
  }
  if (entries.length === 0) {
    console.error(`${file} contains no variables to push.`);
    process.exit(1);
  }

  const projectId = await resolveProjectId();
  const query = teamQuery();
  const target = ["production", "preview", "development"];
  const pushed: string[] = [];
  const skipped: string[] = [];

  for (const entry of entries) {
    try {
      await call(`/v10/projects/${encodeURIComponent(projectId)}/env?upsert=true${query ? `&${query}` : ""}`, {
        method: "POST",
        body: JSON.stringify({
          key: entry.name,
          value: entry.value,
          type: "encrypted",
          target,
        }),
      });
      pushed.push(entry.name);
      console.log(`  set    ${entry.name}`);
    } catch (error) {
      skipped.push(entry.name);
      console.error(`  FAILED ${entry.name}: ${(error as Error).message}`);
    }
  }

  console.log(
    `\n${pushed.length}/${entries.length} variables set on project ${projectId} (production, preview, development).`,
  );
  if (skipped.length > 0) {
    console.error(`Not set: ${skipped.join(", ")}`);
    process.exit(1);
  }
  console.log("Redeploy for the new values to reach an existing deployment.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
