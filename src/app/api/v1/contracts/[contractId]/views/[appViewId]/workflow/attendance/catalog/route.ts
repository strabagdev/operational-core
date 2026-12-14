import { requireApiContractAccess } from "@/lib/api-auth";
import { apiError, success } from "@/lib/api-response";
import { readAttendanceCatalog } from "@/lib/attendance-catalog";
export const runtime="nodejs";
export async function GET(request:Request,{params}:{params:Promise<{contractId:string;appViewId:string}>}) {
  const scope=await params, access=await requireApiContractAccess(request,scope.contractId);
  if(!access.ok) return access.response;
  const query=new URL(request.url).searchParams;
  if([...query.keys()].some(key=>!["since","expected","page"].includes(key)) || !/^[1-9]\d*$/.test(query.get("page")??"1")) return apiError({code:"CATALOG_INVALID_PAGE",status:400,message:"Página inválida."});
  try {
    const result=await readAttendanceCatalog({...scope,appId:access.context.app.id,userId:access.context.user.id,
      since:query.get("since"),expected:query.get("expected"),page:Number(query.get("page")??1)});
    if(!result.ok)return result.response;
    return success(result.data);
  } catch(error) {
    const changed=error instanceof Error && error.message==="CATALOG_REVISION_CHANGED";
    return apiError({code:changed?"CATALOG_REVISION_CHANGED":"CATALOG_READ_UNAVAILABLE",status:changed?409:503,message:"No se pudo completar el catálogo. La copia local se conserva.",headers:{"Cache-Control":"no-store"}});
  }
}
