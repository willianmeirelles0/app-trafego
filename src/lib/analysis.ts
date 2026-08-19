import { prisma } from "./prisma";
import { InsightLevel, SuggestionType, SuggestionStatus } from "@/generated/prisma";

const LOOKBACK_DAYS = 7;
const RECENT_DAYS = 3;
const MIN_SPEND_TO_EVALUATE = 20; // ignore entities with negligible spend, too noisy to judge

async function loadSeries(adAccountId: string, level: InsightLevel, since: Date) {
  return prisma.insightSnapshot.findMany({
    where: { adAccountId, level, date: { gte: since } },
    orderBy: { date: "asc" },
  });
}

function buildEntitySeries<T extends { adId?: string | null; adSetId?: string | null; campaignId?: string | null }>(
  rows: (T & {
    date: Date;
    spend: unknown;
    results: number | null;
    costPerResult: unknown;
    ctr: unknown;
    frequency: unknown;
  })[],
  idOf: (row: T) => string | undefined,
): Map<string, { spend: number; results: number; ctrByDate: { date: Date; ctr: number }[]; frequency: number; costPerResult: number | null; campaignId?: string }> {
  const map = new Map<
    string,
    { spend: number; results: number; ctrByDate: { date: Date; ctr: number }[]; frequency: number; costPerResult: number | null; campaignId?: string }
  >();

  for (const row of rows) {
    const id = idOf(row);
    if (!id) continue;
    const entry = map.get(id) ?? { spend: 0, results: 0, ctrByDate: [], frequency: 0, costPerResult: null, campaignId: row.campaignId ?? undefined };
    entry.spend += Number(row.spend);
    entry.results += row.results ?? 0;
    entry.ctrByDate.push({ date: row.date, ctr: Number(row.ctr) });
    entry.frequency = Math.max(entry.frequency, Number(row.frequency));
    map.set(id, entry);
  }

  for (const entry of map.values()) {
    entry.costPerResult = entry.results > 0 ? entry.spend / entry.results : null;
  }

  return map;
}

async function upsertSuggestion(params: {
  adAccountId: string;
  scope: InsightLevel;
  entityId: string;
  entityName: string;
  type: SuggestionType;
  title: string;
  rationale: string;
  metrics: Record<string, number | string | null>;
}) {
  const existing = await prisma.suggestion.findFirst({
    where: {
      adAccountId: params.adAccountId,
      entityId: params.entityId,
      type: params.type,
      status: SuggestionStatus.PENDING,
    },
  });
  if (existing) {
    await prisma.suggestion.update({
      where: { id: existing.id },
      data: { rationale: params.rationale, metrics: params.metrics, title: params.title },
    });
    return "updated";
  }
  await prisma.suggestion.create({
    data: {
      adAccountId: params.adAccountId,
      scope: params.scope,
      entityId: params.entityId,
      entityName: params.entityName,
      type: params.type,
      title: params.title,
      rationale: params.rationale,
      metrics: params.metrics,
    },
  });
  return "created";
}

/**
 * Rule-based suggestion engine. Runs after every sync, comparing each account's own
 * trailing data against itself (no external benchmarks) to flag fatigue, CPA outliers,
 * low CTR, budget imbalance between ad sets, and scaling opportunities.
 */
export async function generateSuggestions() {
  const summary = { created: 0, updated: 0 };
  const since = new Date(Date.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
  const recentSince = new Date(Date.now() - RECENT_DAYS * 24 * 60 * 60 * 1000);

  const accounts = await prisma.adAccount.findMany();

  for (const account of accounts) {
    const [adRows, adSetRows] = await Promise.all([
      loadSeries(account.id, InsightLevel.AD, since),
      loadSeries(account.id, InsightLevel.ADSET, since),
    ]);

    const ads = await prisma.ad.findMany({ where: { adSet: { campaign: { adAccountId: account.id } } } });
    const adNameById = new Map(ads.map((a) => [a.id, a.name]));
    const adSets = await prisma.adSet.findMany({ where: { campaign: { adAccountId: account.id } } });
    const adSetNameById = new Map(adSets.map((a) => [a.id, a.name]));

    // --- Ad-level: creative fatigue + low CTR ---
    const adSeries = buildEntitySeries(adRows, (r) => r.adId ?? undefined);
    const accountAvgCtr =
      [...adSeries.values()].reduce((sum, e) => sum + (e.ctrByDate.at(-1)?.ctr ?? 0), 0) / (adSeries.size || 1);

    for (const [adId, entry] of adSeries) {
      if (entry.spend < MIN_SPEND_TO_EVALUATE) continue;
      const recent = entry.ctrByDate.filter((d) => d.date >= recentSince);
      const earlier = entry.ctrByDate.filter((d) => d.date < recentSince);
      const recentAvg = recent.length ? recent.reduce((s, d) => s + d.ctr, 0) / recent.length : 0;
      const earlierAvg = earlier.length ? earlier.reduce((s, d) => s + d.ctr, 0) / earlier.length : 0;
      const name = adNameById.get(adId) ?? adId;

      if (entry.frequency >= 3 && earlierAvg > 0 && recentAvg < earlierAvg * 0.8) {
        const result = await upsertSuggestion({
          adAccountId: account.id,
          scope: InsightLevel.AD,
          entityId: adId,
          entityName: name,
          type: SuggestionType.CREATIVE_FATIGUE,
          title: `Fadiga de criativo em "${name}"`,
          rationale: `Frequência atingiu ${entry.frequency.toFixed(1)} e o CTR caiu de ${earlierAvg.toFixed(2)}% para ${recentAvg.toFixed(2)}% nos últimos ${RECENT_DAYS} dias. Considere trocar o criativo.`,
          metrics: { frequency: entry.frequency, recentCtr: recentAvg, earlierCtr: earlierAvg },
        });
        summary[result]++;
      } else if (accountAvgCtr > 0 && recentAvg > 0 && recentAvg < accountAvgCtr * 0.5) {
        const result = await upsertSuggestion({
          adAccountId: account.id,
          scope: InsightLevel.AD,
          entityId: adId,
          entityName: name,
          type: SuggestionType.LOW_CTR,
          title: `CTR baixo em "${name}"`,
          rationale: `CTR recente de ${recentAvg.toFixed(2)}% está bem abaixo da média da conta (${accountAvgCtr.toFixed(2)}%). Avalie o criativo ou a segmentação.`,
          metrics: { recentCtr: recentAvg, accountAvgCtr },
        });
        summary[result]++;
      }
    }

    // --- AdSet-level: high CPA, scaling opportunity, budget reallocation ---
    const adSetSeries = buildEntitySeries(adSetRows, (r) => r.adSetId ?? undefined);
    const withResults = [...adSetSeries.entries()].filter(([, e]) => e.costPerResult !== null && e.spend >= MIN_SPEND_TO_EVALUATE);
    const avgCpa =
      withResults.reduce((sum, [, e]) => sum + (e.costPerResult ?? 0), 0) / (withResults.length || 1);

    for (const [adSetId, entry] of withResults) {
      const name = adSetNameById.get(adSetId) ?? adSetId;
      const cpa = entry.costPerResult!;

      if (avgCpa > 0 && cpa > avgCpa * 1.4) {
        const result = await upsertSuggestion({
          adAccountId: account.id,
          scope: InsightLevel.ADSET,
          entityId: adSetId,
          entityName: name,
          type: SuggestionType.HIGH_CPA,
          title: `CPA elevado em "${name}"`,
          rationale: `Custo por resultado de ${cpa.toFixed(2)} está ${(((cpa - avgCpa) / avgCpa) * 100).toFixed(0)}% acima da média da conta (${avgCpa.toFixed(2)}). Considere pausar, ajustar lances ou revisar segmentação.`,
          metrics: { costPerResult: cpa, accountAvgCpa: avgCpa },
        });
        summary[result]++;
      } else if (avgCpa > 0 && cpa < avgCpa * 0.6 && entry.results >= 3) {
        const result = await upsertSuggestion({
          adAccountId: account.id,
          scope: InsightLevel.ADSET,
          entityId: adSetId,
          entityName: name,
          type: SuggestionType.SCALING_OPPORTUNITY,
          title: `Oportunidade de escala em "${name}"`,
          rationale: `Custo por resultado de ${cpa.toFixed(2)} está bem abaixo da média da conta (${avgCpa.toFixed(2)}) com ${entry.results} resultados no período. Considere aumentar o orçamento gradualmente.`,
          metrics: { costPerResult: cpa, accountAvgCpa: avgCpa, results: entry.results },
        });
        summary[result]++;
      }
    }

    // Budget reallocation: within the same campaign, a much better performer next to a much worse one.
    const byCampaign = new Map<string, [string, (typeof withResults)[number][1]][]>();
    for (const [adSetId, entry] of withResults) {
      if (!entry.campaignId) continue;
      const list = byCampaign.get(entry.campaignId) ?? [];
      list.push([adSetId, entry]);
      byCampaign.set(entry.campaignId, list);
    }
    for (const list of byCampaign.values()) {
      if (list.length < 2) continue;
      const sorted = [...list].sort((a, b) => (a[1].costPerResult ?? Infinity) - (b[1].costPerResult ?? Infinity));
      const [bestId, best] = sorted[0];
      const [worstId, worst] = sorted.at(-1)!;
      if (best.costPerResult && worst.costPerResult && worst.costPerResult > best.costPerResult * 1.8) {
        const bestName = adSetNameById.get(bestId) ?? bestId;
        const worstName = adSetNameById.get(worstId) ?? worstId;
        const result = await upsertSuggestion({
          adAccountId: account.id,
          scope: InsightLevel.ADSET,
          entityId: worstId,
          entityName: worstName,
          type: SuggestionType.BUDGET_REALLOCATION,
          title: `Redistribuir orçamento: "${worstName}" → "${bestName}"`,
          rationale: `"${bestName}" custa ${best.costPerResult.toFixed(2)} por resultado contra ${worst.costPerResult.toFixed(2)} em "${worstName}", na mesma campanha. Considere mover parte do orçamento para o conjunto de melhor desempenho.`,
          metrics: { bestAdSetId: bestId, bestCostPerResult: best.costPerResult, worstCostPerResult: worst.costPerResult },
        });
        summary[result]++;
      }
    }
  }

  return summary;
}
