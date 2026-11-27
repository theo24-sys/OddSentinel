/**
 * Deterministic plain-text fixture parsing and fixture resolution.
 *
 * This runs before any AI is involved. Groq can enrich extraction (Prompt A) but the
 * platform must be able to resolve "Arsenal vs Chelsea" without it, and it must never
 * silently match a similarly named club.
 */

export interface ParsedFixtureLine {
  raw: string;
  home: string;
  away: string;
  competition: string | null;
  kickoff: string | null;
  warnings: string[];
}

export interface TextParseResult {
  fixtures: ParsedFixtureLine[];
  unresolved: string[];
  warnings: string[];
}

export const MAX_IMPORT_TEXT_LENGTH = 30_000;
export const MAX_IMPORT_FIXTURES = 100;

const SEPARATOR = /\s+(?:vs\.?|v\.?|versus|–|—|-)\s+/i;
const KICKOFF = /\b([0-2]?\d:[0-5]\d)\b/;
const BRACKET_PREFIX = /^[[(]([^\])]+)[\])]\s*/;
const TRAILING_COMPETITION = /\s*[([]([^\])]+)[\])]\s*$/;
const BULLET_PREFIX = /^(?:(?:\d{1,3}[.)])|[-*•·])\s*/;
const TRAILING_ODDS = /(?:\s*[,;\t|]\s*|\s+)(?:@\s*)?(?:\(\s*)?\d{1,3}[.,]\d{1,3}(?:\s*\))?\s*$/;

function stripTrailingOdds(value: string): { value: string; removed: boolean } {
  let cleaned = value.trim();
  let removed = false;
  while (true) {
    const match = cleaned.match(TRAILING_ODDS);
    if (!match) break;
    const next = cleaned
      .slice(0, match.index)
      .trim()
      .replace(/\s+(?:[-–—]|[,;|:])\s*$/, "");
    if (next === cleaned) break;
    cleaned = next;
    removed = true;
  }
  return { value: cleaned, removed };
}

export function parseFixtureText(text: string): TextParseResult {
  const fixtures: ParsedFixtureLine[] = [];
  const unresolved: string[] = [];
  const warnings: string[] = [];

  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  for (const line of lines) {
    if (/^(matches|games|fixtures|coupon)\s*:?$/i.test(line)) continue;

    const cleaned = line.replace(BULLET_PREFIX, "").replace(/^\d{5,}\s+/, "").trim();
    let competition: string | null = null;
    let working = cleaned;
    let ignoredTrailingColumns = false;

    const odds = stripTrailingOdds(working);
    working = odds.value;
    ignoredTrailingColumns ||= odds.removed;

    const bracket = working.match(BRACKET_PREFIX);
    if (bracket) {
      competition = bracket[1].trim();
      working = working.slice(bracket[0].length).trim();
    }

    const trailing = working.match(TRAILING_COMPETITION);
    if (trailing) {
      if (!competition) competition = trailing[1].trim();
      working = working.slice(0, trailing.index ?? working.length).trim();
    }

    const oddsBeforeCompetition = stripTrailingOdds(working);
    working = oddsBeforeCompetition.value;
    ignoredTrailingColumns ||= oddsBeforeCompetition.removed;

    let kickoff: string | null = null;
    const kickoffMatch = working.match(KICKOFF);
    if (kickoffMatch) {
      kickoff = kickoffMatch[1];
      working = working.replace(kickoffMatch[0], "").replace(/\bEAT\b/i, "").trim();
    }

    const parts = working.split(SEPARATOR);
    if (parts.length < 2) {
      unresolved.push(line);
      continue;
    }

    const home = parts[0].trim().replace(/[,;]+$/, "");
    const rawAway = parts.slice(1).join(" ").trim();
    const away = rawAway.split(/[,\t;|]/, 1)[0].trim().replace(/[,;]+$/, "");

    if (!home || !away) {
      unresolved.push(line);
      continue;
    }

    const lineWarnings: string[] = [];
    if (ignoredTrailingColumns || /[,\t;|]/.test(rawAway)) {
      lineWarnings.push("Trailing odds or extra columns were ignored; only team names were used.");
    }

    fixtures.push({ raw: line, home, away, competition, kickoff, warnings: lineWarnings });
  }

  if (fixtures.length === 0 && unresolved.length === 0) {
    warnings.push("No fixture lines were found in the submitted text.");
  }

  return { fixtures, unresolved, warnings };
}

export function normaliseTeamName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(fc|afc|cf|sc|club|the|de|of)\b/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function nameScore(input: string, candidate: string): number {
  const left = normaliseTeamName(input);
  const right = normaliseTeamName(candidate);
  if (!left || !right) return 0;
  if (left === right) return 1;
  if (left.includes(right) || right.includes(left)) return 0.82;

  const leftTokens = new Set(left.split(" "));
  const rightTokens = new Set(right.split(" "));
  let shared = 0;
  for (const token of leftTokens) if (rightTokens.has(token)) shared += 1;
  const union = new Set([...leftTokens, ...rightTokens]).size;
  return union === 0 ? 0 : (shared / union) * 0.75;
}

export interface ResolutionCandidate {
  fixtureId: string;
  label: string;
  competitionName: string;
  kickoffAt: string;
  reversed: boolean;
  score: number;
}

export interface ResolvedLine {
  parsed: ParsedFixtureLine;
  status: "matched" | "ambiguous" | "unmatched";
  match: ResolutionCandidate | null;
  candidates: ResolutionCandidate[];
  notes: string[];
}

export interface ResolvableFixture {
  fixtureId: string;
  homeTeam: string;
  awayTeam: string;
  competitionName: string;
  competitionId: string;
  kickoffAt: string;
}

const MATCH_THRESHOLD = 0.6;
const AMBIGUITY_MARGIN = 0.04;

export function resolveParsedLines(
  parsed: ParsedFixtureLine[],
  fixtures: ResolvableFixture[],
): ResolvedLine[] {
  return parsed.map((line) => {
    const candidates: ResolutionCandidate[] = [];

    for (const fixture of fixtures) {
      const directHome = nameScore(line.home, fixture.homeTeam);
      const directAway = nameScore(line.away, fixture.awayTeam);
      const reverseHome = nameScore(line.home, fixture.awayTeam);
      const reverseAway = nameScore(line.away, fixture.homeTeam);

      const direct = Math.min(directHome, directAway);
      const reverse = Math.min(reverseHome, reverseAway);
      const score = Math.max(direct, reverse);
      const reversed = reverse > direct;

      if (score >= MATCH_THRESHOLD) {
        candidates.push({
          fixtureId: fixture.fixtureId,
          label: `${fixture.homeTeam} vs ${fixture.awayTeam}`,
          competitionName: fixture.competitionName,
          kickoffAt: fixture.kickoffAt,
          reversed,
          score,
        });
      }
    }

    candidates.sort((left, right) => right.score - left.score);
    const notes: string[] = [];

    if (candidates.length === 0) {
      return { parsed: line, status: "unmatched" as const, match: null, candidates: [], notes };
    }

    const best = candidates[0];
    const close = candidates.filter((candidate) => best.score - candidate.score <= AMBIGUITY_MARGIN);

    if (close.length > 1) {
      notes.push("Several fixtures match this line; confirm the intended match before analysing.");
      return { parsed: line, status: "ambiguous" as const, match: null, candidates: close, notes };
    }

    if (best.reversed) {
      notes.push("Home and away were swapped relative to the provider fixture; the provider ordering was used.");
    }

    return { parsed: line, status: "matched" as const, match: best, candidates: [best], notes };
  });
}
