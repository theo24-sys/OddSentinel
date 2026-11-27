import { NextResponse } from "next/server";
import { z } from "zod";
import { getDataAvailability, getFixtureViews, getRecommendations } from "@/lib/data/store";
import {
  MAX_IMPORT_FIXTURES,
  MAX_IMPORT_TEXT_LENGTH,
  parseFixtureText,
  resolveParsedLines,
} from "@/lib/imports/text";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  text: z.string().min(1, "Submit at least one fixture line.").max(MAX_IMPORT_TEXT_LENGTH),
});

export async function POST(request: Request) {
  const availability = await getDataAvailability();
  if (!availability.available) {
    return NextResponse.json({ error: availability.error }, { status: availability.status });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request.", issues: parsed.error.issues.map((issue) => issue.message) },
      { status: 422 },
    );
  }

  const text = parseFixtureText(parsed.data.text);
  if (text.fixtures.length > MAX_IMPORT_FIXTURES) {
    return NextResponse.json(
      { error: `Submit no more than ${MAX_IMPORT_FIXTURES} fixture lines at a time.` },
      { status: 422 },
    );
  }

  const views = await getFixtureViews();
  const resolvable = views.map((view) => ({
    fixtureId: view.fixture.id,
    homeTeam: view.homeTeam.name,
    awayTeam: view.awayTeam.name,
    competitionName: view.competition.name,
    competitionId: view.competition.id,
    kickoffAt: view.fixture.kickoffAt,
  }));

  const resolved = resolveParsedLines(text.fixtures, resolvable);
  const recommendations = await getRecommendations();

  const matches = resolved.map((row) => {
    const view = row.match ? views.find((candidate) => candidate.fixture.id === row.match?.fixtureId) : null;
    const rows = row.match
      ? recommendations.filter((recommendation) => recommendation.fixtureId === row.match?.fixtureId).slice(0, 4)
      : [];

    return {
      raw: row.parsed.raw,
      home: row.parsed.home,
      away: row.parsed.away,
      competition: row.parsed.competition,
      kickoff: row.parsed.kickoff,
      status: row.status,
      notes: row.notes,
      match: row.match,
      candidates: row.candidates,
      model: view?.prediction
        ? {
            expected_goals: view.prediction.expectedGoals,
            probability_1x2: view.prediction.outcomes,
            data_quality: view.prediction.dataQuality,
            confidence: view.prediction.confidence,
          }
        : null,
      highlights: rows,
    };
  });

  return NextResponse.json({
    parsed_count: text.fixtures.length,
    unresolved_lines: text.unresolved,
    warnings: text.warnings,
    matches,
  });
}
