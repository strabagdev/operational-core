import { requireApiContractAccess } from "@/lib/api-auth";
import { success } from "@/lib/api-response";

export const runtime="nodejs";
export async function GET(request:Request,{params}:{params:Promise<{contractId:string}>}) {
  const {contractId}=await params;
  const access=await requireApiContractAccess(request,contractId);
  if(!access.ok){access.response.headers.set("Cache-Control","no-store");return access.response;}
  return success({version:1,scope:{contractId:access.context.contract.id,applicationId:access.context.app.id,
    organizationId:access.context.contract.organization.id,userId:access.context.user.id},
    records:{create:"original-receipt-v1",legacyReplay:"identity-v1",patch:"original-receipt-v1",reconciliation:"revision-bound-v1"},
    stateUpdate:{atomicReceipt:true,independentOperations:{version:1,ownReceipts:true,durableConflicts:true,resolutions:true}}}, {headers:{"Cache-Control":"no-store"}});
}
