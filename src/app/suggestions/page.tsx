import { prisma } from "@/lib/prisma";
import { SuggestionStatus } from "@/generated/prisma";
import { SuggestionActions } from "./suggestion-actions";

export const dynamic = "force-dynamic";

const TYPE_LABELS: Record<string, string> = {
  CREATIVE_FATIGUE: "Fadiga de criativo",
  BUDGET_REALLOCATION: "Redistribuir orçamento",
  HIGH_CPA: "CPA elevado",
  LOW_CTR: "CTR baixo",
  AUDIENCE_OVERLAP: "Sobreposição de público",
  SCALING_OPPORTUNITY: "Oportunidade de escala",
  OTHER: "Outro",
};

export default async function SuggestionsPage() {
  const suggestions = await prisma.suggestion.findMany({
    where: { status: SuggestionStatus.PENDING },
    include: { adAccount: true },
    orderBy: { createdAt: "desc" },
  });

  if (suggestions.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-neutral-300 bg-white p-8 text-center text-neutral-500">
        Nenhuma sugestão pendente. Elas são geradas automaticamente a cada sincronização.
      </div>
    );
  }

  return (
    <div>
      <h1 className="mb-6 text-xl font-semibold">Sugestões pendentes</h1>
      <div className="space-y-3">
        {suggestions.map((s) => (
          <div key={s.id} className="rounded-lg border border-neutral-200 bg-white p-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <span className="mb-1 inline-block rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-600">
                  {TYPE_LABELS[s.type] ?? s.type}
                </span>
                <h3 className="font-medium">{s.title}</h3>
                <p className="mt-1 text-sm text-neutral-600">{s.rationale}</p>
                <p className="mt-2 text-xs text-neutral-400">
                  {s.adAccount.name} · {s.createdAt.toLocaleString("pt-BR")}
                </p>
              </div>
              <SuggestionActions id={s.id} type={s.type} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
