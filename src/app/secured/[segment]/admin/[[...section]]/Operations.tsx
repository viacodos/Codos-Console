"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { useAdminSession } from "../AdminShell";
import { AdminSelect } from "../AdminSelect";
import {
  KpiGridSkeleton,
  KvListSkeleton,
  RevenueBreakdownSkeleton,
  TableSkeleton,
} from "../AdminSkeletons";
import {
  ShieldCheck,
  Download,
  Users,
  Headphones,
  BrainCircuit,
  Blocks,
  Plus,
  Layers,
  RefreshCw,
  ArrowRight,
  ChevronRight,
  ChevronDown,
  CreditCard,
  SlidersHorizontal,
  KeyRound,
} from "lucide-react";
import { api, VerificationExpired } from "../adminApi";
import { canView, groups } from "./navigation";
import StaffAccounts from "../StaffAccounts";
import CallColleagueUsageSection from "../CallColleagueUsageSection";
import CustomerDirectory, { type DirectoryCustomer as Customer } from "./CustomerDirectory";
import TransactionReview from "./TransactionReview";
import {
  ADMIN_SERVICES as services,
  DASHBOARD_FINANCE_KEYS,
  buildFinanceMetrics,
  computeFinanceSummary,
  computeServiceReport,
  formatUsd as money,
  sumTotals,
  type TotalRow,
} from "@/lib/adminFinance";

type EventRow = {
  id: number;
  created_at: string;
  action: string;
  service: string;
  customer: string;
  actor: string;
  cents: number;
  units: number;
  source: string;
  reference: string;
  reason: string;
};
type Summary = {customers:number;subscriptions:number;writes:boolean;usage?:{tokens:number;requests:number};health?:Record<string,string>;alerts?:number;outstanding?:number;providers?:{source:string;cents:number;created_at:string;stale:boolean}[];totals?:TotalRow[]};
const actions:Record<string,string> = {subscriptions:"subscription",payments:"payment",invoices:"invoice",expenses:"expense",providers:"snapshot",refunds:"refund",topups:"topup",finance:"earned"};
const today = () => new Date().toISOString().slice(0,10);
function focusStep(element:HTMLElement|null){element?.focus()}
function download(rows:EventRow[]) {
  const escape=(v:unknown)=> {
    const raw=String(v??"");
    return '"'+(/^[\s]*[=+@-]/.test(raw)?"'":"")+raw.replaceAll('"','""')+'"';
  };
  const csv=[Object.keys(rows[0]),...rows.map(row=>Object.values(row))].map(line=>line.map(escape).join(",")).join("\r\n");
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));
  a.download="operations-"+today()+".csv";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

type OperationsProps = {root:string; section:string};

export default function Operations(props:OperationsProps) {
  const { staff } = useAdminSession();
  if(props.section==="login")return <AdminLogin root={props.root}/>;
  if(!staff || !canView(props.section,staff.permission))return null;
  return <AuthorizedOperations {...props}/>;
}

function AuthorizedOperations({root,section}:OperationsProps) {

  const [filters,setFilters]=useState({service:"",plan:"",status:""});
  const [review,setReview]=useState<{payload:Record<string,unknown>;fields:{label:string;value:string}[];form:HTMLFormElement}>();
  const [receipt,setReceipt]=useState<{id:number;date:string;fields:{label:string;value:string}[]}>();

  const params=useSearchParams();
  const workspace=["customers","payments","topups","refunds","subscriptions","invoices"].includes(section);
  const actionNames:Record<string,string>={payment:"Record payment",topup:"Add paid top-up",promo:"Grant promotional units",refund:"Record refund",note:"Add internal note",activate:"Reactivate account",suspend:"Suspend account",subscription:"Manage subscription",invoice:"Record invoice",earned:"Record earned revenue",expense:"Add expense",snapshot:"Record balance snapshot"};
  const { staff } = useAdminSession();
  const login=section==="login";
  const audit = section === "audit-logs";
  const owner=staff?.permission==="owner";
  const [summary,setSummary]=useState<Summary>();
  const [overviewLoading,setOverviewLoading]=useState(!audit&&!login);
  const [auditLoading,setAuditLoading]=useState(audit);
  const [people,setPeople]=useState<Customer[]>([]);
  const [listState,setListState]=useState("loading");
  const [detailErrorUid,setDetailErrorUid]=useState<string>();
  const [more,setMore]=useState(false);
  const [detail,setSelected]=useState<Customer>();
  const [rows,setRows]=useState<EventRow[]>([]);
  const [query,setQuery]=useState("");
  const [page,setPage]=useState(1);
  const [logAction,setLogAction]=useState("");
  const [logService,setLogService]=useState("");
  const [logCustomer,setLogCustomer]=useState(()=>{
    if(!audit || typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("customer")||"";
  });
  const [history,setHistory]=useState(1);
  const [start,setStart]=useState(()=>{
    if(audit && typeof window !== "undefined"){
      const d=new URLSearchParams(window.location.search).get("date");
      if(d) return d;
    }
    return today().slice(0,8)+"01";
  });
  const [end,setEnd]=useState(()=>{
    if(audit && typeof window !== "undefined"){
      const d=new URLSearchParams(window.location.search).get("date");
      if(d) return d;
    }
    return today();
  });
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [version,reload]=useState(0);
  const serviceTab = Object.hasOwn(services,section)&&section!=="shared";
  const finance=owner||staff?.permission==="finance";
  const directory=serviceTab || ["customers","subscriptions","payments","topups","refunds","invoices","finance"].includes(section);
  const uid=directory ? params.get("customer")||undefined : undefined;
  const detailError=Boolean(uid&&detailErrorUid===uid);
  const selected=uid&&detail?.id===uid?detail:undefined;
  const requested=params.get("action")||"";
  const globalAction=section==="expenses"?"expense":section==="providers"?"snapshot":"";
  const allowed=owner ? ["payment","topup","promo","refund","subscription","invoice","earned","note","activate","suspend"] : staff?.permission==="support"?["note","activate","suspend"]:[];
  const editing=Boolean(uid?allowed.includes(requested):owner&&globalAction&&requested===globalAction);
  const action=editing?requested:globalAction||actions[section]||"topup";
  const globalEntry=Boolean(globalAction&&!uid);
  const allocation=["promo","topup"].includes(action);
  const rawService=params.get("service")||"";
  const service=serviceTab?section:Object.hasOwn(services,rawService)&&!(allocation&&rawService==="shared")?rawService:globalEntry?"shared":"call_colleague";
  const sectionPath=section==="overview"?root:root+"/"+section;
  function address(id?:string,edit?:string,target?:string){
    const query=new URLSearchParams();
    if(id)query.set("customer",id);
    if(edit){query.set("action",edit);if(target)query.set("service",target)}
    return sectionPath+(query.size?"?"+query:"");
  }
  function navigate(url:string,replace=false){
    if(replace)window.history.replaceState(null,"",url);
    else window.history.pushState(null,"",url);
  }
  useEffect(()=>{
    const restore=()=>{setReview(undefined);setReceipt(undefined);setNotice("");setError("")};
    window.addEventListener("popstate",restore);
    return ()=>window.removeEventListener("popstate",restore);
  },[]);
  useEffect(()=>{
    if(!staff||!start||!end)return;
    let active=true;
    const timer=setTimeout(async()=>{
      if(!audit)setOverviewLoading(true);
      if(audit&&canView(section,staff.permission))setAuditLoading(true);
      try {
        const range=new URLSearchParams({start,end});
        const logParams = new URLSearchParams({start,end,page:String(history),customer:logCustomer.trim(),action:logAction,service:logService});
        const [metrics,log]=await Promise.all([
          audit ? undefined : api("overview?"+range+"&customer="+(uid||"")),
          audit && canView(section,staff.permission) ? api("audit-logs?"+logParams) : [],
        ]);
        if(!active)return;
        setSummary(metrics);setRows(log);
      } catch(e) {if(active)setError((e as Error).message)}
      finally {
        if(!active)return;
        setOverviewLoading(false);setAuditLoading(false);
      }
    },180);
    return ()=>{active=false;clearTimeout(timer)};
  },[staff,section,start,end,history,uid,version,owner,audit,logAction,logService,logCustomer]);

  useEffect(()=>{
    if(!staff||!directory)return;
    let active=true;
    const timer=setTimeout(()=>{
      setListState("loading");
      api("customers?"+new URLSearchParams({...filters,q:query,page:String(page)})).then(list=>{
        if(active){setPeople(list.rows);setMore(list.more);setListState("ready")}
      }).catch(()=>{if(active)setListState("error")});
    },180);
    return ()=>{active=false;clearTimeout(timer)};
  },[staff,directory,filters,query,page,version]);
  useEffect(()=>{
    if(!staff||!uid)return;
    let active=true;
    api("customers/"+encodeURIComponent(uid)).then(detail=>{
      if(active){setDetailErrorUid(undefined);setSelected(detail)}
    }).catch(()=>{if(active)setDetailErrorUid(uid)});
    return ()=>{active=false};
  },[staff,uid,version]);

  const scrollTop=()=>document.querySelector(".ops article")?.scrollTo({top:0});
  function begin(next:string,target=service){
    navigate(address(uid,next,target));
    setReview(undefined);setReceipt(undefined);setNotice("");setError("");
    scrollTop();
  }

  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const editLocation=window.location.href;
    const form=event.currentTarget;
    const values=Object.fromEntries(new FormData(form));
    setBusy(true);setError("");setNotice("");
    try{
      const entry={amount:values.amount,...values,days:Number(values.days||0),customer:globalEntry?null:uid,action,service,
        units:Math.round(Number(values.units||0)*(service==="marketplace"?100:1)),cents:Math.round(Number(values.amount||0)*100),
        related:Number(values.related)||null,request_id:crypto.randomUUID()};
      const {amount,...payload}=entry;
      const check=await api("entries/preview","POST",payload,staff?.csrf);
      if(window.location.href!==editLocation||!form.isConnected)return;
      const formatBalance=(value:number|null)=>value==null?"Unconfigured":service==="marketplace"?money(value):value.toLocaleString();
      const fields=[{label:"Customer or provider",value:check.email||check.provider},{label:"Service",value:services[service as keyof typeof services]}];
      if(amount)fields.push({label:action==="payment"||action==="topup"?"Payment received":"Amount (USD)",value:money(payload.cents)});
      if(allocation){
        const unit=service==="skybeak"?" tokens":service==="call_colleague"?" min":"";
        for(const [label,value] of [["Current balance",check.before],["Adding",payload.units],["Resulting balance",check.after]] as const)
          fields.push({label,value:formatBalance(value)+(value==null?"":unit)});
      }
      for(const [label,key] of [["Plan","plan"],["Additional days","days"],["Linked record","related"],["Source","source"],["Reference","reference"],["Reason","reason"]])
        if(values[key])fields.push({label,value:String(values[key])});
      setReview({payload:allocation?{...payload,expected_before:check.before}:payload,form,fields});
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  async function commit(){
    if(!review||busy)return;
    setBusy(true);setError("");
    try{
      const saved=await api("entries","POST",review.payload,staff?.csrf);
      if(!review.form.isConnected){reload(v=>v+1);return}
      review.form.reset();setReceipt({id:saved.id,date:today(),fields:review.fields});setNotice("Recorded transaction #"+saved.id);setReview(undefined);navigate(address(uid),true);reload(v=>v+1);
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  if(login)return <AdminLogin root={root}/>;
  if(!staff)return null;
  const sum=(action:string,service?:string)=>sumTotals(summary?.totals,action,service);
  const {cash,earned,cost}=computeFinanceSummary(summary?.totals,summary?.outstanding||0);
  const serviceReport=computeServiceReport(summary?.totals);
  const metrics=buildFinanceMetrics(summary,finance);
  const href=(id:string)=>id==="overview"?root:root+"/"+id;
  const sectionLabel=groups.flatMap(g=>Object.entries(g.tabs)).find(([id])=>id===section)?.[1]||section;
  const isDetailView=Boolean(selected&&(workspace||serviceTab||section==="finance"));
  const isGlobalSection=globalEntry&&!selected;
  const isGlobalEdit=Boolean(isGlobalSection&&(editing||review));
  const showBreadcrumbs=Boolean(isDetailView||isGlobalEdit||audit);
  const showSummarySkeleton=overviewLoading||(!summary&&!error);
  const auditHref=(opts?:{customer?:string;date?:string;hash?:string})=>{
    const q=new URLSearchParams();
    if(opts?.customer)q.set("customer",opts.customer);
    if(opts?.date)q.set("date",opts.date);
    q.set("from",address(uid,editing?action:undefined,editing?service:undefined));
    return root+"/audit-logs?"+q.toString()+(opts?.hash?"#"+opts.hash:"");
  };
  const rawFrom=audit?params.get("from")||"":"";
  const validFrom=rawFrom&&(rawFrom===root||rawFrom.startsWith(root+"/"))&&!rawFrom.startsWith("//")&&!rawFrom.startsWith(root+"/audit-logs")?rawFrom:"";
  const paramCustomer=audit?params.get("customer")||"":"";
  const auditFallbackHref=paramCustomer?root+"/customers?customer="+encodeURIComponent(paramCustomer):owner?root+"/settings":root;
  const auditBackHref=validFrom||auditFallbackHref;
  const auditParentLabel=(()=>{
    if(validFrom){
      const rel=validFrom.slice(root.length).split(/[?#]/)[0].replace(/^\/+/,"")||"overview";
      return groups.flatMap(g=>Object.entries(g.tabs)).find(([id])=>id===rel)?.[1]||"Dashboard";
    }
    if(paramCustomer)return "All customers";
    return owner?"Settings":"Dashboard";
  })();
  const backToDirectory=()=>{if(busy)return;if(section==="finance")setOverviewLoading(true);navigate(address());setSelected(undefined);setReview(undefined);setHistory(1);setError("");setNotice("");scrollTop()};
  const backToCustomer=()=>{if(busy)return;navigate(address(uid));setReview(undefined);setError("");scrollTop()};
  const backToGlobalView=()=>{if(busy)return;navigate(address(uid));setReview(undefined);setError("");scrollTop()};
  const backToEdit=()=>{if(busy)return;setReview(undefined);setError("");scrollTop()};
  function followBreadcrumb(event: React.MouseEvent<HTMLAnchorElement>, follow: ()=>void){
    if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    if(!busy)follow();
  }
  return <>
      {showBreadcrumbs&&(
        <nav className="ops-breadcrumbs" aria-label="Breadcrumb">
          {audit ? (
            <>
              <ol>
                <li>
                  <Link href={auditBackHref} className="ops-crumb-btn">
                    {auditParentLabel}
                  </Link>
                </li>
                <li>
                  <ChevronRight size={14} className="ops-crumb-sep" aria-hidden="true"/>
                  <span className="ops-crumb-current" aria-current="page">Audit logs</span>
                </li>
              </ol>
            </>
          ) : (
            <>
              <ol>
                <li>
                  <a href={address()} className="ops-crumb-btn" aria-disabled={busy} onClick={event=>followBreadcrumb(event,isGlobalEdit?backToGlobalView:backToDirectory)}>
                    {sectionLabel}
                  </a>
                </li>
                {selected&&isDetailView&&(
                  <li>
                    <ChevronRight size={14} className="ops-crumb-sep" aria-hidden="true"/>
                    {editing||review ? (
                      <a href={address(uid)} className="ops-crumb-btn" aria-disabled={busy} onClick={event=>followBreadcrumb(event,backToCustomer)}>
                        {selected.full_name}
                      </a>
                    ) : (
                      <span className="ops-crumb-current" aria-current="page">{selected.full_name}</span>
                    )}
                  </li>
                )}
                {(editing||review)&&(
                  <li>
                    <ChevronRight size={14} className="ops-crumb-sep" aria-hidden="true"/>
                    {review ? (
                      <a href={address(uid,action,service)} className="ops-crumb-btn" aria-disabled={busy} onClick={event=>followBreadcrumb(event,backToEdit)}>
                        {actionNames[action]||"Edit"}
                      </a>
                    ) : (
                      <span className="ops-crumb-current" aria-current="page">{actionNames[action]||"Edit"}</span>
                    )}
                  </li>
                )}
                {review&&(
                  <li>
                    <ChevronRight size={14} className="ops-crumb-sep" aria-hidden="true"/>
                    <span className="ops-crumb-current" aria-current="page">Review transaction</span>
                  </li>
                )}
              </ol>
            </>
          )}
        </nav>
      )}
      {section==="overview" && <div className="ops-shortcuts">
        {owner && <>
          <Link href={href("topups")}><Plus size={15}/>Top up customer</Link>
          <Link href={href("payments")}><Plus size={15}/>Record payment</Link>
          <Link href={href("expenses")}><Plus size={15}/>Add expense</Link>
        </>}
        <Link href={href("customers")}><Users size={15}/>View customers</Link>
      </div>}
      {section==="security" && <section><h3>Session security</h3>
        <p style={{color:"var(--sub)",marginBottom:"16px",lineHeight:1.6}}>Two-factor authentication is required. Sessions expire after 30 minutes of inactivity or eight hours in total. Trusted devices remain verified for 30 days unless revoked.</p>
        <div className="ops-row"><Replacement csrf={staff.csrf} root={root}/><TrustedDevicesControl csrf={staff.csrf} count={staff.trustedDevices ?? 0}/><Link className="ops-inline-link" href={root+"/login"}>Verify your identity again <ArrowRight size={14} aria-hidden="true"/></Link></div>
      </section>}
      {serviceTab && !isDetailView && finance && (showSummarySkeleton ? <KpiGridSkeleton count={2} /> : summary && <div className="ops-grid">
        <section className="ops-kpi-card"><span className="ops-kpi-label">Net receipts</span><strong className="ops-kpi-value">{money(sum("payment",section)+sum("topup",section)-sum("refund",section))}</strong><span className="ops-kpi-meta">{start} through {end}</span></section>
        <section className="ops-kpi-card"><span className="ops-kpi-label">Recorded expenses</span><strong className="ops-kpi-value">{money(sum("expense",section))}</strong><span className="ops-kpi-meta">{start} through {end}</span></section>
      </div>)}
      {((["overview","reports","audit-logs"].includes(section))||((section==="finance")&&!isDetailView)||((section==="expenses")&&!isGlobalEdit)||(serviceTab&&!isDetailView))&&<div className="ops-row ops-filters"><label>From<input type="date" value={start} onChange={e=>{setStart(e.target.value);setHistory(1)}}/></label>
      <label>Through<input type="date" value={end} onChange={e=>{setEnd(e.target.value);setHistory(1)}}/></label>
      {audit&&<>
        <div style={{display:"grid",gap:"6px",minWidth:"190px",flex:"0 1 220px"}}>
          <span className="ops-kpi-label">Action</span>
          <AdminSelect
            ariaLabel="Filter audit logs by action"
            value={logAction}
            onChange={val=>{setLogAction(val);setHistory(1)}}
            options={[
              {value:"",label:"All actions"},
              ...Object.entries({
                note:"Notes",activate:"Activations",suspend:"Suspensions",
                ...(finance ? {payment:"Payments & top-ups",topup:"Top-ups & promos",invoice:"Invoices",
                  refund:"Refunds",earned:"Earned revenue",expense:"Expenses",snapshot:"Provider balances",
                  subscription:"Subscriptions",usage:"Usage",reserve:"Reservations",release:"Releases",
                  reconcile:"Reconciliation",login:"Sign-ins",login_failed:"Failed sign-ins",enrollment:"Enrollment"} : {})
              }).map(([id,label])=>({value:id,label}))
            ]}
          />
        </div>
        <div style={{display:"grid",gap:"6px",minWidth:"165px",flex:"0 1 190px"}}>
          <span className="ops-kpi-label">Service</span>
          <AdminSelect
            ariaLabel="Filter audit logs by service"
            value={logService}
            onChange={val=>{setLogService(val);setHistory(1)}}
            options={[{value:"",label:"All services"},...Object.entries(services).map(([id,label])=>({value:id,label}))]}
          />
        </div>
        <label>Customer ID<input type="search" placeholder="All customers" value={logCustomer}
          onChange={e=>{setLogCustomer(e.target.value);setHistory(1)}}/></label>
      </>}
      <button type="button" onClick={()=>{setError("");if(audit)setAuditLoading(true);else setOverviewLoading(true);reload(v=>v+1)}}><RefreshCw size={14}/>Refresh</button></div>}
      {error&&!(isDetailView&&selected)&&!review&&<p role="alert">{error}</p>}{notice&&!isDetailView&&!isGlobalEdit&&<p role="status">{notice}{receipt&&<> · <Link className="ops-inline-link" href={auditHref({date:receipt.date,hash:"entry-"+receipt.id})}>View audit entry</Link></>}</p>}
      {section==="reports" && (showSummarySkeleton ? <section><h3>Financial reports by service</h3>
        <TableSkeleton headers={[{label:"Service"},{label:"Net receipts",numeric:true},{label:"Earned",numeric:true},{label:"Expenses",numeric:true}]} rows={4} hasFooter label="Loading financial reports…" /></section>
        : summary?.totals ? <section><h3>Financial reports by service</h3>
        <div className="ops-table-wrap"><table><thead><tr><th>Service</th><th className="ops-num">Net receipts</th><th className="ops-num">Earned</th><th className="ops-num">Expenses</th></tr></thead>
        <tbody>{serviceReport.rows.map(row=><tr key={row.id}><td><strong>{row.name}</strong></td>
          <td className="ops-num">{money(row.netReceipts)}</td>
          <td className="ops-num">{money(row.earned)}</td><td className="ops-num">{money(row.expenses)}</td></tr>)}</tbody>
        <tfoot><tr><td>Total</td><td className="ops-num">{money(serviceReport.total.netReceipts)}</td><td className="ops-num">{money(serviceReport.total.earned)}</td><td className="ops-num">{money(serviceReport.total.expenses)}</td></tr></tfoot></table></div>
        <small style={{display:"block",marginTop:"12px"}}>Recorded entries for {start} through {end}. Shared expenses are listed separately.</small></section>
        : null)}
      {(section==="overview"||(section==="finance"&&!isDetailView))&&(showSummarySkeleton ? <>
        <KpiGridSkeleton count={section==="overview"?(finance?DASHBOARD_FINANCE_KEYS.length:2):(finance?9:2)} />
        {finance && <RevenueBreakdownSkeleton />}
      </> : <>
        <div className="ops-grid">{Object.entries(metrics).filter(([key])=>section!=="overview"||!finance||DASHBOARD_FINANCE_KEYS.includes(key as (typeof DASHBOARD_FINANCE_KEYS)[number])).map(([k,v])=><section key={k} className="ops-kpi-card"><span className="ops-kpi-label">{k}</span><strong className="ops-kpi-value">{v}</strong><span className="ops-kpi-meta">{k==="Outstanding invoices"?"Current balance":k==="Customers"||k==="Active subscriptions"?"Current":start+" through "+end}</span></section>)}</div>
        {section==="overview"&&!!summary?.alerts&&<div className="ops-banner-status" role="status"><span>{summary.alerts} records require reconciliation.</span><Link href={auditHref()}>Review ledger</Link></div>}
        {finance && <RevenueBreakdown totals={summary?.totals} />}
      </>)}
      {section==="health"&&(showSummarySkeleton ? <section><h3>Integration configuration</h3><small style={{display:"block",marginBottom:"14px"}}>Configuration checks only. Provider uptime is not measured.</small>
        <KvListSkeleton rows={4} withPill /></section> : summary?.health&&<section><h3>Integration configuration</h3><small style={{display:"block",marginBottom:"14px"}}>Configuration checks only. Provider uptime is not measured.</small>
        <div className="ops-kv-list">{Object.entries(summary.health).map(([name,value])=><div className="ops-kv-row" key={name}><strong>{name}</strong><span className="ops-pill" data-tone={/connected|configured/i.test(value)?"good":"warn"}>{value}</span></div>)}</div></section>)}
      {section==="usage"&&(showSummarySkeleton ? <KpiGridSkeleton count={2} /> : summary?.usage&&<div className="ops-grid"><section className="ops-kpi-card"><span className="ops-kpi-label">SkyBeak tokens</span><strong className="ops-kpi-value">{summary.usage.tokens.toLocaleString()}</strong><span className="ops-kpi-meta">{start} through {end}</span></section>
        <section className="ops-kpi-card"><span className="ops-kpi-label">Paid API requests</span><strong className="ops-kpi-value">{summary.usage.requests.toLocaleString()}</strong><span className="ops-kpi-meta">{start} through {end}</span></section></div>)}
      {!audit&&!isGlobalEdit&&!isDetailView&&section!=="overview"&&finance&&summary?.alerts ? <div className="ops-banner-status" role="alert"><span>{summary.alerts} payment or usage records need reconciliation.</span><Link href={auditHref()}>Review ledger</Link></div>:null}
      {finance&&(section==="overview"||(section==="providers"&&!isGlobalEdit))&&<section><div className="ops-section-head"><h3>Latest provider balances</h3>{section==="providers"&&owner&&<button type="button" className="ops-btn-primary" disabled={!summary?.writes} onClick={()=>begin("snapshot","shared")}><Plus size={14} aria-hidden="true"/>Record balance snapshot</button>}</div>
        {showSummarySkeleton ? <KvListSkeleton rows={3} /> : summary?.providers?.length?<div className="ops-kv-list">{summary.providers.map(p=><div key={p.source} className="ops-kv-row"><div className="ops-kv-meta"><strong style={{textTransform:"capitalize"}}>{p.source}</strong><small>{p.created_at.slice(0,10)}</small>{p.stale&&<span className="ops-pill" data-tone="warn">Update needed</span>}{p.cents<2500&&<span className="ops-pill" data-tone="bad">Below $25</span>}</div><strong>{money(p.cents)}</strong></div>)}</div>:<p style={{color:"var(--sub)"}}>No balances recorded yet.</p>}</section>}
      {section==="settings"&&owner&&<StaffAccounts csrf={staff.csrf} root={root}/>}
      {section==="call_colleague"&&!isDetailView&&!uid&&finance&&(
        <CallColleagueUsageSection
          csrf={staff.csrf}
          owner={owner}
          writesEnabled={Boolean(summary?.writes)}
          refreshKey={version}
          onOpenCustomer={customerId=>{
            setDetailErrorUid(undefined);
            navigate(address(customerId));
            setHistory(1);
            setNotice("");
            setReceipt(undefined);
            setError("");
            scrollTop();
          }}
          onTopUpCustomer={customerId=>{
            setDetailErrorUid(undefined);
            navigate(address(customerId,"topup","call_colleague"));
            setReview(undefined);
            setReceipt(undefined);
            setNotice("");
            setError("");
            scrollTop();
          }}
        />
      )}
      {uid&&!selected&&<section role="status">{detailError?"Customer unavailable.":"Loading customer…"} <Link href={sectionPath}>Customer directory</Link></section>}
      {directory&&!uid&&<CustomerDirectory people={people} query={query} setQuery={setQuery} filters={filters}
        setFilters={setFilters} services={services} page={page} setPage={setPage} more={more} listState={listState}
        retry={()=>reload(v=>v+1)} onSelect={c=>{if(section==="finance")setOverviewLoading(true);setDetailErrorUid(undefined);setSelected(c);navigate(address(c.id));setHistory(1);setNotice("");setReceipt(undefined);setError("");scrollTop()}}/>}
      {selected&&isDetailView&&(editing||review)&&(
        <div className="ops-customer-strip">
          <div className="ops-customer-strip-info">
            <strong>{selected.full_name}</strong>
            <small>{selected.email}</small>
            <span className="ops-pill" data-tone={selected.account_status==="active"?"good":selected.account_status==="suspended"?"bad":"neutral"}>{selected.account_status}</span>
          </div>
          <Link className="ops-inline-link" href={auditHref({customer:selected.id})}>Audit history <ArrowRight size={14} aria-hidden="true"/></Link>
        </div>
      )}
      {selected&&isDetailView&&!editing&&!review&&<section>
        <div className="ops-drawer-head">
          <div>
            <h3>{selected.full_name}</h3>
            <div className="ops-drawer-sub">
              <span>{selected.email}</span>
              <span className="ops-pill" data-tone={selected.account_status==="active"?"good":selected.account_status==="suspended"?"bad":"neutral"}>{selected.account_status}</span>
            </div>
          </div>
        </div>
        {!!selected.services?.length&&<div className="ops-chip-list" style={{marginBottom:"12px"}}>{selected.services.map(s=><span className="ops-chip" key={s.service_type}>{services[s.service_type as keyof typeof services]||s.service_type} · {s.plan} ({s.status})</span>)}</div>}
        {section==="finance"&&finance&&(showSummarySkeleton ? <div className="ops-skel ops-skel-line" style={{width:"min(460px, 100%)",margin:"0 0 14px"}} aria-label="Loading customer financial totals" /> : summary&&<p style={{fontSize:"13px",color:"var(--sub)",margin:"0 0 14px"}}>Customer totals ({start} through {end}): Net receipts <strong>{money(cash)}</strong> · Earned <strong>{earned?money(earned):"Unverified"}</strong> · Outstanding <strong>{money(summary.outstanding||0)}</strong> (shared overhead excluded).</p>)}
        {detailError?<p role="alert">Customer balances unavailable. <button type="button" onClick={()=>{setDetailErrorUid(undefined);reload(v=>v+1)}}>Retry balance refresh</button></p>:<div className="ops-balances">{[
          ["minutes","call_colleague","Voice minutes","Add minutes"],["tokens","skybeak","SkyBeak tokens","Add tokens"],["prepaidCents","marketplace","Marketplace credits","Add credits"]
        ].map(([key,id,label,cta])=>{const value=selected.balances?.[key];return <div key={key}><small>{label}</small><strong>{value===undefined?<span className="ops-skel ops-skel-balance" aria-label={`Loading ${label}`}/>:value===null?"Unconfigured":key==="prepaidCents"?money(value):value.toLocaleString()}</strong>{owner&&!review&&<button type="button" disabled={!summary?.writes} onClick={()=>begin("topup",id)}>{cta}</button>}</div>})}</div>}
        {!review&&(()=>{
          const paymentActions=section==="finance"?["payment","promo","refund","invoice"]:["promo","refund","invoice","earned"];
          const accountActions=[...(owner?["subscription"]:[]),"note",selected.account_status==="suspended"?"activate":"suspend"];
          return <div className="ops-actions">
            <div className="ops-actions-bar">
              {owner?<button type="button" className="ops-btn-primary" disabled={!summary?.writes} onClick={()=>begin(section==="finance"?"earned":"payment")}><Plus size={15} aria-hidden="true"/>{section==="finance"?"Record earned revenue":"Record payment"}</button>:<span/>}
              <Link className="ops-inline-link" href={auditHref({customer:selected.id})}>View customer history <ArrowRight size={14} aria-hidden="true"/></Link>
            </div>
            {(owner||staff.permission==="support")&&<>
              {owner&&<details className="ops-disclosure">
                <summary>
                  <span className="ops-disclosure-lead">
                    <span className="ops-disclosure-icon" aria-hidden="true"><CreditCard size={16}/></span>
                    <span className="ops-disclosure-copy">
                      <span className="ops-disclosure-title">More payment actions</span>
                      <span className="ops-disclosure-desc">{section==="finance"?"Payments, promotional units, refunds, and invoices":"Promotional units, refunds, invoices, and earned revenue"}</span>
                    </span>
                  </span>
                  <span className="ops-disclosure-trail">
                    <span className="ops-disclosure-count">{paymentActions.length} actions</span>
                    <ChevronDown size={16} className="ops-disclosure-chevron" aria-hidden="true"/>
                  </span>
                </summary>
                <div className="ops-disclosure-body">
                  <div className="ops-action-grid">
                    {paymentActions.map(a=><button type="button" key={a} className={a==="refund"?"ops-btn-danger":undefined} disabled={!summary?.writes} onClick={()=>begin(a)}>{actionNames[a]}</button>)}
                  </div>
                </div>
              </details>}
              <details className="ops-disclosure">
                <summary>
                  <span className="ops-disclosure-lead">
                    <span className="ops-disclosure-icon" aria-hidden="true"><SlidersHorizontal size={16}/></span>
                    <span className="ops-disclosure-copy">
                      <span className="ops-disclosure-title">Manage account</span>
                      <span className="ops-disclosure-desc">Subscriptions, internal notes, and account access</span>
                    </span>
                  </span>
                  <span className="ops-disclosure-trail">
                    <span className="ops-disclosure-count">{accountActions.length} actions</span>
                    <ChevronDown size={16} className="ops-disclosure-chevron" aria-hidden="true"/>
                  </span>
                </summary>
                <div className="ops-disclosure-body">
                  <div className="ops-action-grid">
                    {accountActions.map(a=><button type="button" key={a} className={a==="suspend"?"ops-btn-danger":undefined} onClick={()=>begin(a)}>{actionNames[a]}</button>)}
                  </div>
                </div>
              </details>
            </>}
          </div>;
        })()}
        {isDetailView&&error&&!review&&<p role="alert">{error} {error.includes("verify")&&<Link href={root+"/login"}>Verify your identity</Link>}</p>}{isDetailView&&notice&&receipt&&<p role="status" tabIndex={-1} ref={focusStep}>{notice} · {receipt.fields.slice(0,5).map(f=>f.label+": "+f.value).join(" · ")} <Link href={auditHref({customer:selected.id,date:receipt.date,hash:"entry-"+receipt.id})}>View audit entry</Link></p>}</section>}
      {((isDetailView&&editing)||isGlobalEdit)&&(owner||staff.permission==="support")&&<section hidden={!!review}><h3 key={action} tabIndex={-1} ref={focusStep}>{actionNames[action]||"Record activity"}</h3>
        <form key={(uid||section)+action+service} onSubmit={submit}>
        <div className="ops-grid">
          <div style={{display:"grid",gap:"6px"}}><span className="ops-kpi-label">Service</span><AdminSelect ariaLabel="Select service" disabled={serviceTab} value={service} onChange={value=>navigate(address(uid,action,value),true)} options={Object.entries(services).filter(([id])=>!allocation||id!=="shared").map(([k,v])=>({value:k,label:v}))}/></div>
          {action==="subscription"&&<><div style={{display:"grid",gap:"6px"}}><span className="ops-kpi-label">Plan</span><AdminSelect name="plan" ariaLabel="Select plan" defaultValue="starter" options={[{value:"starter",label:"Starter"},{value:"pro",label:"Pro"},{value:"enterprise",label:"Enterprise"}]}/></div>
          {service==="call_colleague"&&<label>Additional days<input type="number" name="days" min="1" max="366" required/></label>}</>}
          {allocation&&<label>{service==="marketplace"?"Marketplace credits to add (USD)":service==="skybeak"?"Tokens to add":"Minutes to add"}<input type="number" min={service==="marketplace"?"0.01":"1"} step={service==="marketplace"?"0.01":"1"} name="units" required/></label>}
          {!["note","suspend","activate","promo","subscription"].includes(action)&&<label>{["payment","topup"].includes(action)?"Payment received (USD)":"Amount (USD)"}<input type="number" name="amount" min="0" step="0.01" required/></label>}
          {["payment","topup","refund","earned"].includes(action)&&<label>{["refund","earned"].includes(action)?"Receipt ID":"Invoice ID (optional)"}<input name="related" required={["refund","earned"].includes(action)} type="number" min="1"/></label>}
          <label>Source or provider<input name="source" required/></label><label>Reference<input name="reference" required/></label>
          <label>Reason<input name="reason" required/></label></div>
          <div className="ops-form-actions">
            <button type="button" disabled={busy} onClick={isGlobalEdit?backToGlobalView:backToCustomer}>Cancel</button>
            <button type="submit" className="ops-btn-primary" disabled={busy||(!summary?.writes&&!["note","activate","suspend"].includes(action))}>Review details</button>
            {!summary?.writes&&<small>Financial writes disabled</small>}
          </div></form></section>}
      {review&&<TransactionReview fields={review.fields} error={error} busy={busy} action={action}
        loginUrl={root+"/login"} onEdit={backToEdit} onConfirm={commit}/>}
      {section==="expenses"&&!isGlobalEdit&&finance&&(showSummarySkeleton ? <section className="ops-kpi-card"><div className="ops-section-head"><div><span className="ops-kpi-label">Recorded expenses</span><div className="ops-skel ops-skel-value" style={{width:"140px",marginTop:"8px"}}/></div></div>
        <KvListSkeleton rows={4} /></section> : summary&&<section className="ops-kpi-card"><div className="ops-section-head"><div><span className="ops-kpi-label">Recorded expenses</span><div className="ops-kpi-value" style={{marginTop:"6px"}}>{money(cost)}</div></div>{owner&&<button type="button" className="ops-btn-primary" disabled={!summary?.writes} onClick={()=>begin("expense","shared")}><Plus size={14} aria-hidden="true"/>Add expense</button>}</div>
        <div className="ops-kv-list">{Object.entries(services).map(([id,label])=><div className="ops-kv-row" key={id}><span>{label}</span><strong>{money(sum("expense",id))}</strong></div>)}</div>
      </section>)}
      {audit&&<section><div className="ops-row" style={{marginBottom:"14px"}}><h3>Audit logs</h3><button type="button" disabled={!rows.length||auditLoading} onClick={()=>download(rows)}><Download size={14}/> Export page</button></div>
      {auditLoading ? <TableSkeleton headers={[{label:"ID"},{label:"Date"},{label:"Action"},{label:"Customer"},{label:"Service"},{label:"USD",numeric:true},{label:"Units",numeric:true},{label:"Source"},{label:"Reference"},{label:"Reason"},{label:"Actor"}]} rows={6} label="Loading audit logs…" /> : <div className="ops-table-wrap"><table><thead><tr><th>ID</th><th>Date</th><th>Action</th><th>Customer</th><th>Service</th><th className="ops-num">USD</th><th className="ops-num">Units</th><th>Source</th><th>Reference</th><th>Reason</th><th>Actor</th></tr></thead>
      <tbody>{rows.map(r=><tr id={"entry-"+r.id} key={r.id}><td><strong>#{r.id}</strong></td><td>{r.created_at.slice(0,10)}</td><td><span className="ops-pill" data-tone={/refund|suspend|fail/i.test(r.action)?"bad":/payment|topup|earned|activate/i.test(r.action)?"good":/invoice|reconcile|reserve/i.test(r.action)?"warn":"neutral"}>{r.action}</span></td><td>{r.customer||"—"}</td><td>{services[r.service as keyof typeof services]||r.service||"—"}</td><td className="ops-num">{r.cents==null?"—":money(r.cents)}</td><td className="ops-num">{r.units==null?"—":r.units}</td><td>{r.source||"—"}</td><td>{r.reference||"—"}</td><td>{r.reason||"—"}</td><td>{r.actor||"—"}</td></tr>)}</tbody></table>
      {!rows.length&&<p className="ops-table-empty">No matching entries.</p>}</div>}
      <div className="ops-pagination"><span>Page {history}</span><div className="ops-pagination-btns"><button type="button" disabled={history===1||auditLoading} onClick={()=>{setAuditLoading(true);setHistory(history-1)}}>Previous</button><button type="button" disabled={rows.length<50||auditLoading} onClick={()=>{setAuditLoading(true);setHistory(history+1)}}>Next</button></div></div></section>}
    </>;
}



type Setup = {challenge:string;key:string;qr:string};

function AuthenticatorSetup({setup,csrf="",root,onCancel,endpoint="session/setup/confirm"}:{endpoint?:string;setup:Setup;csrf?:string;root:string;onCancel:()=>void}) {
  const [codes,setCodes]=useState<string[]>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function confirm(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const code=new FormData(e.currentTarget).get("code");
    setBusy(true);setError("");
    try {const result=await api(endpoint,"POST",{challenge:setup.challenge,code},csrf);setCodes(result.codes)}
    catch(cause){setError((cause as Error).message)}finally{setBusy(false)}
  }
  if(codes)return <section className="ops-login"><h2>Save your recovery codes</h2><p>Store these single-use codes in your password manager. They appear only once.</p>
    <ul>{codes.map(c=><li key={c}><code>{c}</code></li>)}</ul>
    <button onClick={()=>window.location.assign(root+"/login")}>Saved — Sign in with a fresh code</button></section>;
  return <form className="ops-login" onSubmit={confirm}><h2>Set up authenticator</h2>
    <p>Scan this code in your authenticator app.</p>
    <Image width={224} height={224} unoptimized style={{background:"white"}} src={setup.qr} alt="Authenticator enrollment QR code"/>
    <details className="ops-disclosure ops-disclosure-compact">
      <summary>
        <span className="ops-disclosure-lead" style={{gap:"8px"}}>
          <KeyRound size={14} aria-hidden="true" style={{color:"var(--brand)"}}/>
          <span>Enter setup key manually</span>
        </span>
        <ChevronDown size={14} className="ops-disclosure-chevron" aria-hidden="true"/>
      </summary>
      <div className="ops-disclosure-body">
        <code className="ops-code-box">{setup.key}</code>
      </div>
    </details>
    <label>Six-digit code<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required/></label>
    {error&&<p role="alert">{error}</p>}<button disabled={busy}>Confirm setup</button><button type="button" disabled={busy} onClick={onCancel}>Cancel</button></form>;
}

function Replacement({csrf,root}:{csrf:string;root:string}){
  const [open,setOpen]=useState(false);
  const [setup,setSetup]=useState<Setup>();
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  if(setup)return <AuthenticatorSetup setup={setup} csrf={csrf} root={root} onCancel={()=>{setSetup(undefined);setOpen(false)}}/>;
  if(!open)return <button onClick={()=>setOpen(true)}>Replace authenticator</button>;
  return <form onSubmit={async e=>{
    e.preventDefault();const code=new FormData(e.currentTarget).get("code");setBusy(true);setError("");
    try{setSetup(await api("session/replace","POST",{code},csrf))}
    catch(cause){setError((cause as Error).message)}finally{setBusy(false)}
  }}><label>Fresh authenticator code or unused recovery code<input name="code" type="password" autoComplete="one-time-code" required/></label>
  {error&&<p role="alert">{error}</p>}<button disabled={busy}>Verify and replace</button><button type="button" disabled={busy} onClick={()=>setOpen(false)}>Cancel</button></form>;
}

function TrustedDevicesControl({csrf,count}:{csrf:string;count:number}) {
  const {refreshSession}=useAdminSession();
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState("");
  const [error,setError]=useState("");
  return <>
    <button
      type="button"
      disabled={busy||count===0}
      onClick={async()=>{
        setBusy(true);setStatus("");setError("");
        try{
          await api("session/trusted-devices","DELETE",undefined,csrf);
          await refreshSession();
          setStatus("Revoked trusted devices. Authenticator verification will be required on next sign-in.");
        }catch(cause){
          setError((cause as Error).message);
        }finally{
          setBusy(false);
        }
      }}
    >
      {busy?"Revoking...":`Revoke trusted devices (${count})`}
    </button>
    {status&&<p role="status" style={{width:"100%",marginTop:"6px"}}>{status}</p>}
    {error&&<p role="alert" style={{width:"100%",marginTop:"6px"}}>{error}</p>}
  </>;
}

function AdminLogin({root}:{root:string}) {
  const router=useRouter();
  const {refreshSession}=useAdminSession();
  const [email,setEmail]=useState("");
  const [setup,setSetup]=useState<Setup>();
  const [invited,setInvited]=useState(false);
  const [challenge,setChallenge]=useState("");
  const [code,setCode]=useState("");
  const [recovery,setRecovery]=useState(false);
  const [rememberDevice,setRememberDevice]=useState(false);
  const [pending,setPending]=useState(false);
  const [error,setError]=useState("");

  const [staffToken,setStaffToken]=useState("");
  useEffect(()=>{
    const token=new URLSearchParams(window.location.hash.slice(1)).get("invite");
    if(token){
      // Capture the invitation after hydration before removing it from browser history.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStaffToken(token);
      window.history.replaceState(null,"",window.location.pathname);
    }
  },[]);
  if(staffToken){
    if(setup)return <AuthenticatorSetup root={root} setup={setup} endpoint="staff-management/confirm" onCancel={()=>setSetup(undefined)}/>;
    return <form className="ops-login" onSubmit={async event=>{
      event.preventDefault();const data=new FormData(event.currentTarget);
      if(data.get("password")!==data.get("confirm")){setError("Passwords must match.");return}
      setPending(true);setError("");
      try{setSetup(await api("staff-management/activate","POST",{token:staffToken,password:data.get("password")}))}
      catch(cause){setError((cause as Error).message)}finally{setPending(false)}
    }}><h1>Accept staff invitation</h1>
      <label>Create password<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={512} required/></label>
      <label>Confirm password<input name="confirm" type="password" autoComplete="new-password" required/></label>
      {error&&<p role="alert">{error}</p>}<button disabled={pending}>Set up authenticator</button></form>
  }

  function changeStep(next:string, useRecovery=false) {
    setChallenge(next);
    setRecovery(useRecovery);
    if(!next) setRememberDevice(false);
    setCode("");
    setError("");
  }

  async function verify(value:string) {
    if(pending) return;
    if(!(recovery ? /^[a-f0-9]{20}$/ : /^\d{6}$/).test(value)){
      setError(recovery ? "Enter a single 20-character recovery code." : "Enter all six digits.");
      return;
    }
    setPending(true);
    setError("");
    try {
      await api("session","POST",{challenge,code:value,remember_device:rememberDevice});
      await refreshSession();
      router.replace(root);
    } catch (cause) {
      if(cause instanceof VerificationExpired) changeStep("");
      setCode("");
      setError((cause as Error).message);
      setPending(false);
    }
  }

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(pending) return;
    if(challenge) return verify(code);
    const fields=new FormData(event.currentTarget);
    const password=fields.get("password");
    setPending(true);
    setError("");
    try {
      const result = await api("session/start","POST",{email,password,invitation:fields.get("invitation")||""});
      if(result.invitationRequired){setInvited(true);return}
      if(result.setup){setSetup(result);return}
      if(result.authenticated){
        await refreshSession();
        router.replace(root);
        return;
      }
      changeStep(result.challenge);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setPending(false);
    }
  }

  if(setup)return <AuthenticatorSetup setup={setup} root={root} onCancel={()=>setSetup(undefined)}/>;
  return <form className="ops-login" onSubmit={submit} aria-busy={pending}>
    <div className="ops-title"><ShieldCheck size={22}/>
      <h1>{challenge ? "Verify your identity" : "Admin sign in"}</h1>
    </div>
    {!challenge ? <>
      <label>Email<input name="email" type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="username" required/></label>
      {invited&&<label>Staff enrollment invitation<input type="password" name="invitation" autoComplete="off" required/></label>}
      <label>Password<input name="password" type="password" autoComplete="current-password" required/></label>
    </> : recovery ? (
      <label>Recovery code
        <input autoFocus type="password" autoComplete="off" value={code} readOnly={pending}
          onChange={e=>setCode(e.target.value.replace(/\s/g,"").toLowerCase())} required/>
        <small>Enter one unused 20-character recovery code.</small>
      </label>
    ) : (
      <label>Enter the six digits from your authenticator app
        <span className="ops-digits">
          <input autoFocus aria-label="Six-digit authenticator code" inputMode="numeric"
            autoComplete="one-time-code" value={code} readOnly={pending} required
            onChange={e=>{
              const next=e.target.value.replace(/\s/g,"");
              if(!/^\d{0,6}$/.test(next)) return;
              setCode(next);
              setError("");
              if(next.length===6) void verify(next);
            }}/>
          {Array.from({length:6},(_,i)=><span key={i} aria-hidden="true" data-current={i===code.length}>{code[i]}</span>)}
        </span>
      </label>
    )}
    {error&&<p role="alert">{error}</p>}
    {challenge&&(
      <label className="ops-remember-check">
        <input
          type="checkbox"
          checked={rememberDevice}
          disabled={pending}
          onChange={e=>setRememberDevice(e.target.checked)}
        />
        <span>Remember this device for 30 days</span>
      </label>
    )}
    <button type="submit" disabled={pending}>{pending?"Checking...":challenge?"Verify":"Continue"}</button>
    {challenge&&<div className="ops-login-links">
      <button type="button" disabled={pending} onClick={()=>changeStep(challenge,!recovery)}>
        {recovery?"Use authenticator app":"Use a recovery code"}
      </button>
      <button type="button" disabled={pending} onClick={()=>changeStep("")}>Back to sign in</button>
    </div>}
  </form>;
}

const revenueIcons = {call_colleague:Headphones, skybeak:BrainCircuit, marketplace:Blocks, shared:Layers};

function RevenueBreakdown({totals}: Pick<Summary,"totals">) {
  const entries = (Object.keys(services) as Array<keyof typeof services>).map(id => ({
    id, Icon: revenueIcons[id], label: services[id],
    amount: totals?.reduce((sum,row) => row.action==="earned" && row.service===id
      ? sum+Number(row.cents) : sum, 0) ?? 0,
  }));
  const total = entries.reduce((sum,row) => sum+row.amount,0);
  const percent = new Intl.NumberFormat("en-US",{style:"percent",maximumFractionDigits:1});
  let offset = 0;
  const segments = entries.filter(row=>row.amount>0).map(row=>{
    const start = offset;
    offset += row.amount / total * 100;
    return `var(--rev-${row.id}) ${start}% ${offset}%`;
  });

  return (
    <section className="ops-revenue" aria-labelledby="revenue-heading" aria-busy={!totals}>
      <div className="rev-header">
        <h3 id="revenue-heading">Earned revenue by service</h3>
        <span>USD</span>
      </div>
      <div className="rev-body">
        <div className="rev-summary">
          <div className="rev-ring" aria-hidden="true"
            style={{background:total ? `conic-gradient(${segments.join(",")})` : "var(--line)"}} />
          <div className="rev-value">
            <small>Total earned</small>
            <strong>{!totals ? "—" : total ? money(total) : "—"}</strong>
          </div>
        </div>
        <ul>
          {entries.map(({id,Icon,label,amount})=>(
            <li key={id} style={{"--service-color":`var(--rev-${id})`} as React.CSSProperties}>
              <span className="rev-icon"><Icon size={17} aria-hidden="true"/></span>
              <span>{label}</span>
              <strong>{totals ? money(amount) : "—"}</strong>
              <span className="rev-share">{total ? percent.format(amount/total) : "—"}</span>
            </li>
          ))}
        </ul>
      </div>
      <p>{!totals ? "Loading revenue…" : total
        ? "Based on manually recognized revenue for the selected period. Unused prepaid credits are excluded."
        : "No earned revenue recorded for this period. Service shares appear once revenue is recognized."}</p>
    </section>
  );
}
