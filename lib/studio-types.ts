export type RoomId = "overview" | "ads" | "viral" | "control";
export type ActiveRoomId = Exclude<RoomId, "overview">;
export type ContentFilterMode = "ALL" | "REEL" | "AI_VIDEO" | "POSTER";
export type TriggerContentMode = "REEL" | "AI_VIDEO" | "POSTER";

export interface StudioBrandMeta {
  brandName: string;
  brandNiche: string;
  name?: string;
  niche?: string;
  defaultAdsCity: string;
  defaultAdsKeyword: string;
}

export interface StudioCounts {
  ads: number;
  content: number;
  strategy: number;
  config: number;
  activeConfig: number;
}

export interface StudioAdRow {
  Date?: string;
  Ad_ID?: string;
  Query_Location?: string;
  Keyword?: string;
  Page_Name?: string;
  Instagram_Handle?: string;
  Page_Or_IG_Link?: string;
  Ad_Library_Link?: string;
  Creative_URL?: string;
  Start_Date?: string;
  Days_Active?: string;
  Active_Variants?: string;
  Funnel?: string;
  Local_Match?: string;
  Tag?: string;
  [key: string]: string | undefined;
}

export interface StudioContentRow {
  Date?: string;
  Mode?: string;
  Keyword?: string;
  Creator_Handle?: string;
  Instagram_URL?: string;
  Views?: string;
  Likes?: string;
  Comments?: string;
  ER_Percent?: string;
  Posted_Date?: string;
  Short_Hook_Note?: string;
  [key: string]: string | undefined;
}

export interface StudioStrategyRow {
  Date?: string;
  Type?: string;
  Query?: string;
  New_Items_Count?: string;
  Short_Strategy?: string;
  [key: string]: string | undefined;
}

export interface StudioConfigRow {
  Active: string;
  Type: string;
  Locations: string;
  Keywords: string;
  Max_Items: string | number;
}

export interface StudioOverviewResponse {
  ok: boolean;
  brand: StudioBrandMeta;
  counts: StudioCounts;
  latestAds: StudioAdRow[];
  latestContent: StudioContentRow[];
  latestStrategies: StudioStrategyRow[];
  error?: string;
}

export const STUDIO_KEY_STORAGE = "studio_access_key";
