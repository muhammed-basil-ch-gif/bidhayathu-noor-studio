import { NextRequest, NextResponse } from "next/server";
import { getBrandConfig, getStudioSecret } from "@/config/brand";
import { readTab } from "@/lib/sheets";
import {
  buildContentPlan,
  buildMetaAdsPlan,
  ContentMode,
  startAsyncApifyRun,
} from "@/lib/apify";

export const maxDuration = 60;

const EMPTY_SENTINELS = new Set([
  "",
  "none",
  "any",
  "all",
  "all_brand_ai",
  "all_viral_posters",
]);
const AUTO_LOC_SENTINELS = new Set([
  "",
  "auto",
  "any",
  "global",
  "worldwide",
  "none",
]);

export async function GET(req: NextRequest) {
  const expectedSecret = getStudioSecret();
  const provided =
    (req.nextUrl.searchParams.get("secret") || "").trim() ||
    (req.headers.get("x-studio-key") || "").trim();

  if (!expectedSecret || provided !== expectedSecret) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const brand = getBrandConfig();
  const defaultChatId = brand.allowedChatIds[0] || "";

  try {
    const rows = await readTab(brand.sheetTabs.config);
    const activeRows = rows.filter(
      (r) =>
        String(r.Active || "").trim().toUpperCase() === "YES" &&
        String(r.Type || "").trim() !== ""
    );

    const triggered: {
      type: string;
      location: string;
      keyword: string;
      runId: string;
      status: string;
    }[] = [];

    for (const row of activeRows) {
      const type = String(row.Type || "").trim().toUpperCase();
      const rawLoc = String(row.Locations || "").trim();
      const rawKw = String(row.Keywords || "").trim();
      const cleanedKw = EMPTY_SENTINELS.has(rawKw.toLowerCase()) ? "" : rawKw;
      const n = Number(row.Max_Items);
      const maxItems = Number.isFinite(n)
        ? Math.min(5, Math.max(1, Math.round(n)))
        : 3;

      if (type === "ADS") {
        const loc = AUTO_LOC_SENTINELS.has(rawLoc.toLowerCase())
          ? brand.defaultAdsCity
          : rawLoc;
        const kw = cleanedKw || brand.defaultAdsKeyword;
        const plan = buildMetaAdsPlan({ location: loc, keyword: kw, maxItems });
        const run = await startAsyncApifyRun(plan.actorId, plan.input, {
          chatId: defaultChatId,
          room: "ads",
          mode: "ADS",
          discoverySource: "GLOBAL_HASHTAG",
          query: plan.keyword,
          location: plan.location,
          maxItems: plan.maxItems,
          source: "sunday_auto",
        });
        triggered.push({
          type: "ADS",
          location: plan.location,
          keyword: plan.keyword,
          runId: run.runId,
          status: run.status,
        });
      } else if (type === "REEL" || type === "AI_VIDEO" || type === "POSTER") {
        const mode = type as ContentMode;
        const loc = AUTO_LOC_SENTINELS.has(rawLoc.toLowerCase()) ? "AUTO" : rawLoc;
        const kw = mode === "AI_VIDEO" ? "" : cleanedKw;
        const plan = buildContentPlan({
          mode,
          keyword: kw,
          location: loc,
          maxItems,
        });
        const run = await startAsyncApifyRun(plan.actorId, plan.input, {
          chatId: defaultChatId,
          room: "content",
          mode,
          discoverySource: plan.discoverySource,
          query: plan.queryLabel,
          location: loc,
          maxItems: plan.maxItems,
          source: "sunday_auto",
        });
        triggered.push({
          type: mode,
          location: loc,
          keyword: plan.queryLabel,
          runId: run.runId,
          status: run.status,
        });
      }
    }

    return NextResponse.json({
      ok: true,
      brand: brand.brandName,
      activeConfigCount: activeRows.length,
      triggeredCount: triggered.length,
      triggered,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
