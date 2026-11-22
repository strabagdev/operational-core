import { afterEach, describe, expect, it, vi } from "vitest";
import { formatPresentationDateTime, presentationTimeZones, resolvePresentationTimeZone, validPresentationTimeZone } from "./presentation-time-zone";
afterEach(()=>vi.unstubAllEnvs());
describe("Core contract presentation zones",()=>{
 it.each(["UTC","America/Santiago","Europe/Paris","Asia/Kathmandu","Pacific/Auckland"])("accepts an explicit IANA choice %s",zone=>expect(validPresentationTimeZone(zone)).toBe(true));
 it.each([""," ","America/Invalid","GMT+3","-03:00","EST",null,1])("rejects invalid or ambiguous zone %j",v=>expect(validPresentationTimeZone(v)).toBe(false));
 it("offers system IANA choices and uses UTC only as the legacy fallback",()=>{expect(presentationTimeZones()).toContain("America/Santiago");expect(presentationTimeZones()[0]).toBe("UTC");expect(resolvePresentationTimeZone(undefined)).toBe("UTC");expect(resolvePresentationTimeZone("invalid")).toBe("UTC");});
 it.each(["UTC","America/Santiago","Asia/Tokyo"])("renders the same instant independently of runtime %s",serverZone=>{
  vi.stubEnv("TZ",serverZone);const d=new Date("2026-11-22T03:09:28.241Z");expect(formatPresentationDateTime(d,"America/Santiago")).toBe("22-11-2026, 00:09:28 America/Santiago (UTC-03:00)");expect(formatPresentationDateTime(d)).toBe("22-11-2026, 03:09:28 UTC");expect(d.toISOString()).toBe("2026-11-22T03:09:28.241Z");
 });
 it.each([
 ["2026-07-01T03:09:28.241Z","30-06-2026, 23:09:28 America/Santiago (UTC-04:00)"],
 ["2027-01-01T02:59:59.999Z","31-12-2026, 23:59:59 America/Santiago (UTC-03:00)"],
 ["2026-04-05T02:30:00.000Z","04-04-2026, 23:30:00 America/Santiago (UTC-03:00)"],
 ["2026-04-05T03:30:00.000Z","04-04-2026, 23:30:00 America/Santiago (UTC-04:00)"],
 ])("keeps date boundaries and offset at %s",(iso,expected)=>expect(formatPresentationDateTime(new Date(iso),"America/Santiago")).toBe(expected));
 it("shows a non-hour offset explicitly",()=>expect(formatPresentationDateTime(new Date("2026-01-01T00:00:00Z"),"Asia/Kathmandu")).toBe("01-01-2026, 05:45:00 Asia/Kathmandu (UTC+05:45)"));
 it("does not fabricate absent dates",()=>{expect(formatPresentationDateTime(null)).toBe("");expect(formatPresentationDateTime(new Date(NaN))).toBe("Fecha no disponible");});
});
