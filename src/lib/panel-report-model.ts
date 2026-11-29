export type ReportCell = { type: string; value: string | number | boolean | null; text: string; timeZone?: string };
export type ReportTable = { id: string; title: string; scope: string; filters: string[]; order: string[]; columns: { id: string; label: string; type: string; timeZone?: string }[]; rows: {id:string; cells:ReportCell[]}[] };
export type PanelReport = { version:1; id:string; appViewId:string; revision:string; title:string; contract:string; cutUtc:string; timeZone:string; period:{from:string;to:string}; filters:string[]; notice:string; metrics:{id:string;label:string;value:number|string|null;text:string;scope:string;cell?:ReportCell}[]; tables:ReportTable[] };
export type PanelReportPacket = { report:PanelReport; files:{format:"XLSX"|"PDF";name:string;mime:string;base64:string;sha256:string}[] };
/** Transport/memory limits are visible before generation. Measured evidence accompanies the candidate. */
export const PANEL_REPORT_LIMITS = { maxRows:2000, maxSourceRows:10000, maxPdfPages:250, maxBytes:20*1024*1024, maxColumns:10 } as const;
export const PANEL_REPORT_NOTICE="Información recibida, confirmada y visible en Core al corte. No certifica que todos los dispositivos hayan sincronizado.";
