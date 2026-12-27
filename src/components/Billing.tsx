"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";

import {groupCustomerBilling, type Entry} from "@/lib/customerBilling";
const usd = (cents:number) => (cents/100).toLocaleString("en-US",{style:"currency",currency:"USD"});
const serviceNames:Record<string,string> = {skybeak:"SkyBeak",call_colleague:"Call Colleague",marketplace:"API Marketplace",shared:"Shared services"};
const service = (r:Entry) => serviceNames[r.service] || r.service;
const date = (r:Entry) => new Date(r.created_at).toLocaleDateString();
const allocation = (r:Entry) => r.action !== "topup" || !r.units ? "" : r.service==="marketplace" ? usd(r.units)+" prepaid credit" : r.units.toLocaleString()+(r.service==="skybeak"?" tokens":" minutes");
const labels = {invoice:"Invoice",payment:"Payment",topup:"Paid top-up",refund:"Refund"};
const panel = "glass-panel rounded-2xl p-5 space-y-4";

function downloadReceipt(r:Entry) {
  const body = ["Via Codos",labels[r.action]+" receipt #"+r.id,date(r),service(r),usd(r.cents),allocation(r),r.reference && "Reference: "+r.reference].filter(Boolean).join("\n");
  const url=URL.createObjectURL(new Blob([body],{type:"text/plain;charset=utf-8"}));
  const link=document.createElement("a");
  link.href=url;
  link.download="codos-receipt-"+r.id+".txt";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export default function Billing() {
  const {request}=useAuth();
  const [rows,setRows]=useState<Entry[]>();
  const [error,setError]=useState(false);
  const [revision,refresh]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    setError(false);
    async function load(){
      const res=await request("/users/me/billing",{signal:controller.signal,cache:"no-store"});
      if(!res.ok)throw new Error();
      const result:Entry[]=await res.json();
      if(!controller.signal.aborted)setRows(result);
    }
    load().catch(()=>{if(!controller.signal.aborted)setError(true)});
    return ()=>controller.abort();
  },[request,revision]);
  const {invoices, transactions, payments, due}=groupCustomerBilling(rows??[]);
  return <div className="space-y-6"><header><h1 className="text-3xl font-bold">Billing &amp; Invoices</h1><p>View invoices, payments and receipts across your services.</p></header>
    {error?<p role="alert">Billing records could not be loaded. <button className="underline" onClick={()=>refresh(v=>v+1)}>Retry</button></p>:!rows?<p role="status">Loading billing records…</p>:<>
    <section className={panel}><h2>Amount due</h2><strong className="text-3xl">{usd(invoices.reduce((n,r)=>n+due(r),0))}</strong></section>
    <section className={panel}><h2 className="text-xl font-bold">Invoices</h2>{!invoices.length&&<p>No invoices have been issued.</p>}
    {invoices.map(r=><details key={r.id} className="border-t border-current/15 py-3"><summary className="cursor-pointer">Invoice #{r.id} · {service(r)} · {due(r)===0?"Paid":due(r)<r.cents?"Partially paid":"Open"}</summary>
    <p>Issued {date(r)} · Total {usd(r.cents)} · Amount due {usd(due(r))}</p>{r.reference&&<p>Reference {r.reference}</p>}
    {(payments.get(r.id)||[]).map(p=><p key={p.id}>Receipt #{p.id} · {date(p)} · {usd(p.cents)}</p>)}</details>)}</section>
    <section className={panel}><h2 className="text-xl font-bold">Payments &amp; receipts</h2>{!transactions.length&&<p>No payments or refunds recorded.</p>}
    {transactions.map(r=><div key={r.id} className="flex flex-wrap justify-between gap-3 border-t border-current/15 py-3"><div><strong>{labels[r.action]} · {usd(r.cents)}</strong><p>{service(r)} · {date(r)} · #{r.id}</p>{allocation(r)&&<p>{allocation(r)} added</p>}{r.related&&<p>{r.action==="refund"?"Original receipt":"Invoice"} #{r.related}</p>}{r.reference&&<small>Reference {r.reference}</small>}</div><button className="underline self-center" onClick={()=>downloadReceipt(r)}>Download receipt</button></div>)}</section></>}
  </div>;
}
