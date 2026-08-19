import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { SuggestionStatus } from "@/generated/prisma";
import { pauseEntity } from "@/lib/meta";

/**
 * Applies a suggestion by pausing the underlying ad/ad set in Meta. Only makes sense for
 * suggestions whose fix is "stop spending on this" (fatigue, high CPA, low CTR) — the
 * dashboard only shows this action for those types. Budget/scaling suggestions stay manual.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const suggestion = await prisma.suggestion.findUnique({ where: { id } });
  if (!suggestion) {
    return NextResponse.json({ error: "Suggestion not found" }, { status: 404 });
  }

  await pauseEntity(suggestion.entityId);

  const updated = await prisma.suggestion.update({
    where: { id },
    data: { status: SuggestionStatus.APPLIED, resolvedAt: new Date() },
  });
  return NextResponse.json(updated);
}
