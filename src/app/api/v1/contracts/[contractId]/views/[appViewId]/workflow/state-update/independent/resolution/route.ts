import {requireApiContractAccess} from "@/lib/api-auth";
import {success,badRequest} from "@/lib/api-response";
import {resolveIndependentOperation} from "@/lib/state-update-workflow";
export const runtime="nodejs";
export async function POST(request:Request,{params}:{params:Promise<{contractId:string;appViewId:string}>}){
 const {contractId,appViewId}=await params;const access=await requireApiContractAccess(request,contractId);if(!access.ok)return access.response;
 let body:unknown;try{body=await request.json();}catch{return badRequest("JSON inválido.","INVALID_JSON");}
 const result=await resolveIndependentOperation({appId:access.context.app.id,userId:access.context.user.id,contractId,appViewId,body});return result.ok?success(result.data,{headers:{"Cache-Control":"no-store"}}):result.response;
}
