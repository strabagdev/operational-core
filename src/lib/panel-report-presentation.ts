import type { PanelReport, ReportCell } from "./panel-report-model";

export const reportDateLabel = (value: string) => value.split("-").reverse().join("/");
export function reportPeriodLabel(period: PanelReport["period"]) {
  return period.from === period.to ? `Día ${reportDateLabel(period.from)}`
    : `Desde ${reportDateLabel(period.from)} · Hasta ${reportDateLabel(period.to)}`;
}
export function reportDateTimeLabel(value: string, zone: string) {
  const date = new Date(value);
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)!.value;
  return `${part("day")}/${part("month")}/${part("year")} ${part("hour")}:${part("minute")}:${part("second")}.${String(date.getUTCMilliseconds()).padStart(3, "0")}`;
}
// Legacy packets keep their data; only system-generated presentation text changes.
export function reportScopeLabel(value: string) {
  return value === "Período seleccionado · DATE almacenado" ? "Período seleccionado"
    : value === "Acumulado al corte · no filtrado por el período seleccionado" ? "Acumulado al corte · independiente del período"
      : value;
}
export function reportFilterLabels(report: PanelReport, filters = report.filters) {
  const old = `${report.period.from} — ${report.period.to} (incluidos)`;
  const readable = report.period.from === report.period.to ? reportDateLabel(report.period.from)
    : `Desde ${reportDateLabel(report.period.from)} · Hasta ${reportDateLabel(report.period.to)}`;
  return [...new Set(filters.map(value => value.replace(old, readable)))];
}
export function reportCellLabel(cell: ReportCell, fallbackZone: string) {
  return cell.type === "DATETIME" && cell.value !== null ? reportDateTimeLabel(String(cell.value), cell.timeZone ?? fallbackZone) : cell.text;
}
export function reportMetricGroups(report: PanelReport) {
  const groups: { scope: string; metrics: PanelReport["metrics"] }[] = [];
  for (const metric of report.metrics) {
    const scope = reportFilterLabels(report, [reportScopeLabel(metric.scope)])[0];
    const previous = groups.at(-1);
    if (previous?.scope === scope) previous.metrics.push(metric);
    else groups.push({ scope, metrics: [metric] });
  }
  return groups;
}
