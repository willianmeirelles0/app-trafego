import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { SuggestionStatus } from "@/generated/prisma";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const suggestion = await prisma.suggestion.update({
    where: { id },
    data: { status: SuggestionStatus.DISMISSED, resolvedAt: new Date() },
  });
  return NextResponse.json(suggestion);
}
