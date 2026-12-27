"use client";
import { useState } from "react";
import { parseOperationIntegrity, type OperationIntegrity } from "@/lib/operation-integrity";
import { describeWorkflowBehavior, type WorkflowBehaviorContext } from "./workflow-behavior";

export function OperationIntegrityEditor({ initial, context, value: controlledValue, onChange }: {initial?: OperationIntegrity; context?: WorkflowBehaviorContext; value?: OperationIntegrity; onChange?: (value:OperationIntegrity)=>void}) {
  const [localValue, setLocalValue] = useState(initial);
  const value = onChange ? controlledValue : localValue;
  const [error, setError] = useState<string | null>(null);
  const behavior = describeWorkflowBehavior(context ?? { subjectLabel: "campo de relación configurado", uniquenessMode: "subject", historyMode: "update-current" }, value?.semantics === "FACT");
  function update(next: OperationIntegrity) {
    try { parseOperationIntegrity(next); (onChange ?? setLocalValue)(next); setError(null); }
    catch { setError("Revisa la configuración de integridad."); }
  }
  return <fieldset className="grid gap-3 rounded-md border p-4">
    <legend>Resolución y resultado</legend>
    <input type="hidden" name="operationIntegrity" value={value ? JSON.stringify(value) : ""} />
    {behavior.requiresCoincidenceChoice && value?.semantics === "FACT" ? <>
      <p>Las coincidencias conservan cada intención para revisión, incluso con valores iguales. Esta protección requiere clientes compatibles.</p>
      <label><input type="checkbox" checked={value.allowAdditionalResolution === true} onChange={event => update({...value,allowAdditionalResolution:event.target.checked})} /> Permitir que el autor confirme un registro adicional vinculado al conflicto</label>
      {([['title','Título del conflicto'],['description','Explicación'],['question','Pregunta para resolver'],['confirmLabel','Acción para confirmar'],['discardLabel','Acción para descartar']] as const).map(([key,label]) => <label className="grid gap-1" key={key}>{label}<input maxLength={400} value={value.presentation?.[key] ?? ""} onChange={event => { const presentation={...value.presentation}; if(event.target.value.trim())presentation[key]=event.target.value;else delete presentation[key];update({...value,presentation}); }} className="min-h-11 rounded border p-2" /></label>)}
    </> : null}
    <div aria-live="polite" data-workflow-behavior-summary><h3 className="font-medium">¿Qué ocurrirá?</h3><p>{behavior.summary}{behavior.requiresCoincidenceChoice && value?.semantics === "FACT" && value.allowAdditionalResolution === true ? " Se permite confirmar un registro adicional únicamente mediante la resolución explícita habilitada." : ""}</p></div>
    {error ? <p role="alert">{error}</p> : null}
  </fieldset>;
}
