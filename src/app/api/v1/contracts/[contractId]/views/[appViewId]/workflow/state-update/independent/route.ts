import {requireApiContractAccess} from "@/lib/api-auth";
import {success} from "@/lib/api-response";
import {listIndependentOperations} from "@/lib/state-update-workflow";
import {badRequest} from "@/lib/api-response";
import {POST as saveCommand} from "../route";
export const runtime="nodejs";
export async function POST(request:Request,context:{params:Promise<{contractId:string;appViewId:string}>}){
 let body:unknown;try{body=await request.clone().json();}catch{return badRequest("JSON inválido.","INVALID_JSON");}
 if(!body||typeof body!=="object"||Array.isArray(body)||!(body as {independentOperation?:unknown}).independentOperation)return badRequest("Falta el contrato de la operación independiente.","INDEPENDENT_OPERATION_REQUIRED");
 return saveCommand(request,context);
}

export async function GET(request:Request,{params}:{params:Promise<{contractId:string;appViewId:string}>}){
 const {contractId,appViewId}=await params;const access=await requireApiContractAccess(request,contractId);if(!access.ok)return access.response;
 const result=await listIndependentOperations({appId:access.context.app.id,userId:access.context.user.id,contractId,appViewId,cursor:new URL(request.url).searchParams.get("cursor")??undefined});return result.ok?success(result.data,{headers:{"Cache-Control":"no-store"}}):result.response;
}
