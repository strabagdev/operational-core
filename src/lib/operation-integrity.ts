/** Business semantics, independent of renderer names, record IDs and transport retries. */
export type OperationIntegrity = {
  version: 1;
  semantics: "STATE" | "FACT";
  allowAdditionalResolution?: boolean;
  presentation?: Partial<Record<"title" | "description" | "question" | "confirmLabel" | "discardLabel", string>>;
};
export type IndependentOperation = { version: 1; kind: "CREATE" | "UPDATE"; policyKey: string };
export type OperationReceipt = {
  version: 1; clientRequestId: string; semantics: "FACT"; kind: "CREATE" | "UPDATE";
  outcome: "ACCEPTED" | "CONFLICT"; policyKey: string;
};
export function parseOperationIntegrity(value: unknown): OperationIntegrity | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) throw Error("Invalid operation integrity configuration");
  const v=value as Record<string,unknown>;
  if(v.version!==1 || !["STATE","FACT"].includes(String(v.semantics)) ||
    v.allowAdditionalResolution!==undefined && typeof v.allowAdditionalResolution!=="boolean" ||
    v.semantics!=="FACT" && v.allowAdditionalResolution===true) throw Error("Invalid operation integrity configuration");
  const result:OperationIntegrity={version:1,semantics:v.semantics as OperationIntegrity["semantics"]};
  if(v.allowAdditionalResolution!==undefined)result.allowAdditionalResolution=v.allowAdditionalResolution as boolean;
  if(v.presentation!==undefined){
    if(!v.presentation || typeof v.presentation!=="object" || Array.isArray(v.presentation))throw Error("Invalid conflict presentation");
    result.presentation={};
    for(const [key,text]of Object.entries(v.presentation)){
      if(!["title","description","question","confirmLabel","discardLabel"].includes(key)||typeof text!=="string"||!text.trim()||text.length>400)throw Error("Invalid conflict presentation");
      result.presentation[key as keyof NonNullable<OperationIntegrity["presentation"]>]=text.trim();
    }
  }
  return result;
}
export function isOperationalFact(config: {operationIntegrity?:OperationIntegrity}): boolean {
  return config.operationIntegrity?.version===1 && config.operationIntegrity.semantics==="FACT";
}
function canonical(value:unknown):string {
  if(Array.isArray(value))return "["+value.map(canonical).join(",")+"]";
  if(value&&typeof value==="object")return "{"+Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>JSON.stringify(k)+":"+canonical(v)).join(",")+"}";
  return JSON.stringify(value)??"null";
}
/** Canonical comparison only. Never rewrites a signed definition or a frozen request. */
export function operationPolicyKey(raw:unknown):string {
  const c=raw as Record<string,unknown>,attendance=c.workflowKey==="attendance"||c.attendanceRepetitionPolicy!==undefined;
  const policy=String(c.repetitionPolicy??c.attendanceRepetitionPolicy??"ONE_PER_DAY");
  const extras=attendance?[...(c.contextFieldIds as string[]??c.extraFieldIds as string[]??[]),...(c.observationFieldId?[c.observationFieldId]:[])]:c.extraFieldIds??[];
  const integrity=c.operationIntegrity as OperationIntegrity|undefined;
  return canonical([1,integrity?{version:integrity.version,semantics:integrity.semantics}:undefined,c.sourceEntityTypeId,c.targetEntityTypeId,c.subjectFieldId??c.personFieldId,c.dateFieldId??null,
    attendance?[c.statusFieldId??(c.stateFields as {fieldId:string}[])[0]?.fieldId]:(c.stateFields as {fieldId:string}[])?.map(f=>f.fieldId),
    extras,attendance?policy:c.historyMode,attendance?"subject-date":c.uniqueness,c.captureTime,c.operationalCalendar]);
}

/** Presentation and exception permission are revalidated separately; they never change a fact's identity. */
export function operationPoliciesEqual(left:string,right:string){
 const normalize=(key:string)=>{const parts=JSON.parse(key);if(!Array.isArray(parts)||parts[0]!==1||!parts[1]||parts[1].version!==1||parts[1].semantics!=="FACT")throw Error("INVALID_OPERATION_POLICY");return canonical([parts[0],{version:parts[1].version,semantics:parts[1].semantics},...parts.slice(2)]);};
 try{return normalize(left)===normalize(right);}catch{return false;}
}

/** Transport guard only: call after the engine committed its owned receipt. */
export function legacyFactConflictRequiresUpgrade(
  command: unknown,
  result: { result: string; operationReceipt?: OperationReceipt },
): boolean {
  const capable = !!command && typeof command === "object" &&
    !!(command as { independentOperation?: unknown }).independentOperation;
  return !capable && result.result === "CONFLICT" &&
    result.operationReceipt?.semantics === "FACT" && result.operationReceipt.outcome === "CONFLICT";
}
