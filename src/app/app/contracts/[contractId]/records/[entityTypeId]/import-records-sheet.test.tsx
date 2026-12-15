import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ENTITY_IMPORT_LIMITS } from "@/lib/entity-import-limits";

import {
  canConfirmImport,
  ImportButtons,
  importValidationSummary,
  selectedImportFileError,
  settleImportRequest,
} from "./import-records-sheet";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock("../actions", () => ({
  importEntityRecordsAction: vi.fn(),
}));

describe("ImportRecordsSheet request state", () => {
  it("rejects a file above 5 MiB before submission", () => {
    const file = new File([new Uint8Array(ENTITY_IMPORT_LIMITS.maxFileSizeBytes + 1)], "datos.xlsx");

    expect(selectedImportFileError(file)).toBe("El archivo no puede superar 5 MB.");
  });

  it("ends validation loading and allows a successful retry when the action rejects", async () => {
    const pending: boolean[] = [];

    const rejected = await settleImportRequest({
      intent: "validate",
      request: async () => {
        throw new Error("request body rejected");
      },
      setPending: (value) => pending.push(value),
    });

    expect(rejected).toEqual({
      status: "error",
      message: "No fue posible validar el archivo. Inténtalo nuevamente.",
    });

    const retried = await settleImportRequest({
      intent: "validate",
      request: async () => ({ status: "valid", message: "Archivo validado correctamente." }),
      setPending: (value) => pending.push(value),
    });

    expect(retried.status).toBe("valid");
    expect(pending).toEqual([true, false, true, false]);
  });

  it("builds the visible summary from a successful validation response", async () => {
    const pending: boolean[] = [];

    const result = await settleImportRequest({
      intent: "validate",
      request: async () => ({
        status: "valid",
        message: "Archivo validado correctamente.",
        rowsRead: 5,
        validRows: 5,
        createdCount: 2,
        updatedCount: 1,
        unchangedCount: 2,
        errorRows: 0,
      }),
      setPending: (value) => pending.push(value),
    });

    expect(importValidationSummary(result)).toEqual([
      { label: "Registros leídos", value: 5 },
      { label: "Nuevos", value: 2 },
      { label: "Actualizaciones reales", value: 1 },
      { label: "Sin cambios", value: 2 },
      { label: "Errores", value: 0 },
    ]);
    expect(pending).toEqual([true, false]);
  });
});


describe("Excel import confirmation", () => {
  it("disables confirmation for an unchanged file", () => {
    expect(canConfirmImport({ status: "valid", createdCount: 0, updatedCount: 0, unchangedCount: 42 })).toBe(false);
    const html = renderToStaticMarkup(<ImportButtons createdCount={0} updatedCount={0} isPending={false} isValid />);
    expect(html).toContain('disabled=""');
    expect(html).toContain("Sin cambios que importar");
    expect(html).not.toContain("Actualizar 42");
  });

  it.each([[2, 0], [0, 1], [1, 1]])("enables only the actual creates/updates (%i/%i)", (createdCount, updatedCount) => {
    expect(canConfirmImport({ status: "valid", createdCount, updatedCount, unchangedCount: 42 })).toBe(true);
    const html = renderToStaticMarkup(<ImportButtons createdCount={createdCount} updatedCount={updatedCount} isPending={false} isValid />);
    expect(html).not.toContain('disabled=""');
    if (updatedCount) expect(html).toMatch(/actualizar 1|Actualizar 1/);
    expect(html).not.toContain("42");
  });

  it.each(["idle", "error", "success"] as const)("cannot confirm a %s preview", status => {
    expect(canConfirmImport({ status, createdCount: 1, updatedCount: 1 })).toBe(false);
  });

  it("blocks a mixed file with errors and preserves the five row counters", () => {
    const state = { status: "error" as const, rowsRead: 5, createdCount: 1, updatedCount: 1, unchangedCount: 1, errorRows: 2 };
    expect(canConfirmImport(state)).toBe(false);
    expect(importValidationSummary(state)?.map(item => item.value)).toEqual([5, 1, 1, 1, 2]);
    const html = renderToStaticMarkup(<ImportButtons createdCount={1} updatedCount={1} isPending={false} isValid={false} />);
    expect(html).toContain('value="validate"');
    expect(html).not.toContain('value="import"');
  });

  it("keeps confirmation disabled while the request is pending", () => {
    const html = renderToStaticMarkup(<ImportButtons createdCount={1} updatedCount={0} isPending isValid />);
    expect(html).toContain('disabled=""');
  });
});
