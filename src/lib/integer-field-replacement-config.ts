import { compareIntegerReplacementReview, type IntegerReplacementReview } from "./integer-field-replacement-review";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { getAuthorizedContractAdmin } from "./contracts";
import { lockWritePolicyTargets } from "./workflow-write-policy";
import { integerReplacementPairs, IntegerReplacementError } from "./integer-field-replacement";
import { getApiEntityDefinition } from "./api-entities";
import { parseFieldConfig } from "./field-validation";

const configObject = (v: unknown) => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, Prisma.InputJsonValue> : {};
/** Deliberately bounded administrative transition: TEXT -> existing INTEGER, no data backfill. */
export async function configureIntegerFieldReplacement(input: {contractId:string;entityTypeId:string;canonicalFieldId:string;sourceFieldId:string;name:string;userId:string;expectedDefinition:IntegerReplacementReview}) {
  if (!await getAuthorizedContractAdmin(input.contractId,input.userId)) return null;
  if (input.name.trim().length < 2) throw new IntegerReplacementError("INVALID_INTEGER_REPLACEMENT","El nombre debe tener al menos dos caracteres.");
  return prisma.$transaction(async tx => {
    await lockWritePolicyTargets(tx,[input.entityTypeId],true);
    const entity = await getApiEntityDefinition(input.contractId,input.entityTypeId,tx,true);
    const reviewError = compareIntegerReplacementReview(input.expectedDefinition,input,entity?.fields ?? []);
    if (reviewError) throw new IntegerReplacementError(reviewError.code,reviewError.message,409);
    const target = entity?.fields.find(f=>f.id===input.canonicalFieldId), source = entity?.fields.find(f=>f.id===input.sourceFieldId);
    if (!entity || !target || !source || target.id===source.id || target.type!=="INTEGER" || source.type!=="TEXT" || !target.isActive || target.multiple || source.multiple || parseFieldConfig(source.config).display.primary || integerReplacementPairs(entity.fields).some(p=>(p.target.id===target.id && p.source.id!==source.id)||(p.target.id!==target.id && p.source.id===source.id))) throw new IntegerReplacementError("INVALID_INTEGER_REPLACEMENT","Selecciona un texto simple y un entero activo de la misma entidad; no se guardaron cambios.");
    const missing = await tx.entityRecord.count({where:{entityTypeId:entity.id,NOT:{values:{some:{entityFieldId:target.id,integerValue:{not:null}}}}}});
    if (missing) throw new IntegerReplacementError("INTEGER_REPLACEMENT_BACKFILL_REQUIRED","Hay registros sin cantidad numérica verificada. Resuélvelos antes de activar la transición; no se copiaron datos.");
    const sourceConfig=configObject(source.config), targetConfig=configObject(target.config);
    await tx.entityField.update({where:{id:source.id},data:{isActive:false,required:false,config:{...sourceConfig,validation:{...configObject(sourceConfig.validation),required:false},display:{...configObject(sourceConfig.display),showInList:false,showInClient:false}}}});
    await tx.entityField.update({where:{id:target.id},data:{name:input.name.trim(),required:true,config:{...targetConfig,validation:{...configObject(targetConfig.validation),required:true},integerReplacement:{version:1,sourceFieldId:source.id}}}});
    const next=await getApiEntityDefinition(input.contractId,input.entityTypeId,tx,true);integerReplacementPairs(next!.fields);
    return {canonicalFieldId:target.id,sourceFieldId:source.id};
  });
}
/** Metadata editors share the existing entity fence and cannot invalidate an active replacement. */
export async function assertIntegerReplacementDefinition(tx: Prisma.TransactionClient, contractId:string, entityTypeId:string) {
  const current=await getApiEntityDefinition(contractId,entityTypeId,tx,true,true);
  if(current)integerReplacementPairs(current.fields);
}
/** Safe compatibility rollback before any old code is restored. Legacy stays optional. */
export async function rollbackIntegerFieldReplacement(input:{contractId:string;entityTypeId:string;canonicalFieldId:string;name:string;userId:string}) {
  if(!await getAuthorizedContractAdmin(input.contractId,input.userId))return null;
  if(input.name.trim().length<2)throw new IntegerReplacementError("INVALID_INTEGER_REPLACEMENT","El nombre debe tener al menos dos caracteres.");
  return prisma.$transaction(async tx=>{
    await lockWritePolicyTargets(tx,[input.entityTypeId],true);
    const entity=await getApiEntityDefinition(input.contractId,input.entityTypeId,tx,true);
    const pair=entity&&integerReplacementPairs(entity.fields).find(p=>p.target.id===input.canonicalFieldId);
    if(!pair)throw new IntegerReplacementError("INVALID_INTEGER_REPLACEMENT","No hay una transición compatible que revertir.");
    const config=configObject(pair.source.config);
    await tx.entityField.update({where:{id:pair.source.id},data:{isActive:true,required:false,config:{...config,validation:{...configObject(config.validation),required:false},display:{...configObject(config.display),showInList:false,showInClient:false}}}});
    // Keep the bridge and canonical requirement until old writers/pending commands are retired.
    await tx.entityField.update({where:{id:pair.target.id},data:{name:input.name.trim()}});
    return {bridgeRetained:true,legacyRequired:false,canonicalRequired:true};
  });
}

/** Reject a stale editor definition rather than losing the bridge in its merged JSON. */
export async function guardIntegerReplacementFieldEdit(tx:Prisma.TransactionClient,contractId:string,entityTypeId:string,previous:{id:string;updatedAt:Date},input:{key:string;type:string}) {
  const entity=await getApiEntityDefinition(contractId,entityTypeId,tx,true,true);
  const current=entity?.fields.find(f=>f.id===previous.id);
  if(!current)throw new IntegerReplacementError("FIELD_DEFINITION_CHANGED","El campo ya no está disponible.",409);
  const pairs=integerReplacementPairs(entity!.fields);
  if(!pairs.length)return; // Preserve existing editor semantics outside configured transitions.
  if(current.updatedAt.getTime()!==previous.updatedAt.getTime())throw new IntegerReplacementError("FIELD_DEFINITION_CHANGED","La definición cambió mientras se editaba. Vuelve a leerla antes de guardar.",409);
  if(pairs.some(p=>p.source.id===current.id||p.target.id===current.id) && (input.key!==current.key||input.type!==current.type))throw new IntegerReplacementError("INVALID_INTEGER_REPLACEMENT","Conserva la key y el tipo de los campos de la transición; pueden estar referenciados por comandos pendientes.");
}

export async function guardIntegerReplacementFieldDeletion(tx:Prisma.TransactionClient,contractId:string,entityTypeId:string,fieldId:string) {
  const entity=await getApiEntityDefinition(contractId,entityTypeId,tx,true,true);
  if(entity && integerReplacementPairs(entity.fields).some(p=>p.source.id===fieldId||p.target.id===fieldId))throw new IntegerReplacementError("INTEGER_REPLACEMENT_FIELD_LOCKED","El campo participa en una transición compatible. Conserva ambos campos y su historial; no se eliminó nada.");
}
