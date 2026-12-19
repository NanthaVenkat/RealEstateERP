import "server-only";
import ExcelJS from "exceljs";
import { AppError } from "./errors";

export const MAX_IMPORT_ROWS = 10_000;

export type SheetData = { sheetName: string; headers: string[]; rows: { rowNumber: number; values: Record<string, unknown> }[] };

/** Plain value of an exceljs cell (rich text, hyperlinks and formulas unwrapped). */
function cellValue(v: ExcelJS.CellValue): unknown {
  if (v == null) return null;
  if (v instanceof Date || typeof v !== "object") return v;
  if ("richText" in v) return v.richText.map((r) => r.text).join("");
  if ("text" in v && typeof v.text === "string") return v.text;
  if ("result" in v) return cellValue(v.result as ExcelJS.CellValue);
  if ("error" in v) return null;
  return String(v);
}

/** Normalised header key: "Lead Received Date" → "leadreceiveddate". */
export const headerKey = (h: unknown) => String(h ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur); out.push(row); row = []; cur = "";
    } else cur += c;
  }
  if (cur !== "" || row.length) { row.push(cur); out.push(row); }
  return out;
}

/**
 * Read the first non-empty worksheet (or `preferSheet`) of an .xlsx or .csv file.
 * Header row = first row with at least two non-empty cells. Values are keyed by headerKey().
 */
export async function readSheet(file: File, opts: { preferSheet?: (names: string[]) => string | undefined; allowCsv?: boolean } = {}): Promise<SheetData> {
  const ext = (file.name.split(".").pop() ?? "").toLowerCase();
  const buf = Buffer.from(await file.arrayBuffer());
  let grid: unknown[][] = [];
  let sheetName = "CSV";
  if (ext === "csv" && opts.allowCsv) {
    grid = parseCsv(buf.toString("utf8").replace(/^﻿/, ""));
  } else if (ext === "xlsx") {
    if (!(buf[0] === 0x50 && buf[1] === 0x4b)) throw new AppError("The file is not a valid .xlsx workbook.");
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(buf as unknown as ArrayBuffer);
    } catch {
      throw new AppError("The workbook could not be read. Save it again as .xlsx and retry.");
    }
    const names = wb.worksheets.map((w) => w.name);
    const chosen = opts.preferSheet?.(names);
    const ws = (chosen && wb.getWorksheet(chosen)) || wb.worksheets.find((w) => w.actualRowCount > 0);
    if (!ws) throw new AppError("The workbook has no data.");
    sheetName = ws.name;
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      const vals = (row.values as ExcelJS.CellValue[]).slice(1).map(cellValue);
      grid[n - 1] = vals;
    });
  } else {
    throw new AppError(opts.allowCsv ? "Upload an .xlsx or .csv file." : "Upload an .xlsx workbook.");
  }
  const nonEmpty = (r: unknown[] | undefined) => (r ?? []).filter((v) => v != null && String(v).trim() !== "").length;
  const headerIdx = grid.findIndex((r) => nonEmpty(r) >= 2);
  if (headerIdx < 0) throw new AppError("No header row found.");
  const headers = (grid[headerIdx] ?? []).map((h) => String(h ?? "").trim());
  const keys = headers.map(headerKey);
  const rows: SheetData["rows"] = [];
  for (let i = headerIdx + 1; i < grid.length; i++) {
    const r = grid[i];
    if (!r || nonEmpty(r) === 0) continue;
    const values: Record<string, unknown> = {};
    keys.forEach((k, j) => { if (k && values[k] == null) values[k] = r[j] ?? null; });
    rows.push({ rowNumber: i + 1, values });
  }
  if (rows.length > MAX_IMPORT_ROWS) throw new AppError(`The sheet has ${rows.length} rows; the limit per import is ${MAX_IMPORT_ROWS}. Split the file.`);
  return { sheetName, headers, rows };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export type Wall = { y: number; m: number; d: number; hh: number; mi: number; hasTime: boolean };

/**
 * Parse a spreadsheet date as wall-clock components. Excel dates arrive as Date objects whose UTC fields equal
 * what the sheet shows. Text dates are read day-first (Indian convention): 05/03/2025 = 5 March 2025.
 */
export function parseWall(v: unknown): Wall | null {
  if (v == null || v === "") return null;
  if (v instanceof Date) {
    if (isNaN(+v)) return null;
    const hasTime = v.getUTCHours() !== 0 || v.getUTCMinutes() !== 0;
    return { y: v.getUTCFullYear(), m: v.getUTCMonth() + 1, d: v.getUTCDate(), hh: v.getUTCHours(), mi: v.getUTCMinutes(), hasTime };
  }
  if (typeof v === "number") {
    if (v < 20000 || v > 80000) return null; // Excel serial day range ≈ 1954–2119
    return parseWall(new Date(Math.round((v - 25569) * 86400_000)));
  }
  const s = String(v).trim().toLowerCase();
  let m: RegExpExecArray | null;
  let y = 0, mo = 0, d = 0, hh = 0, mi = 0, hasTime = false;
  const time = /(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?/.exec(s);
  if (time) {
    hh = Number(time[1]) % 24; mi = Number(time[2]); hasTime = true;
    if (time[3] === "pm" && hh < 12) hh += 12;
    if (time[3] === "am" && hh === 12) hh = 0;
  }
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else if ((m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})/.exec(s))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
  else if ((m = /^(\d{1,2})[\s\-/]*([a-z]{3})[a-z]*[\s\-/,]*(\d{2,4})/.exec(s))) { d = +m[1]; mo = MONTHS.indexOf(m[2]) + 1; y = +m[3]; }
  else return null;
  if (y < 100) y += 2000;
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (mo < 1 || mo > 12 || probe.getUTCDate() !== d || y < 1990 || y > 2100) return null;
  return { y, m: mo, d, hh, mi, hasTime };
}
/** Wall components → date-only value (UTC midnight). */
export const wallToDate = (w: Wall) => new Date(Date.UTC(w.y, w.m - 1, w.d));
/** Wall components read as IST → UTC instant. */
export const wallToIstInstant = (w: Wall) => new Date(Date.UTC(w.y, w.m - 1, w.d, w.hh, w.mi) - 5.5 * 3600_000);

export function parseNumber(v: unknown): number | null {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/[,₹\s]|INR|Rs\.?/gi, "");
  if (s === "" || s === "-") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}
