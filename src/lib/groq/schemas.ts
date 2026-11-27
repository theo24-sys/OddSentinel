/**
 * Groq output contracts. The JSON Schema sent to Groq and the Zod validator that gates the
 * response are kept next to each other so they cannot drift silently.
 */

import { z } from "zod";

export const matchReportSchema = z.object({
  fixture_id: z.string(),
  summary: z.string().min(1),
  recommended_markets: z
    .array(
      z.object({
        market: z.string(),
        selection: z.string(),
        line: z.number().nullable(),
        probability: z.number().min(0).max(1),
        reasoning: z.string(),
        risk_factors: z.array(z.string()),
      }),
    )
    .max(8),
  avoid_markets: z.array(z.string()).max(10),
  warnings: z.array(z.string()).max(10),
  final_assessment: z.string(),
});

export type GroqMatchReport = z.infer<typeof matchReportSchema>;

export const dailyBriefSchema = z.object({
  ranked_opportunities: z
    .array(
      z.object({
        fixture: z.string(),
        market: z.string(),
        selection: z.string(),
        odds: z.number().nullable(),
        expected_value: z.number().nullable(),
        confidence: z.number().min(0).max(1),
        rationale: z.string(),
        risks: z.array(z.string()),
      }),
    )
    .max(12),
  potential_opportunities: z.array(z.string()).max(12),
  avoid_list: z.array(z.string()).max(12),
  insufficient_data: z.array(z.string()).max(12),
  overall_report: z.string(),
});

export type GroqDailyBrief = z.infer<typeof dailyBriefSchema>;

export const bettingInstructionsSchema = z.object({
  instructions: z
    .array(
      z.object({
        fixture: z.string(),
        market: z.string(),
        selection: z.string(),
        minimum_odds: z.number(),
        observed_odds: z.number().nullable(),
        data_timestamp: z.string(),
        why_qualified: z.string(),
        risk_factors: z.array(z.string()),
        invalidating_conditions: z.array(z.string()),
      }),
    )
    .max(12),
  coupon_note: z.string(),
});

export type GroqBettingInstructions = z.infer<typeof bettingInstructionsSchema>;

export const MATCH_REPORT_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["fixture_id", "summary", "recommended_markets", "avoid_markets", "warnings", "final_assessment"],
  properties: {
    fixture_id: { type: "string" },
    summary: { type: "string" },
    recommended_markets: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["market", "selection", "line", "probability", "reasoning", "risk_factors"],
        properties: {
          market: { type: "string" },
          selection: { type: "string" },
          line: { type: ["number", "null"] },
          probability: { type: "number" },
          reasoning: { type: "string" },
          risk_factors: { type: "array", items: { type: "string" } },
        },
      },
    },
    avoid_markets: { type: "array", items: { type: "string" } },
    warnings: { type: "array", items: { type: "string" } },
    final_assessment: { type: "string" },
  },
};

export const DAILY_BRIEF_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["ranked_opportunities", "potential_opportunities", "avoid_list", "insufficient_data", "overall_report"],
  properties: {
    ranked_opportunities: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["fixture", "market", "selection", "odds", "expected_value", "confidence", "rationale", "risks"],
        properties: {
          fixture: { type: "string" },
          market: { type: "string" },
          selection: { type: "string" },
          odds: { type: ["number", "null"] },
          expected_value: { type: ["number", "null"] },
          confidence: { type: "number" },
          rationale: { type: "string" },
          risks: { type: "array", items: { type: "string" } },
        },
      },
    },
    potential_opportunities: { type: "array", items: { type: "string" } },
    avoid_list: { type: "array", items: { type: "string" } },
    insufficient_data: { type: "array", items: { type: "string" } },
    overall_report: { type: "string" },
  },
};

export const BETTING_INSTRUCTIONS_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["instructions", "coupon_note"],
  properties: {
    instructions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "fixture",
          "market",
          "selection",
          "minimum_odds",
          "observed_odds",
          "data_timestamp",
          "why_qualified",
          "risk_factors",
          "invalidating_conditions",
        ],
        properties: {
          fixture: { type: "string" },
          market: { type: "string" },
          selection: { type: "string" },
          minimum_odds: { type: "number" },
          observed_odds: { type: ["number", "null"] },
          data_timestamp: { type: "string" },
          why_qualified: { type: "string" },
          risk_factors: { type: "array", items: { type: "string" } },
          invalidating_conditions: { type: "array", items: { type: "string" } },
        },
      },
    },
    coupon_note: { type: "string" },
  },
};
