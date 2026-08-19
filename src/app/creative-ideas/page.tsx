import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function CreativeIdeasPage() {
  const ideas = await prisma.creativeIdea.findMany({
    orderBy: { createdAt: "desc" },
    take: 60,
  });

  if (ideas.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-neutral-300 bg-white p-8 text-center text-neutral-500">
        Nenhuma ideia de criativo ainda. Configure <code className="rounded bg-neutral-100 px-1">CREATIVE_RESEARCH_NICHES</code>{" "}
        e chame <code className="rounded bg-neutral-100 px-1">/api/creative-research</code> para buscar anúncios públicos
        por nicho na Meta Ad Library.
      </div>
    );
  }

  return (
    <div>
      <h1 className="mb-6 text-xl font-semibold">Ideias de criativos</h1>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {ideas.map((idea) => (
          <a
            key={idea.id}
            href={idea.sourceUrl ?? "#"}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg border border-neutral-200 bg-white p-4 shadow-sm transition hover:border-neutral-400"
          >
            {idea.niche && (
              <span className="mb-2 inline-block rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-600">
                {idea.niche}
              </span>
            )}
            <h3 className="font-medium">{idea.headline}</h3>
            <p className="mt-1 line-clamp-4 text-sm text-neutral-600">{idea.summary}</p>
            <p className="mt-2 text-xs text-neutral-400">{idea.createdAt.toLocaleDateString("pt-BR")}</p>
          </a>
        ))}
      </div>
    </div>
  );
}
