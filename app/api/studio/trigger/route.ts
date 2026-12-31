import { NextRequest, NextResponse } from "next/server";
import { getBrandConfig, getStudioSecret } from "@/config/brand";
import {
  buildContentPlan,
  buildMetaAdsPlan,
  ContentMode,
  startAsyncApifyRun,
} from "@/lib/apify";

export const maxDuration = 60;

interface TriggerBody {
  mode?: "ADS" | ContentMode;
  location?: string;
  keyword?: string;
  targetProfile?: string;
  maxItems?: number;
  chatId?: string;
}

export async function POST(req: NextRequest) {
  const expectedSecret = getStudioSecret();
  const provided = (req.headers.get("x-studio-key") || "").trim();

  if (!expectedSecret || provided !== expectedSecret) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as TriggerBody;
    const mode = String(body.mode || "").trim().toUpperCase();
    const brand = getBrandConfig();
    const chatId = (body.chatId || brand.allowedChatIds[0] || "").trim();

    if (mode === "ADS") {
      const plan = buildMetaAdsPlan({
        location: body.location,
        keyword: body.keyword,
        maxItems: body.maxItems,
      });
      const run = await startAsyncApifyRun(plan.actorId, plan.input, {
        chatId,
        room: "ads",
        mode: "ADS",
        discoverySource: "GLOBAL_HASHTAG",
        query: plan.keyword,
        location: plan.location,
        maxItems: plan.maxItems,
        source: "dashboard_trigger",
      });
      return NextResponse.json({ ok: true, mode: "ADS", run, plan });
    }

    if (mode === "REEL" || mode === "AI_VIDEO" || mode === "POSTER") {
      const plan = buildContentPlan({
        mode: mode as ContentMode,
        keyword: body.keyword,
        location: body.location,
        targetProfile: body.targetProfile,
        maxItems: body.maxItems,
      });
      const run = await startAsyncApifyRun(plan.actorId, plan.input, {
        chatId,
        room: "content",
        mode: mode as ContentMode,
        discoverySource: plan.discoverySource,
        query: plan.queryLabel,
        location: body.location || "AUTO",
        maxItems: plan.maxItems,
        source: "dashboard_trigger",
      });
      return NextResponse.json({ ok: true, mode, run, plan });
    }

    return NextResponse.json(
      { ok: false, error: 'Invalid mode. Use "ADS", "REEL", "AI_VIDEO", or "POSTER".' },
      { status: 400 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
