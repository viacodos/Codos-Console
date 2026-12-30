"use client";

import { useEffect, useState } from "react";
import { ChevronDown, FileText } from "lucide-react";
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

const INVOICE_SKEL_WIDTHS = ["w-44", "w-52", "w-40"];
const TX_SKEL_WIDTHS = ["w-36", "w-44", "w-32"];
const TX_META_WIDTHS = ["w-56", "w-48", "w-52"];

function BillingSkeleton() {
  return (
    <div role="status" aria-busy="true" className="space-y-6">
      <span className="sr-only">Loading billing records…</span>

      <section className={panel} aria-hidden="true">
        <span className="codos-skel h-4 w-24" />
        <span className="codos-skel h-9 w-36" />
        <span className="codos-skel h-3 w-48" />
      </section>

      <section className={panel} aria-hidden="true">
        <span className="codos-skel h-6 w-28" />
        <div className="space-y-2.5">
          {INVOICE_SKEL_WIDTHS.map((width, idx) => (
            <div
              key={idx}
              className="flex items-center justify-between gap-3 rounded-xl border border-current/15 bg-current/[0.02] px-4 py-3.5"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span className="codos-skel h-4 w-4 shrink-0 rounded" />
                <span className={`codos-skel h-4 ${width} max-w-[60vw]`} />
              </span>
              <span className="flex items-center gap-2.5 shrink-0">
                <span className="codos-skel h-5 w-16 rounded-full" />
                <span className="codos-skel h-4 w-4 rounded" />
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className={panel} aria-hidden="true">
        <span className="codos-skel h-6 w-48" />
        <div className="space-y-1">
          {TX_SKEL_WIDTHS.map((width, idx) => (
            <div
              key={idx}
              className="flex flex-wrap items-center justify-between gap-3 border-t border-current/15 py-3.5"
            >
              <div className="space-y-2">
                <span className={`codos-skel h-4 ${width}`} />
                <span className={`codos-skel h-3.5 ${TX_META_WIDTHS[idx]} max-w-[70vw]`} />
              </div>
              <span className="codos-skel h-4 w-28" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export default function Billing() {
  const {request}=useAuth();
  const [rows,setRows]=useState<Entry[]>();
  const [error,setError]=useState(false);
  const [revision,refresh]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    async function load(){
      const res=await request("/users/me/billing",{signal:controller.signal,cache:"no-store"});
      if(!res.ok)throw new Error();
      const result:Entry[]=await res.json();
      if(!controller.signal.aborted){setRows(result);setError(false)}
    }
    load().catch(()=>{if(!controller.signal.aborted)setError(true)});
    return ()=>controller.abort();
  },[request,revision]);
  const {invoices, transactions, payments, due}=groupCustomerBilling(rows??[]);
  return <div className="space-y-6"><header><h1 className="text-3xl font-bold">Billing &amp; Invoices</h1><p>View invoices, payments and receipts across your services.</p></header>
    {error?<p role="alert">Billing records could not be loaded. <button className="underline" onClick={()=>{setError(false);refresh(v=>v+1)}}>Retry</button></p>:!rows?<BillingSkeleton />:<>
    <section className={panel}><h2>Amount due</h2><strong className="text-3xl">{usd(invoices.reduce((n,r)=>n+due(r),0))}</strong></section>
    <section className={panel}><h2 className="text-xl font-bold">Invoices</h2>{!invoices.length&&<p>No invoices have been issued.</p>}
    <div className="space-y-2.5">
    {invoices.map(r=>{
      const statusLabel = due(r)===0?"Paid":due(r)<r.cents?"Partially paid":"Open";
      const statusCls = due(r)===0
        ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
        : due(r)<r.cents
          ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
          : "bg-sky-500/15 text-sky-400 border-sky-500/30";
      return <details key={r.id} className="group rounded-xl border border-current/15 bg-current/[0.02] hover:border-[#14B8A6]/45 open:border-[#14B8A6]/50 transition-colors overflow-hidden">
        <summary className="flex items-center justify-between gap-3 px-4 py-3 cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden hover:bg-[#14B8A6]/5 transition-colors">
          <span className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-4 h-4 shrink-0 text-[#14B8A6]" aria-hidden="true"/>
            <span className="font-semibold text-sm truncate">Invoice #{r.id} · {service(r)}</span>
          </span>
          <span className="flex items-center gap-2.5 shrink-0">
            <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${statusCls}`}>{statusLabel}</span>
            <ChevronDown className="w-4 h-4 opacity-60 transition-transform duration-200 group-open:rotate-180 group-open:text-[#14B8A6]" aria-hidden="true"/>
          </span>
        </summary>
        <div className="px-4 py-3 border-t border-current/10 text-sm space-y-1.5">
          <p>Issued {date(r)} · Total {usd(r.cents)} · Amount due {usd(due(r))}</p>
          {r.reference&&<p>Reference {r.reference}</p>}
          {(payments.get(r.id)||[]).map(p=><p key={p.id}>Receipt #{p.id} · {date(p)} · {usd(p.cents)}</p>)}
        </div>
      </details>;
    })}
    </div></section>
    <section className={panel}><h2 className="text-xl font-bold">Payments &amp; receipts</h2>{!transactions.length&&<p>No payments or refunds recorded.</p>}
    {transactions.map(r=><div key={r.id} className="flex flex-wrap justify-between gap-3 border-t border-current/15 py-3"><div><strong>{labels[r.action]} · {usd(r.cents)}</strong><p>{service(r)} · {date(r)} · #{r.id}</p>{allocation(r)&&<p>{allocation(r)} added</p>}{r.related&&<p>{r.action==="refund"?"Original receipt":"Invoice"} #{r.related}</p>}{r.reference&&<small>Reference {r.reference}</small>}</div><button className="underline self-center" onClick={()=>downloadReceipt(r)}>Download receipt</button></div>)}</section></>}
  </div>;
}
