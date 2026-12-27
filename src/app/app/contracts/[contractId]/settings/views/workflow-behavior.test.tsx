import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AppViewForm } from "./app-view-form";
import { OperationIntegrityEditor } from "./operation-integrity-editor";
import { chooseWorkflowGoal, describeWorkflowBehavior, type WorkflowBehaviorContext } from "./workflow-behavior";
import { getAppViewInput, parseAppViewConfig, type AppViewInput, type AttendanceWorkflowConfig, type StateUpdateWorkflowConfig } from "@/lib/app-views";
import { attendanceStateUpdateConfig } from "@/lib/state-update-workflow";

const context: WorkflowBehaviorContext = {subjectLabel:"Equipo",dateLabel:"Fecha de inspección",uniquenessMode:"subject-date",historyMode:"update-current"};
const fields = [
  {id:"relation",key:"equipment",name:"Equipo",type:"RELATION",isActive:true,options:[],config:{relationKind:"ONE",targetEntityTypeId:"source"}},
  {id:"date",key:"date",name:"Fecha de inspección",type:"DATE",isActive:true,options:[]},
  {id:"status",key:"status",name:"Condición",type:"SELECT",isActive:true,options:[{id:"ok",label:"Disponible",value:"OK",isActive:true}]},
  {id:"location",key:"location",name:"Bodega",type:"SELECT",isActive:true,options:[{id:"north",label:"Norte",value:"N",isActive:true}]},
];
const entities=[{id:"source",name:"Equipos",fields:[]},{id:"target",name:"Inspecciones",fields}];
function form(config: AppViewInput["config"]) {
  return renderToStaticMarkup(<AppViewForm action={async()=>({success:true})} submitLabel="Guardar" entityTypes={entities}
    initialValues={{name:"Experiencia sintética",slug:"synthetic",sortOrder:0,active:true,type:"WORKFLOW",config}}/>);
}
const decode=(value:string)=>value.replace(/&quot;/g,'"').replace(/&#x27;|&#39;/g,"'").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&amp;/g,"&");
function attrs(text:string){return Object.fromEntries([...text.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)].map(m=>[m[1],decode(m[2]??"")]));}
function submitted(html:string){
 const data=new FormData();
 for(const match of html.matchAll(/<input\b([^>]*)>/g)){
  const a=attrs(match[1]);if(!a.name||"disabled"in a||["button","submit"].includes(a.type))continue;
  if(["checkbox","radio"].includes(a.type)&&!("checked"in a))continue;
  data.append(a.name,a.value??"on");
 }
 for(const match of html.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/g)){
  const a=attrs(match[1]);if(!a.name||"disabled"in a)continue;
  const opts=[...match[2].matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/g)].map(o=>attrs(o[1]));
  const chosen=opts.find(o=>"selected"in o)??opts[0];if(chosen)data.append(a.name,chosen.value??"");
 }
 return data;
}
const preset: AttendanceWorkflowConfig={type:"WORKFLOW",workflowKey:"attendance",sourceEntityTypeId:"source",targetEntityTypeId:"target",personFieldId:"relation",dateFieldId:"date",statusFieldId:"status",defaultCheckInOptionId:"ok",contextFieldIds:[]};
const generic: StateUpdateWorkflowConfig={type:"WORKFLOW",workflowKey:"state-update",sourceEntityTypeId:"source",targetEntityTypeId:"target",subjectFieldId:"relation",dateFieldId:"date",stateFields:[{fieldId:"status",required:true}],extraFieldIds:[],uniqueness:{mode:"subject-date"},historyMode:"update-current"};

describe("generic experience behavior presentation",()=>{
 it("uses configured names without assuming people or a daily business",()=>{
  const result=describeWorkflowBehavior({...context,uniquenessMode:"subject-date-fields",identityLabels:["Bodega"]});
  expect(result.identity).toBe("«Equipo» + «Bodega»");expect(result.summary).toContain("Fecha de inspección");
  expect(result.summary).not.toMatch(/persona|asistencia|colaci[oó]n/i);
 });
 it("updates the summary from effective identity, date, period and registration inputs",()=>{
  const base=describeWorkflowBehavior(context);
  const next=describeWorkflowBehavior({...context,subjectLabel:"Material",dateLabel:"Fecha de movimiento",operationalDay:true,historyMode:"append"});
  expect(base.summary).not.toContain("Material");expect(next.summary).toContain("Material");expect(next.summary).toContain("día operacional");expect(next.summary).toContain("Fecha de movimiento");
  expect(next.requiresCoincidenceChoice).toBe(false);
 });
 it("keeps ungrouped registration fixed even for a legacy update-current declaration",()=>{
  const result=describeWorkflowBehavior({...context,uniquenessMode:"none"});expect(result.registration).toBe("Crear un nuevo registro");expect(result.requiresCoincidenceChoice).toBe(false);expect(result.summary).not.toContain("Equipo");
 });
 it("does not offer a temporal identity when the destination has no date capability",()=>{
  const html=renderToStaticMarkup(<AppViewForm action={async()=>({success:true})} submitLabel="Guardar" entityTypes={[entities[0],{...entities[1],fields:fields.filter(field=>field.type!=="DATE")}]} initialValues={{name:"Sin fecha",slug:"no-date",sortOrder:0,active:true,type:"WORKFLOW",config:{...generic,dateFieldId:undefined,uniqueness:{mode:"subject"}}}}/>);
  expect(html).not.toContain('value="subject-date"');expect(html).not.toContain('value="subject-date-fields"');expect(html).toContain("Sin restricción temporal de coincidencia");
 });
 it("does not invent warning support for a generic append workflow",()=>{
  expect(describeWorkflowBehavior({...context,historyMode:"append"}).repetitions).toBe("Permitir");
 });
 it("preserves MULTIPLE_WITH_WARNING, explicit STATE and append through the rendered form",()=>{
  const config={...preset,repetitionPolicy:"MULTIPLE_WITH_WARNING",operationIntegrity:{version:1,semantics:"STATE"}} as const;
  const html=form(config);const data=submitted(html);expect(data.getAll("repetitionPolicy")).toEqual(["MULTIPLE_WITH_WARNING"]);
  const parsed=parseAppViewConfig({type:"WORKFLOW",config:JSON.parse(JSON.stringify(getAppViewInput(data).rawConfig))});
  expect(parsed).toMatchObject({operationIntegrity:{version:1,semantics:"STATE"},repetitionPolicy:"MULTIPLE_WITH_WARNING"});
  if(parsed.type!=="WORKFLOW"||parsed.workflowKey!=="attendance")throw Error("Unexpected workflow");
  expect(attendanceStateUpdateConfig(parsed)).toMatchObject({historyMode:"append",uniqueness:{mode:"subject-date"},operationIntegrity:{version:1,semantics:"STATE"}});
  expect(html).toContain("sin conexión también se requiere confirmación");
  expect(html).toContain("Registrar acciones independientes");expect(html).not.toContain("¿Cómo se registran los datos?");
 });
 it("does not turn an absent integrity declaration into an explicit migration",()=>{
  const data=submitted(form({...preset,repetitionPolicy:"MULTIPLE"}));expect(data.get("operationIntegrity")).toBe("");
  expect(JSON.parse(JSON.stringify(parseAppViewConfig({type:"WORKFLOW",config:JSON.parse(JSON.stringify(getAppViewInput(data).rawConfig))})))).not.toHaveProperty("operationIntegrity");
 });
 it("retains FACT presentation and exception permission when the choice is irrelevant to append",()=>{
  const initial={version:1,semantics:"FACT",allowAdditionalResolution:true,presentation:{title:"Revisar registro"}} as const;
  const html=renderToStaticMarkup(<OperationIntegrityEditor initial={initial} context={{...context,historyMode:"append"}}/>);
  expect(JSON.parse(String(submitted(html).get("operationIntegrity")))).toEqual(initial);
  expect(html).not.toContain("<select");expect(html).not.toContain("Permitir que el autor");
 });
 it("shows distinct coincidence decisions only when behavior cannot be inferred",()=>{
  const normal=renderToStaticMarkup(<OperationIntegrityEditor context={context}/>);
  const independent=renderToStaticMarkup(<OperationIntegrityEditor initial={{version:1,semantics:"FACT"}} context={context}/>);
  expect(normal).not.toContain("<select");expect(independent).toContain("incluso cuando sus valores son iguales");
  const visible=normal.replace(/<input[^>]*>/g,"").replace(/<[^>]+>/g,"");expect(visible).not.toMatch(/\bFACT\b|\bSTATE\b|Semántica/);
 });
 it("round trips generic composite identity without duplicate configuration controls",()=>{
  const html=form({...generic,uniqueness:{mode:"subject-date-fields",fieldIds:["location"],identityVersion:1}});
  const data=submitted(html);expect(data.getAll("historyMode")).toEqual(["update-current"]);expect(data.getAll("uniquenessMode")).toEqual(["subject-date-fields"]);expect(data.getAll("identityFieldIds")).toEqual(["location"]);expect(data.has("repetitionPolicy")).toBe(false);
  const parsed=parseAppViewConfig({type:"WORKFLOW",config:JSON.parse(JSON.stringify(getAppViewInput(data).rawConfig))});expect(parsed).toMatchObject({historyMode:"update-current",uniqueness:{mode:"subject-date-fields",fieldIds:["location"]}});
  expect(html).not.toMatch(/Actualizar un registro existente|<option[^>]*>Semana|<option[^>]*>Mes/);
 });
 it("keeps the legacy registration value when no identity makes creation a fixed capability",()=>{
  const html=form({...generic,uniqueness:{mode:"none"},historyMode:"update-current"});const data=submitted(html);
  expect(data.getAll("historyMode")).toEqual(["update-current"]);expect(html).toContain("Registrar acciones independientes");
  expect(parseAppViewConfig({type:"WORKFLOW",config:JSON.parse(JSON.stringify(getAppViewInput(data).rawConfig))})).toMatchObject({historyMode:"update-current",uniqueness:{mode:"none"}});
 });
 it("does not equate independent append intentions with FACT",()=>{
  const c={...context,historyMode:"append",repetitionPolicy:"MULTIPLE_WITH_WARNING"};const integrity={version:1,semantics:"STATE"} as const;
  expect(describeWorkflowBehavior(c).goal).toBe("independent");expect(chooseWorkflowGoal(c,integrity,"independent")).toEqual({historyMode:"append",repetitionPolicy:"MULTIPLE_WITH_WARNING",integrity});
 });
 it("uses owned-intention protection only when an explicit independent choice needs it",()=>{
  expect(chooseWorkflowGoal(context,undefined,"independent")).toMatchObject({historyMode:"update-current",integrity:{semantics:"FACT"}});
  expect(chooseWorkflowGoal({...context,historyMode:"append"},undefined,"independent")).toMatchObject({historyMode:"append",integrity:undefined});
  expect(chooseWorkflowGoal({...context,uniquenessMode:"none"},undefined,"state")).toBeUndefined();
 });
 it("translates an explicit maintain-information choice without changing configurations on load",()=>{
  const integrity={version:1,semantics:"STATE"} as const;
  expect(chooseWorkflowGoal({...context,historyMode:"append",repetitionPolicy:"MULTIPLE_WITH_WARNING"},integrity,"state")).toEqual({historyMode:"update-current",repetitionPolicy:"ONE_PER_DAY",integrity});
  expect(chooseWorkflowGoal(context,{version:1,semantics:"FACT",allowAdditionalResolution:true},"state")).toMatchObject({historyMode:"update-current",integrity:{version:1,semantics:"STATE"}});
 });
 it.each(["append","update-current"] as const)("preserves the exact generic registration declaration %s",historyMode=>{
  const data=submitted(form({...generic,historyMode}));expect(data.getAll("historyMode")).toEqual([historyMode]);
  expect(parseAppViewConfig({type:"WORKFLOW",config:JSON.parse(JSON.stringify(getAppViewInput(data).rawConfig))})).toMatchObject({historyMode});
 });
});
