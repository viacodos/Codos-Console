"""Owner-managed staff invitations. Activation and MFA enrollment commit together."""
import json
import secrets
import time
from html import escape
from typing import Literal
from uuid import uuid4

from cryptography.fernet import InvalidToken
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.core.config import settings
from app.core.database import get_db
from app.core.operations import authenticator_setup, digest, session, valid_code
from app.core.security import encrypt_secret, get_fernet, hash_password
from app.models.user import User
from app.services.email_delivery import EmailPayload, email_delivery_unavailable_reason, send_smtp_email

router = APIRouter(prefix="/admin/staff-management")
Role = Literal["viewer", "finance", "support", "owner"]


class Invite(BaseModel):
    email: str = Field(max_length=320, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
    role: Role = "viewer"
    login_path: str = Field(pattern=r"^/secured/[a-zA-Z0-9_-]+/admin/login$")


class Activate(BaseModel):
    token: str = Field(min_length=40, max_length=100)
    password: str = Field(min_length=12, max_length=512)


class Confirm(BaseModel):
    challenge: str = Field(max_length=4096)
    code: str = Field(pattern=r"^[0-9]{6}$")


class StaffChange(BaseModel):
    role: Role
    status: Literal["active","suspended"]


async def owner(staff=Depends(session)):
    if staff["permission"] != "owner":
        raise HTTPException(403,"Owner access required")
    return staff


async def fresh_owner(staff=Depends(owner), db=Depends(get_db)):
    if not staff["fresh"]:
        raise HTTPException(403,"Sign in again to verify this change.")
    await db.execute(text("select pg_advisory_xact_lock(783211)"))
    permitted = await db.scalar(text("""select 1 from ops_staff s join users u on u.id=s.user_id
        where s.user_id=:id and s.permission='owner' and u.account_status='active' and u.role='admin'"""),staff)
    if not permitted:
        raise HTTPException(403,"Owner access required")
    return staff


async def audit(db,actor,action,reason):
    await db.execute(text("insert into ops_events(actor,action,reason) values(:actor,:action,:reason)"),
                     dict(actor=actor,action=action,reason=reason))


@router.get("")
async def directory(response:Response, staff=Depends(owner), db=Depends(get_db)):
    response.headers["Cache-Control"]="no-store"
    users = await db.execute(text("""select u.id,u.email,s.permission as role,
        case when u.account_status='suspended' then 'suspended'
        when s.secret like 'invite:%' then 'pending enrollment' else 'active' end as status
        from users u join ops_staff s on u.id=s.user_id order by u.email"""))
    invites = await db.execute(text("""select id,email,permission as role,expires_at,
        case when expires_at<=now() then 'expired' else 'pending' end as status
        from ops_staff_invites where revoked_at is null and accepted_at is null order by expires_at desc"""))
    return {"accounts":users.mappings().all(),"invitations":invites.mappings().all()}


@router.post("/invite")
async def issue(body:Invite,response:Response,staff=Depends(fresh_owner),db=Depends(get_db)):
    email=body.email.lower()
    if await db.scalar(text("select id from users where lower(email)=:email"),{"email":email}):
        raise HTTPException(409,"This email already belongs to an account. Use a dedicated staff email.")
    await db.execute(text("""update ops_staff_invites set revoked_at=now() where email=:email
        and revoked_at is null and accepted_at is null"""),{"email":email})
    token=secrets.token_urlsafe(32)
    invite_id=str(uuid4())
    await db.execute(text("""insert into ops_staff_invites(id,email,permission,inviter,token_digest,expires_at)
        values(:id,:email,:role,:owner,:hash,now()+interval '30 minutes')"""),
        dict(id=invite_id,email=email,role=body.role,owner=staff["id"],hash=digest(token)))
    await audit(db,staff["id"],"staff_invited",f"{email} ({body.role})")
    await db.commit()
    path=body.login_path+"#invite="+token
    sent=False
    if email_delivery_unavailable_reason(require_alerts_enabled=False) is None:
        url=(settings.FRONTEND_URL or settings.APP_PUBLIC_URL).rstrip("/")+path
        message=EmailPayload(email,"Codos staff invitation","Accept your invitation within 30 minutes: "+url,
                             f'<a href="{escape(url,quote=True)}">Accept your Codos staff invitation</a> (expires in 30 minutes).',
                             f"<staff-{invite_id}@codos.local>")
        sent=(await send_smtp_email(message, require_alerts_enabled=False)).ok
    response.headers["Cache-Control"]="no-store"
    return {"path":path,"sent":sent}


@router.delete("/invite/{invite_id}")
async def revoke(invite_id:str,staff=Depends(fresh_owner),db=Depends(get_db)):
    email=await db.scalar(text("""update ops_staff_invites set revoked_at=now() where id=:id
        and accepted_at is null and revoked_at is null returning email"""),{"id":invite_id})
    if not email:
        raise HTTPException(404,"Invitation unavailable")
    await audit(db,staff["id"],"staff_invite_revoked",email)
    await db.commit()
    return {"revoked":True}


async def pending(db,token_digest):
    row=(await db.execute(text("""select id,email,permission from ops_staff_invites
        where token_digest=:hash and accepted_at is null and revoked_at is null
        and expires_at>clock_timestamp() for update"""),{"hash":token_digest})).mappings().first()
    if not row:
        raise HTTPException(410,"Invitation expired or unavailable. Ask an owner for a new link.")
    return row


@router.post("/activate")
async def activate(body:Activate,response:Response,db=Depends(get_db)):
    fingerprint=digest(body.token)
    invite=await pending(db,fingerprint)
    return authenticator_setup(invite.email,["staff-activation",fingerprint,hash_password(body.password)],response)


@router.post("/confirm")
async def confirm(body:Confirm,response:Response,db=Depends(get_db)):
    try:
        purpose,fingerprint,password_hash,key=json.loads(get_fernet().decrypt(body.challenge.encode(),ttl=300))
        if purpose!="staff-activation":
            raise ValueError()
    except (InvalidToken,ValueError,TypeError):
        raise HTTPException(410,"Setup expired. Reopen your invitation.")
    invite=await pending(db,fingerprint)
    step=int(time.time()//30)
    if not valid_code(key,body.code,step):
        raise HTTPException(422,"Enter the current code from your authenticator.")
    user=User(email=invite.email,full_name=invite.email.split("@")[0],role="admin",password_hash=password_hash)
    db.add(user)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409,"Email already registered. Contact an owner.")
    codes=[secrets.token_hex(10) for _ in range(8)]
    await db.execute(text("""insert into ops_staff(user_id,permission,secret,recovery,last_step)
        values(:uid,:role,:key,cast(:codes as jsonb),:step)"""),
        dict(uid=user.id,role=invite.permission,key=encrypt_secret(key),codes=json.dumps(list(map(digest,codes))),step=step))
    await db.execute(text("update ops_staff_invites set accepted_at=now() where id=:id"),{"id":invite.id})
    await audit(db,user.id,"staff_activated",invite.email)
    await db.commit()
    response.headers["Cache-Control"]="no-store"
    return {"codes":codes}


@router.patch("/accounts/{uid}")
async def change(uid:str,body:StaffChange,staff=Depends(fresh_owner),db=Depends(get_db)):
    row=(await db.execute(text("""select s.permission,u.account_status,u.email from ops_staff s
        join users u on u.id=s.user_id where s.user_id=:id for update"""),{"id":uid})).mappings().first()
    if not row:
        raise HTTPException(404,"Staff account unavailable")
    if row.permission=="owner" and (body.role!="owner" or body.status!="active"):
        another=await db.scalar(text("""select 1 from ops_staff s join users u on u.id=s.user_id
            where s.user_id<>:id and s.permission='owner' and s.secret not like 'invite:%'
            and u.role='admin' and u.account_status='active' limit 1"""),{"id":uid})
        if not another:
            raise HTTPException(409,"Keep at least one enrolled active owner.")
    await db.execute(text("update ops_staff set permission=:role where user_id=:id"),dict(role=body.role,id=uid))
    await db.execute(text("update users set account_status=:status where id=:id"),dict(status=body.status,id=uid))
    await db.execute(text("delete from ops_sessions where staff_id=:id"),{"id":uid})
    await db.execute(text("delete from ops_trusted_devices where staff_id=:id"),{"id":uid})
    if body.role!="owner" or body.status!="active":
        await db.execute(text("""update ops_staff_invites set revoked_at=now() where inviter=:id
            and accepted_at is null and revoked_at is null"""),{"id":uid})
    await audit(db,staff["id"],"staff_changed",f"{row.email}: {row.permission}/{row.account_status} to {body.role}/{body.status}")
    await db.commit()
    return {"updated":True}
