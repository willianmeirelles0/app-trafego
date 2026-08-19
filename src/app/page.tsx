import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { SuggestionStatus, InsightLevel } from "@/generated/prisma";

export const dynamic = "force-dynamic";

async function getAccountsOverview() {
  const accounts = await prisma.adAccount.findMany({ orderBy: { name: "asc" } });
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  return Promise.all(
    accounts.map(async (account) => {
      const [spendAgg, pendingCount] = await Promise.all([
        prisma.insightSnapshot.aggregate({
          where: { adAccountId: account.id, level: InsightLevel.ACCOUNT, date: { gte: since } },
          _sum: { spend: true },
        }),
        prisma.suggestion.count({
          where: { adAccountId: account.id, status: SuggestionStatus.PENDING },
        }),
      ]);

      return {
        account,
        spend7d: spendAgg._sum.spend ?? 0,
        pendingSuggestions: pendingCount,
      };
    }),
  );
}

export default async function AccountsPage() {
  const overview = await getAccountsOverview();

  if (overview.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-neutral-300 bg-white p-8 text-center text-neutral-500">
        Nenhuma conta sincronizada ainda. Configure as variáveis de ambiente da Meta e chame{" "}
        <code className="rounded bg-neutral-100 px-1">/api/sync</code> para importar suas contas de anúncios.
      </div>
    );
  }

  return (
    <div>
      <h1 className="mb-6 text-xl font-semibold">Contas de anúncios</h1>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {overview.map(({ account, spend7d, pendingSuggestions }) => (
          <Link
            key={account.id}
            href={`/accounts/${account.id}`}
            className="rounded-lg border border-neutral-200 bg-white p-5 shadow-sm transition hover:border-neutral-400"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-medium">{account.name}</h2>
              <span
                className={`rounded-full px-2 py-0.5 text-xs ${
                  account.status === "ACTIVE"
                    ? "bg-green-100 text-green-700"
                    : "bg-neutral-100 text-neutral-500"
                }`}
              >
                {account.status}
              </span>
            </div>
            <p className="mt-3 text-2xl font-semibold">
              {Number(spend7d).toLocaleString("pt-BR", { style: "currency", currency: account.currency })}
            </p>
            <p className="text-xs text-neutral-500">gasto nos últimos 7 dias</p>
            {pendingSuggestions > 0 && (
              <p className="mt-3 text-sm font-medium text-amber-600">
                {pendingSuggestions} {pendingSuggestions > 1 ? "sugestões" : "sugestão"} pendente
                {pendingSuggestions > 1 ? "s" : ""}
              </p>
            )}
            {account.lastSyncAt && (
              <p className="mt-2 text-xs text-neutral-400">
                Sincronizado em {account.lastSyncAt.toLocaleString("pt-BR")}
              </p>
            )}
          </Link>
        ))}
      </div>
    </div>
  );
}
