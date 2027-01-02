import { NextRequest, NextResponse } from "next/server";
import { getBrandConfig, getStudioSecret } from "@/config/brand";
import { readTab } from "@/lib/sheets";

export async function GET(req: NextRequest) {
  const expectedSecret = getStudioSecret();
  const provided = (req.headers.get("x-studio-key") || "").trim();

  if (!expectedSecret || provided !== expectedSecret) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const brand = getBrandConfig();

  try {
    const [ads, content, strategy, config] = await Promise.all([
      readTab(brand.sheetTabs.ads),
      readTab(brand.sheetTabs.content),
      readTab(brand.sheetTabs.strategy),
      readTab(brand.sheetTabs.config),
    ]);

    return NextResponse.json({
      ok: true,
      brand: {
        brandName: brand.brandName,
        brandNiche: brand.nicheDescription,
        name: brand.brandName,
        niche: brand.nicheDescription,
        defaultAdsCity: brand.defaultAdsCity,
        defaultAdsKeyword: brand.defaultAdsKeyword,
      },
      counts: {
        ads: ads.length,
        content: content.length,
        strategy: strategy.length,
        config: config.length,
        activeConfig: config.filter(
          (r) => String(r.Active || "").trim().toUpperCase() === "YES"
        ).length,
      },
      latestAds: ads.slice(-25).reverse(),
      latestContent: content.slice(-25).reverse(),
      latestStrategies: strategy.slice(-15).reverse(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
