import { Prisma } from "@prisma/client";
import { getApiEntityDefinition, type ApiRecordEntity } from "./api-entities";
import { FieldValidationError, fieldInputName, normalizeRawFieldValue, parseFieldConfig } from "./field-validation";
import { lockWritePolicyTargets } from "./workflow-write-policy";

type Field = ApiRecordEntity["fields"][number];
type StoredRecord = { updatedAt: Date; values: { entityFieldId: string; integerValue?: number | null; textValue?: string | null }[] };
export type IntegerReplacement = { version: 1; sourceFieldId: string };
export type ReplacementTrace = { sourceFieldId: string; targetFieldId: string; received: string | number | null; applied: number | null };
export class IntegerReplacementError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); this.name = "UserFacingError"; }
}
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
export function integerReplacement(config: unknown): IntegerReplacement | undefined {
  if (!object(config) || config.integerReplacement === undefined) return undefined;
  const v = config.integerReplacement;
  if (!object(v) || v.version !== 1 || typeof v.sourceFieldId !== "string" || !v.sourceFieldId || Object.keys(v).some(k => !["version", "sourceFieldId"].includes(k))) {
    throw new IntegerReplacementError("INVALID_INTEGER_REPLACEMENT", "La compatibilidad del campo no es válida. Revisa su configuración antes de guardar.");
  }
  return { version: 1, sourceFieldId: v.sourceFieldId };
}
export function integerReplacementPairs(fields: Field[]) {
  const pairs: { source: Field; target: Field }[] = [];
  for (const target of fields) {
    const rule = integerReplacement(target.config); if (!rule) continue;
    const source = fields.find(f => f.id === rule.sourceFieldId);
    if (!source || source.id === target.id || source.entityTypeId !== target.entityTypeId || target.type !== "INTEGER" || !target.isActive || target.multiple || source.type !== "TEXT" || source.multiple || parseFieldConfig(source.config).display.primary || source.required || parseFieldConfig(source.config).validation.required || !target.required || parseFieldConfig(target.config).validation.required === false || pairs.some(p => p.source.id === source.id)) {
      throw new IntegerReplacementError("INVALID_INTEGER_REPLACEMENT", "El reemplazo requiere un texto simple opcional y un entero obligatorio de la misma entidad. No se guardaron cambios.");
    }
    pairs.push({source, target});
  }
  return pairs;
}
/** Uses the existing entity fence; metadata is reloaded only after taking it. */
export async function currentIntegerWriteEntity(tx: Prisma.TransactionClient, contractId: string, entityTypeId: string) {
  await lockWritePolicyTargets(tx, [entityTypeId]);
  const entity = await getApiEntityDefinition(contractId, entityTypeId, tx, true);
  if (!entity) throw new IntegerReplacementError("ENTITY_UNAVAILABLE", "La entidad ya no está disponible en este contrato.");
  const pairs = integerReplacementPairs(entity.fields), sources = new Set(pairs.map(p => p.source.id));
  return { entity: {...entity, fields: entity.fields.filter(f => f.isActive && !sources.has(f.id))}, pairs };
}
function integerValue(field: Field, raw: unknown) {
  if (raw !== null && raw !== undefined && typeof raw !== "string" && typeof raw !== "number") throw new FieldValidationError({[field.id]: ["Debe ser un número entero."]});
  if (typeof raw === "number" && (!Number.isFinite(raw) || !Number.isInteger(raw))) throw new FieldValidationError({[field.id]: ["Debe ser un número entero."]});
  return normalizeRawFieldValue(field, [raw === null || raw === undefined ? "" : String(raw)]).integerValue ?? null;
}
export function translateIntegerReplacement(
  pairs: {source: Field; target: Field}[], raw: Record<string, unknown>, existing?: StoredRecord | null, expectedUpdatedAt?: string,
) {
  const values = {...raw}, trace: ReplacementTrace[] = [];
  for (const {source, target} of pairs) {
    const hasSource = Object.hasOwn(raw, source.key), hasTarget = Object.hasOwn(raw, target.key);
    if (!hasSource && !hasTarget) continue;
    const fromSource = hasSource ? integerValue(target, raw[source.key]) : undefined;
    const fromTarget = hasTarget ? integerValue(target, raw[target.key]) : undefined;
    if (hasSource && hasTarget && fromSource !== null && fromTarget !== null && fromSource !== fromTarget) throw new IntegerReplacementError("FIELD_REPLACEMENT_CONFLICT", "Los campos enviados contienen cantidades distintas. La operación se conserva: actualiza la definición y revisa la cantidad antes de volver a guardar.", 409);
    const applied = fromTarget ?? fromSource ?? null;
    const current = existing?.values.find(v => v.entityFieldId === target.id)?.integerValue ?? null;
    if (existing && applied !== current) {
      if (!expectedUpdatedAt || expectedUpdatedAt !== existing.updatedAt.toISOString()) throw new IntegerReplacementError("FIELD_REPLACEMENT_CONFLICT", "La cantidad vigente no puede reemplazarse sin una versión actual del registro. Recarga su lectura y revisa la operación conservada.", 409);
      const archived = existing.values.find(v => v.entityFieldId === source.id)?.textValue;
      // An unchanged archived value is not proof of an intentional canonical edit.
      if (hasSource && fromTarget == null && archived != null && integerValue(target, archived) === applied && current !== null) throw new IntegerReplacementError("FIELD_REPLACEMENT_CONFLICT", "El envío conserva un valor antiguo distinto de la cantidad vigente. Revisa el campo actual; no se aplicó ni descartó la operación.", 409);
    }
    delete values[source.key]; values[target.key] = applied;
    if (hasSource) trace.push({sourceFieldId: source.id, targetFieldId: target.id, received: raw[source.key] == null ? null : raw[source.key] as string | number, applied});
  }
  return { values, trace };
}
export function translateIntegerForm(pairs: {source: Field; target: Field}[], form: FormData, existing?: StoredRecord | null) {
  const raw: Record<string, unknown> = {};
  for (const {source, target} of pairs) for (const field of [source, target]) {
    const entries = form.getAll(fieldInputName(field.id));
    if (entries.length > 1) throw new FieldValidationError({[field.id]: ["Envía un único valor."]});
    if (entries.length) raw[field.key] = entries[0];
  }
  const translated = translateIntegerReplacement(pairs, raw, existing, String(form.get("expectedUpdatedAt") ?? ""));
  const next = new FormData(); for (const [key, value] of form.entries()) next.append(key, value);
  for (const {source, target} of pairs) {
    next.delete(fieldInputName(source.id));
    if (Object.hasOwn(translated.values, target.key)) next.set(fieldInputName(target.id), translated.values[target.key] == null ? "" : String(translated.values[target.key]));
  }
  return { formData: next, trace: translated.trace };
}
