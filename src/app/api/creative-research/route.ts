import { NextRequest, NextResponse } from "next/server";
import { researchCreativeThemes } from "@/lib/creative-research";
import { env } from "@/lib/env";

export const maxDuration = 120;

function isAuthorized(req: NextRequest): boolean {
  if (!env.cronSecret) return true;
  const header = req.headers.get("authorization");
  return header === `Bearer ${env.cronSecret}`;
}

/**
 * Pulls fresh creative theme ideas from the public Meta Ad Library for the niches
 * configured in CREATIVE_RESEARCH_NICHES (comma-separated). Intended for a weekly cron.
 */
export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const niches = (process.env.CREATIVE_RESEARCH_NICHES ?? "")
    .split(",")
    .map((n) => n.trim())
    .filter(Boolean);

  if (niches.length === 0) {
    return NextResponse.json(
      { error: "Configure CREATIVE_RESEARCH_NICHES (comma-separated keywords) to run this job." },
      { status: 400 },
    );
  }

  const summary = await researchCreativeThemes(niches);
  return NextResponse.json(summary);
}
