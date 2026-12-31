import { NextRequest, NextResponse } from "next/server";
import { getBrandConfig, getStudioSecret, SHEET_COLUMNS } from "@/config/brand";
import {
  ContentMode,
  decodeJobMeta,
  fetchApifyDatasetItems,
  JobMeta,
} from "@/lib/apify";
import {
  appendRows,
  getExistingAdIds,
  getExistingContentUrls,
  normalizeUrlForDedup,
} from "@/lib/sheets";
import {
  analyzeLocalAds,
  ContentFinalist,
  evaluateCommercialContent,
  NormalizedAd,
} from "@/lib/gemini";
import { sendPlainText } from "@/lib/telegram";

export const maxDuration = 60;

interface ApifyWebhookPayload {
  eventType?: string;
  resource?: {
    id?: string;
    status?: string;
    defaultDatasetId?: string;
  };
}

const ANTI_JUNK_REGEX =
  /\b(prompt\s*pack|comment\s*["']?ai["']?|dm\s*for\s*link|link\s*in\s*bio\s*for\s*tutorial|midjourney\s*prompt|kling\s*tutorial|runway\s*tutorial|capcut\s*template|free\s*course|giveaway\s*rules|follow\s*for\s*more\s*memes)\b/i;

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysSince(dateStr: string): number {
  const ts = Date.parse(dateStr);
  if (Number.isNaN(ts)) return 0;
  return Math.max(0, Math.floor((Date.now() - ts) / (1000 * 60 * 60 * 24)));
}

function normalizeApifyAd(
  raw: Record<string, unknown>,
  queryLocation: string
): NormalizedAd | null {
  const adId = String(
    raw.adArchiveID || raw.ad_archive_id || raw.id || raw.collationID || ""
  ).trim();
  if (!adId) return null;

  const snapshot = (raw.snapshot as Record<string, unknown>) || {};
  const pageName = String(
    raw.pageName || snapshot.page_name || raw.page_name || "Unknown Page"
  ).trim();

  const igHandle = String(
    snapshot.instagram_actor_name ||
      raw.instagramHandle ||
      snapshot.page_profile_uri ||
      ""
  )
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
    .replace(/^@/, "")
    .replace(/[/?#].*$/, "")
    .trim();

  const pageOrIgLink = igHandle
    ? `https://www.instagram.com/${igHandle}/`
    : String(snapshot.page_profile_uri || raw.pageUrl || "").trim();

  const adLibraryLink = `https://www.facebook.com/ads/library/?id=${encodeURIComponent(adId)}`;

  const cards = Array.isArray(snapshot.cards)
    ? (snapshot.cards as Record<string, unknown>[])
    : [];
  const videos = Array.isArray(snapshot.videos)
    ? (snapshot.videos as Record<string, unknown>[])
    : [];
  const images = Array.isArray(snapshot.images)
    ? (snapshot.images as Record<string, unknown>[])
    : [];

  const creativeUrl = String(
    videos[0]?.video_hd_url ||
      videos[0]?.video_sd_url ||
      images[0]?.original_image_url ||
      images[0]?.resized_image_url ||
      cards[0]?.original_image_url ||
      ""
  ).trim();

  const startRaw = String(
    raw.startDateFormatted || raw.startDate || raw.start_date || ""
  ).trim();
  const startDate = startRaw ? startRaw.slice(0, 10) : todayIso();
  const daysActive = daysSince(startDate);
  const activeVariants = Number(raw.collationCount || raw.activeVariants || 1) || 1;

  const bodyObj = (snapshot.body as Record<string, unknown>) || {};
  const bodyText = String(
    bodyObj.text || snapshot.caption || raw.adText || ""
  ).trim();

  const ctaText = String(snapshot.cta_text || "").toLowerCase();
  const linkUrl = String(snapshot.link_url || "").toLowerCase();
  let funnel = "Website";
  if (linkUrl.includes("wa.me") || linkUrl.includes("whatsapp") || ctaText.includes("whatsapp")) {
    funnel = "WhatsApp";
  } else if (ctaText.includes("message") || linkUrl.includes("m.me") || linkUrl.includes("ig.me")) {
    funnel = "DM";
  } else if (ctaText.includes("call")) {
    funnel = "Call";
  }

  const combinedText = `${pageName} ${bodyText}`.toLowerCase();
  const localTokens = queryLocation
    .toLowerCase()
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const isLocalMatch = localTokens.some((tok) => combinedText.includes(tok));
  const localMatch = isLocalMatch ? "EXACT" : "REGIONAL";

  const tag =
    daysActive >= 14 || activeVariants >= 3
      ? "SCALING"
      : daysActive >= 7
        ? "STEADY"
        : "NEW";

  return {
    adId,
    pageName,
    instagramHandle: igHandle,
    pageOrIgLink,
    adLibraryLink,
    creativeUrl,
    startDate,
    daysActive,
    activeVariants,
    funnel,
    localMatch,
    tag,
    bodyText,
  };
}

async function processAdsCallback(
  job: JobMeta,
  rawItems: Record<string, unknown>[]
): Promise<void> {
  const brand = getBrandConfig();
  const existingIds = await getExistingAdIds();
  const seen = new Set<string>(existingIds);

  const freshAds: NormalizedAd[] = [];
  for (const raw of rawItems) {
    const ad = normalizeApifyAd(raw, job.location);
    if (!ad) continue;
    if (seen.has(ad.adId)) continue;
    seen.add(ad.adId);
    freshAds.push(ad);
  }

  // Rank: EXACT local match first, then Days_Active + Active_Variants
  freshAds.sort((a, b) => {
    const locDiff = (b.localMatch === "EXACT" ? 1 : 0) - (a.localMatch === "EXACT" ? 1 : 0);
    if (locDiff !== 0) return locDiff;
    return b.daysActive + b.activeVariants * 3 - (a.daysActive + a.activeVariants * 3);
  });

  const selected = freshAds.slice(0, job.maxItems);

  if (selected.length === 0) {
    if (job.chatId) {
      await sendPlainText(
        job.chatId,
        `No new Meta Ads found for "${job.query}" in ${job.location} (all ${rawItems.length} scraped ads were already saved).`
      );
    }
    return;
  }

  const analysis = await analyzeLocalAds({
    ads: selected,
    location: job.location,
    keyword: job.query,
    brandConfig: brand,
  });

  const insightMap = new Map(
    analysis.insights.map((i) => [String(i.adId), i.note])
  );
  const dateStr = todayIso();

  await appendRows(
    brand.sheetTabs.ads,
    SHEET_COLUMNS.ads,
    selected.map((ad) => ({
      Date: dateStr,
      Ad_ID: ad.adId,
      Query_Location: job.location,
      Keyword: job.query,
      Page_Name: ad.pageName,
      Instagram_Handle: ad.instagramHandle,
      Page_Or_IG_Link: ad.pageOrIgLink,
      Ad_Library_Link: ad.adLibraryLink,
      Creative_URL: ad.creativeUrl,
      Start_Date: ad.startDate,
      Days_Active: ad.daysActive,
      Active_Variants: ad.activeVariants,
      Funnel: ad.funnel,
      Local_Match: ad.localMatch,
      Tag: ad.tag,
    }))
  );

  await appendRows(brand.sheetTabs.strategy, SHEET_COLUMNS.strategy, [
    {
      Date: dateStr,
      Type: "ADS",
      Query: `${job.query} (${job.location})`,
      New_Items_Count: selected.length,
      Short_Strategy: analysis.shortStrategy,
    },
  ]);

  if (job.chatId) {
    const lines = [
      `Meta Ads Spy Report (${job.location} | ${job.query})`,
      `New Ads Saved: ${selected.length}`,
      "",
    ];
    selected.forEach((ad, idx) => {
      const note = insightMap.get(ad.adId) || `${ad.funnel} funnel, ${ad.tag}`;
      lines.push(
        `${idx + 1}. ${ad.pageName} [${ad.tag} | ${ad.daysActive}d | ${ad.funnel}]`,
        `   Note: ${note}`,
        `   Ad Link: ${ad.adLibraryLink}`,
        ad.pageOrIgLink ? `   Page/IG: ${ad.pageOrIgLink}` : ""
      );
    });
    lines.push("", "Strategy:", analysis.shortStrategy);
    await sendPlainText(job.chatId, lines.filter(Boolean).join("\n"));
  }
}

function isVideoPost(raw: Record<string, unknown>): boolean {
  const type = String(raw.type || raw.productType || "").toLowerCase();
  return (
    type.includes("video") ||
    type.includes("reel") ||
    type.includes("clips") ||
    Boolean(raw.videoUrl) ||
    Number(raw.videoPlayCount || raw.videoViewCount || 0) > 0
  );
}

function isImageOrSidecarPost(raw: Record<string, unknown>): boolean {
  const type = String(raw.type || "").toLowerCase();
  if (type.includes("video") || type.includes("reel")) return false;
  return (
    type.includes("image") ||
    type.includes("sidecar") ||
    (!raw.videoUrl && Boolean(raw.displayUrl))
  );
}

async function processContentCallback(
  job: JobMeta,
  rawItems: Record<string, unknown>[]
): Promise<void> {
  const brand = getBrandConfig();
  const mode = job.mode as ContentMode;
  const existingUrls = await getExistingContentUrls();
  const seen = new Set<string>(existingUrls);

  const mediaFiltered: ContentFinalist[] = [];

  for (const raw of rawItems) {
    const url = String(raw.url || raw.postUrl || "").trim();
    if (!url) continue;
    const norm = normalizeUrlForDedup(url);
    if (!norm || seen.has(norm)) continue;

    // Strict Media-Type Filter
    if (mode === "POSTER") {
      if (!isImageOrSidecarPost(raw)) continue;
    } else {
      if (!isVideoPost(raw)) continue;
    }

    const caption = String(raw.caption || "").trim();
    // Anti-junk caption pre-filter for GLOBAL_HASHTAG
    if (job.discoverySource === "GLOBAL_HASHTAG" && ANTI_JUNK_REGEX.test(caption)) {
      continue;
    }

    seen.add(norm);

    const views = Number(raw.videoPlayCount || raw.videoViewCount || 0) || 0;
    const likes = Math.max(0, Number(raw.likesCount || 0) || 0);
    const comments = Math.max(0, Number(raw.commentsCount || 0) || 0);
    const baseMetric = views > 0 ? views : Math.max(100, likes * 10);
    const erPercent = Number((((likes + comments * 2) / baseMetric) * 100).toFixed(2));

    const creatorHandle = String(raw.ownerUsername || raw.username || "unknown")
      .replace(/^@/, "")
      .trim();
    const postedDate = String(raw.timestamp || todayIso()).slice(0, 10);
    const displayUrl = String(raw.displayUrl || "").trim();

    mediaFiltered.push({
      instagramUrl: url,
      creatorHandle,
      caption,
      views,
      likes,
      comments,
      erPercent,
      postedDate,
      displayUrl,
    });
  }

  // Smart Virality Floor with safe fallback for niche Reels/Posters
  let finalists: ContentFinalist[];
  if (job.discoverySource === "PROFILE") {
    finalists = [...mediaFiltered];
  } else {
    const strictFloor = mediaFiltered.filter((item) => {
      if (mode === "AI_VIDEO") return item.views >= 3000 || item.likes >= 150;
      if (mode === "REEL") return item.views >= 2000 || item.likes >= 100;
      return item.likes >= 50 || item.comments >= 5;
    });
    finalists = strictFloor.length >= 2 ? strictFloor : mediaFiltered;
  }

  finalists.sort((a, b) => {
    const scoreA = a.views + a.likes * 15 + a.comments * 40;
    const scoreB = b.views + b.likes * 15 + b.comments * 40;
    return scoreB - scoreA;
  });

  const topCandidates = finalists.slice(0, 6);

  if (topCandidates.length === 0) {
    if (job.chatId) {
      await sendPlainText(
        job.chatId,
        `No new ${mode} items passed the media/dedup filter for "${job.query}".`
      );
    }
    return;
  }

  const evalResult = await evaluateCommercialContent({
    mode,
    discoverySource: job.discoverySource,
    finalists: topCandidates,
    maxItems: job.maxItems,
    brandConfig: brand,
  });

  const evalByUrl = new Map(
    evalResult.items.map((it) => [normalizeUrlForDedup(it.instagramUrl), it])
  );

  const winners = topCandidates
    .map((c) => {
      const ev = evalByUrl.get(normalizeUrlForDedup(c.instagramUrl));
      return {
        candidate: c,
        commercialScore: ev?.commercialScore ?? 0,
        keep:
          job.discoverySource === "GLOBAL_HASHTAG"
            ? Boolean(ev?.keep && (ev?.commercialScore ?? 0) >= 7)
            : Boolean(ev?.keep ?? true),
        shortHookNote:
          ev?.shortHookNote ||
          `[Score ${ev?.commercialScore ?? 0}/10] Commercial visual reference`,
      };
    })
    .filter((w) => w.keep)
    .sort((a, b) => b.commercialScore - a.commercialScore)
    .slice(0, job.maxItems);

  if (winners.length === 0) {
    if (job.chatId) {
      await sendPlainText(
        job.chatId,
        `Commercial Visual Gate filtered out all ${topCandidates.length} ${mode} candidates for "${job.query}" (none scored >= 7/10).`
      );
    }
    return;
  }

  const dateStr = todayIso();

  await appendRows(
    brand.sheetTabs.content,
    SHEET_COLUMNS.content,
    winners.map((w) => ({
      Date: dateStr,
      Mode: mode,
      Keyword: job.query,
      Creator_Handle: w.candidate.creatorHandle,
      Instagram_URL: w.candidate.instagramUrl,
      Views: w.candidate.views,
      Likes: w.candidate.likes,
      Comments: w.candidate.comments,
      ER_Percent: w.candidate.erPercent,
      Posted_Date: w.candidate.postedDate,
      Short_Hook_Note: w.shortHookNote,
    }))
  );

  await appendRows(brand.sheetTabs.strategy, SHEET_COLUMNS.strategy, [
    {
      Date: dateStr,
      Type: mode,
      Query: job.query,
      New_Items_Count: winners.length,
      Short_Strategy: evalResult.shortStrategy,
    },
  ]);

  if (job.chatId) {
    const lines = [
      `${mode} Intelligence Report (${job.query})`,
      `Approved Commercial Winners: ${winners.length}`,
      "",
    ];
    winners.forEach((w, idx) => {
      const stats =
        mode === "POSTER"
          ? `Likes: ${w.candidate.likes} | Comments: ${w.candidate.comments}`
          : `Views: ${w.candidate.views} | Likes: ${w.candidate.likes} | ER: ${w.candidate.erPercent}%`;
      lines.push(
        `${idx + 1}. @${w.candidate.creatorHandle} (${stats})`,
        `   Hook: ${w.shortHookNote}`,
        `   Link: ${w.candidate.instagramUrl}`
      );
    });
    lines.push("", "Strategy:", evalResult.shortStrategy);
    await sendPlainText(job.chatId, lines.join("\n"));
  }
}

export async function POST(req: NextRequest) {
  const secret = req.nextUrl.searchParams.get("secret") || "";
  const expectedSecret = getStudioSecret();

  if (!expectedSecret || secret !== expectedSecret) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const encodedJob = req.nextUrl.searchParams.get("job") || "";
  if (!encodedJob) {
    return NextResponse.json({ ok: false, error: "Missing job metadata" }, { status: 400 });
  }

  let job: JobMeta;
  try {
    job = decodeJobMeta(encodedJob);
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid job metadata" }, { status: 400 });
  }

  let payload: ApifyWebhookPayload;
  try {
    payload = (await req.json()) as ApifyWebhookPayload;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON payload" }, { status: 400 });
  }

  const eventType = payload.eventType || "";
  const datasetId = payload.resource?.defaultDatasetId || "";

  if (eventType === "ACTOR.RUN.FAILED" || payload.resource?.status === "FAILED") {
    if (job.chatId) {
      await sendPlainText(
        job.chatId,
        `⚠️ Apify run failed for ${job.mode} (${job.query}). Please try again.`
      );
    }
    return NextResponse.json({ ok: true, handled: "failed_run" });
  }

  if (!datasetId) {
    if (job.chatId) {
      await sendPlainText(
        job.chatId,
        `⚠️ Apify callback arrived without a dataset ID for ${job.mode} (${job.query}).`
      );
    }
    return NextResponse.json({ ok: true, handled: "no_dataset" });
  }

  try {
    const rawItems = await fetchApifyDatasetItems<Record<string, unknown>>(datasetId);
    if (job.room === "ads") {
      await processAdsCallback(job, rawItems);
    } else {
      await processContentCallback(job, rawItems);
    }
    return NextResponse.json({ ok: true, processed: rawItems.length });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (job.chatId) {
      try {
        await sendPlainText(
          job.chatId,
          `⚠️ Error processing ${job.mode} results: ${message}`
        );
      } catch {
        // Ignore secondary Telegram error
      }
    }
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
