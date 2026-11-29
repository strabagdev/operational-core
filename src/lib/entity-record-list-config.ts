import type { EntityFieldType } from "@prisma/client";
import { z } from "zod";

export const sortableRecordFieldTypes = new Set<EntityFieldType>([
  "TEXT", "TEXTAREA", "EMAIL", "PHONE", "URL", "INTEGER", "DECIMAL",
  "MONEY", "DATE", "DATETIME", "TIME", "BOOLEAN", "SELECT",
]);

const criterion = z.object({
  fieldId: z.string().trim().min(1),
  direction: z.enum(["asc", "desc"]),
}).strict();
const schema = z.object({ version: z.literal(1), sort: z.array(criterion) }).strict();
export type EntityRecordListConfig = z.infer<typeof schema>;
export type SortableRecordField = { id: string; type: EntityFieldType; isActive: boolean; multiple: boolean };

class RecordListConfigError extends Error {
  name = "UserFacingError";
}

export function isSortableRecordField(field: SortableRecordField) {
  return field.isActive && !field.multiple && sortableRecordFieldTypes.has(field.type);
}

export function parseEntityRecordListConfig(value: unknown): EntityRecordListConfig | null {
  if (value == null) return null;
  const result = schema.safeParse(value);
  if (!result.success || new Set(result.data.sort.map(item => item.fieldId)).size !== result.data.sort.length) {
    throw new RecordListConfigError("El orden del listado debe contener campos distintos y direcciones válidas.");
  }
  return result.data.sort.length ? result.data : null;
}

/** Receives the same visible/primary candidates as the existing web sorter. */
export function validateEntityRecordListConfig(value: unknown, fields: SortableRecordField[]) {
  const config = parseEntityRecordListConfig(value);
  if (config?.sort.some(item => !fields.some(field => field.id === item.fieldId && isSortableRecordField(field)))) {
    throw new RecordListConfigError("Revisa el orden del listado: hay un campo eliminado, inactivo, no visible o incompatible.");
  }
  return config;
}
