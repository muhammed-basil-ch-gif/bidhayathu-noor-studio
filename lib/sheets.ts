import { google, sheets_v4 } from "googleapis";
import { getBrandConfig, SHEET_COLUMNS } from "@/config/brand";

let cachedSheetsClient: sheets_v4.Sheets | null = null;

function getSheetsClient(): sheets_v4.Sheets {
  if (cachedSheetsClient) return cachedSheetsClient;

  const email = (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || "").trim();
  const rawKey = process.env.GOOGLE_PRIVATE_KEY || "";
  const privateKey = rawKey.replace(/\\n/g, "\n").trim();

  if (!email || !privateKey) {
    throw new Error(
      "Missing GOOGLE_SERVICE_ACCOUNT_EMAIL or GOOGLE_PRIVATE_KEY environment variables."
    );
  }

  const auth = new google.auth.JWT({
    email,
    key: privateKey,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });

  cachedSheetsClient = google.sheets({ version: "v4", auth });
  return cachedSheetsClient;
}

function getSpreadsheetId(): string {
  const id = (process.env.GOOGLE_SHEET_ID || "").trim();
  if (!id) {
    throw new Error("Missing GOOGLE_SHEET_ID environment variable.");
  }
  return id;
}

export type SheetRowObject = Record<string, string>;

/**
 * Reads all rows from a Google Sheet tab as an array of key-value objects
 * keyed by the header row (row 1).
 */
export async function readTab(tabName: string): Promise<SheetRowObject[]> {
  const sheets = getSheetsClient();
  const spreadsheetId = getSpreadsheetId();

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${tabName}!A:Z`,
  });

  const values = res.data.values || [];
  if (values.length <= 1) return [];

  const headers = values[0].map((h) => String(h || "").trim());
  const rows: SheetRowObject[] = [];

  for (let i = 1; i < values.length; i++) {
    const rawRow = values[i] || [];
    const obj: SheetRowObject = {};
    let hasAnyValue = false;
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (!key) continue;
      const val = rawRow[c] !== undefined && rawRow[c] !== null ? String(rawRow[c]) : "";
      if (val.trim() !== "") hasAnyValue = true;
      obj[key] = val;
    }
    if (hasAnyValue) {
      rows.push(obj);
    }
  }

  return rows;
}

/**
 * Appends rows to a Google Sheet tab using an explicit column order so existing
 * columns are never shifted or broken.
 */
export async function appendRows(
  tabName: string,
  columns: readonly string[],
  rows: Record<string, string | number | boolean | null | undefined>[]
): Promise<number> {
  if (!rows.length) return 0;

  const sheets = getSheetsClient();
  const spreadsheetId = getSpreadsheetId();

  const values = rows.map((row) =>
    columns.map((col) => {
      const val = row[col];
      if (val === undefined || val === null) return "";
      return String(val);
    })
  );

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: `${tabName}!A:Z`,
    valueInputOption: "USER_ENTERED",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values },
  });

  return rows.length;
}

export interface StudioConfigRow {
  Active: string;
  Type: string;
  Locations: string;
  Keywords: string;
  Max_Items: string | number;
}

/**
 * Updates an existing row in Studio_Config by 0-based data row index (rowIndex=0 -> Sheet row 2),
 * or appends a new row if rowIndex is omitted or out of bounds.
 */
export async function updateConfigRow(
  configRow: StudioConfigRow,
  rowIndex?: number
): Promise<{ updated: boolean; sheetRowNumber: number }> {
  const sheets = getSheetsClient();
  const spreadsheetId = getSpreadsheetId();
  const { sheetTabs } = getBrandConfig();
  const tabName = sheetTabs.config;

  const rowValues = SHEET_COLUMNS.config.map((col) => {
    const val = configRow[col];
    return val === undefined || val === null ? "" : String(val);
  });

  if (typeof rowIndex === "number" && Number.isInteger(rowIndex) && rowIndex >= 0) {
    const sheetRowNumber = rowIndex + 2; // Row 1 is headers
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `${tabName}!A${sheetRowNumber}:E${sheetRowNumber}`,
      valueInputOption: "USER_ENTERED",
      requestBody: { values: [rowValues] },
    });
    return { updated: true, sheetRowNumber };
  }

  await appendRows(tabName, SHEET_COLUMNS.config, [
    configRow as unknown as Record<string, string | number>,
  ]);
  const allRows = await readTab(tabName);
  return { updated: false, sheetRowNumber: allRows.length + 1 };
}

/**
 * Normalizes an Instagram or web URL for reliable deduplication.
 */
export function normalizeUrlForDedup(url: string): string {
  const trimmed = String(url || "").trim().toLowerCase();
  if (!trimmed) return "";
  return trimmed
    .replace(/^https?:\/\/(www\.)?/, "")
    .replace(/\?.*$/, "")
    .replace(/\/+$/, "");
}

/**
 * Returns a Set of existing Ad_IDs in Studio_Ads for deduplication.
 */
export async function getExistingAdIds(): Promise<Set<string>> {
  const { sheetTabs } = getBrandConfig();
  const rows = await readTab(sheetTabs.ads);
  const set = new Set<string>();
  for (const r of rows) {
    const id = String(r.Ad_ID || "").trim();
    if (id) set.add(id);
  }
  return set;
}

/**
 * Returns a Set of normalized Instagram_URLs in Studio_Content for deduplication.
 */
export async function getExistingContentUrls(): Promise<Set<string>> {
  const { sheetTabs } = getBrandConfig();
  const rows = await readTab(sheetTabs.content);
  const set = new Set<string>();
  for (const r of rows) {
    const norm = normalizeUrlForDedup(r.Instagram_URL || "");
    if (norm) set.add(norm);
  }
  return set;
}
