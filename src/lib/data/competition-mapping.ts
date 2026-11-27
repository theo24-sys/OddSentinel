import type { Competition } from "@/lib/domain/types";

export function mapCompetitionsToFixtureSeasons(
  competitions: readonly Competition[],
  references: readonly { competitionId: string; seasonId: string }[],
): Map<string, Competition> {
  const byId = new Map(competitions.map((competition) => [competition.id, competition]));
  const byLeague = new Map<string, Competition>();

  for (const competition of competitions) {
    const separator = competition.id.lastIndexOf(":");
    if (separator > 0) byLeague.set(competition.id.slice(0, separator), competition);
  }

  for (const reference of references) {
    if (byId.has(reference.competitionId)) continue;
    const separator = reference.competitionId.lastIndexOf(":");
    if (separator <= 0) continue;
    const league = byLeague.get(reference.competitionId.slice(0, separator));
    if (!league) continue;
    byId.set(reference.competitionId, {
      ...league,
      id: reference.competitionId,
      seasonId: reference.seasonId,
      seasonName: reference.seasonId,
    });
  }

  return byId;
}
