import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { InsightLevel } from "@/generated/prisma";

export const dynamic = "force-dynamic";

async function getCampaignStats(adAccountId: string) {
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const campaigns = await prisma.campaign.findMany({
    where: { adAccountId },
    orderBy: { name: "asc" },
  });

  return Promise.all(
    campaigns.map(async (campaign) => {
      const agg = await prisma.insightSnapshot.aggregate({
        where: { campaignId: campaign.id, level: InsightLevel.CAMPAIGN, date: { gte: since } },
        _sum: { spend: true, results: true, clicks: true, impressions: true },
      });
      const spend = Number(agg._sum.spend ?? 0);
      const results = agg._sum.results ?? 0;
      return {
        campaign,
        spend,
        results,
        clicks: Number(agg._sum.clicks ?? 0),
        impressions: Number(agg._sum.impressions ?? 0),
        costPerResult: results > 0 ? spend / results : null,
      };
    }),
  );
}

export default async function AccountDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const account = await prisma.adAccount.findUnique({ where: { id } });
  if (!account) notFound();

  const campaignStats = await getCampaignStats(id);

  return (
    <div>
      <h1 className="mb-1 text-xl font-semibold">{account.name}</h1>
      <p className="mb-6 text-sm text-neutral-500">
        {account.id} · {account.currency} · {account.status}
      </p>

      <h2 className="mb-3 text-sm font-medium text-neutral-600">Campanhas (últimos 7 dias)</h2>
      <div className="overflow-hidden rounded-lg border border-neutral-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-neutral-50 text-left text-neutral-500">
            <tr>
              <th className="px-4 py-2 font-medium">Campanha</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 font-medium">Gasto</th>
              <th className="px-4 py-2 font-medium">Cliques</th>
              <th className="px-4 py-2 font-medium">Resultados</th>
              <th className="px-4 py-2 font-medium">Custo/Resultado</th>
            </tr>
          </thead>
          <tbody>
            {campaignStats.map(({ campaign, spend, clicks, results, costPerResult }) => (
              <tr key={campaign.id} className="border-t border-neutral-100">
                <td className="px-4 py-2">{campaign.name}</td>
                <td className="px-4 py-2 text-neutral-500">{campaign.status}</td>
                <td className="px-4 py-2">
                  {spend.toLocaleString("pt-BR", { style: "currency", currency: account.currency })}
                </td>
                <td className="px-4 py-2">{clicks.toLocaleString("pt-BR")}</td>
                <td className="px-4 py-2">{results.toLocaleString("pt-BR")}</td>
                <td className="px-4 py-2">
                  {costPerResult
                    ? costPerResult.toLocaleString("pt-BR", { style: "currency", currency: account.currency })
                    : "—"}
                </td>
              </tr>
            ))}
            {campaignStats.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-neutral-400">
                  Sem campanhas sincronizadas ainda.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
