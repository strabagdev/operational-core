import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type ExcelJS from "exceljs";
import JSZip from "jszip";
import type { EntityField, EntityFieldType, Prisma } from "@prisma/client";
import { integerReplacement } from "./integer-field-replacement";
import { getRelationConfig } from "./field-validation";
import { ENTITY_IMPORT_LIMITS } from "./entity-import-limits";
import { orderEntityFields } from "./entity-field-order";

export const RECORD_ID_HEADER = "__record_id";
export const RECORD_VERSION_HEADER = "__record_updated_at";
export const ROUND_TRIP_SHEET = "__opco_round_trip";
const METADATA_ENCODING = "opco-json-base64-v1";

// ExcelJS 4.4 slices XML at UTF-16 boundaries. A supplementary character split at
// that boundary can become U+FFFD. XML numeric references avoid the lossy split.
export async function excelXmlWithSafeUnicode(buffer: Buffer) {
  const zip = await JSZip.loadAsync(buffer);
  let changed = false;
  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !entry.name.endsWith(".xml")) continue;
    const xml = await entry.async("string");
    if (!/[\u{10000}-\u{10ffff}]/u.test(xml)) continue;
    const normalized = xml.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, text: string) =>
      text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"))
      .replace(/[\u{10000}-\u{10ffff}]/gu, character => `&#${character.codePointAt(0)};`);
    zip.file(entry.name, normalized);
    changed = true;
  }
  return changed ? zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }) : buffer;
}

// ST_Xstring escapes literal _xHHHH_ text and XML control/surrogate code units.
// Applied before serialization; signed baselines always retain the natural text.
export function encodeExcelText(text: string) {
  return text.replace(/\r\n?/g, "\n").replace(/_x[0-9a-f]{4}_/gi, value => `_x005F_${value.slice(1)}`)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\r\ud800-\udfff]/g,
      value => `_x${value.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}_`);
}

export type ExcelCodec = "TEXT" | "INTEGER" | "DECIMAL" | "BOOLEAN" | "DATE" | "DATETIME" | "TIME" | "SELECT" | "MULTISELECT" | "RELATION" | "JSON_REFERENCE";

// Every field selects a paired export/import codec. A new codec must implement both exhaustive switches.
export const EXCEL_FIELD_BEHAVIOR = {
  TEXT: { access: "EDITABLE", codec: "TEXT" },
  TEXTAREA: { access: "EDITABLE", codec: "TEXT" },
  EMAIL: { access: "EDITABLE", codec: "TEXT" },
  PHONE: { access: "EDITABLE", codec: "TEXT" },
  URL: { access: "EDITABLE", codec: "TEXT" },
  INTEGER: { access: "EDITABLE", codec: "INTEGER" },
  DECIMAL: { access: "EDITABLE", codec: "DECIMAL" },
  MONEY: { access: "EDITABLE", codec: "DECIMAL" },
  BOOLEAN: { access: "EDITABLE", codec: "BOOLEAN" },
  DATE: { access: "EDITABLE", codec: "DATE" },
  DATETIME: { access: "EDITABLE", codec: "DATETIME" },
  TIME: { access: "EDITABLE", codec: "TIME" },
  SELECT: { access: "EDITABLE", codec: "SELECT" },
  MULTISELECT: { access: "EDITABLE", codec: "MULTISELECT" },
  RELATION: { access: "EDITABLE", codec: "RELATION" },
  FILE: { access: "READ_ONLY", codec: "JSON_REFERENCE" },
  IMAGE: { access: "READ_ONLY", codec: "JSON_REFERENCE" },
} as const satisfies Record<EntityFieldType, { access: "EDITABLE" | "READ_ONLY"; codec: ExcelCodec }>;

export function unsupportedExcelCodec(codec: never): never {
  throw new Error(`Falta el codec Excel explícito para ${codec}.`);
}

export class ExcelCompatibilityError extends Error {}

export function assertPortableExcelText(text: string, fieldName: string) {
  if (text.length > ENTITY_IMPORT_LIMITS.maxCellTextCharacters) throw new ExcelCompatibilityError(`La columna ${fieldName} supera el límite de una celda Excel (32.767 caracteres). No se truncará el valor.`);
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) throw new ExcelCompatibilityError(`La columna ${fieldName} contiene caracteres de control que no son portables entre Excel y LibreOffice. No se exportará ni modificará el valor.`);
  if (text.split(/\r\n?|\n/).some(paragraph => paragraph.length > ENTITY_IMPORT_LIMITS.maxParagraphCharacters)) throw new ExcelCompatibilityError(`La columna ${fieldName} contiene un párrafo de más de 16.300 caracteres. Divídelo en párrafos más cortos para conservarlo sin cambios entre Excel y LibreOffice.`);
}

type Field = { id: string; name: string; type: EntityFieldType; isActive: boolean; config: unknown; sortOrder: number; createdAt: Date };
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function excelFieldAccess(field: Pick<Field, "id" | "type" | "config">, automaticIds: string[] = [], retiredIds: string[] = []) {
  const config = object(field.config) ? field.config : {};
  const excel = object(config.excel) ? config.excel : {};
  if (excel.access !== undefined && !["EDITABLE", "READ_ONLY", "CALCULATED"].includes(String(excel.access))) {
    throw new ExcelCompatibilityError("La configuración Excel del campo contiene un modo desconocido.");
  }
  if (automaticIds.includes(field.id) || retiredIds.includes(field.id) || config.readOnly === true || config.calculated === true ||
      excel.access === "READ_ONLY" || excel.access === "CALCULATED") return "READ_ONLY";
  const behavior = EXCEL_FIELD_BEHAVIOR[field.type];
  if (!behavior) throw new ExcelCompatibilityError(`El tipo ${field.type} no tiene política Excel explícita.`);
  return behavior.access;
}

export function buildExcelCompatibility<T extends Field>(fields: T[], automaticIds: string[] = []) {
  const retiredIds = fields.flatMap(field => {
    const replacement = integerReplacement(field.config);
    return replacement ? [replacement.sourceFieldId] : [];
  });
  const exported = orderEntityFields(fields.filter(field => field.isActive));
  const seen = new Set<string>();
  for (const field of exported) {
    assertPortableExcelText(field.name, field.name);
    if (!field.name.trim() || field.name !== field.name.trim() || seen.has(field.name) ||
        [RECORD_ID_HEADER, RECORD_VERSION_HEADER].includes(field.name)) {
      throw new ExcelCompatibilityError(`Columna Excel ambigua o reservada: ${field.name}. Revisa los nombres de los campos.`);
    }
    seen.add(field.name);
  }
  const editable = exported.filter(field => excelFieldAccess(field, automaticIds, retiredIds) === "EDITABLE");
  return { exported, editable, readOnly: exported.filter(field => !editable.includes(field)), retiredIds };
}

export function excelDefinitionFingerprint(fields: Array<EntityField & { options: Array<{ id: string; label: string; value: string; sortOrder: number; isActive: boolean }> }>) {
  const definitions = fields.map(field => [
    field.id, field.key, field.name, field.type, field.multiple, field.isActive,
    field.updatedAt, field.config, field.required, field.isUnique,
    field.options.map(option => [option.id, option.label, option.value, option.sortOrder, option.isActive])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  ]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return createHash("sha256").update(JSON.stringify(definitions)).digest("hex");
}

export function excelFieldSemantics(field: { type: EntityFieldType; multiple?: boolean; config: unknown }) {
  const relation = field.type === "RELATION" ? getRelationConfig(field.config) : undefined;
  return JSON.stringify([field.multiple ?? false, relation?.targetEntityTypeId, relation?.relationKind]);
}

export type RoundTripManifest = {
  version: 1;
  contractId: string;
  entityTypeId: string;
  fields: Array<{ id: string; name: string; type: EntityFieldType; editable: boolean; semantics?: string }>;
  records: Array<{ id: string; updatedAt: string; fingerprint: string; cells: unknown[] }>;
};

export function recordIdentityNote(record: RoundTripManifest["records"][number]) {
  return `OPCO record: ${record.id}\n${record.updatedAt}\n${record.fingerprint}`;
}

function sign(payload: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET es obligatorio para firmar el contrato Excel.");
  return createHmac("sha256", secret).update("opco-excel-v1\0").update(payload).digest("hex");
}

export function writeRoundTripManifest(workbook: ExcelJS.Workbook, manifest: RoundTripManifest) {
  const payload = JSON.stringify(manifest);
  const sheet = workbook.addWorksheet(ROUND_TRIP_SHEET, { state: "veryHidden" });
  sheet.addRow([sign(payload)]);
  sheet.addRow([METADATA_ENCODING]);
  const encoded = Buffer.from(payload, "utf8").toString("base64");
  for (let index = 0; index < encoded.length; index += 30000) sheet.addRow([encoded.slice(index, index + 30000)]);
}

export function readRoundTripManifest(workbook: ExcelJS.Workbook): RoundTripManifest | undefined {
  const sheet = workbook.getWorksheet(ROUND_TRIP_SHEET);
  if (!sheet) return undefined;
  const signature = String(sheet.getCell("A1").value ?? "");
  const text = (row: number) => {
    const value = sheet.getCell(row, 1).value;
    if (typeof value === "string") return value;
    if (value && typeof value === "object" && "richText" in value) return value.richText.map(run => run.text).join("");
    throw new Error("Los metadatos Excel deben conservarse como texto.");
  };
  const encoded = text(2) === METADATA_ENCODING;
  let payload = "";
  for (let row = encoded ? 3 : 2; row <= sheet.rowCount; row++) payload += text(row);
  if (encoded) {
    const decoded = Buffer.from(payload, "base64");
    if (decoded.toString("base64") !== payload) throw new Error("La codificación de los metadatos Excel no es válida.");
    payload = decoded.toString("utf8");
  }
  const expected = sign(payload);
  if (!/^[a-f0-9]{64}$/.test(signature) || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
    throw new Error("Los metadatos Excel fueron modificados o su firma ya no es válida. Descarga otra exportación.");
  }
  const manifest = JSON.parse(payload) as RoundTripManifest;
  if (manifest.version !== 1 || !Array.isArray(manifest.fields) || !Array.isArray(manifest.records)) {
    throw new Error("La versión del contrato Excel no es compatible.");
  }
  return manifest;
}

type Stored = {
  id: string; displayName: string; updatedAt?: Date;
  values: Array<{ entityFieldId: string; textValue?: string | null; integerValue?: number | null; decimalValue?: Prisma.Decimal | null; booleanValue?: boolean | null; dateValue?: Date | null; jsonValue?: unknown }>;
  outgoingRelations?: Array<{ sourceFieldId: string; targetRecordId: string }>;
};

// Excludes EAV row IDs and relation ordering; catches writers that fail to bump updatedAt.
export function recordFingerprint(record: Stored) {
  const values = record.values.map(value => [value.entityFieldId, value.textValue ?? null, value.integerValue ?? null,
    value.decimalValue?.toString() ?? null, value.booleanValue ?? null, value.dateValue?.toISOString() ?? null, value.jsonValue ?? null])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const relations = (record.outgoingRelations ?? []).map(value => [value.sourceFieldId, value.targetRecordId])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return createHash("sha256").update(JSON.stringify([record.id, record.displayName, values, relations])).digest("hex");
}

export function sameExcelCell(left: unknown, right: unknown) {
  const normalize = (v: unknown) => v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v).replace(/\r\n?/g, "\n");
  return normalize(left) === normalize(right);
}
