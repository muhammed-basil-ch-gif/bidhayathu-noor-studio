import { NextRequest, NextResponse } from "next/server";
import { getBrandConfig } from "@/config/brand";
import { readTab } from "@/lib/sheets";
import { downloadVoiceBase64, sendPlainText } from "@/lib/telegram";
import { parseUserIntent } from "@/lib/gemini";
import {
  buildContentPlan,
  buildMetaAdsPlan,
  startAsyncApifyRun,
} from "@/lib/apify";

export const maxDuration = 60;

interface TelegramMessage {
  message_id?: number;
  chat?: { id?: number | string };
  text?: string;
  voice?: { file_id?: string };
}

interface TelegramUpdate {
  message?: TelegramMessage;
}

function buildHelpText(brandName: string, defaultCity: string): string {
  return [
    `${brandName} AI Studio — Commands`,
    "",
    "Zero-Cost Instant Shortcuts:",
    "/status — Studio counts & latest activity",
    "/latest_ads — Latest saved local competitor ads",
    "/latest_content — Latest saved viral Reels, AI Videos & Posters",
    "/config — View Sunday Auto-Pilot schedule",
    "/help — Show this menu",
    "",
    "Voice or Natural Text (Malayalam, Manglish, English):",
    `- "Check Meta ads in ${defaultCity} for return gift"`,
    `- "Find viral AI commercial ads"`,
    `- "Find viral social media posters"`,
    `- "Find viral reels for wedding return gift pouches"`,
    `- "Analyze @brandhandle posters" or paste an Instagram profile URL`,
  ].join("\n");
}

async function handleStatusShortcut(chatId: string): Promise<void> {
  const brand = getBrandConfig();
  const [ads, content, strategy, config] = await Promise.all([
    readTab(brand.sheetTabs.ads),
    readTab(brand.sheetTabs.content),
    readTab(brand.sheetTabs.strategy),
    readTab(brand.sheetTabs.config),
  ]);

  const activeConfigs = config.filter(
    (r) => String(r.Active || "").trim().toUpperCase() === "YES"
  ).length;
  const lastStrat = strategy[strategy.length - 1];

  const lines = [
    `${brand.brandName} AI Studio — Status`,
    `Saved Meta Ads: ${ads.length}`,
    `Saved Viral Content: ${content.length}`,
    `Saved Strategies: ${strategy.length}`,
    `Active Sunday Rules: ${activeConfigs}/${config.length}`,
  ];
  if (lastStrat) {
    lines.push(
      `Last Run: ${lastStrat.Date || "-"} | ${lastStrat.Type || "-"} | ${lastStrat.Query || "-"}`
    );
  }
  await sendPlainText(chatId, lines.join("\n"));
}

async function handleLatestAdsShortcut(chatId: string): Promise<void> {
  const brand = getBrandConfig();
  const [ads, strategy] = await Promise.all([
    readTab(brand.sheetTabs.ads),
    readTab(brand.sheetTabs.strategy),
  ]);

  if (ads.length === 0) {
    await sendPlainText(chatId, "No saved Meta Ads yet.");
    return;
  }

  const latest = ads.slice(-5).reverse();
  const latestStrat = [...strategy]
    .reverse()
    .find((s) => String(s.Type || "").toUpperCase() === "ADS");

  const lines = [`Latest ${latest.length} Local Meta Ads:`];
  latest.forEach((ad, idx) => {
    lines.push(
      `${idx + 1}. ${ad.Page_Name || "Unknown"} (${ad.Query_Location || "-"}) — ${ad.Days_Active || "0"}d active | ${ad.Funnel || "-"}`,
      `   Link: ${ad.Ad_Library_Link || ad.Page_Or_IG_Link || "-"}`
    );
  });

  if (latestStrat?.Short_Strategy) {
    lines.push("", "Latest Ads Strategy:", latestStrat.Short_Strategy);
  }

  await sendPlainText(chatId, lines.join("\n"));
}

async function handleLatestContentShortcut(chatId: string): Promise<void> {
  const brand = getBrandConfig();
  const [content, strategy] = await Promise.all([
    readTab(brand.sheetTabs.content),
    readTab(brand.sheetTabs.strategy),
  ]);

  if (content.length === 0) {
    await sendPlainText(chatId, "No saved viral content yet.");
    return;
  }

  const latest = content.slice(-5).reverse();
  const latestStrat = [...strategy]
    .reverse()
    .find((s) => String(s.Type || "").toUpperCase() !== "ADS");

  const lines = [`Latest ${latest.length} Viral Content Items:`];
  latest.forEach((item, idx) => {
    lines.push(
      `${idx + 1}. [${item.Mode || "-"}] @${item.Creator_Handle || "unknown"} | ER: ${item.ER_Percent || "0"}%`,
      `   Hook: ${item.Short_Hook_Note || "-"}`,
      `   Link: ${item.Instagram_URL || "-"}`
    );
  });

  if (latestStrat?.Short_Strategy) {
    lines.push("", "Latest Content Strategy:", latestStrat.Short_Strategy);
  }

  await sendPlainText(chatId, lines.join("\n"));
}

async function handleConfigShortcut(chatId: string): Promise<void> {
  const brand = getBrandConfig();
  const rows = await readTab(brand.sheetTabs.config);

  if (rows.length === 0) {
    await sendPlainText(chatId, "Studio_Config is currently empty.");
    return;
  }

  const lines = [`${brand.brandName} — Studio_Config (${rows.length} rows):`];
  rows.forEach((r, idx) => {
    lines.push(
      `${idx + 1}. [${r.Active || "NO"}] ${r.Type || "-"} | Loc: ${r.Locations || "AUTO"} | Kw: ${r.Keywords || "(auto)"} | Max: ${r.Max_Items || "3"}`
    );
  });
  await sendPlainText(chatId, lines.join("\n"));
}

export async function POST(req: NextRequest) {
  const brand = getBrandConfig();

  // Optional Telegram webhook secret token verification
  const expectedSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || "").trim();
  if (expectedSecret) {
    const provided = (
      req.headers.get("x-telegram-bot-api-secret-token") || ""
    ).trim();
    if (provided !== expectedSecret) {
      return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
    }
  }

  let update: TelegramUpdate;
  try {
    update = (await req.json()) as TelegramUpdate;
  } catch {
    return NextResponse.json({ ok: true });
  }

  const msg = update.message;
  if (!msg?.chat?.id) {
    return NextResponse.json({ ok: true });
  }

  const chatId = String(msg.chat.id);

  // Auth Gate
  if (
    brand.allowedChatIds.length > 0 &&
    !brand.allowedChatIds.includes(chatId)
  ) {
    try {
      await sendPlainText(
        chatId,
        `⛔ Unauthorized. Private to ${brand.brandName}.`
      );
    } catch {
      // Ignore send failure for unauthorized users
    }
    return NextResponse.json({ ok: true });
  }

  const text = (msg.text || "").trim();
  const voiceFileId = msg.voice?.file_id;

  try {
    // Zero-cost instant slash shortcuts
    if (text.startsWith("/")) {
      const cmd = text.split(/\s+/)[0].toLowerCase().replace(/@.*$/, "");
      if (cmd === "/start" || cmd === "/help") {
        await sendPlainText(
          chatId,
          buildHelpText(brand.brandName, brand.defaultAdsCity)
        );
        return NextResponse.json({ ok: true });
      }
      if (cmd === "/status") {
        await handleStatusShortcut(chatId);
        return NextResponse.json({ ok: true });
      }
      if (cmd === "/latest_ads") {
        await handleLatestAdsShortcut(chatId);
        return NextResponse.json({ ok: true });
      }
      if (cmd === "/latest_content") {
        await handleLatestContentShortcut(chatId);
        return NextResponse.json({ ok: true });
      }
      if (cmd === "/config") {
        await handleConfigShortcut(chatId);
        return NextResponse.json({ ok: true });
      }
    }

    if (!text && !voiceFileId) {
      await sendPlainText(
        chatId,
        "Please send a text command or voice note. Type /help to see examples."
      );
      return NextResponse.json({ ok: true });
    }

    // Parse voice or natural text via Gemini
    let audioBase64: string | undefined;
    let audioMimeType: string | undefined;
    if (voiceFileId) {
      const audio = await downloadVoiceBase64(voiceFileId);
      audioBase64 = audio.audioBase64;
      audioMimeType = audio.audioMimeType;
    }

    const intent = await parseUserIntent({
      text: text || undefined,
      audioBase64,
      audioMimeType,
    });

    if (intent.route === "HELP") {
      await sendPlainText(
        chatId,
        buildHelpText(brand.brandName, brand.defaultAdsCity)
      );
      return NextResponse.json({ ok: true });
    }

    if (intent.route === "STATUS") {
      await handleStatusShortcut(chatId);
      return NextResponse.json({ ok: true });
    }

    // Async Apify Run (Zero-Timeout Architecture)
    if (intent.route === "ADS") {
      const plan = buildMetaAdsPlan({
        location: intent.locations,
        keyword: intent.keywords,
        maxItems: intent.maxItems,
      });

      const run = await startAsyncApifyRun(plan.actorId, plan.input, {
        chatId,
        room: "ads",
        mode: "ADS",
        discoverySource: "GLOBAL_HASHTAG",
        query: plan.keyword,
        location: plan.location,
        maxItems: plan.maxItems,
        source: voiceFileId ? "telegram_voice" : "telegram_text",
        transcript: intent.transcript,
      });

      const ackLines = [
        "⏳ Searching Meta Ads Library...",
        intent.transcript ? `Heard: "${intent.transcript}"` : "",
        `Mode: ADS | Location: ${plan.location} | Keyword: ${plan.keyword} | Max: ${plan.maxItems}`,
        `Run ID: ${run.runId} — I will message you as soon as results are ready.`,
      ].filter(Boolean);

      await sendPlainText(chatId, ackLines.join("\n"));
      return NextResponse.json({ ok: true, runId: run.runId });
    }

    // Studio-B Content Modes: REEL, AI_VIDEO, POSTER
    const plan = buildContentPlan({
      mode: intent.route,
      keyword: intent.keywords,
      location: intent.locations,
      targetProfile: intent.targetProfile,
      maxItems: intent.maxItems,
    });

    const run = await startAsyncApifyRun(plan.actorId, plan.input, {
      chatId,
      room: "content",
      mode: intent.route,
      discoverySource: plan.discoverySource,
      query: plan.queryLabel,
      location: intent.locations || "AUTO",
      maxItems: plan.maxItems,
      source: voiceFileId ? "telegram_voice" : "telegram_text",
      transcript: intent.transcript,
    });

    const sourceDetail =
      plan.discoverySource === "PROFILE"
        ? `Profile: @${plan.profileHandle}`
        : `Tags: ${(plan.hashtags || []).map((t) => `#${t}`).join(", ")}`;

    const ackLines = [
      `⏳ Searching ${intent.route}...`,
      intent.transcript ? `Heard: "${intent.transcript}"` : "",
      `Mode: ${intent.route} (${plan.discoverySource}) | ${sourceDetail} | Max: ${plan.maxItems}`,
      `Run ID: ${run.runId} — I will message you as soon as results are ready.`,
    ].filter(Boolean);

    await sendPlainText(chatId, ackLines.join("\n"));
    return NextResponse.json({ ok: true, runId: run.runId });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    try {
      await sendPlainText(chatId, `⚠️ Studio Error: ${message}`);
    } catch {
      // Avoid throwing back to Telegram so it doesn't retry endlessly
    }
    return NextResponse.json({ ok: true, error: message });
  }
}
