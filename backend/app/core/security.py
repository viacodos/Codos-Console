import hashlib
import base64
import binascii
import hmac
import json
import secrets
import time
from cryptography.fernet import Fernet
from fastapi import Request, Response, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.database import get_db
from app.models.user import User
from app.core.config import settings

_jwt_secret = (settings.AUTH_JWT_SECRET or secrets.token_urlsafe(48)).encode()
_bearer = HTTPBearer(auto_error=False)
CUSTOMER_SESSION_COOKIE = "codos_session"
CUSTOMER_SESSION_MAX_AGE = 8 * 3600


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 310_000)
    return f"pbkdf2_sha256$310000${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str | None) -> bool:
    if not stored:
        return False
    try:
        algorithm, rounds, salt, digest = stored.split("$")
        if algorithm != "pbkdf2_sha256":
            return False
        candidate = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), int(rounds))
        return hmac.compare_digest(candidate, bytes.fromhex(digest))
    except (ValueError, TypeError):
        return False


def _encode_json(value: dict) -> str:
    return base64.urlsafe_b64encode(json.dumps(value, separators=(",", ":")).encode()).rstrip(b"=").decode()


def create_access_token_with_expiry(user_id: str) -> tuple[str, int]:
    exp = int(time.time()) + CUSTOMER_SESSION_MAX_AGE
    header = _encode_json({"alg": "HS256", "typ": "JWT"})
    payload = _encode_json({"sub": user_id, "exp": exp})
    data = f"{header}.{payload}"
    signature = base64.urlsafe_b64encode(hmac.new(_jwt_secret, data.encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
    return f"{data}.{signature}", exp


def create_access_token(user_id: str) -> str:
    return create_access_token_with_expiry(user_id)[0]


def _decode_token_claims(token: str) -> tuple[str, int]:
    try:
        header, payload, signature = token.split(".")
        data = f"{header}.{payload}"
        expected = base64.urlsafe_b64encode(hmac.new(_jwt_secret, data.encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
        if not hmac.compare_digest(signature, expected):
            raise ValueError("Invalid signature")
        claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        exp = claims.get("exp", 0)
        if not isinstance(exp, (int, float)) or exp <= time.time() or not isinstance(claims.get("sub"), str):
            raise ValueError("Expired token")
        return claims["sub"], int(exp)
    except (ValueError, UnicodeDecodeError, json.JSONDecodeError, binascii.Error) as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired session") from exc


def _decode_token(token: str) -> str:
    return _decode_token_claims(token)[0]


def _is_https_request(request: Request) -> bool:
    forwarded_proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
    return (
        settings.CC_ENVIRONMENT != "development"
        or request.url.scheme == "https"
        or forwarded_proto == "https"
    )


def set_session_cookie(response: Response, request: Request, token: str) -> None:
    response.set_cookie(
        key=CUSTOMER_SESSION_COOKIE,
        value=token,
        httponly=True,
        secure=_is_https_request(request),
        samesite="lax",
        max_age=CUSTOMER_SESSION_MAX_AGE,
        path=settings.API_V1_STR,
    )
    response.headers["Cache-Control"] = "no-store"


def clear_session_cookie(response: Response, request: Request) -> None:
    response.delete_cookie(
        key=CUSTOMER_SESSION_COOKIE,
        path=settings.API_V1_STR,
        httponly=True,
        secure=_is_https_request(request),
        samesite="lax",
    )
    response.headers["Cache-Control"] = "no-store"


def _verify_cookie_csrf(request: Request) -> None:
    if request.method.upper() in {"GET", "HEAD", "OPTIONS"}:
        return
    if request.headers.get("sec-fetch-site", "").strip().lower() == "cross-site":
        raise HTTPException(status_code=403, detail="Cross-site request blocked")
    origin = request.headers.get("origin")
    if not origin:
        return
    normalized_origin = origin.strip().rstrip("/")
    allowed = {o.rstrip("/") for o in settings.CORS_ORIGINS if o}
    proto = (
        request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
        or request.url.scheme
    )
    host = (
        request.headers.get("x-forwarded-host", "").split(",")[0].strip()
        or request.headers.get("host", "").strip()
    )
    if host:
        allowed.add(f"{proto}://{host}".rstrip("/"))
    if normalized_origin not in allowed:
        raise HTTPException(status_code=403, detail="Invalid request origin")


async def get_current_active_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: AsyncSession = Depends(get_db),
) -> User:
    if credentials is not None:
        if credentials.scheme.lower() != "bearer":
            raise HTTPException(status_code=401, detail="Sign in required")
        user_id, exp = _decode_token_claims(credentials.credentials)
    else:
        cookie_token = request.cookies.get(CUSTOMER_SESSION_COOKIE)
        if not cookie_token:
            raise HTTPException(status_code=401, detail="Sign in required")
        _verify_cookie_csrf(request)
        user_id, exp = _decode_token_claims(cookie_token)
    request.state.session_expires_at = exp
    user = await db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=401, detail="Invalid session")
    if user.account_status != "active":
        raise HTTPException(status_code=403, detail="Account suspended")
    return user


async def get_optional_active_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: AsyncSession = Depends(get_db),
) -> User | None:
    if credentials is not None:
        return await get_current_active_user(request, credentials, db)
    if request.cookies.get(CUSTOMER_SESSION_COOKIE):
        try:
            return await get_current_active_user(request, None, db)
        except HTTPException as exc:
            if exc.status_code == 401:
                return None
            raise
    return None


async def _require_ops_staff(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None,
    db: AsyncSession,
    allowed_permissions: set[str],
) -> User:
    from sqlalchemy import text
    from app.core.operations import cookie, session

    if request.cookies.get(cookie):
        staff = await session(request, db)
        if staff["permission"] not in allowed_permissions:
            detail = (
                "Owner access required"
                if allowed_permissions == {"owner"}
                else "Insufficient permissions"
            )
            raise HTTPException(status_code=403, detail=detail)
        user = await db.get(User, staff["id"])
        if user is None or user.account_status != "active":
            raise HTTPException(status_code=401, detail="Invalid session")
        return user

    if credentials is not None:
        current_user = await get_current_active_user(request, credentials, db)
        if current_user.role != "admin":
            raise HTTPException(status_code=403, detail="Admin access required")
        if await db.scalar(
            text("select 1 from ops_staff where user_id=:uid"),
            {"uid": current_user.id},
        ):
            raise HTTPException(
                status_code=401,
                detail="Admin MFA session required. Sign in to the Admin Panel and refresh.",
            )
        if settings.CC_ENVIRONMENT != "development":
            raise HTTPException(status_code=403, detail="Admin access required")
        return current_user

    raise HTTPException(
        status_code=401,
        detail="Admin MFA session required. Sign in to the Admin Panel and refresh.",
    )


async def require_admin(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: AsyncSession = Depends(get_db),
) -> User:
    return await _require_ops_staff(request, credentials, db, {"owner"})


async def require_admin_reader(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: AsyncSession = Depends(get_db),
) -> User:
    return await _require_ops_staff(request, credentials, db, {"owner", "finance"})


def get_fernet() -> Fernet:
    return Fernet(settings.DB_CREDENTIAL_ENCRYPTION_KEY.encode())


def encrypt_secret(plain_text: str) -> str:
    return get_fernet().encrypt(plain_text.encode("utf-8")).decode("utf-8")


def decrypt_secret(cipher_text: str) -> str:
    return get_fernet().decrypt(cipher_text.encode("utf-8")).decode("utf-8")


def generate_skybeak_api_key() -> tuple[str, str, str]:
    """
    Returns (raw_api_key, key_prefix, sha256_hash).
    Raw key is shown once to the developer; only prefix + hash are stored in Azure PostgreSQL.
    """
    raw_token = secrets.token_urlsafe(32)
    raw_key = f"sb_live_{raw_token}"
    key_prefix = raw_key[:14] + "..."
    key_hash = hashlib.sha256(raw_key.encode("utf-8")).hexdigest()
    return raw_key, key_prefix, key_hash


def hash_api_key(raw_key: str) -> str:
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()
