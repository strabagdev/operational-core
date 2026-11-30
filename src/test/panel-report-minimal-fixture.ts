import { Prisma, type PrismaClient } from "@prisma/client";
import { panelFixtureConfig, panelFixtureDefinitions, panelFixtureIds } from "./panel-local-fixture";
import { panelLocalScope, seedLocalPanel } from "./panel-local-seed";
export const minimalReportIds = { contract: "minimal_report_contract", view: "minimal_report_view", family: "minimal_report_family", capture: "minimal_report_capture" };
const mapped = Object.fromEntries(Object.entries(panelFixtureIds).map(([key, value]) => [key, value.replace("local_panel_", "minimal_report_")])) as typeof panelFixtureIds;
export const minimalFields = mapped;
export async function seedMinimalReport(p: PrismaClient) {
  const url = new URL(process.env.DATABASE_URL!);
  if (url.hostname !== "127.0.0.1" || url.pathname !== "/panel_daily_isolated") throw Error("Dedicated synthetic database required");
  if (!await p.organization.count({ where: { id: panelLocalScope.organization } })) await seedLocalPanel(p);
  if (await p.appView.count({ where: { id: minimalReportIds.view } })) return;
  await p.contract.create({ data: { id: minimalReportIds.contract, organizationId: panelLocalScope.organization, name: "Ejemplo — datos sintéticos", code: "MINIMAL-REPORT", slug: "minimal-report", presentationTimeZone: "America/Santiago" } });
  const remap = (s: string) => s.replaceAll("local_panel_", "minimal_report_");
  for (const entity of panelFixtureDefinitions()) {
    const id = remap(entity.id); await p.entityType.create({ data: { id, contractId: minimalReportIds.contract, name: entity.name, slug: id } });
    for (const f of entity.fields) {
      const config = f.config ? JSON.parse(remap(JSON.stringify(f.config))) : Prisma.JsonNull;
      await p.entityField.create({ data: { id: remap(f.id), key: remap(f.key), name: f.id === panelFixtureIds.name ? "Nombres" : f.name, type: f.type as never, entityTypeId: id, config,
        options: { create: f.options.map(o => JSON.parse(remap(JSON.stringify(o)))) } } });
    }
  }
  await p.entityField.create({ data: { id: minimalReportIds.family, key: minimalReportIds.family, name: "Apellidos", type: "TEXT", entityTypeId: mapped.workers } });
  await p.entityField.create({ data: { id: minimalReportIds.capture, key: minimalReportIds.capture, name: "Captura", type: "DATETIME", entityTypeId: mapped.events } });
  const people = Array.from({ length: 46 }, (_, n) => ({ id: `minimal_person_${n + 1}`, entityTypeId: mapped.workers, displayName: `SINT-${String(n + 1).padStart(4, "0")}` }));
  await p.entityRecord.createMany({ data: [...people, { id: "minimal_resource_1", entityTypeId: mapped.resources, displayName: "LOTE-SINT-01" }, { id: "minimal_resource_2", entityTypeId: mapped.resources, displayName: "LOTE-SINT-02" }] });
  await p.entityValue.createMany({ data: people.flatMap((person, n) => [
    { entityRecordId: person.id, entityFieldId: mapped.identifier, textValue: `000${String(n + 1).padStart(5, "0")}` },
    { entityRecordId: person.id, entityFieldId: mapped.name, textValue: n < 34 ? `Nombre ${String(n + 1).padStart(2, "0")}` : `Nombre compuesto de prueba ${n + 1} con extensión suficiente para comprobar el salto de línea` },
    { entityRecordId: person.id, entityFieldId: minimalReportIds.family, textValue: n < 34 ? `Apellido sintético ${n + 1}` : `Apellido de muestra muy extenso ${n + 1} con segundo apellido adicional para comprobar filas completas y legibles` },
  ]) });
  await p.entityValue.createMany({ data: [1, 2].flatMap(n => [{ entityRecordId: `minimal_resource_${n}`, entityFieldId: mapped.code, textValue: `LOTE-SINT-0${n}` }, { entityRecordId: `minimal_resource_${n}`, entityFieldId: mapped.initial, integerValue: 100 }]) });
  const events = Array.from({ length: 48 }, (_, n) => ({ id: `minimal_event_${String(n + 1).padStart(3, "0")}`, entityTypeId: mapped.events, displayName: `Registro sintético ${n + 1}` }));
  await p.entityRecord.createMany({ data: events });
  await p.entityValue.createMany({ data: events.flatMap((record, n) => [
    { entityRecordId: record.id, entityFieldId: mapped.date, dateValue: new Date(n < 36 ? "2026-11-29T00:00Z" : "2026-11-28T00:00Z") },
    { entityRecordId: record.id, entityFieldId: mapped.status, textValue: n < 36 ? "alpha" : "beta" },
    ...(n === 35 ? [] : [{ entityRecordId: record.id, entityFieldId: minimalReportIds.capture, dateValue: new Date(Date.UTC(2026, 10, 29, n < 36 ? 13 : 4, n % 36, 17, 123)) }]),
  ]) });
  await p.entityRelation.createMany({ data: events.flatMap((record, n) => [{ sourceRecordId: record.id, sourceFieldId: mapped.worker, targetRecordId: `minimal_person_${n < 36 ? n % 34 + 1 : n - 1}` }, { sourceRecordId: record.id, sourceFieldId: mapped.resource, targetRecordId: `minimal_resource_${n % 2 + 1}` }]) });
  const cfg = JSON.parse(remap(JSON.stringify(panelFixtureConfig())));
  cfg.filters[0].temporal = { modes: ["DAY", "PERIOD"], initialMode: "DAY" };
  cfg.datasets[0].filters[0].operator = "DATE_RANGE";
  cfg.datasets[0].relatedFields.push({ relationFieldId: mapped.worker, fieldId: minimalReportIds.family });
  cfg.datasets[0].sort = [{ fieldId: mapped.date, direction: "desc" }, { fieldId: minimalReportIds.capture, direction: "desc" }];
  cfg.datasets[0].transformation.fieldIds.push(minimalReportIds.capture);
  cfg.modules.find((m: { id: string }) => m.id === "daily-detail").title = "Detalle de registros";
  cfg.modules.find((m: { id: string }) => m.id === "daily-detail").visualization.config.columns.unshift({ fieldId: `related:${mapped.worker}:${mapped.identifier}`, label: "RUT" }, { fieldId: `related:${mapped.worker}:${mapped.name}`, label: "Nombres" }, { fieldId: `related:${mapped.worker}:${minimalReportIds.family}`, label: "Apellidos" });
  cfg.modules.find((m: { id: string }) => m.id === "daily-detail").visualization.config.columns.push({ fieldId: minimalReportIds.capture, captureTime: { timeZone: "America/Santiago", operationalDateFieldId: mapped.date } });
  const detail = cfg.modules.find((m: { id: string }) => m.id === "daily-detail");
  for (const c of detail.visualization.config.columns) { if(c.fieldId===mapped.date)c.label="Fecha del retiro";if(c.fieldId===mapped.status)c.label="Turno";if(c.fieldId===minimalReportIds.capture)c.label="Hora de captura"; }
  cfg.reporting = { enabled: true, formats: ["XLSX", "PDF"], timeFilterId: "day", presentationTimeZone: "America/Santiago", moduleIds: cfg.modules.filter((m: { datasetId: string }) => m.datasetId === "daily").map((m: { id: string }) => m.id) };
  await p.appView.create({ data: { id: minimalReportIds.view, contractId: minimalReportIds.contract, name: "Informe — muestra sintética", slug: "minimal-report", type: "PANEL", config: cfg } });
  await p.userAppViewAccess.create({ data: { appViewId: minimalReportIds.view, contractId: minimalReportIds.contract, userId: panelLocalScope.user } });
}
