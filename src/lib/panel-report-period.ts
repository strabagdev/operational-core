import { dateOnlyToUtcDate } from "./date-only";
/** Civil DATE bounds, inclusive; never a capture/receipt timestamp or a 24h local-time interval. */
export function panelDateRange(value: unknown): {from:string;to:string} {
 const range=typeof value==="string"?{from:value,to:value}:value;
 if(!range||typeof range!=="object"||!("from" in range)||!("to" in range)||typeof range.from!=="string"||typeof range.to!=="string"||!dateOnlyToUtcDate(range.from)||!dateOnlyToUtcDate(range.to)||range.from>range.to)throw new Error("PANEL_DATE_RANGE_INVALID");
 return {from:range.from,to:range.to};
}

/** Half-open SQL interval implements inclusive civil DATE endpoints, including a legacy DATE stored with a non-midnight time. */
export function panelDateBounds(value:unknown){const range=panelDateRange(value),gte=dateOnlyToUtcDate(range.from)!,lt=dateOnlyToUtcDate(range.to)!;lt.setUTCDate(lt.getUTCDate()+1);return {gte,lt};}
