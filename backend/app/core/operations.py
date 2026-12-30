"""Privileged sessions. Provision with python -m app.core.operations EMAIL ROLE."""
import asyncio
import base64
import hashlib
import hmac
import secrets
import sys
import time
from urllib.parse import quote, urlencode
from cryptography.hazmat.primitives.hashes import SHA1
from cryptography.hazmat.primitives.twofactor.totp import TOTP
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.config import settings
from app.core.database import AsyncSessionLocal, get_db
from cryptography.fernet import InvalidToken
from app.core.security import get_fernet, encrypt_secret, decrypt_secret, verify_password
import json

router = APIRouter(prefix="/admin/session")
cookie = "codos_ops"
device_cookie = "codos_ops_device"
TRUSTED_DEVICE_DAYS = 30
TRUSTED_DEVICE_MAX_AGE = TRUSTED_DEVICE_DAYS * 86400


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def valid_code(secret, code, step):
    otp = TOTP(base64.b32decode(secret), 6, SHA1(), 30)
    return hmac.compare_digest(otp.generate(step * 30), code.encode())


async def provision(email, role):
    async with AsyncSessionLocal() as db:
        await db.execute(text("select pg_advisory_xact_lock(783211)"))
        uid = await db.scalar(text("""select id from users where email=:email and role='admin'
            and account_status='active' and password_hash is not null"""), {"email": email.lower()})
        if not uid:
            raise SystemExit("An active password-based admin is required")
        if role != "owner" and not await db.scalar(text(
                "select count(*) from ops_staff where permission='owner' and user_id<>:uid"), {"uid": uid}):
            raise SystemExit("Keep at least one owner")
        if role not in {"owner", "finance", "support", "viewer"}:
            raise SystemExit("Choose owner, finance, support or viewer.")
        invitation = secrets.token_urlsafe(32)
        marker = f"invite:{int(time.time())}:{digest(invitation)}"
        issued = await db.scalar(text("""insert into ops_staff(user_id,permission,secret,recovery)
            values(:uid,:role,:marker,'[]'::jsonb) on conflict(user_id) do update
            set permission=excluded.permission,secret=excluded.secret
            where ops_staff.secret like 'invite:%' returning user_id"""),
            dict(uid=uid, role=role, marker=marker))
        if not issued:
            raise SystemExit("Already enrolled. Use Settings > Security to replace the authenticator.")
        await db.execute(text("insert into ops_events(actor,action,customer,reason) values('cli','invitation',:uid,:role)"),dict(uid=uid,role=role))
        await db.commit()
        print("Private enrollment invitation (valid for 30 minutes):", invitation)


async def recover_mfa(email):
    invitation = secrets.token_urlsafe(32)
    marker = f"invite:{int(time.time())}:{digest(invitation)}"
    async with AsyncSessionLocal.begin() as db:
        await db.execute(text("select pg_advisory_xact_lock(783211)"))
        uid = await db.scalar(text("""
            update ops_staff s set secret=:marker, recovery='[]'::jsonb, last_step=0
            from users u where u.id=s.user_id and u.email=:email and u.role='admin'
            and u.account_status='active' and u.password_hash is not null
            returning s.user_id
        """), {"email": email.strip().lower(), "marker": marker})
        if not uid:
            raise SystemExit("No active password-based staff administrator with that email.")
        await db.execute(text("delete from ops_sessions where staff_id=:uid"), {"uid": uid})
        await db.execute(text("delete from ops_trusted_devices where staff_id=:uid"), {"uid": uid})
        await db.execute(text("""insert into ops_events(actor,action,customer,reason)
            values('cli','mfa_recovery',:uid,'Operator issued replacement invitation')"""), {"uid": uid})
    print("Private enrollment invitation (valid for 30 minutes):", invitation)


def authenticator_setup(email, claims, response):
    import segno
    key = base64.b32encode(secrets.token_bytes(20)).decode()
    label = quote("Codos Console:" + email, safe="")
    uri = "otpauth://totp/" + label + "?" + urlencode({"secret":key, "issuer":"Codos Console"})
    challenge = get_fernet().encrypt(json.dumps([*claims, key]).encode()).decode()
    response.headers["Cache-Control"] = "no-store"
    return {"setup":True,"challenge":challenge,"key":key,"qr":segno.make_qr(uri).svg_data_uri(scale=5)}




def setup_response(staff, binding, response):
    return authenticator_setup(staff.email, ["setup-v1", staff.email, challenge_binding(staff), binding], response)


class Credentials(BaseModel):
    invitation: str = Field(default="", max_length=128)
    email: str = Field(max_length=320)
    password: str = Field(max_length=512)


class Login(BaseModel):
    challenge: str = Field(max_length=2048)
    code: str = Field(max_length=32)
    remember_device: bool = False


async def _create_session(db: AsyncSession, request: Request, response: Response, staff, source: str = ""):
    uid = staff.user_id
    token = secrets.token_urlsafe(40)
    await db.execute(text("delete from ops_sessions where digest=:old or created_at<now()-interval '8 hours'"),
                     dict(old=digest(request.cookies.get(cookie, ""))))
    await db.execute(text("insert into ops_sessions(digest,staff_id) values(:key,:uid)"),
                     dict(key=digest(token), uid=uid))
    await db.execute(text("insert into ops_events(actor,action,source) values(:uid,'login',:source)"),
                     dict(uid=uid, source=source or None))
    is_secure = settings.CC_ENVIRONMENT != "development" or request.url.scheme == "https"
    response.set_cookie(cookie, token, httponly=True, secure=is_secure,
                        samesite="strict", max_age=28800, path=settings.API_V1_STR + "/admin")


async def _issue_trusted_device(db: AsyncSession, request: Request, response: Response, uid: str):
    await db.execute(
        text("delete from ops_trusted_devices where digest=:old or expires_at<now()"),
        dict(old=digest(request.cookies.get(device_cookie, ""))),
    )
    device_token = secrets.token_urlsafe(40)
    await db.execute(
        text("""insert into ops_trusted_devices(digest,staff_id,expires_at)
            values(:key,:uid,now()+interval '30 days')"""),
        dict(key=digest(device_token), uid=uid),
    )
    is_secure = settings.CC_ENVIRONMENT != "development" or request.url.scheme == "https"
    response.set_cookie(
        device_cookie,
        device_token,
        httponly=True,
        secure=is_secure,
        samesite="strict",
        max_age=TRUSTED_DEVICE_MAX_AGE,
        path=settings.API_V1_STR + "/admin/session",
    )


async def login_account(email, request, db):
    ip = request.client.host if request.client else "unknown"
    await db.execute(text("select pg_advisory_xact_lock(hashtext(:email))"),dict(email=email))
    failures = await db.scalar(text("""select count(*) from ops_events where action='login_failed'
        and (actor=:email or source=:ip) and created_at>now()-interval '10 minutes'"""),dict(email=email,ip=ip))
    if failures >= 8:
        raise HTTPException(429,"Too many attempts. Try again later.")
    staff = (await db.execute(text("""select s.*,u.email,u.password_hash from ops_staff s join users u on u.id=s.user_id
        where u.email=:email and u.account_status='active' and u.role='admin' for update of s"""),
        dict(email=email))).mappings().first()
    return staff, ip


async def reject(db, email, ip):
    await db.execute(text("insert into ops_events(actor,action,source) values(:email,'login_failed',:ip)"),
                     dict(email=email, ip=ip))
    await db.commit()
    raise HTTPException(401, "Invalid credentials or code")


def challenge_binding(staff):
    return digest(json.dumps([staff.user_id, staff.password_hash, staff.secret, staff.last_step, staff.recovery]))


@router.post("/start")
async def start_login(body: Credentials, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    email = body.email.strip().lower()
    staff, ip = await login_account(email, request, db)
    if not staff or not verify_password(body.password, staff.password_hash):
        await reject(db, email, ip)
    if staff.secret.startswith("invite:"):
        if not body.invitation:
            return {"invitationRequired": True}
        _, issued, expected = staff.secret.split(":")
        if time.time()-int(issued)>1800 or not hmac.compare_digest(expected,digest(body.invitation)):
            await reject(db,email,ip)
        return setup_response(staff,"invite",response)
    raw_device = request.cookies.get(device_cookie, "")
    if raw_device:
        matched = await db.scalar(
            text("""update ops_trusted_devices set last_used_at=now()
                where digest=:key and staff_id=:uid and expires_at>now()
                returning digest"""),
            dict(key=digest(raw_device), uid=staff.user_id),
        )
        if matched:
            await db.execute(text("delete from ops_trusted_devices where expires_at<now()"))
            await _create_session(db, request, response, staff, source="trusted_device")
            await db.commit()
            return {"authenticated": True, "permission": staff.permission}
    payload = json.dumps(["ops-mfa-v1", email, challenge_binding(staff)]).encode()
    response.headers["Cache-Control"] = "no-store"
    return {"challenge": get_fernet().encrypt(payload).decode()}


@router.post("")
async def login(body: Login, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    try:
        purpose, email, binding = json.loads(get_fernet().decrypt(body.challenge.encode(), ttl=300))
        if purpose != "ops-mfa-v1":
            raise ValueError()
    except (InvalidToken, ValueError, TypeError):
        raise HTTPException(410, "Verification expired. Sign in again.")
    staff, ip = await login_account(email, request, db)
    if not staff or not hmac.compare_digest(binding, challenge_binding(staff)):
        raise HTTPException(410, "Verification expired. Sign in again.")
    step = int(time.time()//30)
    recovery = digest(body.code)
    if not (recovery in staff.recovery or
            (step > staff.last_step and valid_code(decrypt_secret(staff.secret), body.code, step))):
        await reject(db, email, ip)
    uid = staff.user_id
    await db.execute(text("update ops_staff set last_step=:step,recovery=recovery - cast(:code as text) where user_id=:uid"),
                     dict(step=step,code=recovery,uid=uid))
    await _create_session(db, request, response, staff)
    if body.remember_device:
        await _issue_trusted_device(db, request, response, uid)
    await db.commit()
    return {"permission":staff.permission}


async def session(request: Request, db: AsyncSession = Depends(get_db)):
    raw = request.cookies.get(cookie,"")
    if not raw:
        raise HTTPException(404)
    csrf = digest("csrf:"+raw)
    if request.method != "GET" and not hmac.compare_digest(request.headers.get("x-csrf","").encode(),csrf.encode()):
        raise HTTPException(403,"Invalid session verification")
    staff = (await db.execute(text("""update ops_sessions a set touched=now() from ops_staff s,users u
        where a.digest=:key and a.staff_id=s.user_id and u.id=s.user_id and u.role='admin'
        and u.account_status='active' and touched>now()-interval '30 minutes'
        and a.created_at>now()-interval '8 hours'
        returning s.user_id as id,s.permission,u.email,a.verified>now()-interval '5 minutes' as fresh"""),
        dict(key=digest(raw)))).mappings().first()
    if not staff:
        raise HTTPException(401,"Session expired")
    await db.commit()
    return {**staff,"csrf":csrf}


class Factor(BaseModel):
    code: str = Field(min_length=6,max_length=32)


@router.post("/replace")
async def replace(body: Factor, request: Request, response: Response, current=Depends(session), db=Depends(get_db)):
    staff, ip = await login_account(current["email"], request, db)
    step = int(time.time()//30)
    recovery = digest(body.code)
    if not staff or not (recovery in staff.recovery or
            (step > staff.last_step and valid_code(decrypt_secret(staff.secret),body.code,step))):
        await reject(db,current["email"],ip)
    await db.execute(text("update ops_staff set last_step=:step,recovery=recovery - cast(:code as text) where user_id=:uid"),
                     dict(step=step,code=recovery,uid=staff.user_id))
    staff, _ = await login_account(current["email"],request,db)
    result = setup_response(staff,digest(request.cookies[cookie]),response)
    await db.commit()
    return result


@router.post("/setup/confirm")
async def confirm_setup(body: Login, request: Request, response: Response, db=Depends(get_db)):
    try:
        purpose,email,binding,mode,key = json.loads(get_fernet().decrypt(body.challenge.encode(),ttl=300))
        if purpose != "setup-v1":
            raise ValueError()
    except (InvalidToken,ValueError,TypeError):
        raise HTTPException(410,"Setup expired. Start again.")
    if mode != "invite":
        current = await session(request,db)
        if current["email"] != email or mode != digest(request.cookies[cookie]):
            raise HTTPException(403,"Invalid session")
    staff, ip = await login_account(email,request,db)
    if not staff or not hmac.compare_digest(binding,challenge_binding(staff)):
        raise HTTPException(410,"Setup expired. Start again.")
    step = int(time.time()//30)
    if not valid_code(key,body.code,step):
        await reject(db,email,ip)
    codes = [secrets.token_hex(10) for _ in range(8)]
    await db.execute(text("""update ops_staff set secret=:key,recovery=cast(:codes as jsonb),last_step=:step
        where user_id=:uid"""), dict(key=encrypt_secret(key),codes=json.dumps(list(map(digest,codes))),step=step,uid=staff.user_id))
    await db.execute(text("delete from ops_sessions where staff_id=:uid"),dict(uid=staff.user_id))
    await db.execute(text("delete from ops_trusted_devices where staff_id=:uid"),dict(uid=staff.user_id))
    await db.execute(text("insert into ops_events(actor,action) values(:uid,'enrollment')"),dict(uid=staff.user_id))
    await db.commit()
    response.delete_cookie(device_cookie,path=settings.API_V1_STR+"/admin/session")
    response.headers["Cache-Control"]="no-store"
    return {"codes":codes}


@router.get("")
async def current(response: Response, staff=Depends(session), db: AsyncSession = Depends(get_db)):
    trusted_devices = await db.scalar(
        text("select count(*) from ops_trusted_devices where staff_id=:uid and expires_at>now()"),
        dict(uid=staff["id"]),
    )
    response.headers["Cache-Control"]="no-store"
    return {**staff, "trustedDevices": int(trusted_devices or 0)}


@router.delete("/trusted-devices")
async def revoke_trusted_devices(response: Response, staff=Depends(session), db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        text("delete from ops_trusted_devices where staff_id=:uid returning digest"),
        dict(uid=staff["id"]),
    )
    revoked = len(result.fetchall())
    await db.execute(
        text("insert into ops_events(actor,action,source) values(:uid,'trusted_devices_revoked',:count)"),
        dict(uid=staff["id"], count=str(revoked)),
    )
    await db.commit()
    response.delete_cookie(device_cookie, path=settings.API_V1_STR+"/admin/session")
    return {"revoked": revoked}


@router.delete("")
async def logout(request: Request,response: Response,staff=Depends(session),db=Depends(get_db)):
    await db.execute(text("delete from ops_sessions where digest=:key"),dict(key=digest(request.cookies[cookie])))
    await db.commit()
    response.delete_cookie(cookie,path=settings.API_V1_STR+"/admin")


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "recover-mfa":
        asyncio.run(recover_mfa(sys.argv[2]))
    elif len(sys.argv) == 3:
        asyncio.run(provision(*sys.argv[1:]))
    else:
        raise SystemExit("Usage: python -m app.core.operations EMAIL ROLE | recover-mfa EMAIL")
