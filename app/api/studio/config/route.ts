import { NextRequest, NextResponse } from "next/server";
import { getBrandConfig, getStudioSecret } from "@/config/brand";
import { readTab, StudioConfigRow, updateConfigRow } from "@/lib/sheets";

function isAuthorized(req: NextRequest): boolean {
  const expectedSecret = getStudioSecret();
  const provided = (req.headers.get("x-studio-key") || "").trim();
  return Boolean(expectedSecret && provided === expectedSecret);
}

export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const brand = getBrandConfig();
    const rows = await readTab(brand.sheetTabs.config);
    return NextResponse.json({ ok: true, rows });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      rowIndex?: number;
      row?: Partial<StudioConfigRow>;
    };

    if (!body.row || !body.row.Type) {
      return NextResponse.json(
        { ok: false, error: "Missing row.Type in request body." },
        { status: 400 }
      );
    }

    const configRow: StudioConfigRow = {
      Active: String(body.row.Active || "YES").trim().toUpperCase(),
      Type: String(body.row.Type).trim().toUpperCase(),
      Locations: String(body.row.Locations || "AUTO").trim(),
      Keywords: String(body.row.Keywords || "").trim(),
      Max_Items: Number(body.row.Max_Items) || 3,
    };

    const result = await updateConfigRow(configRow, body.rowIndex);
    return NextResponse.json({ ok: true, ...result, row: configRow });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
