import { BrandConfig, getBrandConfig } from "@/config/brand";
import { ContentMode, DiscoverySource } from "@/lib/apify";

export type IntentRoute = "ADS" | "REEL" | "AI_VIDEO" | "POSTER" | "STATUS" | "HELP";

export interface ParsedIntent {
  route: IntentRoute;
  locations: string;
  keywords: string;
  targetProfile: string;
  maxItems: number;
  transcript: string;
}

export interface ContentFinalist {
  instagramUrl: string;
  creatorHandle: string;
  caption: string;
  views: number;
  likes: number;
  comments: number;
  erPercent: number;
  postedDate: string;
  displayUrl?: string;
}

export interface EvaluatedContentItem {
  instagramUrl: string;
  commercialScore: number;
  keep: boolean;
  shortHookNote: string;
}

export interface ContentEvaluationResult {
  items: EvaluatedContentItem[];
  shortStrategy: string;
}

export interface NormalizedAd {
  adId: string;
  pageName: string;
  instagramHandle: string;
  pageOrIgLink: string;
  adLibraryLink: string;
  creativeUrl: string;
  startDate: string;
  daysActive: number;
  activeVariants: number;
  funnel: string;
  localMatch: string;
  tag: string;
  bodyText: string;
}

export interface AdsAnalysisResult {
  insights: { adId: string; note: string }[];
  shortStrategy: string;
}

function getGeminiApiKey(): string {
  const key = (process.env.GEMINI_API_KEY || "").trim();
  if (!key) {
    throw new Error("Missing GEMINI_API_KEY environment variable.");
  }
  return key;
}

function getGeminiModel(): string {
  return (process.env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim();
}

interface GeminiPart {
  text?: string;
  inline_data?: {
    mime_type: string;
    data: string;
  };
}

async function callGeminiJson<T>(
  systemInstruction: string,
  parts: GeminiPart[],
  temperature = 0.2
): Promise<T> {
  const apiKey = getGeminiApiKey();
  const model = getGeminiModel();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const payload = {
    system_instruction: { parts: [{ text: systemInstruction }] },
    contents: [{ role: "user", parts }],
    generationConfig: {
      temperature,
      responseMimeType: "application/json",
    },
  };

  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errText = await res.text();
        lastError = new Error(`Gemini API error (${res.status}): ${errText.slice(0, 300)}`);
        if (res.status >= 400 && res.status < 500 && res.status !== 429) {
          throw lastError;
        }
      } else {
        const data = (await res.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
        if (!rawText.trim()) {
          throw new Error("Gemini returned an empty response.");
        }
        const cleaned = rawText
          .replace(/^```json\s*/i, "")
          .replace(/^```\s*/i, "")
          .replace(/\s*```$/i, "")
          .trim();
        return JSON.parse(cleaned) as T;
      }
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }

    await new Promise((r) => setTimeout(r, attempt * 1000));
  }

  throw lastError || new Error("Gemini API call failed after 3 attempts.");
}

function normalizeRoute(raw: string): IntentRoute | null {
  const upper = String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");

  if (upper === "ADS" || upper === "META_ADS" || upper === "META_AD" || upper === "AD") {
    return "ADS";
  }
  if (upper === "REEL" || upper === "REELS" || upper === "VIRAL_REEL" || upper === "VIRAL_REELS") {
    return "REEL";
  }
  if (
    upper === "AI_VIDEO" ||
    upper === "AI_VIDEOS" ||
    upper === "AI_AD" ||
    upper === "AI_ADS"
  ) {
    return "AI_VIDEO";
  }
  if (upper === "POSTER" || upper === "POSTERS" || upper === "VIRAL_POSTER") {
    return "POSTER";
  }
  if (upper === "STATUS") return "STATUS";
  if (upper === "HELP") return "HELP";
  return null;
}

const POSTER_FILLER_WORDS = new Set([
  "brand",
  "brands",
  "viral",
  "poster",
  "posters",
  "ad",
  "ads",
  "commercial",
  "commercials",
  "social",
  "media",
  "socialmedia",
  "design",
  "designs",
  "creative",
  "creatives",
  "show",
  "find",
  "get",
  "latest",
  "trending",
  "top",
  "best",
  "kerala",
  "global",
]);

function cleanPosterKeywords(raw: string): string {
  const words = raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !POSTER_FILLER_WORDS.has(w));
  return words.join(" ").trim();
}

function extractTargetProfile(input: string): string {
  const urlMatch = input.match(/instagram\.com\/([a-zA-Z0-9._]+)/i);
  if (urlMatch?.[1] && !["p", "reel", "reels", "explore", "stories"].includes(urlMatch[1].toLowerCase())) {
    return urlMatch[1];
  }
  const atMatch = input.match(/(?:^|\s)@([a-zA-Z0-9._]{2,30})\b/);
  if (atMatch?.[1]) {
    return atMatch[1];
  }
  return "";
}

function rescueIntentFromKeywords(rawText: string, brand: BrandConfig): ParsedIntent | null {
  const lower = rawText.toLowerCase();
  const targetProfile = extractTargetProfile(rawText);

  if (/\b(ai\s*video|ai\s*ad|ai\s*commercial|എഐ\s*വീഡിയോ)\b/i.test(lower)) {
    return {
      route: "AI_VIDEO",
      locations: "AUTO",
      keywords: "",
      targetProfile,
      maxItems: 3,
      transcript: rawText,
    };
  }
  if (/\b(poster|posters|പോസ്റ്റർ|പോസ്റ്ററുകൾ)\b/i.test(lower)) {
    return {
      route: "POSTER",
      locations: "AUTO",
      keywords: cleanPosterKeywords(rawText),
      targetProfile,
      maxItems: 3,
      transcript: rawText,
    };
  }
  if (/\b(reel|reels|റീൽ|റീൽസ്|വീഡിയോ)\b/i.test(lower)) {
    const cleaned = lower
      .replace(/\b(reel|reels|viral|trending|find|show|get|latest|top|best)\b/g, "")
      .trim();
    return {
      route: "REEL",
      locations: "AUTO",
      keywords: cleaned || brand.defaultAdsKeyword,
      targetProfile,
      maxItems: 3,
      transcript: rawText,
    };
  }
  if (/\b(meta\s*ad|ads|competitor|പരസ്യം|ആഡ്)\b/i.test(lower)) {
    return {
      route: "ADS",
      locations: brand.defaultAdsCity,
      keywords: brand.defaultAdsKeyword,
      targetProfile: "",
      maxItems: 5,
      transcript: rawText,
    };
  }
  return null;
}

/**
 * Parses Malayalam, Manglish, or English voice/text into a strict intent object.
 * NEVER silently falls back to HELP on errors — throws a clear diagnostic error instead.
 */
export async function parseUserIntent(params: {
  text?: string;
  audioBase64?: string;
  audioMimeType?: string;
}): Promise<ParsedIntent> {
  const brand = getBrandConfig();
  const textInput = (params.text || "").trim();

  if (!textInput && !params.audioBase64) {
    throw new Error("No text or voice input provided to parseUserIntent.");
  }

  const systemInstruction = `You are the strict intent router for "${brand.brandName}" (${brand.nicheDescription}).
You understand Malayalam, Manglish (Malayalam written in English letters), and English (both text and voice audio).

CRITICAL TRANSCRIPTION RULE:
- If audio is provided, transcribe it in Malayalam script OR Manglish (Latin script) or English.
- NEVER output Hindi or Devanagari script under any circumstances.

Return ONLY valid JSON with these exact keys:
{
  "route": "ADS" | "REEL" | "AI_VIDEO" | "POSTER" | "STATUS" | "HELP",
  "locations": "string",
  "keywords": "string",
  "targetProfile": "string",
  "maxItems": number,
  "transcript": "string"
}

STRICT ROUTING RULES:
1. "ADS": User asks for Meta/Facebook/Instagram ads, competitor ads, local ads in a city.
   - Default locations: "${brand.defaultAdsCity}" if not mentioned.
   - Default keywords: "${brand.defaultAdsKeyword}" if not mentioned.
   - Default maxItems: 5.
2. "AI_VIDEO": User asks for AI ads, AI commercial videos, AI product videos.
   - ALWAYS set "keywords": "" (empty string).
   - Set "locations": "AUTO" unless user explicitly speaks a city/country.
   - Default maxItems: 3.
3. "POSTER": User asks for viral posters, ad posters, social media posters, creative posters.
   - NEVER invent or default "keywords" to "${brand.defaultAdsKeyword}" or the brand niche!
   - Output "keywords": "" unless the user explicitly names a specific product or topic (e.g. "jewellery", "perfume", "coffee").
   - Strip filler words: brand, viral, poster, ad, commercial, social media.
   - Set "locations": "AUTO" unless user explicitly names one.
   - Default maxItems: 3.
4. "REEL": User asks for Instagram reels, viral reels, trending reels.
   - Extract a clean short English topic keyword (translate Malayalam/Manglish topic to clean 1-3 word English phrase).
   - Default maxItems: 3.
5. "targetProfile": Extract ONLY if the user gives an Instagram profile URL (instagram.com/<handle>) or @handle. Otherwise "".
6. "STATUS": User asks for studio status or counts.
7. "HELP": ONLY if the user explicitly asks for help/menu/commands.
8. "maxItems": Clamp between 1 and 5.`;

  const parts: GeminiPart[] = [];
  if (params.audioBase64) {
    parts.push({
      inline_data: {
        mime_type: params.audioMimeType || "audio/ogg",
        data: params.audioBase64,
      },
    });
    parts.push({
      text: "Transcribe this voice message (Malayalam/Manglish/English only, NEVER Hindi/Devanagari) and return the strict JSON intent.",
    });
  } else {
    parts.push({ text: `User message: ${textInput}` });
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = await callGeminiJson<Record<string, unknown>>(systemInstruction, parts, 0.1);
  } catch (err) {
    if (textInput) {
      const rescued = rescueIntentFromKeywords(textInput, brand);
      if (rescued) return rescued;
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Intent parsing failed: ${msg}`);
  }

  const transcript = String(parsed.transcript || textInput || "").trim();
  const normalizedRoute = normalizeRoute(String(parsed.route || ""));

  if (!normalizedRoute) {
    const rescued = rescueIntentFromKeywords(transcript || textInput, brand);
    if (rescued) return rescued;
    throw new Error(
      `Intent parser returned unrecognized route "${String(parsed.route || "")}". Transcript: "${transcript}"`
    );
  }

  const rawMax = Number(parsed.maxItems);
  const defaultMax = normalizedRoute === "ADS" ? 5 : 3;
  const maxItems = Number.isFinite(rawMax)
    ? Math.min(5, Math.max(1, Math.round(rawMax)))
    : defaultMax;

  let locations = String(parsed.locations || "").trim();
  let keywords = String(parsed.keywords || "").trim();
  const targetProfile =
    String(parsed.targetProfile || "").trim().replace(/^@/, "") ||
    extractTargetProfile(transcript || textInput);

  if (normalizedRoute === "AI_VIDEO") {
    keywords = "";
    if (!locations) locations = "AUTO";
  } else if (normalizedRoute === "POSTER") {
    keywords = cleanPosterKeywords(keywords);
    if (!locations) locations = "AUTO";
  } else if (normalizedRoute === "ADS") {
    if (!locations || locations.toUpperCase() === "AUTO") {
      locations = brand.defaultAdsCity;
    }
    if (!keywords) {
      keywords = brand.defaultAdsKeyword;
    }
  } else if (normalizedRoute === "REEL") {
    if (!locations) locations = "AUTO";
    if (!keywords && !targetProfile) {
      keywords = brand.defaultAdsKeyword;
    }
  }

  return {
    route: normalizedRoute,
    locations,
    keywords,
    targetProfile,
    maxItems,
    transcript,
  };
}

async function fetchImageAsBase64(
  url: string,
  timeoutMs = 5000
): Promise<{ data: string; mimeType: string } | null> {
  if (!url) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type") || "image/jpeg";
    if (!contentType.startsWith("image/")) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > 4 * 1024 * 1024) return null;
    return {
      data: buf.toString("base64"),
      mimeType: contentType.split(";")[0].trim(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Multimodal Commercial Visual Gate for Studio-B content finalists.
 * Downloads up to 6 finalist thumbnails (5s timeout each) and runs a single batched call.
 */
export async function evaluateCommercialContent(params: {
  mode: ContentMode;
  discoverySource: DiscoverySource;
  finalists: ContentFinalist[];
  maxItems: number;
  brandConfig?: BrandConfig;
}): Promise<ContentEvaluationResult> {
  const brand = params.brandConfig || getBrandConfig();
  const candidates = params.finalists.slice(0, 6);

  if (candidates.length === 0) {
    return {
      items: [],
      shortStrategy: "No qualifying content items found in this run.",
    };
  }

  const imageResults = await Promise.all(
    candidates.map((c) => fetchImageAsBase64(c.displayUrl || "", 5000))
  );

  const gateRules =
    params.discoverySource === "GLOBAL_HASHTAG"
      ? params.mode === "AI_VIDEO"
        ? `STRICT GLOBAL_HASHTAG GATE (AI_VIDEO):
- Score each item 1-10 for commercial ad quality (commercialScore).
- ONLY set "keep": true if commercialScore >= 7 AND it is a real commercial, product, or brand AI ad.
- REJECT (keep: false) AI tool demos, tutorials, sci-fi shorts, memes, prompt-selling videos, or random art.`
        : params.mode === "POSTER"
          ? `STRICT GLOBAL_HASHTAG GATE (POSTER):
- Score each item 1-10 for commercial social ad poster quality (commercialScore).
- ONLY set "keep": true if commercialScore >= 7 AND it is a real social media product/service ad poster.
- REJECT (keep: false) movie flyers, art-magazine posters, quotes, memes, or random photography.`
          : `STRICT GLOBAL_HASHTAG GATE (REEL):
- Score each item 1-10 for viral commercial hook potential (commercialScore).
- Set "keep": true if commercialScore >= 7.`
      : `PROFILE MODE:
- Keep the top ${params.maxItems} strongest commercial performers from this brand page (keep: true).
- Prefix every shortHookNote with "[Score X/10] " where X is the commercialScore.`;

  const systemInstruction = `You are a sharp Creative Director for "${brand.brandName}" (${brand.nicheDescription}).
Evaluate up to ${candidates.length} Instagram finalists and return ONLY valid JSON:
{
  "items": [
    {
      "instagramUrl": "exact URL from input",
      "commercialScore": 1-10,
      "keep": true/false,
      "shortHookNote": "1-line crisp visual/hook note (max 18 words)"
    }
  ],
  "shortStrategy": "Concise bulleted strategy under 120 words tailored to ${brand.brandName} (${brand.nicheDescription}). NO video scripts, NO shot-by-shot dialogue."
}

${gateRules}`;

  const parts: GeminiPart[] = [];
  const summaryLines = candidates.map((c, idx) => {
    const hasImg = imageResults[idx] ? "IMAGE_ATTACHED" : "NO_IMAGE";
    return `[Item ${idx + 1} | ${hasImg}]
URL: ${c.instagramUrl}
Creator: @${c.creatorHandle}
Metrics: Views=${c.views}, Likes=${c.likes}, Comments=${c.comments}, ER=${c.erPercent}%
Caption: ${c.caption.slice(0, 260)}`;
  });

  parts.push({ text: summaryLines.join("\n\n") });

  imageResults.forEach((img, idx) => {
    if (img) {
      parts.push({ text: `Thumbnail for Item ${idx + 1}:` });
      parts.push({
        inline_data: {
          mime_type: img.mimeType,
          data: img.data,
        },
      });
    }
  });

  const result = await callGeminiJson<ContentEvaluationResult>(systemInstruction, parts, 0.2);

  const items = Array.isArray(result.items) ? result.items : [];
  const shortStrategy = String(result.shortStrategy || "").trim();

  return {
    items: items.map((it) => ({
      instagramUrl: String(it.instagramUrl || ""),
      commercialScore: Number(it.commercialScore) || 0,
      keep: Boolean(it.keep),
      shortHookNote: String(it.shortHookNote || "").trim(),
    })),
    shortStrategy,
  };
}

/**
 * Single batched Gemini call for Studio-A local Meta Ads insights (<120 words, no video scripts).
 */
export async function analyzeLocalAds(params: {
  ads: NormalizedAd[];
  location: string;
  keyword: string;
  brandConfig?: BrandConfig;
}): Promise<AdsAnalysisResult> {
  const brand = params.brandConfig || getBrandConfig();

  if (params.ads.length === 0) {
    return {
      insights: [],
      shortStrategy: "No new local competitor ads found for this query.",
    };
  }

  const systemInstruction = `You are a Meta Ads Performance Strategist for "${brand.brandName}" (${brand.nicheDescription}).
Analyze the local competitor ads for location "${params.location}" and keyword "${params.keyword}".
Return ONLY valid JSON:
{
  "insights": [
    { "adId": "exact adId", "note": "1-line hook/offer angle (max 16 words)" }
  ],
  "shortStrategy": "Crisp bulleted counter-strategy under 120 words for ${brand.brandName}. NO video scripts, NO long paragraphs."
}`;

  const adText = params.ads
    .map(
      (a, i) =>
        `[Ad ${i + 1}] ID=${a.adId} | Page=${a.pageName} | DaysActive=${a.daysActive} | Variants=${a.activeVariants} | Funnel=${a.funnel} | LocalMatch=${a.localMatch} | Tag=${a.tag}\nCopy: ${a.bodyText.slice(0, 260)}`
    )
    .join("\n\n");

  const result = await callGeminiJson<AdsAnalysisResult>(
    systemInstruction,
    [{ text: adText }],
    0.2
  );

  return {
    insights: Array.isArray(result.insights) ? result.insights : [],
    shortStrategy: String(result.shortStrategy || "").trim(),
  };
}
