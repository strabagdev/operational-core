import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import path from "node:path";
import type { Readable } from "node:stream";
import { createHash } from "node:crypto";
import { PANEL_REPORT_LIMITS, type PanelReport, type ReportCell } from "./panel-report-model";
import { formatPresentationDateTime } from "./presentation-time-zone";

export class PanelReportLimitError extends Error { readonly code="PANEL_REPORT_LIMIT"; }
export function safeReportText(value:string){return /^[\s\u0000-\u001f]*[=+\-@]/u.test(value)?"'"+value:value;}
export function reportIdentity(report:PanelReport){return createHash("sha256").update(JSON.stringify(report.tables.map(t=>[t.id,t.rows.map(r=>r.id)]))).digest("hex");}
function excelDate(value:string,zone?:string){if(!zone)return new Date(value+"T00:00:00.000Z");const date=new Date(value);const parts=new Intl.DateTimeFormat("en-GB",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(date);const n=(type:Intl.DateTimeFormatPartTypes)=>Number(parts.find(p=>p.type===type)?.value);return new Date(Date.UTC(n("year"),n("month")-1,n("day"),n("hour"),n("minute"),n("second"),date.getUTCMilliseconds()));}
function xlsxValue(c:ReportCell):ExcelJS.CellValue {if(c.value===null)return null;if(c.type==="DATE")return excelDate(String(c.value));if(c.type==="DATETIME")return excelDate(String(c.value),c.timeZone??"UTC");if(typeof c.value==="number"||typeof c.value==="boolean")return c.value;return safeReportText(String(c.value));}
export async function panelReportXlsx(report:PanelReport){
 const wb=new ExcelJS.Workbook();wb.creator="Opco";wb.created=new Date(report.cutUtc);wb.subject=reportIdentity(report);
 const summary=wb.addWorksheet("Resumen");summary.columns=[{width:32},{width:100},{width:90}];
 summary.addRows([[report.title,report.contract],["Período DATE (ambos extremos incluidos)",`${report.period.from} — ${report.period.to}`],["Corte",formatPresentationDateTime(new Date(report.cutUtc),report.timeZone)],["Corte UTC",report.cutUtc],["Alcance",report.notice],...report.filters.map(x=>["Filtro",x]),[],["Métrica","Valor","Alcance"]]);
 for(const m of report.metrics){const row=summary.addRow([m.label,m.cell?xlsxValue(m.cell):m.value??m.text,m.scope]);if(m.cell)row.getCell(2).numFmt=m.cell.type==="DATE"?"dd/mm/yyyy":"dd/mm/yyyy hh:mm:ss.000";}
 const names=new Set(["Resumen"]);
 for(const table of report.tables){let name=table.title.replace(/[\\/*?:[\]]/g," ").slice(0,26)||"Detalle";let n=1;while(names.has(name))name=table.title.slice(0,23)+" "+n++;names.add(name);
  const sheet=wb.addWorksheet(name);sheet.columns=table.columns.map(c=>({width:c.type==="DATETIME"?35:24}));
  sheet.addRow([table.title]);sheet.addRow([table.scope]);sheet.addRow(["Corte",formatPresentationDateTime(new Date(report.cutUtc),report.timeZone)]);sheet.addRow(["Filtros",table.filters.join(" · "),"Orden",table.order.join(" → ")]);
  const header=sheet.addRow(table.columns.map(c=>c.label+(c.timeZone?` · ${c.timeZone}`:"")));header.font={bold:true};header.height=30;
  for(const row of table.rows){const out=sheet.addRow(row.cells.map(xlsxValue));out.height=32;row.cells.forEach((c,i)=>{const cell=out.getCell(i+1);cell.numFmt=c.type==="DATE"?"dd/mm/yyyy":c.type==="DATETIME"?"dd/mm/yyyy hh:mm:ss.000":typeof cell.value==="number"?"0.###############":"@";if(c.type==="DATETIME"&&c.value)cell.note=`Original UTC: ${c.value}\nZona: ${c.timeZone}`;});}
  if(!table.rows.length)sheet.addRow(["Sin resultados para los filtros seleccionados."]);
  sheet.views=[{state:"frozen",ySplit:5}];sheet.autoFilter={from:{row:5,column:1},to:{row:5+table.rows.length,column:Math.max(1,table.columns.length)}};
  sheet.pageSetup={paperSize:9,orientation:"landscape",fitToPage:true,fitToWidth:1,fitToHeight:0,printTitlesRow:"1:5"};sheet.headerFooter={oddFooter:"Página &P de &N"};
 }
 wb.eachSheet(sheet=>sheet.eachRow(row=>{row.alignment={vertical:"top",wrapText:true};row.eachCell(cell=>{if(typeof cell.value==="string"){if(cell.value.length>32767)throw new PanelReportLimitError("Un texto supera la capacidad de una celda Excel. Reduce el alcance del informe.");cell.value=safeReportText(cell.value);}});}));
 return Buffer.from(await wb.xlsx.writeBuffer());
}
export async function panelReportPdf(report:PanelReport){
 const doc=new PDFDocument({size:"A4",layout:"landscape",margins:{top:32,left:32,right:32,bottom:38},bufferPages:true,info:{Title:report.title,Subject:reportIdentity(report),Author:"Opco"}}) as PDFKit.PDFDocument & Readable;
 doc.registerFont("Regular",path.join(process.cwd(),"public/report-fonts/regular.ttf"));doc.registerFont("Bold",path.join(process.cwd(),"public/report-fonts/bold.ttf"));
 const chunks:Buffer[]=[];let bytes=0;const complete=new Promise<Buffer>((resolve,reject)=>{doc.on("data",(b:Buffer)=>{bytes+=b.length;if(bytes>PANEL_REPORT_LIMITS.maxBytes)doc.destroy(new PanelReportLimitError("El PDF supera el tamaño permitido. Reduce el período."));else chunks.push(b);});doc.on("error",reject);doc.on("end",()=>resolve(Buffer.concat(chunks)));});
 let y=32;const width=doc.page.width-64,bottom=doc.page.height-42;
 const text=(value:string,size=9)=>{doc.font("Regular").fontSize(size);if(y+doc.heightOfString(value,{width})>bottom)throw new PanelReportLimitError("Un texto no cabe de forma legible en PDF. Revisa su configuración o solicita Excel.");doc.font("Regular").fontSize(size).fillColor("#183b4a").text(value,32,y,{width});y=doc.y+6;};
 const head=(section:string)=>{y=32;doc.font("Bold").fontSize(16).text(report.title,32,y,{width});y=doc.y+5;text(report.contract);text(`${report.period.from} — ${report.period.to} · DATE · extremos incluidos`);text(`Corte: ${formatPresentationDateTime(new Date(report.cutUtc),report.timeZone)}`);text(section,11);};
 const page=(section:string)=>{doc.addPage();if(doc.bufferedPageRange().count>PANEL_REPORT_LIMITS.maxPdfPages)throw new PanelReportLimitError(`El informe supera ${PANEL_REPORT_LIMITS.maxPdfPages} páginas PDF. Reduce el período.`);head(section);};
 try{
 head("Resumen");for(const filter of report.filters){if(y+30>bottom)page("Resumen · continuación");text(filter);}
 for(const metric of report.metrics){if(y+42>bottom)page("Resumen · continuación");text(`${metric.label}: ${metric.text}`,12);text(metric.scope);}
 if(y+45>bottom)page("Resumen · alcance");text(report.notice);
 for(const table of report.tables){
  if(!table.columns.length||table.columns.length>PANEL_REPORT_LIMITS.maxColumns)throw new PanelReportLimitError(`El PDF admite hasta ${PANEL_REPORT_LIMITS.maxColumns} columnas por tabla. Revisa los módulos del informe.`);
  page(table.title);text(table.scope);for(const filter of table.filters)text(filter);text(`Orden: ${table.order.join(" → ")}`);
  const weights=table.columns.map(c=>c.type==="DATETIME"?1.8:1);const sum=weights.reduce((a,b)=>a+b,0),widths=weights.map(w=>width*w/sum);
  const headers=()=>{doc.font("Bold").fontSize(9);const h=Math.max(28,...table.columns.map((c,i)=>doc.heightOfString(c.label+(c.timeZone?`\n${c.timeZone}`:""),{width:widths[i]-12})+12));if(y+h>bottom-25)throw new PanelReportLimitError("Los encabezados no caben de forma legible en PDF. Revisa las columnas.");let x=32;doc.rect(x,y,width,h).fill("#183b4a");doc.fillColor("white");table.columns.forEach((c,i)=>{doc.text(c.label+(c.timeZone?`\n${c.timeZone}`:""),x+6,y+6,{width:widths[i]-12,height:h-8});x+=widths[i];});y+=h;};headers();
  if(!table.rows.length)text("Sin resultados para los filtros seleccionados.");
  for(const [n,row]of table.rows.entries()){
   doc.font("Regular").fontSize(9);const h=Math.max(25,...row.cells.map((c,i)=>doc.heightOfString(c.text,{width:widths[i]-12})+12));
   if(h>bottom-205)throw new PanelReportLimitError("Una fila no cabe de forma legible en PDF. Reduce los textos o solicita Excel.");
   if(y+h>bottom){page(table.title+" · continuación");headers();}
   let x=32;if(n%2===0)doc.rect(x,y,width,h).fill("#edf3f6");doc.fillColor("#183b4a").font("Regular").fontSize(9);row.cells.forEach((c,i)=>{doc.text(c.text,x+6,y+6,{width:widths[i]-12,height:h-8});x+=widths[i];});y+=h;
  }
 }
 const count=doc.bufferedPageRange().count;for(let n=0;n<count;n++){doc.switchToPage(n);const old=doc.page.margins.bottom;doc.page.margins.bottom=0;doc.font("Regular").fontSize(8).fillColor("#4b6370").text(`Página ${n+1} de ${count}`,32,doc.page.height-23,{width,align:"right",lineBreak:false});doc.page.margins.bottom=old;}
 doc.end();return await complete;
 }catch(error){doc.destroy(error instanceof Error?error:new Error("PDF_FAILED"));await complete.catch(()=>{});throw error;}
}
