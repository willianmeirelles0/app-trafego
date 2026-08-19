import { NextRequest, NextResponse } from "next/server";
import { runSync } from "@/lib/sync";
import { generateSuggestions } from "@/lib/analysis";
import { env } from "@/lib/env";

export const maxDuration = 300;

function isAuthorized(req: NextRequest): boolean {
  if (!env.cronSecret) return true; // no secret configured: open (fine for local dev only)
  const header = req.headers.get("authorization");
  return header === `Bearer ${env.cronSecret}`;
}

/**
 * Pulls the latest account/campaign/adset/ad structure and insights from Meta,
 * then re-runs the suggestion engine. Intended to be called by Vercel Cron.
 */
export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const syncSummary = await runSync();
  const suggestionSummary = await generateSuggestions();

  return NextResponse.json({ sync: syncSummary, suggestions: suggestionSummary });
}
