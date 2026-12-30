import { backendApiV1Base } from "@/lib/backendApiBase";
export class VerificationExpired extends Error {}
export type Staff = {permission:string;email:string;csrf:string;trustedDevices?:number};
export async function api(path:string,method="GET",body?:unknown,csrf="") {
  const res = await fetch(backendApiV1Base+"/admin/"+path,{method,cache:"no-store",credentials:"include",
    headers:{"Content-Type":"application/json","X-CSRF":csrf},body:body ? JSON.stringify(body) : undefined});
  if(res.status===401 && path!=="session/start" && !path.startsWith("session")) window.dispatchEvent(new Event("ops-session-expired"));
  const data=await res.json().catch(()=>({}));
  if(res.status===410) throw new VerificationExpired(data.detail);
  if(path.startsWith("session") && res.status===422) {
    const field=data.detail?.[0]?.loc?.[1];
    if(field==="code") throw new Error("Enter one six-digit authenticator code or one 20-character recovery code.");
    if(field==="email" || field==="password") throw new Error(`Check your ${field}. ${data.detail[0].msg}`);
    throw new Error("The login request is missing required fields. Refresh the page and try again.");
  }
  if(!res.ok) throw new Error(typeof data.detail==="string"?data.detail:res.status>=500?"Server error. Please try again.":"Check the submitted values.");
  return data;
}
