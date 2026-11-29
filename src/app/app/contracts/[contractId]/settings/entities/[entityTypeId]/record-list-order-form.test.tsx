import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RecordListOrderForm } from "./record-list-order-form";

const fields = [{ id: "date-id", name: "Día sintético" }, { id: "instant-id", name: "Instante sintético" }];
describe("shared list order editor", () => {
  it("opens without changing the default and describes scope and nulls", () => {
    const html = renderToStaticMarkup(<RecordListOrderForm action={() => undefined} fields={fields} initialConfig={null} />);
    expect(html).toContain('name="recordListConfig"'); expect(html).toContain('value="null"');
    expect(html).toContain("Sin criterios"); expect(html).toContain("valores nulos quedan al final");
  });
  it("uses ordered IDs, offers directions/reordering and preserves unavailable selections for explicit review", () => {
    const config = { version: 1, sort: [{ fieldId: "date-id", direction: "desc" }, { fieldId: "missing-id", direction: "asc" }] };
    const html = renderToStaticMarkup(<RecordListOrderForm action={() => undefined} fields={fields} initialConfig={config} />);
    expect(html).toContain("Campo del criterio 1"); expect(html).toContain("Dirección del criterio 2");
    expect(html).toContain("Subir criterio 2"); expect(html).toContain("Quitar criterio 1");
    expect(html).toContain("Campo no disponible"); expect(html).toContain("missing-id");
    expect(html).toContain("Guardar orden predeterminado");
  });
});
