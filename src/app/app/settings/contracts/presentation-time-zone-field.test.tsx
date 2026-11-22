import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PresentationTimeZoneField } from "./presentation-time-zone-field";
const instant="2026-11-22T03:09:28.241Z";
describe("explicit contract zone editor",()=>{
 it("restores the chosen zone and previews the same UTC instant with its offset",()=>{
  const html=renderToStaticMarkup(<PresentationTimeZoneField initialValue="America/Santiago" previewInstant={instant} timeZones={["UTC","America/Santiago"]}/>);
  expect(html).toContain('name="presentationTimeZone"');expect(html).toContain('value="America/Santiago"');expect(html).toContain("22-11-2026, 00:09:28 America/Santiago (UTC-03:00)");expect(html).toContain(instant);expect(html).toContain("Attendance/PANEL");expect(html).toContain('aria-live="polite"');
 });
 it("has UTC default and an accessible invalid-zone explanation",()=>{
  expect(renderToStaticMarkup(<PresentationTimeZoneField previewInstant={instant} timeZones={["UTC"]}/>)).toContain("22-11-2026, 03:09:28 UTC");
  const invalid=renderToStaticMarkup(<PresentationTimeZoneField initialValue="Mars/Olympus" previewInstant={instant} timeZones={["UTC"]}/>);expect(invalid).toContain('aria-invalid="true"');expect(invalid).toContain("zona IANA válida");expect(invalid).not.toContain("Vista previa:");
 });
});
