export type Entry = { id:number; created_at:string; action:"invoice"|"payment"|"topup"|"refund"; service:string; cents:number; units:number|null; reference:string|null; related:number|null };

export function groupCustomerBilling(rows: Entry[]) {
  const invoices=rows.filter(r=>r.action==="invoice");
  const transactions=rows.filter(r=>r.action!=="invoice");
  const payments=new Map<number,Entry[]>();
  for(const r of transactions){
    if(r.related && r.action!=="refund"){
      const group=payments.get(r.related)||[];
      group.push(r);
      payments.set(r.related,group);
    }
  }
  const due=(r:Entry)=>Math.max(0,r.cents-(payments.get(r.id)||[]).reduce((n,p)=>n+p.cents,0));
  return {invoices, transactions, payments, due};
}
