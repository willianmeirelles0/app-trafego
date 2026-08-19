import { prisma } from "./prisma";
import { searchAdLibrary } from "./meta";

/**
 * Searches the public Meta Ad Library for currently running ads matching each niche
 * keyword and stores them as creative theme ideas. This uses only public data — no
 * ads_management scope needed, just a valid Meta app access token.
 */
export async function researchCreativeThemes(niches: string[], countries: string[] = ["BR"]) {
  const summary = { created: 0, skipped: 0, errors: [] as string[] };

  for (const niche of niches) {
    try {
      const ads = await searchAdLibrary({ searchTerms: niche, countries, limit: 15 });

      for (const ad of ads) {
        const existing = await prisma.creativeIdea.findFirst({
          where: { source: "meta_ad_library", sourceUrl: ad.ad_snapshot_url },
        });
        if (existing) {
          summary.skipped++;
          continue;
        }

        const body = ad.ad_creative_bodies?.[0] ?? "";
        const title = ad.ad_creative_link_titles?.[0] ?? ad.page_name;

        await prisma.creativeIdea.create({
          data: {
            source: "meta_ad_library",
            niche,
            headline: title,
            summary: body.slice(0, 500),
            sourceUrl: ad.ad_snapshot_url,
            rawPayload: JSON.parse(JSON.stringify(ad)),
          },
        });
        summary.created++;
      }
    } catch (err) {
      summary.errors.push(`${niche}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return summary;
}
