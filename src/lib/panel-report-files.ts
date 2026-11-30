import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import path from "node:path";
import type { Readable } from "node:stream";
import { createHash } from "node:crypto";
import { PANEL_REPORT_LIMITS, type PanelReport, type ReportCell, type ReportTable } from "./panel-report-model";
import { reportCellLabel, reportDateTimeLabel, reportFilterLabels, reportMetricGroups, reportPeriodLabel, reportScopeLabel } from "./panel-report-presentation";

export class PanelReportLimitError extends Error { readonly code = "PANEL_REPORT_LIMIT"; }
export function safeReportText(value: string) { return /^[\s\u0000-\u001f]*[=+\-@]/u.test(value) ? "'" + value : value; }
export function reportIdentity(report: PanelReport) { return createHash("sha256").update(JSON.stringify(report.tables.map(t => [t.id, t.rows.map(r => r.id)]))).digest("hex"); }
const footerNotice = "Información recibida en Core al corte; no certifica la sincronización de todos los dispositivos.";
function excelDate(value: string, zone?: string) {
  if (!zone) return new Date(value + "T00:00:00.000Z");
  const date = new Date(value);
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const n = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(p => p.type === type)?.value);
  return new Date(Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second"), date.getUTCMilliseconds()));
}
function xlsxValue(c: ReportCell): ExcelJS.CellValue {
  if (c.value === null) return null;
  if (c.type === "DATE") return excelDate(String(c.value));
  if (c.type === "DATETIME") return excelDate(String(c.value), c.timeZone ?? "UTC");
  if (typeof c.value === "number" || typeof c.value === "boolean") return c.value;
  return safeReportText(String(c.value));
}
function tableZones(table: ReportTable, zone: string) {
  return [...new Set(table.columns.filter(c => c.type === "DATETIME").map(c => c.timeZone ?? zone))];
}
export async function panelReportXlsx(report: PanelReport) {
  const wb = new ExcelJS.Workbook(); wb.creator = "Opco"; wb.created = new Date(report.cutUtc); wb.subject = reportIdentity(report);
  const summary = wb.addWorksheet("Resumen"); summary.columns = [{ width: 36 }, { width: 28 }, { width: 54 }];
  summary.addRow([report.title, report.contract]);
  summary.addRow(report.period.from === report.period.to ? ["Día", excelDate(report.period.from)] : ["Desde", excelDate(report.period.from), "Hasta", excelDate(report.period.to)]);
  summary.getRow(2).eachCell(c => { if (c.value instanceof Date) c.numFmt = "dd/mm/yyyy"; });
  summary.getColumn(4).width = 16;
  const cut = summary.addRow(["Corte", excelDate(report.cutUtc, report.timeZone)]).getCell(2); cut.numFmt = "dd/mm/yyyy hh:mm:ss.000"; cut.note = `Original UTC: ${report.cutUtc}`;
  summary.addRow(["Zona horaria", report.timeZone]); summary.addRow(["Alcance", report.notice]);
  for (const filter of reportFilterLabels(report)) summary.addRow(["Filtro", filter]);
  summary.addRow([]); summary.addRow(["Indicador", "Valor", "Alcance"]).font = { bold: true };
  for (const group of reportMetricGroups(report)) {
    const first = summary.rowCount + 1;
    for (const m of group.metrics) {
      const row = summary.addRow([m.label, m.cell ? xlsxValue(m.cell) : m.value ?? m.text, group.scope]);
      if (m.cell) row.getCell(2).numFmt = m.cell.type === "DATE" ? "dd/mm/yyyy" : "dd/mm/yyyy hh:mm:ss.000";
    }
    if (summary.rowCount > first) summary.mergeCells(first, 3, summary.rowCount, 3);
  }
  const names = new Set(["Resumen"]);
  for (const table of report.tables) {
    let name = table.title.replace(/[\\/*?:[\]]/g, " ").slice(0, 26) || "Detalle"; let n = 1;
    while (names.has(name)) name = table.title.replace(/[\\/*?:[\]]/g, " ").slice(0, 23) + " " + n++;
    names.add(name); const sheet = wb.addWorksheet(name); const zones = tableZones(table, report.timeZone);
    sheet.columns = table.columns.map(c => ({ width: c.type === "DATETIME" ? 29 : c.type === "DATE" ? 16 : 26 }));
    sheet.addRow([table.title]); sheet.addRow([reportScopeLabel(table.scope)]);
    sheet.addRow(["Corte", reportDateTimeLabel(report.cutUtc, report.timeZone), report.timeZone]);
    sheet.addRow(["Filtros", reportFilterLabels(report, table.filters).join(" · "), ...(zones.length === 1 ? ["Zona horaria", zones[0]] : [])]);
    const header = sheet.addRow(table.columns.map(c => c.label + (zones.length > 1 && c.type === "DATETIME" ? ` · ${c.timeZone ?? report.timeZone}` : ""))); header.font = { bold: true }; header.height = 30;
    for (const row of table.rows) {
      const out = sheet.addRow(row.cells.map(xlsxValue)); out.height = Math.max(24, ...row.cells.map((c, i) => 8 + 13 * Math.ceil(reportCellLabel(c, report.timeZone).length / (sheet.getColumn(i + 1).width! - 3))));
      row.cells.forEach((c, i) => { const cell = out.getCell(i + 1); cell.numFmt = c.type === "DATE" ? "dd/mm/yyyy" : c.type === "DATETIME" ? "dd/mm/yyyy hh:mm:ss.000" : typeof cell.value === "number" ? "0.###############" : "@"; if (c.type === "DATETIME" && c.value) cell.note = `Original UTC: ${c.value}\nZona: ${c.timeZone ?? report.timeZone}`; });
    }
    if (!table.rows.length) sheet.addRow(["Sin resultados para los filtros seleccionados."]);
    sheet.views = [{ state: "frozen", ySplit: 5 }]; sheet.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5 + table.rows.length, column: Math.max(1, table.columns.length) } };
    sheet.pageSetup = { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "1:5" }; sheet.headerFooter = { oddFooter: "Página &P de &N" };
  }
  wb.eachSheet(sheet => sheet.eachRow(row => { row.alignment = { vertical: "top", wrapText: true }; row.eachCell(cell => { if (typeof cell.value === "string") { if (cell.value.length > 32767) throw new PanelReportLimitError("Un texto supera la capacidad de una celda Excel. Reduce el alcance del informe."); cell.value = safeReportText(cell.value); } }); }));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
export async function panelReportPdf(report: PanelReport) {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margins: { top: 28, left: 28, right: 28, bottom: 40 }, bufferPages: true, info: { Title: report.title, Subject: reportIdentity(report), Author: "Opco" } }) as PDFKit.PDFDocument & Readable;
  doc.registerFont("Regular", path.join(process.cwd(), "public/report-fonts/regular.ttf")); doc.registerFont("Bold", path.join(process.cwd(), "public/report-fonts/bold.ttf"));
  const chunks: Buffer[] = []; let bytes = 0;
  const complete = new Promise<Buffer>((resolve, reject) => { doc.on("data", (b: Buffer) => { bytes += b.length; if (bytes > PANEL_REPORT_LIMITS.maxBytes) doc.destroy(new PanelReportLimitError("El PDF supera el tamaño permitido. Reduce el período.")); else chunks.push(b); }); doc.on("error", reject); doc.on("end", () => resolve(Buffer.concat(chunks))); });
  const left = 28, width = doc.page.width - left * 2, bottom = doc.page.height - 43; let y = 28;
  const font = (size = 9, bold = false) => doc.font(bold ? "Bold" : "Regular").fontSize(size);
  const height = (value: string, w = width, size = 9, bold = false) => { font(size, bold); return doc.heightOfString(value, { width: w, lineGap: 1 }); };
  const text = (value: string, size = 9, bold = false, gap = 4) => {
    const h = height(value, width, size, bold); if (y + h > bottom) throw new PanelReportLimitError("Un texto no cabe de forma legible en PDF. Revisa su configuración o solicita Excel.");
    font(size, bold).fillColor("#183b4a").text(value, left, y, { width, height: h, lineGap: 1 }); y += h + gap;
  };
  const head = (continued = false) => {
    y = 28; text(report.title, continued ? 11 : 16, true, 3);
    if (!continued) text(report.contract, 9, false, 3);
    text(reportPeriodLabel(report.period), 9, false, 3);
    text(`Corte: ${reportDateTimeLabel(report.cutUtc, report.timeZone)} · ${report.timeZone}`, 9, false, 7);
  };
  const page = () => { doc.addPage(); if (doc.bufferedPageRange().count > PANEL_REPORT_LIMITS.maxPdfPages) throw new PanelReportLimitError(`El informe supera ${PANEL_REPORT_LIMITS.maxPdfPages} páginas PDF. Reduce el período.`); head(true); };
  const ensure = (space: number) => { if (y + space > bottom) page(); };
  try {
    head();
    for (const filter of reportFilterLabels(report)) { ensure(height(filter) + 4); text(filter); }
    if (report.metrics.length) { ensure(45); text("Resumen", 10, true, 5); }
    for (const group of reportMetricGroups(report)) {
      if (group.scope && !reportFilterLabels(report).includes(group.scope) && group.scope !== "Período seleccionado") { ensure(height(group.scope) + 60); text(group.scope, 9, false, 4); }
      const columns = Math.max(1, Math.min(group.metrics.length, Math.floor(width / 150))); const gap = 12, cellWidth = (width - gap * (columns - 1)) / columns;
      for (let start = 0; start < group.metrics.length; start += columns) {
        const row = group.metrics.slice(start, start + columns);
        const values = row.map(m => m.cell ? reportCellLabel(m.cell, report.timeZone) : m.text);
        const h = Math.max(...row.map((m, i) => height(m.label, cellWidth, 9) + height(values[i], cellWidth, 16, true))) + 14;
        ensure(h); if (y + h > bottom) throw new PanelReportLimitError("Un indicador no cabe de forma legible. Reduce su texto o solicita Excel.");
        row.forEach((m, i) => { const x = left + i * (cellWidth + gap), labelH = height(m.label, cellWidth, 9); font(9).fillColor("#4b6370").text(m.label, x, y, { width: cellWidth, height: labelH, lineGap: 1 }); const valueH = height(values[i], cellWidth, 16, true); font(16, true).fillColor("#183b4a").text(values[i], x, y + labelH + 3, { width: cellWidth, height: valueH, lineGap: 1 }); });
        y += h;
      }
    }
    for (const table of report.tables) {
      if (!table.columns.length || table.columns.length > PANEL_REPORT_LIMITS.maxColumns) throw new PanelReportLimitError(`El PDF admite hasta ${PANEL_REPORT_LIMITS.maxColumns} columnas por tabla. Revisa los módulos del informe.`);
      const zones = tableZones(table, report.timeZone);
      // Content informs proportions, but a single very long name cannot consume the page.
      const natural = table.columns.map((c, i) => { font(9, true); const heading = doc.widthOfString(c.label); font(); return Math.max(heading, ...table.rows.map(row => Math.min(260, doc.widthOfString(reportCellLabel(row.cells[i], report.timeZone))))) + 12; });
      const minimums = table.columns.map((c, i) => c.type === "DATETIME" ? 140 : c.type === "DATE" ? 70 : Math.min(100, Math.max(58, natural[i])));
      const minimumWidth = minimums.reduce((a, b) => a + b, 0);
      const demands = natural.map((n, i) => Math.max(0, n - minimums[i]));
      const totalDemand = demands.reduce((a, b) => a + b, 0), spare = Math.max(0, width - minimumWidth);
      const widths = minimums.map((w, i) => minimumWidth > width ? width * w / minimumWidth : spare >= totalDemand ? w + demands[i] + (spare - totalDemand) / minimums.length : w + spare * demands[i] / totalDemand);
      const labels = table.columns.map(c => c.label + (zones.length > 1 && c.type === "DATETIME" ? `\n${c.timeZone ?? report.timeZone}` : ""));
      const headerH = Math.max(23, ...labels.map((value, i) => height(value, widths[i] - 10, 9, true) + 10));
      const rowHeight = (row: ReportTable["rows"][number]) => Math.max(16, ...row.cells.map((c, i) => height(reportCellLabel(c, report.timeZone), widths[i] - 10) + 4));
      const zoneText = zones.length === 1 ? `Horas: ${zones[0]}` : "";
      const inlineZone = (title: string) => { font(10, true); const titleWidth = doc.widthOfString(title); font(9); return Boolean(zoneText) && titleWidth + doc.widthOfString(zoneText) + 20 <= width; };
      const section = (continued = false) => {
        const title = table.title + (continued ? " · continuación" : ""), startY = y, zoneInline = inlineZone(title);
        text(title, 10, true, 4);
        if (zoneInline) { font(9); const w = doc.widthOfString(zoneText) + 1; doc.fillColor("#4b6370").text(zoneText, left + width - w, startY, { width: w, lineBreak: false }); }
        const scope = reportScopeLabel(table.scope); if (scope && scope !== "Período seleccionado") text(scope, 9, false, 3);
        const differentFilters = reportFilterLabels(report, table.filters).filter(value => !reportFilterLabels(report).includes(value)); for (const filter of differentFilters) text(filter, 9, false, 3);
        if (zoneText && !zoneInline) text(zoneText, 9, false, 4);
        if (y + headerH + 20 > bottom) throw new PanelReportLimitError("Los encabezados no caben de forma legible. Revisa las columnas o solicita Excel.");
        let x = left; doc.rect(x, y, width, headerH).fill("#e7eef1");
        labels.forEach((value, i) => { font(9, true).fillColor("#183b4a").text(value, x + 5, y + 5, { width: widths[i] - 10, height: headerH - 8, lineGap: 1 }); x += widths[i]; }); y += headerH;
      };
      const scopeH = table.scope && reportScopeLabel(table.scope) !== "Período seleccionado" ? height(reportScopeLabel(table.scope)) + 3 : 0;
      const filterH = reportFilterLabels(report, table.filters).filter(value => !reportFilterLabels(report).includes(value)).reduce((n, value) => n + height(value) + 3, 0);
      const titleH = height(table.title, width, 10, true) + 4 + scopeH + filterH + (zoneText && !inlineZone(table.title) ? height(zoneText) + 4 : 0);
      ensure(titleH + headerH + (table.rows[0] ? rowHeight(table.rows[0]) : 22)); section();
      if (!table.rows.length) text("Sin resultados para los filtros seleccionados.");
      for (const [n, row] of table.rows.entries()) {
        const h = rowHeight(row); if (y + h > bottom) { page(); section(true); }
        if (y + h > bottom) throw new PanelReportLimitError("Una fila no cabe completa de forma legible. Reduce los textos o solicita Excel.");
        let x = left; if (n % 2 === 0) doc.rect(x, y, width, h).fill("#f4f7f9");
        row.cells.forEach((cell, i) => { font(9).fillColor("#183b4a").text(reportCellLabel(cell, report.timeZone), x + 5, y + 2, { width: widths[i] - 10, height: h - 2, lineGap: 1 }); x += widths[i]; }); y += h;
      }
      y += 12;
    }
    const count = doc.bufferedPageRange().count;
    for (let n = 0; n < count; n++) { doc.switchToPage(n); const old = doc.page.margins.bottom; doc.page.margins.bottom = 0; font(8).fillColor("#4b6370").text(footerNotice, left, doc.page.height - 24, { width: width - 100, lineBreak: false }); doc.text(`Página ${n + 1} de ${count}`, left + width - 100, doc.page.height - 24, { width: 100, align: "right", lineBreak: false }); doc.page.margins.bottom = old; }
    doc.end(); return await complete;
  } catch (error) { doc.destroy(error instanceof Error ? error : new Error("PDF_FAILED")); await complete.catch(() => {}); throw error; }
}
