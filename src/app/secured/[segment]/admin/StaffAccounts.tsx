"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "./adminApi";

const roles = {
  viewer: "Read customer and dashboard information.",
  support: "View customers, add notes and manage account access.",
  finance: "Read financial reports, balances and audit logs.",
  owner: "Manage staff, payments, balances and all operations.",
};
type Role = keyof typeof roles;
type Row = {id:string; email:string; role:Role; status:string; expires_at?:string};
type Directory = {accounts:Row[]; invitations:Row[]};

export default function StaffAccounts({csrf,root}:{csrf:string;root:string}){
  const [data,setData]=useState<Directory>();
  const [role,setRole]=useState<Role>("viewer");
  const [email,setEmail]=useState("");
  const [link,setLink]=useState("");
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [version,refresh]=useState(0);
  useEffect(()=>{
    let active=true;
    api("staff-management").then(value=>{if(active)setData(value)}).catch(e=>{if(active)setError(e.message)});
    return ()=>{active=false};
  },[version]);
  async function perform(work:()=>Promise<void>){
    setBusy(true);setError("");setMessage("");setLink("");
    try{await work();refresh(v=>v+1)}catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  async function issue(address:string,permission:Role){
    await perform(async()=>{
      const result=await api("staff-management/invite","POST",{email:address,role:permission,login_path:root+"/login"},csrf);
      setLink(new URL(result.path,window.location.origin).href);
      setMessage(result.sent?"Invitation emailed.":"Share this private invitation link. It expires in 30 minutes.");
      setEmail("");setRole("viewer");
    });
  }
  return <section><h3>Admin accounts</h3>
    <form className="ops-row" onSubmit={e=>{e.preventDefault();void issue(email.trim(),role)}}>
      <label>Staff email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label>
      <label>Permission<select value={role} onChange={e=>setRole(e.target.value as Role)}>{Object.keys(roles).map(k=><option key={k}>{k}</option>)}</select></label>
      <button disabled={busy}>Invite staff</button>
    </form><small>{roles[role]}</small>
    {error&&<p role="alert">{error} {error.includes("Sign in again")&&<Link href={root+"/login"}>Verify your identity</Link>}</p>}
    {message&&<p role="status">{message}</p>}
    {link&&<div className="ops-row"><input aria-label="Private invitation link" value={link} readOnly onFocus={e=>e.target.select()}/>
      <button onClick={async()=>{try{await navigator.clipboard.writeText(link);setMessage("Invitation link copied.")}catch{setMessage("Select and copy the invitation link.")}}}>Copy invitation link</button></div>}
    {!data?<p>Loading staff accounts… <button onClick={()=>refresh(v=>v+1)}>Retry</button></p>:
      <div className="ops-table-wrap"><table><thead><tr><th>Email</th><th>Permission</th><th>Status</th><th>Manage</th></tr></thead><tbody>
        {data.accounts.map(row=><tr key={row.id}><td>{row.email}</td><td>{row.role}</td><td>{row.status}</td><td>
          <details><summary>Edit access</summary><form key={row.role+row.status} onSubmit={e=>{
            e.preventDefault();const fields=new FormData(e.currentTarget);
            void perform(async()=>{await api("staff-management/accounts/"+row.id,"PATCH",Object.fromEntries(fields),csrf);setMessage("Staff access updated.")});
          }}><label>Role<select name="role" defaultValue={row.role}>{Object.keys(roles).map(k=><option key={k}>{k}</option>)}</select></label>
          <label>Access<select name="status" defaultValue={row.status==="suspended"?"suspended":"active"}><option>active</option><option>suspended</option></select></label>
          <button disabled={busy}>Save access</button></form></details></td></tr>)}
        {data.invitations.map(row=><tr key={row.id}><td>{row.email}</td><td>{row.role}</td><td>{row.status}</td><td>
          <button disabled={busy} onClick={()=>issue(row.email,row.role)}>Reissue</button>
          <button disabled={busy} onClick={()=>perform(async()=>{await api("staff-management/invite/"+row.id,"DELETE",undefined,csrf);setMessage("Invitation revoked.")})}>Revoke</button>
        </td></tr>)}
      </tbody></table></div>}
  </section>;
}
