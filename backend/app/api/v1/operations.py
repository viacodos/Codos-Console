"""Operations ledger. A paid allocation is one event, never a second receipt."""
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, ConfigDict
from sqlalchemy import select, text, update
from sqlalchemy.exc import IntegrityError
from app.core.operations import session
from app.core.database import get_db
from app.core.config import settings
from app.models.user import User, ServiceBalance, UserServiceSubscription
from app.models.call_colleague import CcTenant, CcMinuteRecharge, CcBillingEvent
from app.services.voice_access import latest_period, TIERS
from app.api.v1.users import my_balances, user_profile, service_payload

router = APIRouter(prefix="/admin")


class Entry(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True,extra="forbid")
    action: Literal["payment","topup","promo","expense","snapshot","refund","note","suspend","activate","invoice","earned","subscription"]
    customer: str | None = Field(None,max_length=36)
    service: Literal["call_colleague","skybeak","marketplace","shared"]
    cents: int = Field(0,ge=0,le=9999999999)
    units: int = Field(0,ge=0,le=2000000000)
    source: str = Field(min_length=1,max_length=80)
    reference: str = Field(min_length=1,max_length=120)
    reason: str = Field(min_length=1,max_length=500)
    expected_before: int | None = None
    request_id: str = Field(min_length=16,max_length=80)
    related: int | None = None
    plan: Literal["starter","pro","enterprise"] | None = None
    days: int = Field(0,ge=0,le=366)


def authorize(staff, action):
    support = action in ("note","suspend","activate")
    if staff["permission"] != "owner" and not (support and staff["permission"]=="support"):
        raise HTTPException(403,"Insufficient permissions")
    if not support and not settings.OPS_WRITES:
        raise HTTPException(403,"Financial writes disabled")
    if not staff["fresh"] and action != "note":
        raise HTTPException(403,"Sign in again to verify this change")


def validate(e):
    if e.request_id.startswith(("polar:", "gateway:", "settle:")):
        raise HTTPException(422,"Reserved identifier")
    if e.action=="subscription":
        if e.service not in ("call_colleague","skybeak") or not e.plan or e.cents:
            raise HTTPException(422,"Select an eligible service and plan")
        if e.service=="call_colleague" and not e.days:
            raise HTTPException(422,"Enter voice service days")
    if e.action in ("payment","topup","refund","expense","invoice","earned") and not e.cents:
        raise HTTPException(422,"A positive USD amount is required")
    if e.action in ("promo","note","suspend","activate") and e.cents:
        raise HTTPException(422,"No payment allowed")
    if e.action in ("promo","topup"):
        if not e.units or e.service=="shared":
            raise HTTPException(422,"Choose a service and positive units")
    elif e.units:
        raise HTTPException(422,"Only allocations accept units")
    if e.source.lower()=="polar":
        raise HTTPException(422,"Polar records are imported automatically")
    if e.action not in ("snapshot","expense") and not e.customer:
        raise HTTPException(422,"Select a customer")
    if e.action in ("refund","earned") and not e.related:
        raise HTTPException(422,"Enter original receipt ID")


@router.get("/customers")
async def customers(q:str="",page:int=1,staff=Depends(session),db=Depends(get_db),service:str="",plan:str="",status:str=""):
    statement=select(User).where(User.role=="user",
        User.full_name.ilike("%"+q+"%") | User.email.ilike("%"+q+"%") | (User.id==q))
    if status:
        statement=statement.where(User.account_status==status)
    if service or plan:
        subscriptions=select(UserServiceSubscription.user_id)
        if service:
            subscriptions=subscriptions.where(UserServiceSubscription.service_type==service)
        if plan:
            subscriptions=subscriptions.where(UserServiceSubscription.plan==plan)
        statement=statement.where(User.id.in_(subscriptions))
    rows=(await db.scalars(statement.order_by(User.created_at.desc(),User.id).offset(max(0,page-1)*25).limit(26))).all()
    profiles={u.id:{**user_profile(u),"services":[]} for u in rows[:25]}
    if profiles:
        subs=await db.scalars(select(UserServiceSubscription).where(UserServiceSubscription.user_id.in_(profiles.keys())))
        for sub in subs:
            profiles[sub.user_id]["services"].append(service_payload(sub))
    return {"rows":list(profiles.values()),"more":len(rows)>25}


@router.get("/customers/{uid}")
async def customer(uid:str,staff=Depends(session),db=Depends(get_db)):
    user=await db.get(User,uid)
    if not user or user.role!="user":
        raise HTTPException(404)
    services=await db.scalars(select(UserServiceSubscription).where(UserServiceSubscription.user_id==uid))
    return {**user_profile(user),"services":[service_payload(s) for s in services],
            "balances":await my_balances(user,db)}


def _utc_window(start: date, end: date) -> tuple[datetime, datetime, datetime, datetime]:
    if end < start or (end - start).days > 366:
        raise HTTPException(422, "Choose up to 367 days")
    stop = end + timedelta(days=1)
    start_naive = datetime(start.year, start.month, start.day)
    stop_naive = datetime(stop.year, stop.month, stop.day)
    return (
        start_naive.replace(tzinfo=timezone.utc),
        stop_naive.replace(tzinfo=timezone.utc),
        start_naive,
        stop_naive,
    )


@router.get("/overview")
async def overview(start:date,end:date,staff=Depends(session),db=Depends(get_db),customer:str=""):
    start_utc, stop_utc, start_naive, stop_naive = _utc_window(start, end)
    uid = customer.strip()
    result={"customers":await db.scalar(text("select count(*) from users where role='user'")),
            "subscriptions":await db.scalar(text("select count(*) from user_service_subscriptions where status='active'")),
            "permission":staff["permission"],"writes":settings.OPS_WRITES}
    if staff["permission"] in ("owner","finance"):
        result["health"]={
            "PostgreSQL":"Connected",
            "Vapi":"Configured" if settings.VAPI_PRIVATE_API_KEY else "Missing key",
            "Polar":"Configured" if settings.CC_POLAR_TOKEN and settings.CC_POLAR_WEBHOOK_SECRET else "Setup required",
            "Twilio":"Configured" if settings.TWILIO_ACCOUNT_SID and settings.TWILIO_AUTH_TOKEN else "Setup required",
        }
        result["usage"]=(await db.execute(text("""select
          (select coalesce(sum(prompt_tokens+completion_tokens),0)::bigint from usage_logs
           where status_code between 200 and 299 and created_at>=:start_naive and created_at<:stop_naive
           and (:uid='' or user_id=:uid)) as tokens,
          (select count(*) from ops_events where action='usage' and created_at>=:start_utc and created_at<:stop_utc
           and (:uid='' or customer=:uid)) as requests"""),
           dict(uid=uid,start_naive=start_naive,stop_naive=stop_naive,start_utc=start_utc,stop_utc=stop_utc))).mappings().one()
        result["outstanding"]=await db.scalar(text("""select coalesce(sum(i.cents-
            (select coalesce(sum(r.cents),0) from ops_events r where r.related=i.id)),0)::bigint from ops_events i
            where i.action='invoice' and (:uid='' or i.customer=:uid)"""),dict(uid=uid))
        result["providers"]=(await db.execute(text("""select distinct on (source) source,cents,created_at,
            created_at < now()-interval '7 days' as stale from ops_events where action='snapshot'
            order by source,id desc"""))).mappings().all()
        result["alerts"]=await db.scalar(text("""select count(*) from ops_events e where action='reconcile'
            or (action='reserve' and created_at<now()-interval '10 minutes'
            and not exists(select 1 from ops_events r where r.related=e.id))"""))
        result["totals"]=(await db.execute(text("""select service,action,sum(cents)::bigint as cents from ops_events
          where (:uid='' or customer=:uid) and created_at>=:start_utc and created_at<:stop_utc and cents>0 group by service,action"""),
          dict(start_utc=start_utc,stop_utc=stop_utc,uid=uid))).mappings().all()
    return result


@router.get("/audit-logs")
async def records(start:date,end:date,customer:str="",action:str="",page:int=1,staff=Depends(session),db=Depends(get_db),service:str=""):
    start_utc, stop_utc, _, _ = _utc_window(start, end)
    if staff["permission"]=="viewer":
        return []
    customer = customer.strip()
    allowed = staff["permission"]=="support"
    query = """select * from ops_events where created_at>=:start_utc and created_at<:stop_utc
        and (:customer='' or customer=:customer) and (:action='' or action=:action) and (:service='' or service=:service)"""
    if action in ("payment","topup"):
        query += " and action in ('payment','topup')" if action=="payment" else " and action in ('topup','promo')"
        action=""
    if allowed:
        query+=" and action in ('note','activate','suspend')"
    return (await db.execute(text(query+" order by id desc limit 50 offset :offset"),
        dict(start_utc=start_utc,stop_utc=stop_utc,customer=customer,action=action,service=service,offset=max(0,page-1)*50))).mappings().all()


@router.get("/staff")
async def staff_list(staff=Depends(session),db=Depends(get_db)):
    if staff["permission"]!="owner":
        raise HTTPException(403)
    return (await db.execute(text("select email,permission from ops_staff join users on users.id=user_id"))).mappings().all()


@router.post("/entries/preview")
async def preview(e:Entry,staff=Depends(session),db=Depends(get_db)):
    authorize(staff,e.action)
    validate(e)
    if e.customer:
        detail=await customer(e.customer,staff,db)
        if e.units:
            field={"skybeak":"tokens","marketplace":"prepaidCents","call_colleague":"minutes"}[e.service]
            before=detail["balances"][field]
            if field=="minutes" and before is None:
                raise HTTPException(409,"No voice agent")
            return {"email":detail["email"],"unit":field,"before":before,"after":(before or 0)+e.units}
        return {"email":detail["email"]}
    return {"provider":e.source}


@router.post("/entries")
async def post(e:Entry,staff=Depends(session),db=Depends(get_db)):
    authorize(staff,e.action)
    validate(e)
    data={**e.model_dump(),"actor":staff["id"],"source":e.source.lower()}
    if e.action=="subscription":
        data["reason"]=f"{e.plan} / {e.days} days / {e.reason}" if e.days else f"{e.plan} / {e.reason}"
    await db.execute(text("select pg_advisory_xact_lock(hashtext(:key))"), {"key":e.request_id})
    existing=(await db.execute(text("""select id, actor, action, customer, service, units, cents,
        reference, related, source, reason from ops_events where request_id=:key"""),
        {"key":e.request_id})).mappings().first()
    if existing:
        if any(existing[k]!=data[k] for k in existing if k!="id"):
            raise HTTPException(409,"Request identifier already used for a different entry")
        return {"id":existing["id"]}
    if e.customer:
        user=await db.scalar(select(User).where(User.id==e.customer,User.role=="user").with_for_update())
        if not user:
            raise HTTPException(404)
    if e.units and "expected_before" in e.model_fields_set:
        field={"skybeak":"tokens","marketplace":"prepaidCents","call_colleague":"minutes"}[e.service]
        if (await my_balances(user,db))[field] != e.expected_before:
            raise HTTPException(409,"Balance changed. Edit details and review the current balance.")
    if e.action=="subscription":
        sub=await db.scalar(select(UserServiceSubscription).where(
            UserServiceSubscription.user_id==user.id,UserServiceSubscription.service_type==e.service).with_for_update())
        if not sub:
            raise HTTPException(409,"Customer must onboard first")
        if e.service=="call_colleague":
            period=await latest_period(db,user.id)
            if period and period.kind!="manual":
                raise HTTPException(409,"Manage this subscription in Polar")
            now=datetime.utcnow()
            extend=period and period.period_end>now
            db.add(CcBillingEvent(id="manual:"+e.request_id,owner=user.id,kind="manual",
                reference=e.reference,occurred_at=now,period_start=period.period_start if extend else now,
                period_end=(period.period_end if extend else now)+timedelta(days=e.days)))
            await db.execute(update(CcTenant).where(CcTenant.user_id==user.id).values(plan_tier=TIERS[e.plan]))
        sub.plan=e.plan
        sub.status="active"
    if e.action in ("activate","suspend"):
        user.account_status="active" if e.action=="activate" else "suspended"
    if e.related:
        receipt=(await db.execute(text("select * from ops_events where id=:id for update"),dict(id=e.related))).mappings().first()
        if not receipt or receipt.customer!=e.customer or receipt.service!=e.service:
            raise HTTPException(409,"Original transaction does not match")
        if e.action in ("refund","earned") and receipt.action not in ("payment","topup"):
            raise HTTPException(409,"Select a payment")
        if e.action in ("topup","payment") and receipt.action!="invoice":
            raise HTTPException(409,"Select an invoice")
        if e.action not in ("refund","earned","payment","topup"):
            raise HTTPException(422,"Unexpected linked transaction")
        applied=await db.scalar(text("select coalesce(sum(cents),0) from ops_events where related=:id"),dict(id=e.related))
        if applied+e.cents>receipt.cents:
            raise HTTPException(409,"Amount exceeds remaining receipt or invoice")
        if e.action=="refund" and receipt.units:
            raise HTTPException(409,"Allocated credit requires manual reconciliation before refund")
    if e.units:
        now=datetime.utcnow()
        if e.service=="call_colleague":
            tenant=await db.scalar(select(CcTenant).where(CcTenant.user_id==user.id).order_by(CcTenant.created_at).limit(1))
            if not tenant:
                raise HTTPException(409,"No voice agent")
            db.add(CcMinuteRecharge(tenant_id=tenant.id,pack_id="custom",pack_name="Admin recharge",
                 price_usd=Decimal(e.cents)/100,minutes=e.units,created_at=now,expires_at=now+timedelta(days=90)))
        else:
            balance=await db.get(ServiceBalance,user.id,with_for_update=True)
            if not balance:
                balance=ServiceBalance(user_id=user.id)
                db.add(balance)
            if e.service=="skybeak":
                if balance.opening_tokens is None:
                    balance.tokens_as_of=now
                balance.opening_tokens=(balance.opening_tokens or 0)+e.units
            else:
                balance.prepaid_cents=(balance.prepaid_cents or 0)+e.units
    try:
        entry=await db.scalar(text("""insert into ops_events(actor,action,customer,service,cents,units,source,reference,reason,request_id,related)
          values(:actor,:action,:customer,:service,:cents,:units,:source,:reference,:reason,:request_id,:related) returning id"""),data)
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(409,"Duplicate transaction or invalid allocation") from exc
    return {"id":entry}
