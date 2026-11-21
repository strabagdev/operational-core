"use client";
import { useId, useState } from "react";
/** Uses the ordinary AppView form and existing JSON persistence. */
export function TransitionNoticeEditor({ value, errors }: { value: string; errors?: string[] }) {
  const id = useId();
  let initial: { text?: string; startsAt?: string; endsAt?: string } = {};
  try { initial = value ? JSON.parse(value) : {}; } catch { /* Normal form errors remain visible. */ }
  const [enabled, setEnabled] = useState(Boolean(value));
  const [text, setText] = useState(initial.text ?? "");
  const [startsAt, setStartsAt] = useState((initial.startsAt ?? "").replace(/Z$/, ""));
  const [endsAt, setEndsAt] = useState((initial.endsAt ?? "").replace(/Z$/, ""));
  const data = enabled ? JSON.stringify({ version: 1, text, startsAt: utcInput(startsAt), endsAt: utcInput(endsAt) }) : "";
  const input = "min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return <fieldset className="grid gap-3 rounded-md border border-border p-4" aria-describedby={`${id}-help`}>
    <legend className="px-1 text-sm font-semibold">Aviso de transición (opcional)</legend>
    <input type="hidden" name="transitionNotice" value={data}/>
    <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)}/>Mostrar aviso en el sector de comunicaciones</label>
    <p id={`${id}-help`} className="text-sm text-muted-foreground">Sólo presentación. El inicio está incluido y el fin excluido. Las horas se ingresan en UTC; no cambian el calendario, los registros ni los pendientes.</p>
    {enabled ? <>
      <label className="grid gap-2 text-sm">Texto del aviso<textarea className={input} value={text} maxLength={1000} required rows={3} onChange={e => setText(e.target.value)}/></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-2 text-sm">Vigente desde (UTC)<input className={input} type="datetime-local" step="0.001" value={startsAt} required onChange={e => setStartsAt(e.target.value)}/></label>
        <label className="grid gap-2 text-sm">Vigente hasta (UTC)<input className={input} type="datetime-local" step="0.001" value={endsAt} required onChange={e => setEndsAt(e.target.value)}/></label>
      </div>
    </> : null}
    {errors?.map(error => <p key={error} role="alert" className="text-sm text-destructive">{error}</p>)}
  </fieldset>;
}
function utcInput(value: string) {
  if (!value) return "";
  try { return new Date(value + "Z").toISOString(); } catch { return value; }
}
