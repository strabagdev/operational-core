import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { prisma } from "./prisma";
import { getApiPanel } from "./panels";
import { PANEL_FEATURES } from "./panel-consumer";
import { panelLocalScope } from "../test/panel-local-seed";
import { minimalReportIds as ids, seedMinimalReport } from "../test/panel-report-minimal-fixture";
import ExcelJS from "exceljs";
const group = process.env.PANEL_EXPORT_PG === "1" ? describe : describe.skip;
group("compact PANEL real Core/auth/PostgreSQL synthetic samples", () => {
  beforeAll(async () => { await seedMinimalReport(prisma); }, 30000);
  afterAll(async () => { await prisma.$disconnect(); });
  it("generates day, inclusive period, empty and long-name files without the configured-excluded historical module", async () => {
    const { signApiAccessToken } = await import("./api-auth"), { POST } = await import("../app/api/v1/contracts/[contractId]/panels/[appViewId]/export/route");
    const app = await prisma.externalApp.findUniqueOrThrow({ where: { id: panelLocalScope.app } }), user = await prisma.user.findUniqueOrThrow({ where: { id: panelLocalScope.user } });
    const token = await signApiAccessToken({ app, user });
    for (const [name, filter, totals] of [["dia", "2026-11-29", [36, 34, 36, 0]], ["periodo", { from: "2026-11-28", to: "2026-11-29" }, [48, 46, 36, 12]], ["vacio", "2026-11-27", [0, 0, 0, 0]], ["nombres-largos", "2026-11-28", [12, 12, 0, 12]]] as const) {
      const input = { day: filter }, current = await getApiPanel({ appViewId: ids.view, contractId: ids.contract, userId: user.id, consumerFeatures: PANEL_FEATURES, query: { filters: JSON.stringify(input) } });
      if (!current.ok) throw Error(await current.response.text()); expect(current.data.modules).toHaveLength(6);
      const response = await POST(new Request("http://127.0.0.1/export", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ filters: input, expectedRevision: current.data.configRevision }) }), { params: Promise.resolve({ contractId: ids.contract, appViewId: ids.view }) });
      const result = await response.json(); expect(result.ok, JSON.stringify(result.error)).toBe(true); const packet = result.data;
      expect(packet.report.metrics.map((m: { value: unknown }) => m.value)).toEqual(totals); expect(packet.report.tables).toHaveLength(1); expect(packet.report.tables[0].rows).toHaveLength(totals[0]);
      expect(new Set(packet.report.tables[0].rows.map((r: { id: string }) => r.id)).size).toBe(totals[0]); expect(packet.report.tables[0].columns.slice(0,3).map((c: { label: string }) => c.label)).toEqual(["RUT","Nombres","Apellidos"]);
      const book = new ExcelJS.Workbook(); await book.xlsx.load(Buffer.from(packet.files[0].base64, "base64") as unknown as ExcelJS.Buffer); expect(book.worksheets.map(s => s.name)).toEqual(["Resumen", "Detalle de registros"]);
      if (process.env.PANEL_EXPORT_EVIDENCE_DIR) { const fs = await import("node:fs"), dir = process.env.PANEL_EXPORT_EVIDENCE_DIR + "/samples"; fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(`${dir}/${name}.json`, JSON.stringify(packet.report, null, 2)); for (const f of packet.files) fs.writeFileSync(`${dir}/${name}.${f.format.toLowerCase()}`, Buffer.from(f.base64, "base64")); }
    }
  });
  it("keeps permission rejection and the historical module on the PANEL", async () => {
    const denied = await getApiPanel({ appViewId: ids.view, contractId: ids.contract, userId: "unrelated-user", consumerFeatures: PANEL_FEATURES, query: {} }); expect(denied.ok).toBe(false);
    const view = await prisma.appView.findUniqueOrThrow({ where: { id: ids.view } }); const cfg = view.config as { modules: { id: string }[]; reporting: { moduleIds: string[] } }; expect(cfg.modules.some(m => m.id === "resource-table")).toBe(true); expect(cfg.reporting.moduleIds.includes("resource-table")).toBe(false);
  });
});
