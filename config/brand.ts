export interface BrandConfig {
  brandName: string;
  nicheDescription: string;
  defaultAdsCity: string;
  defaultAdsKeyword: string;
  defaultAdsRegion: string;
  allowedChatIds: string[];
  geminiModel: string;
  sheetTabs: {
    config: string;
    ads: string;
    content: string;
    strategy: string;
  };
  apifyActors: {
    metaAds: string;
    instagramProfile: string;
    instagramHashtag: string;
  };
}

export const SHEET_COLUMNS = {
  config: ["Active", "Type", "Locations", "Keywords", "Max_Items"] as const,
  ads: [
    "Date",
    "Ad_ID",
    "Query_Location",
    "Keyword",
    "Page_Name",
    "Instagram_Handle",
    "Page_Or_IG_Link",
    "Ad_Library_Link",
    "Creative_URL",
    "Start_Date",
    "Days_Active",
    "Active_Variants",
    "Funnel",
    "Local_Match",
    "Tag",
  ] as const,
  content: [
    "Date",
    "Mode",
    "Keyword",
    "Creator_Handle",
    "Instagram_URL",
    "Views",
    "Likes",
    "Comments",
    "ER_Percent",
    "Posted_Date",
    "Short_Hook_Note",
  ] as const,
  strategy: [
    "Date",
    "Type",
    "Query",
    "New_Items_Count",
    "Short_Strategy",
  ] as const,
} as const;

export function getBrandConfig(): BrandConfig {
  const allowedChatIds = (process.env.ALLOWED_CHAT_IDS || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

  return {
    brandName: (process.env.BRAND_NAME || "Bidhayathu Noor").trim(),
    nicheDescription: (
      process.env.BRAND_NICHE ||
      "Kerala Nikah & wedding dry fruit return gift pouches"
    ).trim(),
    defaultAdsCity: (process.env.DEFAULT_ADS_CITY || "Malappuram").trim(),
    defaultAdsKeyword: (process.env.DEFAULT_ADS_KEYWORD || "return gift").trim(),
    defaultAdsRegion: (process.env.DEFAULT_ADS_REGION || "kerala").trim(),
    allowedChatIds,
    geminiModel: (process.env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim(),
    sheetTabs: {
      config: (process.env.SHEET_TAB_CONFIG || "Studio_Config").trim(),
      ads: (process.env.SHEET_TAB_ADS || "Studio_Ads").trim(),
      content: (process.env.SHEET_TAB_CONTENT || "Studio_Content").trim(),
      strategy: (process.env.SHEET_TAB_STRATEGY || "Studio_Strategy").trim(),
    },
    apifyActors: {
      metaAds: "apify~facebook-ads-scraper",
      instagramProfile: "apify~instagram-scraper",
      instagramHashtag: "apify~instagram-hashtag-scraper",
    },
  };
}

export function getStudioSecret(): string {
  return (process.env.STUDIO_SECRET || "").trim();
}

export function getAppBaseUrl(): string {
  const raw = (process.env.APP_BASE_URL || "").trim();
  return raw.replace(/\/+$/, "");
}
