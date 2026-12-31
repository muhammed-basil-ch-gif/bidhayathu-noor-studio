import { getAppBaseUrl, getBrandConfig, getStudioSecret } from "@/config/brand";

export type StudioRoom = "ads" | "content";
export type ContentMode = "REEL" | "AI_VIDEO" | "POSTER";
export type DiscoverySource = "GLOBAL_HASHTAG" | "PROFILE";

export interface JobMeta {
  chatId: string;
  room: StudioRoom;
  mode: "ADS" | ContentMode;
  discoverySource: DiscoverySource;
  query: string;
  location: string;
  maxItems: number;
  source: string;
  transcript?: string;
}

const AI_VIDEO_TAG_POOLS: [string, string][] = [
  ["aiads", "aicommercial"],
  ["aiproductvideo", "aiadvertising"],
  ["aiad", "aivideocreation"],
  ["creativeai", "infeedai"],
  ["aicommercials", "brandai"],
];

const POSTER_TAG_POOLS: [string, string][] = [
  ["socialmediaposter", "productposter"],
  ["advertisingposter", "brandposter"],
  ["socialmediadesign", "adcreative"],
  ["creativeadvertising", "commercialposter"],
  ["marketingposter", "socialmediaads"],
];

function getApifyToken(): string {
  const token = (process.env.APIFY_TOKEN || "").trim();
  if (!token) {
    throw new Error("Missing APIFY_TOKEN environment variable.");
  }
  return token;
}

export function encodeJobMeta(meta: JobMeta): string {
  const compact: JobMeta = {
    ...meta,
    transcript: meta.transcript ? meta.transcript.slice(0, 120) : undefined,
  };
  return Buffer.from(JSON.stringify(compact), "utf8").toString("base64url");
}

export function decodeJobMeta(encoded: string): JobMeta {
  const json = Buffer.from(encoded, "base64url").toString("utf8");
  return JSON.parse(json) as JobMeta;
}

function slugifyTag(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

function normalizeProfileUrl(targetProfile: string): {
  handle: string;
  profileUrl: string;
} {
  const cleaned = targetProfile
    .trim()
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
    .replace(/^@/, "")
    .replace(/[/?#].*$/, "")
    .trim();

  return {
    handle: cleaned,
    profileUrl: `https://www.instagram.com/${cleaned}/`,
  };
}

/**
 * Builds the exact Apify Actor input for Studio-A (apify~facebook-ads-scraper).
 */
export function buildMetaAdsPlan(params: {
  location?: string;
  keyword?: string;
  maxItems?: number;
}): {
  actorId: string;
  input: {
    startUrls: { url: string }[];
    resultsLimit: number;
    activeStatus: "active";
  };
  location: string;
  keyword: string;
  maxItems: number;
} {
  const brand = getBrandConfig();
  const rawLocation = (params.location || brand.defaultAdsCity).trim();
  const rawKeyword = (params.keyword || brand.defaultAdsKeyword).trim();
  const maxItems = Math.min(5, Math.max(1, Math.round(params.maxItems || 5)));

  const locations = rawLocation
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const keywords = rawKeyword
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const primaryKeyword = keywords[0] || brand.defaultAdsKeyword;
  const buildAdLibraryUrl = (q: string) =>
    "https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=IN&is_targeted_country=false&media_type=all&q=" +
    encodeURIComponent(q) +
    "&search_type=keyword_unordered";

  const urlSet = new Set<string>();
  for (const loc of locations) {
    for (const kw of keywords) {
      if (urlSet.size >= 3) break;
      urlSet.add(buildAdLibraryUrl(`${kw} ${loc}`));
    }
    if (urlSet.size >= 3) break;
  }

  // Broad regional backup URL so small-town searches never return empty
  urlSet.add(buildAdLibraryUrl(`${primaryKeyword} ${brand.defaultAdsRegion}`));

  const startUrls = Array.from(urlSet)
    .slice(0, 4)
    .map((url) => ({ url }));

  return {
    actorId: brand.apifyActors.metaAds,
    input: {
      startUrls,
      resultsLimit: Math.min(20, Math.max(8, maxItems * 3)),
      activeStatus: "active",
    },
    location: rawLocation,
    keyword: rawKeyword,
    maxItems,
  };
}

/**
 * Builds the Dual-Mode Apify Actor input for Studio-B (REEL, AI_VIDEO, POSTER).
 */
export function buildContentPlan(params: {
  mode: ContentMode;
  keyword?: string;
  location?: string;
  targetProfile?: string;
  maxItems?: number;
}): {
  actorId: string;
  discoverySource: DiscoverySource;
  input: Record<string, unknown>;
  queryLabel: string;
  hashtags?: string[];
  profileHandle?: string;
  maxItems: number;
} {
  const brand = getBrandConfig();
  const maxItems = Math.min(5, Math.max(1, Math.round(params.maxItems || 3)));
  const targetProfile = (params.targetProfile || "").trim();

  // Mode 1: Brand Profile Scraper
  if (targetProfile) {
    const { handle, profileUrl } = normalizeProfileUrl(targetProfile);
    return {
      actorId: brand.apifyActors.instagramProfile,
      discoverySource: "PROFILE",
      input: {
        directUrls: [profileUrl],
        resultsType: "posts",
        resultsLimit: 20,
      },
      queryLabel: `@${handle}`,
      profileHandle: handle,
      maxItems,
    };
  }

  // Mode 2: Global Hashtag Scraper
  const rawKw = (params.keyword || "").trim();
  const rawLoc = (params.location || "AUTO").trim();
  const isSpecificLoc =
    rawLoc !== "" &&
    !["auto", "any", "global", "worldwide", "none"].includes(rawLoc.toLowerCase());

  const rotationIdx = Math.floor(Date.now() / (1000 * 60 * 60 * 6)) % 5;
  let hashtags: string[] = [];

  if (params.mode === "AI_VIDEO") {
    const [tag1, tag2] = AI_VIDEO_TAG_POOLS[rotationIdx];
    if (isSpecificLoc) {
      const locSlug = slugifyTag(rawLoc);
      hashtags = [tag1, locSlug ? `${locSlug}aiads` : tag2];
    } else {
      hashtags = [tag1, tag2];
    }
  } else if (params.mode === "POSTER") {
    if (!rawKw) {
      const [tag1, tag2] = POSTER_TAG_POOLS[rotationIdx];
      hashtags = [tag1, tag2];
    } else {
      const words = rawKw
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 2);

      if (words.length === 1) {
        hashtags = [`${words[0]}poster`, `${words[0]}ad`];
      } else if (words.length >= 2) {
        const twoWord = `${words[0]}${words[1]}`;
        hashtags = [`${twoWord}poster`, `${words[0]}poster`];
      } else {
        hashtags = POSTER_TAG_POOLS[rotationIdx];
      }
    }
  } else {
    // REEL
    const effectiveKw = rawKw || brand.defaultAdsKeyword;
    const words = effectiveKw
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 2);

    if (words.length >= 3) {
      const firstTwo = `${words[0]}${words[1]}`;
      const pluralTwo = firstTwo.endsWith("s") ? firstTwo : `${firstTwo}s`;
      const allJoined = words.slice(0, 3).join("");
      hashtags = [pluralTwo, allJoined];
    } else if (words.length === 2) {
      const joined = `${words[0]}${words[1]}`;
      const plural = joined.endsWith("s") ? joined : `${joined}s`;
      hashtags = [plural, `${joined}reels`];
    } else if (words.length === 1) {
      const w = words[0];
      hashtags = [w.endsWith("s") ? w : `${w}s`, `${w}reels`];
    } else {
      hashtags = ["returngifts", "weddinggifts"];
    }
  }

  // Deduplicate & keep max 2 clean hashtags
  const uniqueTags = Array.from(new Set(hashtags.map(slugifyTag).filter(Boolean))).slice(0, 2);

  return {
    actorId: brand.apifyActors.instagramHashtag,
    discoverySource: "GLOBAL_HASHTAG",
    input: {
      hashtags: uniqueTags,
      resultsLimit: 30,
    },
    queryLabel: rawKw || uniqueTags.map((t) => `#${t}`).join(" "),
    hashtags: uniqueTags,
    maxItems,
  };
}

/**
 * Starts an asynchronous Apify Actor run with a webhook callback to
 * `/api/apify-callback` so `/api/telegram` never times out.
 */
export async function startAsyncApifyRun(
  actorId: string,
  input: Record<string, unknown>,
  jobMeta: JobMeta
): Promise<{ runId: string; status: string }> {
  const token = getApifyToken();
  const baseUrl = getAppBaseUrl();
  const secret = getStudioSecret();

  if (!baseUrl) {
    throw new Error("Missing APP_BASE_URL environment variable for Apify webhook callback.");
  }
  if (!secret) {
    throw new Error("Missing STUDIO_SECRET environment variable for Apify webhook callback.");
  }

  const encodedJob = encodeJobMeta(jobMeta);
  const webhookUrl = `${baseUrl}/api/apify-callback?secret=${encodeURIComponent(
    secret
  )}&job=${encodeURIComponent(encodedJob)}`;

  const webhooks = [
    {
      eventTypes: ["ACTOR.RUN.SUCCEEDED", "ACTOR.RUN.FAILED"],
      requestUrl: webhookUrl,
    },
  ];

  const webhooksParam = Buffer.from(JSON.stringify(webhooks), "utf8").toString("base64");
  const endpoint = `https://api.apify.com/v2/acts/${encodeURIComponent(
    actorId
  )}/runs?token=${encodeURIComponent(token)}&webhooks=${encodeURIComponent(webhooksParam)}`;

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`Apify async run start failed (${res.status}): ${errBody.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    data?: { id?: string; status?: string };
  };

  return {
    runId: data.data?.id || "unknown",
    status: data.data?.status || "READY",
  };
}

/**
 * Fetches dataset items from a completed Apify run.
 */
export async function fetchApifyDatasetItems<T = Record<string, unknown>>(
  datasetId: string
): Promise<T[]> {
  const token = getApifyToken();
  const url = `https://api.apify.com/v2/datasets/${encodeURIComponent(
    datasetId
  )}/items?token=${encodeURIComponent(token)}&clean=true`;

  const res = await fetch(url, { method: "GET" });
  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`Apify dataset fetch failed (${res.status}): ${errBody.slice(0, 300)}`);
  }

  const items = await res.json();
  return Array.isArray(items) ? (items as T[]) : [];
}
