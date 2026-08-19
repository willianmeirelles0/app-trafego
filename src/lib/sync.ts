import { prisma } from "./prisma";
import {
  listAdAccounts,
  listCampaigns,
  listAdSets,
  listAds,
  getInsights,
  type InsightLevel as MetaInsightLevel,
} from "./meta";
import { InsightLevel } from "@/generated/prisma";

const ACCOUNT_STATUS: Record<number, string> = {
  1: "ACTIVE",
  2: "DISABLED",
  3: "UNSETTLED",
  7: "PENDING_RISK_REVIEW",
  8: "PENDING_SETTLEMENT",
  9: "IN_GRACE_PERIOD",
  100: "PENDING_CLOSURE",
  101: "CLOSED",
  201: "ANY_ACTIVE",
  202: "ANY_CLOSED",
};

const LEVEL_MAP: Record<MetaInsightLevel, InsightLevel> = {
  account: InsightLevel.ACCOUNT,
  campaign: InsightLevel.CAMPAIGN,
  adset: InsightLevel.ADSET,
  ad: InsightLevel.AD,
};

function toDecimalString(value: string | undefined | null): string {
  return value ?? "0";
}

/** Syncs ad accounts, campaign/adset/ad structure, and the last `daysBack` days of insights. */
export async function runSync(daysBack = 14) {
  const summary = { accounts: 0, campaigns: 0, adSets: 0, ads: 0, insightRows: 0, errors: [] as string[] };

  const until = new Date().toISOString().slice(0, 10);
  const since = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const accounts = await listAdAccounts();

  for (const account of accounts) {
    try {
      await prisma.adAccount.upsert({
        where: { id: account.id },
        create: {
          id: account.id,
          name: account.name,
          currency: account.currency,
          timezone: account.timezone_name,
          status: ACCOUNT_STATUS[account.account_status] ?? "UNKNOWN",
        },
        update: {
          name: account.name,
          currency: account.currency,
          timezone: account.timezone_name,
          status: ACCOUNT_STATUS[account.account_status] ?? "UNKNOWN",
        },
      });
      summary.accounts++;

      const [campaigns, adSets, ads] = await Promise.all([
        listCampaigns(account.id),
        listAdSets(account.id),
        listAds(account.id),
      ]);

      for (const c of campaigns) {
        await prisma.campaign.upsert({
          where: { id: c.id },
          create: {
            id: c.id,
            adAccountId: account.id,
            name: c.name,
            objective: c.objective,
            status: c.status,
            dailyBudget: c.daily_budget ? Number(c.daily_budget) / 100 : null,
            lifetimeBudget: c.lifetime_budget ? Number(c.lifetime_budget) / 100 : null,
          },
          update: {
            name: c.name,
            objective: c.objective,
            status: c.status,
            dailyBudget: c.daily_budget ? Number(c.daily_budget) / 100 : null,
            lifetimeBudget: c.lifetime_budget ? Number(c.lifetime_budget) / 100 : null,
          },
        });
        summary.campaigns++;
      }

      // AdSets/Ads reference their parent, which must already exist above.
      const knownCampaignIds = new Set(campaigns.map((c) => c.id));
      for (const as of adSets) {
        if (!knownCampaignIds.has(as.campaign_id)) continue;
        await prisma.adSet.upsert({
          where: { id: as.id },
          create: {
            id: as.id,
            campaignId: as.campaign_id,
            name: as.name,
            status: as.status,
            dailyBudget: as.daily_budget ? Number(as.daily_budget) / 100 : null,
            targeting: as.targeting ? JSON.parse(JSON.stringify(as.targeting)) : undefined,
          },
          update: {
            name: as.name,
            status: as.status,
            dailyBudget: as.daily_budget ? Number(as.daily_budget) / 100 : null,
            targeting: as.targeting ? JSON.parse(JSON.stringify(as.targeting)) : undefined,
          },
        });
        summary.adSets++;
      }

      const knownAdSetIds = new Set(adSets.map((a) => a.id));
      for (const ad of ads) {
        if (!knownAdSetIds.has(ad.adset_id)) continue;
        await prisma.ad.upsert({
          where: { id: ad.id },
          create: {
            id: ad.id,
            adSetId: ad.adset_id,
            name: ad.name,
            status: ad.status,
            creativeId: ad.creative?.id,
            thumbnailUrl: ad.creative?.thumbnail_url,
          },
          update: {
            name: ad.name,
            status: ad.status,
            creativeId: ad.creative?.id,
            thumbnailUrl: ad.creative?.thumbnail_url,
          },
        });
        summary.ads++;
      }

      for (const level of ["account", "campaign", "adset", "ad"] as const) {
        const rows = await getInsights(account.id, level, since, until);
        for (const row of rows) {
          const results = row.actions?.find((a) => a.action_type === "purchase" || a.action_type === "lead");
          const costPerResult = row.cost_per_action_type?.find(
            (a) => a.action_type === "purchase" || a.action_type === "lead",
          );

          const campaignId = level === "campaign" || level === "adset" || level === "ad" ? (row.campaign_id ?? null) : null;
          const adSetId = level === "adset" || level === "ad" ? (row.adset_id ?? null) : null;
          const adId = level === "ad" ? (row.ad_id ?? null) : null;

          await prisma.insightSnapshot.upsert({
            where: {
              level_adAccountId_campaignId_adSetId_adId_date: {
                level: LEVEL_MAP[level],
                adAccountId: account.id,
                campaignId,
                adSetId,
                adId,
                date: new Date(row.date_start),
              },
            } as never,
            create: {
              level: LEVEL_MAP[level],
              date: new Date(row.date_start),
              adAccountId: account.id,
              campaignId,
              adSetId,
              adId,
              spend: toDecimalString(row.spend),
              impressions: BigInt(row.impressions ?? "0"),
              clicks: BigInt(row.clicks ?? "0"),
              reach: BigInt(row.reach ?? "0"),
              frequency: toDecimalString(row.frequency),
              ctr: toDecimalString(row.ctr),
              cpc: row.cpc ? toDecimalString(row.cpc) : null,
              cpm: row.cpm ? toDecimalString(row.cpm) : null,
              results: results ? Number(results.value) : null,
              costPerResult: costPerResult ? toDecimalString(costPerResult.value) : null,
            },
            update: {
              spend: toDecimalString(row.spend),
              impressions: BigInt(row.impressions ?? "0"),
              clicks: BigInt(row.clicks ?? "0"),
              reach: BigInt(row.reach ?? "0"),
              frequency: toDecimalString(row.frequency),
              ctr: toDecimalString(row.ctr),
              cpc: row.cpc ? toDecimalString(row.cpc) : null,
              cpm: row.cpm ? toDecimalString(row.cpm) : null,
              results: results ? Number(results.value) : null,
              costPerResult: costPerResult ? toDecimalString(costPerResult.value) : null,
            },
          });
          summary.insightRows++;
        }
      }

      await prisma.adAccount.update({ where: { id: account.id }, data: { lastSyncAt: new Date() } });
    } catch (err) {
      summary.errors.push(`${account.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return summary;
}
