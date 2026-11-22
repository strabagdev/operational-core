/** Core consultation only. Never a business DATE, capture or command source. */
export const DEFAULT_PRESENTATION_TIME_ZONE = "UTC";
export function validPresentationTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || !/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(value)) return false;
  try { new Intl.DateTimeFormat("en", {timeZone:value}); return true; } catch { return false; }
}
export function resolvePresentationTimeZone(value: unknown): string {
  return validPresentationTimeZone(value) ? value : DEFAULT_PRESENTATION_TIME_ZONE;
}
export function presentationTimeZones(): string[] {
  return ["UTC", ...Intl.supportedValuesOf("timeZone").filter(zone=>zone!=="UTC")];
}
export function formatPresentationDateTime(value: Date | null | undefined, timeZone: unknown = "UTC"): string {
  if (!value) return "";
  if (!Number.isFinite(value.getTime())) return "Fecha no disponible";
  const zone = resolvePresentationTimeZone(timeZone);
  const formatted = value.toLocaleString("es-CL", {timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
  if (zone === "UTC") return `${formatted} UTC`;
  const offset = new Intl.DateTimeFormat("en", {timeZone:zone,timeZoneName:"longOffset"}).formatToParts(value).find(p=>p.type==="timeZoneName")!.value.replace(/^GMT/,"UTC");
  return `${formatted} ${zone} (${offset})`;
}
