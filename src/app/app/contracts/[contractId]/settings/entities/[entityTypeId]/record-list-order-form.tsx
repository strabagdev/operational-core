"use client";

import { useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { parseEntityRecordListConfig } from "@/lib/entity-record-list-config";

type Criterion = { fieldId: string; direction: "asc" | "desc"; key: number };

export function RecordListOrderForm({ action, fields, initialConfig }: {
  action: (formData: FormData) => void | Promise<void>;
  fields: Array<{ id: string; name: string }>;
  initialConfig: unknown;
}) {
  let initial: ReturnType<typeof parseEntityRecordListConfig> = null;
  let invalid = false;
  try { initial = parseEntityRecordListConfig(initialConfig); } catch { invalid = true; }
  const [rows, setRows] = useState<Criterion[]>(() => initial?.sort.map((item, key) => ({ ...item, key })) ?? []);
  const sequence = useRef(rows.length);
  const payload = rows.length ? { version: 1, sort: rows.map(({ fieldId, direction }) => ({ fieldId, direction })) } : null;
  const move = (index: number, step: number) => setRows(current => {
    const next = [...current]; [next[index], next[index + step]] = [next[index + step], next[index]]; return next;
  });
  return <form action={action} className="grid gap-3">
    <p className="text-sm text-muted-foreground">Orden compartido de este listado web. Los criterios se aplican de arriba abajo antes de paginar. Los valores nulos quedan al final; ID ascendente desempata.</p>
    {invalid ? <p role="alert">La configuración guardada no es válida. Define los criterios o guarda sin criterios para restablecer el orden original.</p> : null}
    <input name="recordListConfig" type="hidden" value={JSON.stringify(payload)} />
    {rows.map((row, index) => <div className="flex flex-wrap items-end gap-2" key={row.key}>
      <label className="grid min-w-44 flex-1 gap-1 text-sm">Campo del criterio {index + 1}
        <select aria-label={`Campo del criterio ${index + 1}`} className="h-10 rounded border px-2" required value={row.fieldId}
          onChange={event => setRows(current => current.map(item => item.key === row.key ? { ...item, fieldId: event.target.value } : item))}>
          <option value="">Selecciona un campo</option>
          {row.fieldId && !fields.some(field => field.id === row.fieldId) ? <option value={row.fieldId}>Campo no disponible: revisa este criterio</option> : null}
          {fields.map(field => <option disabled={rows.some(item => item.key !== row.key && item.fieldId === field.id)} key={field.id} value={field.id}>{field.name}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm">Dirección del criterio {index + 1}
        <select aria-label={`Dirección del criterio ${index + 1}`} className="h-10 rounded border px-2" value={row.direction}
          onChange={event => setRows(current => current.map(item => item.key === row.key ? { ...item, direction: event.target.value as "asc" | "desc" } : item))}>
          <option value="asc">Ascendente</option><option value="desc">Descendente</option>
        </select>
      </label>
      <Button aria-label={`Subir criterio ${index + 1}`} disabled={index === 0} onClick={() => move(index, -1)} type="button" variant="outline">Subir</Button>
      <Button aria-label={`Bajar criterio ${index + 1}`} disabled={index === rows.length - 1} onClick={() => move(index, 1)} type="button" variant="outline">Bajar</Button>
      <Button aria-label={`Quitar criterio ${index + 1}`} onClick={() => setRows(current => current.filter(item => item.key !== row.key))} type="button" variant="outline">Quitar</Button>
    </div>)}
    {!rows.length ? <p className="text-sm">Sin criterios: se conserva creación descendente e ID descendente.</p> : null}
    <div className="flex flex-wrap gap-2">
      <Button disabled={rows.length >= fields.length} onClick={() => {
        const key = sequence.current++;
        setRows(current => [...current, { fieldId: "", direction: "desc", key }]);
      }} type="button" variant="outline">Añadir criterio</Button>
      <Submit />
    </div>
  </form>;
}

function Submit() {
  const { pending } = useFormStatus();
  return <Button disabled={pending} type="submit">{pending ? "Guardando…" : "Guardar orden predeterminado"}</Button>;
}
