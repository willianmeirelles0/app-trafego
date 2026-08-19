import { env } from "./env";

const GRAPH_BASE = "https://graph.facebook.com";

export class MetaApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public body: unknown,
  ) {
    super(message);
    this.name = "MetaApiError";
  }
}

type QueryParams = Record<string, string | number | boolean | undefined>;

async function metaGet<T>(path: string, params: QueryParams = {}): Promise<T> {
  const url = new URL(`${GRAPH_BASE}/${env.metaApiVersion}${path}`);
  url.searchParams.set("access_token", env.metaSystemUserToken);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }

  const res = await fetch(url, { cache: "no-store" });
  const json = await res.json();
  if (!res.ok) {
    throw new MetaApiError(
      json?.error?.message ?? `Meta API request failed (${res.status})`,
      res.status,
      json,
    );
  }
  return json as T;
}

/** Follows `paging.next` cursors, returning every item across all pages. */
async function metaGetAllPages<T>(path: string, params: QueryParams = {}): Promise<T[]> {
  const items: T[] = [];
  let nextPath: string | null = path;
  let nextParams: QueryParams | undefined = params;
  let nextUrl: string | null = null;

  while (nextPath || nextUrl) {
    const page: { data: T[]; paging?: { next?: string } } = nextUrl
      ? await (await fetch(nextUrl, { cache: "no-store" })).json()
      : await metaGet(nextPath!, nextParams);

    items.push(...page.data);
    nextUrl = page.paging?.next ?? null;
    nextPath = null;
    nextParams = undefined;
  }

  return items;
}

export interface MetaAdAccount {
  id: string; // act_<id>
  name: string;
  currency: string;
  timezone_name: string;
  account_status: number;
}

/** Ad accounts reachable by the configured System User token. */
export async function listAdAccounts(): Promise<MetaAdAccount[]> {
  return metaGetAllPages<MetaAdAccount>("/me/adaccounts", {
    fields: "id,name,currency,timezone_name,account_status",
    limit: 200,
  });
}

export interface MetaCampaign {
  id: string;
  name: string;
  objective?: string;
  status: string;
  daily_budget?: string;
  lifetime_budget?: string;
}

export async function listCampaigns(adAccountId: string): Promise<MetaCampaign[]> {
  return metaGetAllPages<MetaCampaign>(`/${adAccountId}/campaigns`, {
    fields: "id,name,objective,status,daily_budget,lifetime_budget",
    limit: 200,
  });
}

export interface MetaAdSet {
  id: string;
  campaign_id: string;
  name: string;
  status: string;
  daily_budget?: string;
  targeting?: unknown;
}

export async function listAdSets(adAccountId: string): Promise<MetaAdSet[]> {
  return metaGetAllPages<MetaAdSet>(`/${adAccountId}/adsets`, {
    fields: "id,campaign_id,name,status,daily_budget,targeting",
    limit: 200,
  });
}

export interface MetaAd {
  id: string;
  adset_id: string;
  name: string;
  status: string;
  creative?: { id: string; thumbnail_url?: string };
}

export async function listAds(adAccountId: string): Promise<MetaAd[]> {
  return metaGetAllPages<MetaAd>(`/${adAccountId}/ads`, {
    fields: "id,adset_id,name,status,creative{id,thumbnail_url}",
    limit: 200,
  });
}

export type InsightLevel = "account" | "campaign" | "adset" | "ad";

export interface MetaInsightRow {
  date_start: string;
  date_stop: string;
  account_id?: string;
  campaign_id?: string;
  adset_id?: string;
  ad_id?: string;
  spend: string;
  impressions: string;
  clicks: string;
  reach: string;
  frequency: string;
  ctr: string;
  cpc?: string;
  cpm?: string;
  actions?: { action_type: string; value: string }[];
  cost_per_action_type?: { action_type: string; value: string }[];
}

/**
 * Daily insights for every entity at `level` within an ad account, for the given date range.
 * Uses `time_increment=1` so each row is a single day rather than an aggregate.
 */
export async function getInsights(
  adAccountId: string,
  level: InsightLevel,
  since: string,
  until: string,
): Promise<MetaInsightRow[]> {
  return metaGetAllPages<MetaInsightRow>(`/${adAccountId}/insights`, {
    level,
    time_increment: 1,
    time_range: JSON.stringify({ since, until }),
    fields:
      "date_start,date_stop,account_id,campaign_id,adset_id,ad_id,spend,impressions,clicks,reach,frequency,ctr,cpc,cpm,actions,cost_per_action_type",
    limit: 500,
  });
}

/** Public Meta Ad Library search — no ads_management scope required, works with any valid app token. */
export interface AdLibraryEntry {
  id: string;
  page_name: string;
  ad_creative_bodies?: string[];
  ad_creative_link_titles?: string[];
  ad_snapshot_url: string;
  ad_delivery_start_time?: string;
}

export async function searchAdLibrary(params: {
  searchTerms: string;
  countries?: string[]; // ISO country codes, e.g. ["BR"]
  limit?: number;
}): Promise<AdLibraryEntry[]> {
  const res = await metaGet<{ data: AdLibraryEntry[] }>("/ads_archive", {
    search_terms: params.searchTerms,
    ad_reached_countries: JSON.stringify(params.countries ?? ["BR"]),
    ad_type: "ALL",
    ad_active_status: "ACTIVE",
    fields: "id,page_name,ad_creative_bodies,ad_creative_link_titles,ad_snapshot_url,ad_delivery_start_time",
    limit: params.limit ?? 25,
  });
  return res.data;
}

/** Pauses a campaign, ad set, or ad. Requires ads_management scope on the token. */
export async function pauseEntity(entityId: string): Promise<void> {
  const url = new URL(`${GRAPH_BASE}/${env.metaApiVersion}/${entityId}`);
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ status: "PAUSED", access_token: env.metaSystemUserToken }),
  });
  const json = await res.json();
  if (!res.ok) {
    throw new MetaApiError(json?.error?.message ?? "Failed to pause entity", res.status, json);
  }
}

/** Updates an ad set's daily budget (in the account's currency minor units, e.g. cents). */
export async function updateAdSetDailyBudget(adSetId: string, dailyBudgetMinorUnits: number): Promise<void> {
  const url = new URL(`${GRAPH_BASE}/${env.metaApiVersion}/${adSetId}`);
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      daily_budget: String(dailyBudgetMinorUnits),
      access_token: env.metaSystemUserToken,
    }),
  });
  const json = await res.json();
  if (!res.ok) {
    throw new MetaApiError(json?.error?.message ?? "Failed to update budget", res.status, json);
  }
}
