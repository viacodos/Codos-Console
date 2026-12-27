from hashlib import sha256
from fastapi import HTTPException
from sqlalchemy import select, func, text, update
from app.core.config import settings
from app.models.skybeak import UsageLog
from app.models.user import User, ServiceBalance


async def check_tokens(db, uid, required, lock=False):
    if not settings.OPS_ENFORCE_TOKENS:
        return
    if not await db.scalar(select(User.id).where(User.id == uid, User.account_status == "active")):
        raise HTTPException(403, "Inactive account")
    stmt = select(ServiceBalance).where(ServiceBalance.user_id == uid)
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    account = await db.scalar(stmt)
    if account is None or account.opening_tokens is None:
        return
    spent = await db.scalar(select(func.sum(UsageLog.prompt_tokens + UsageLog.completion_tokens)).where(
        UsageLog.user_id == uid, UsageLog.created_at >= account.tokens_as_of,
        UsageLog.status_code.between(200,299)))
    if required < 0 or account.opening_tokens < (spent or 0) + required:
        raise HTTPException(402, "Insufficient AI tokens")


async def reserve_request(db, uid, slug, key):
    price = settings.OPS_MARKETPLACE_CENTS.get(slug)
    if price is None:
        return None
    if price <= 0 or not key or len(key)>128:
        raise HTTPException(422,"A configured per-request price and Idempotency-Key are required")
    ref = "gateway:" + sha256(f"{uid}:{slug}:{key}".encode()).hexdigest()
    row = await db.scalar(text("""insert into ops_events(actor,action,customer,service,cents,request_id,reason)
        values('gateway','reserve',:uid,'marketplace',:price,:ref,:slug)
        on conflict do nothing returning id"""),dict(uid=uid,price=price,ref=ref,slug=slug))
    if not row:
        raise HTTPException(409,"Request already submitted")
    result = await db.execute(update(ServiceBalance).where(ServiceBalance.user_id==uid,
        ServiceBalance.prepaid_cents>=price, ServiceBalance.user_id.in_(
            select(User.id).where(User.account_status=="active")))
        .values(prepaid_cents=ServiceBalance.prepaid_cents-price))
    if result.rowcount != 1:
        raise HTTPException(402,"Insufficient prepaid credits or inactive account")
    await db.commit()
    return row,uid,price


async def settle_request(db, reservation, success):
    if not reservation:
        return
    row,uid,price = reservation
    if not success:
        await db.execute(update(ServiceBalance).where(ServiceBalance.user_id==uid)
                         .values(prepaid_cents=ServiceBalance.prepaid_cents+price))
    await db.execute(text("""insert into ops_events(actor,action,customer,service,cents,related,request_id)
        values('gateway',:action,:uid,'marketplace',:price,:row,:key)"""),
        dict(action="usage" if success else "release",uid=uid,price=price,row=row,key=f"settle:{row}"))
