import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { getReport, runReport, type Col, type Row } from "@/lib/reports/registry";
import { cellText, filterSummary, parseFilters } from "@/lib/reports/format";
import { filterNames } from "@/lib/reports/names";
import { fmtDateTime } from "@/lib/format";

const PDF_MAX_ROWS = 5000;

function xlsxValue(c: Col, v: Row[string]) {
  if (v == null || v === "") return null;
  if (c.kind === "date") return new Date(String(v));
  if (c.kind === "int" || c.kind === "money" || c.kind === "pct") return Number(v);
  return String(v);
}

async function toXlsx(title: string, subtitle: string, cols: Col[], rows: Row[], totals: Row | null, note?: string) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "BBIT Partner ERP";
  wb.created = new Date();
  const ws = wb.addWorksheet(title.slice(0, 31), { views: [{ state: "frozen", ySplit: 4 }] });
  ws.addRow([title]).font = { bold: true, size: 14 };
  ws.addRow([subtitle]).font = { color: { argb: "FF475569" } };
  ws.addRow([]);
  const all = cols.flatMap((c) => (c.sub ? [c, { key: c.sub, label: "", kind: "text" as const }] : [c]));
  const head = ws.addRow(all.map((c, i) => c.label || `${all[i - 1]?.label ?? ""} detail`));
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1C2B4A" } };
  for (const r of rows) ws.addRow(all.map((c) => xlsxValue(c, r[c.key])));
  if (totals) {
    const t = ws.addRow(all.map((c, i) => (i === 0 ? "Total" : totals[c.key] != null ? xlsxValue(c, totals[c.key]) : null)));
    t.font = { bold: true };
    t.border = { top: { style: "thin" } };
  }
  if (note) { ws.addRow([]); ws.addRow([note]).font = { italic: true, color: { argb: "FF64748B" } }; }
  all.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = c.kind === "text" ? Math.min(40, Math.max(12, (c.label?.length ?? 8) + 6, ...rows.slice(0, 200).map((r) => String(r[c.key] ?? "").length + 2))) : c.kind === "date" ? 13 : 16;
    if (c.kind === "money") col.numFmt = "#,##0.00";
    if (c.kind === "int") col.numFmt = "#,##0";
    if (c.kind === "pct") col.numFmt = "0.0%";
    if (c.kind === "date") col.numFmt = "dd-mmm-yyyy";
  });
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: all.length } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function toPdf(title: string, subtitle: string, cols: Col[], rows: Row[], totals: Row | null, note?: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 32, bufferPages: true, info: { Title: title, Author: "BBIT Partner ERP" } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    const bottom = doc.page.height - doc.page.margins.bottom - 14;
    const fontSize = cols.length > 11 ? 6.5 : cols.length > 8 ? 7.5 : 8.5;
    // Column widths: numbers and dates get the width of their widest value so they never wrap;
    // text columns share what is left by weight.
    const sample = [...rows.slice(0, 300), ...(totals ? [totals] : [])];
    doc.font("Helvetica-Bold").fontSize(fontSize);
    const natural = cols.map((c) => c.kind === "text" ? 0
      : Math.max(doc.widthOfString(c.label.split(" ").reduce((a, w) => (w.length > a.length ? w : a), "")), ...sample.map((r) => doc.widthOfString(cellText(c, r[c.key], "pdf")))) + 8);
    const fixed = natural.reduce((a, b) => a + b, 0);
    const textWeights = cols.map((c) => (c.kind === "text" ? c.width ?? 1.6 : 0));
    const textSum = textWeights.reduce((a, b) => a + b, 0);
    const widths = fixed + textSum * 40 <= width
      ? cols.map((c, i) => (c.kind === "text" ? ((width - fixed) * textWeights[i]) / textSum : natural[i] + (textSum ? 0 : (width - fixed) / cols.length)))
      : cols.map((c) => { const w = cols.map((x) => x.width ?? (x.kind === "text" ? 1.6 : 1)); const sum = w.reduce((a, b) => a + b, 0); return ((c.width ?? (c.kind === "text" ? 1.6 : 1)) / sum) * width; });
    const header = () => {
      let x = left;
      const y = doc.y;
      doc.font("Helvetica-Bold").fontSize(fontSize);
      const h = Math.max(...cols.map((c, i) => doc.heightOfString(c.label, { width: widths[i] - 6 }))) + 7;
      doc.rect(left, y - 2, width, h).fill("#1c2b4a");
      doc.fillColor("#ffffff");
      cols.forEach((c, i) => { doc.text(c.label, x + 3, y + 1.5, { width: widths[i] - 6, align: c.kind === "text" ? "left" : "right" }); x += widths[i]; });
      doc.fillColor("#0f172a").font("Helvetica");
      doc.y = y + h + 1;
    };
    const line = (r: Row, bold = false) => {
      const texts = cols.map((c) => {
        if (bold && r[c.key] == null) return "";
        const main = cellText(c, r[c.key], "pdf");
        return c.sub && r[c.sub] ? `${main}\n${r[c.sub]}` : main;
      });
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(fontSize);
      const h = Math.max(...texts.map((t, i) => doc.heightOfString(t, { width: widths[i] - 6 }))) + 5;
      if (doc.y + h > bottom) { doc.addPage(); header(); doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(fontSize); }
      const y = doc.y;
      let x = left;
      texts.forEach((t, i) => { doc.text(t, x + 3, y + 2, { width: widths[i] - 6, align: cols[i].kind === "text" ? "left" : "right" }); x += widths[i]; });
      doc.moveTo(left, y + h).lineTo(left + width, y + h).lineWidth(0.4).strokeColor("#e2e8f0").stroke();
      doc.y = y + h;
    };
    doc.font("Helvetica-Bold").fontSize(14).fillColor("#0f172a").text(title, left, doc.y);
    doc.font("Helvetica").fontSize(8.5).fillColor("#475569").text(subtitle, { width });
    doc.moveDown(0.6);
    doc.fillColor("#0f172a");
    header();
    if (!rows.length) doc.font("Helvetica").fontSize(9).text("No data for these filters.", left, doc.y + 4);
    for (const r of rows.slice(0, PDF_MAX_ROWS)) line(r);
    if (totals) line({ ...totals, [cols[0].key]: "Total" }, true);
    if (rows.length > PDF_MAX_ROWS) doc.moveDown().fontSize(8).fillColor("#b45309").text(`Showing the first ${PDF_MAX_ROWS} of ${rows.length} rows. Download Excel for the full report.`, left);
    if (note) doc.moveDown(0.6).font("Helvetica-Oblique").fontSize(7.5).fillColor("#64748b").text(note, left, doc.y, { width });
    // Page numbers
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const footerY = doc.page.height - doc.page.margins.bottom + 6;
      doc.page.margins.bottom = 0; // writing in the margin must not start a new page
      doc.font("Helvetica").fontSize(7).fillColor("#94a3b8").text(`BBIT Partner ERP · ${title} · page ${i + 1} of ${range.count}`, left, footerY, { width, align: "right", lineBreak: false });
    }
    doc.end();
  });
}

export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  try {
    const { key } = await params;
    const def = getReport(key);
    if (!def) return NextResponse.json({ error: "Unknown report" }, { status: 404 });
    const actor = await requirePermission("reports", "export");
    const url = new URL(req.url);
    const format = url.searchParams.get("format") === "pdf" ? "pdf" : "xlsx";
    const sp = Object.fromEntries(url.searchParams.entries());
    const f = parseFilters(sp);
    const r = await runReport(def, f, sp.sort, sp.dir);
    const names = await filterNames(f);
    const subtitle = `${filterSummary(f, names, r.period) || "All records"} · ${r.rows.length} row${r.rows.length === 1 ? "" : "s"} · generated ${fmtDateTime(new Date())} by ${actor.name}`;
    const buf = format === "pdf" ? await toPdf(def.title, subtitle, def.columns, r.rows, r.totals, r.note) : await toXlsx(def.title, subtitle, def.columns, r.rows, r.totals, r.note);
    await prisma.auditLog.create({ data: { actorId: actor.id, action: "EXPORT", entity: "Report", entityId: key, summary: `Exported ${def.title} as ${format.toUpperCase()} (${r.rows.length} rows)`, after: { ...f, format } } });
    const stamp = new Date().toISOString().slice(0, 10);
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="bbit-${key}-${stamp}.${format}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    const status = e instanceof AppError ? e.status : 500;
    if (status === 500) console.error(e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Export failed" }, { status });
  }
}
