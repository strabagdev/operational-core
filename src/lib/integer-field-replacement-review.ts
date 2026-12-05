import type { EntityField, FieldOption } from "@prisma/client";

type ReviewField = EntityField & {
  options: Pick<FieldOption, "id" | "label" | "value" | "sortOrder" | "isActive">[];
};

/** One representation for the rendered review and the locked database reread. */
function fieldDefinition(field: ReviewField) {
  return {
    id: field.id, entityTypeId: field.entityTypeId, key: field.key, name: field.name,
    description: field.description, type: field.type, required: field.required,
    isUnique: field.isUnique, searchable: field.searchable, multiple: field.multiple,
    sortOrder: field.sortOrder, config: field.config, isActive: field.isActive,
    createdAt: field.createdAt.toISOString(), updatedAt: field.updatedAt.toISOString(),
    options: field.options.map(({ id, label, value, sortOrder, isActive }) =>
      ({ id, label, value, sortOrder, isActive })).sort((a, b) => a.id.localeCompare(b.id)),
  };
}

export function integerReplacementReview(contractId: string, entityTypeId: string, fields: ReviewField[]) {
  return { version: 1 as const, contractId, entityTypeId, fields: fields.filter(field => field.type === "TEXT" || field.type === "INTEGER").map(fieldDefinition) };
}
export type IntegerReplacementReview = ReturnType<typeof integerReplacementReview>;

const labels: Record<string, string> = {
  id: "identidad", entityTypeId: "entidad", key: "clave", name: "nombre",
  description: "descripción", type: "tipo", required: "obligatoriedad",
  isUnique: "unicidad", searchable: "búsqueda", multiple: "multiplicidad",
  sortOrder: "orden", config: "configuración", isActive: "actividad",
  createdAt: "fecha de creación", updatedAt: "revisión", options: "opciones",
};
const canonical = (value: unknown) => JSON.stringify(value, (_key, item) =>
  item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);

/** Missing/stale reviews fail closed. Never refresh the expectation here. */
export function compareIntegerReplacementReview(
  expected: IntegerReplacementReview | undefined,
  selection: { contractId: string; entityTypeId: string; sourceFieldId: string; canonicalFieldId: string },
  fields: ReviewField[],
): { code: string; message: string } | null {
  const changed = (message: string) => ({ code: "FIELD_DEFINITION_CHANGED", message: `${message} No se guardó ningún cambio. Revisa la definición y vuelve a confirmar.` });
  if (expected?.version !== 1 || expected.contractId !== selection.contractId ||
      expected.entityTypeId !== selection.entityTypeId || !Array.isArray(expected.fields)) {
    return changed("No se conserva una definición revisada válida para esta entidad.");
  }
  const differences: string[] = [];
  for (const [id, role] of [[selection.sourceFieldId, "campo anterior"], [selection.canonicalFieldId, "campo numérico"]]) {
    const reviewed = expected.fields.filter(field => field?.id === id);
    if (reviewed.length !== 1 || reviewed[0].entityTypeId !== selection.entityTypeId) {
      return { code: "INVALID_INTEGER_REPLACEMENT", message: "Selecciona dos campos de la entidad y definición revisadas. No se guardó ningún cambio." };
    }
    const current = fields.find(field => field.id === id);
    if (!current) { differences.push(`El ${role} ya no está disponible`); continue; }
    const actual = fieldDefinition(current);
    const keys = [...new Set([...Object.keys(reviewed[0]), ...Object.keys(actual)])];
    const properties = keys.filter(key => canonical(reviewed[0][key as keyof typeof actual]) !== canonical(actual[key as keyof typeof actual]));
    if (properties.length) differences.push(`Cambió el ${role} «${actual.name}»: ${properties.map(key => labels[key] ?? "definición").join(", ")}`);
  }
  return differences.length ? changed(differences.join(". ") + ".") : null;
}
