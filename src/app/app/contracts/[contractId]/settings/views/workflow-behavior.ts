import type { OperationIntegrity } from "@/lib/operation-integrity";
/** Presentation only. These values describe existing engine configuration; they are not a new policy. */
export type WorkflowBehaviorContext = {
  subjectLabel: string;
  dateLabel?: string;
  identityLabels?: string[];
  uniquenessMode: string;
  historyMode: string;
  repetitionPolicy?: string;
  operationalDay?: boolean;
};

export function describeWorkflowBehavior(context: WorkflowBehaviorContext, independent = false) {
  const grouped = context.uniquenessMode !== "none";
  const append = context.historyMode === "append" || !grouped;
  const dated = grouped && ["subject-date", "subject-date-fields"].includes(context.uniquenessMode);
  const names = [context.subjectLabel, ...(context.uniquenessMode === "subject-date-fields" ? context.identityLabels ?? [] : [])];
  const identity = grouped ? names.map(name => `«${name}»`).join(" + ") : "No se agrupan registros por coincidencia";
  const period = !dated ? "Sin restricción temporal de coincidencia" : context.operationalDay
    ? `Día operacional, según «${context.dateLabel ?? "campo de fecha configurado"}» y el calendario configurado`
    : `Fecha de «${context.dateLabel ?? "campo de fecha configurado"}»`;
  const scope = !dated ? "sin restricción temporal" : context.operationalDay
    ? `en cada día operacional de «${context.dateLabel ?? "campo de fecha configurado"}»`
    : `en cada fecha de «${context.dateLabel ?? "campo de fecha configurado"}»`;
  const matching = names.length === 1 ? `el mismo valor de ${identity}` : `la misma combinación de ${identity}`;
  const warning = context.repetitionPolicy === "MULTIPLE_WITH_WARNING";
  const goal = append || independent ? "independent" : "state";
  const registration = append ? "Crear un nuevo registro" : "Crear o actualizar cuando corresponda";
  const repetitions = append ? warning ? "Permitir con advertencia" : "Permitir" : "No crear otro registro automáticamente ante una coincidencia";
  const requiresCoincidenceChoice = grouped && !append;
  let summary = !grouped ? "Cada captura nueva crea un registro. No se agrupan capturas por igualdad de valores." : append
    ? `Se permiten varios registros para ${matching} ${scope}.`
    : `Se crea un registro si no existe una coincidencia para ${matching} ${scope}; si existe, se evalúa el registro actual.`;
  if (warning) summary += " Se solicitará confirmación para una repetición; sin conexión también se requiere confirmación.";
  if (requiresCoincidenceChoice) summary += independent
    ? " Cada captura conserva su intención y una coincidencia requiere resolución explícita, incluso cuando sus valores son iguales."
    : " Si los valores ya coinciden, se reconoce el resultado existente. Los cambios incompatibles requieren revisión explícita.";
  summary = (goal === "independent" ? "Se registran acciones independientes. " : "Se mantiene información actualizada. ") + summary;
  return { goal, registration, identity, period, repetitions, requiresCoincidenceChoice, summary };
}

/** Translate an explicit administrative choice only; never migrate a loaded configuration. */
export function chooseWorkflowGoal(context: WorkflowBehaviorContext, integrity: OperationIntegrity | undefined, goal: "state" | "independent") {
  if (goal === "state" && context.uniquenessMode === "none") return undefined;
  const current = describeWorkflowBehavior(context, integrity?.semantics === "FACT");
  if (current.goal === goal) return {historyMode:context.historyMode,repetitionPolicy:context.repetitionPolicy,integrity};
  if (goal === "independent") return {historyMode:context.historyMode,repetitionPolicy:context.repetitionPolicy,integrity:{version:1,semantics:"FACT",allowAdditionalResolution:false,...(integrity?.presentation?{presentation:integrity.presentation}:{})} as OperationIntegrity};
  return {historyMode:"update-current",repetitionPolicy:context.repetitionPolicy === undefined ? undefined : "ONE_PER_DAY",integrity:integrity?.semantics === "FACT" ? {version:1,semantics:"STATE"} as OperationIntegrity : integrity};
}
