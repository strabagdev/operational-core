"use client";
import { useState } from "react";
import { parseOperationIntegrity, type OperationIntegrity } from "@/lib/operation-integrity";

export function OperationIntegrityEditor({ initial }: {initial?: OperationIntegrity}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  function update(next: OperationIntegrity) {
    try { parseOperationIntegrity(next); setValue(next); setError(null); }
    catch { setError("Revisa la configuración de integridad."); }
  }
  return <fieldset className="grid gap-3 rounded-md border p-4">
    <legend>Identidad de las operaciones</legend>
    <input type="hidden" name="operationIntegrity" value={value ? JSON.stringify(value) : ""} />
    <label className="grid gap-2">Semántica
      <select value={value?.semantics ?? "STATE"} onChange={event => update({version:1, semantics:event.target.value as "STATE" | "FACT", ...(event.target.value === "FACT" ? {allowAdditionalResolution:value?.allowAdditionalResolution ?? false,presentation:value?.presentation} : {})})} className="min-h-11 rounded border p-2">
        <option value="STATE">Establecer un estado (comportamiento anterior)</option>
        <option value="FACT">Registrar un hecho operacional independiente</option>
      </select>
    </label>
    <p className="text-sm text-muted-foreground">Los hechos conservan su procedencia aunque coincidan sus valores. Activa esta semántica después de actualizar los dispositivos compatibles.</p>
    {value?.semantics === "FACT" ? <>
      <label><input type="checkbox" checked={value.allowAdditionalResolution === true} onChange={event => update({...value,allowAdditionalResolution:event.target.checked})} /> Permitir que el autor confirme una operación adicional vinculada a su conflicto</label>
      {([['title','Título del conflicto'],['description','Explicación'],['question','Pregunta operacional'],['confirmLabel','Acción para confirmar'],['discardLabel','Acción para descartar']] as const).map(([key,label]) => <label className="grid gap-1" key={key}>{label}<input maxLength={400} value={value.presentation?.[key] ?? ""} onChange={event => { const presentation={...value.presentation}; if(event.target.value.trim())presentation[key]=event.target.value;else delete presentation[key];update({...value,presentation}); }} className="min-h-11 rounded border p-2" /></label>)}
    </> : null}
    {error ? <p role="alert">{error}</p> : null}
  </fieldset>;
}
