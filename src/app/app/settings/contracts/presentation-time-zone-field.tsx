"use client";
import { useId, useState } from "react";
import { formatPresentationDateTime, resolvePresentationTimeZone, validPresentationTimeZone } from "@/lib/presentation-time-zone";

export function PresentationTimeZoneField({initialValue,previewInstant,timeZones}:{initialValue?:string;previewInstant:string;timeZones:string[]}) {
  const id=useId();
  const [zone,setZone]=useState(initialValue ?? "UTC");
  const valid=validPresentationTimeZone(zone);
  const preview=valid?formatPresentationDateTime(new Date(previewInstant),zone):null;
  return <fieldset className="grid gap-2 rounded-md border border-border p-3">
    <legend className="px-1 text-sm font-medium">Fechas y horas de Core</legend>
    <label htmlFor={id} className="text-sm font-medium">Zona de presentación del contrato</label>
    <input id={id} name="presentationTimeZone" list={`${id}-zones`} value={zone} onChange={e=>{const value=e.target.value;e.target.setCustomValidity(validPresentationTimeZone(value)?"":"Elige UTC o una zona IANA válida.");setZone(value);}} required aria-invalid={!valid} aria-describedby={`${id}-scope ${id}-preview`} autoComplete="off" spellCheck={false} className="min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" placeholder="Área/Ciudad"/>
    <datalist id={`${id}-zones`}>{[...new Set([resolvePresentationTimeZone(initialValue),...timeZones])].map(value=><option key={value} value={value}/>)}</datalist>
    <p id={`${id}-scope`} className="text-xs text-muted-foreground">Se usa en consultas de Core para Creado, Actualizado y DATETIME. No cambia los instantes guardados, DATE, el calendario operativo ni las zonas de Attendance/PANEL. Los campos de edición conservan sus valores UTC.</p>
    <p id={`${id}-preview`} aria-live="polite" className="break-words text-sm">{preview?`Vista previa: ${preview}`:"Elige UTC o una zona IANA válida."}</p>
    <p className="break-all text-xs text-muted-foreground">Mismo instante UTC: {previewInstant}</p>
  </fieldset>;
}
