import hashlib
import base64
import binascii
import hmac
import json
import secrets
import time
from cryptography.fernet import Fernet
from fastapi import Request, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.database import get_db
from app.models.user import User
from app.core.config import settings

_jwt_secret = (settings.AUTH_JWT_SECRET or secrets.token_urlsafe(48)).encode()
_bearer = HTTPBearer(auto_error=False)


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


def create_access_token(user_id: str) -> str:
    header = _encode_json({"alg": "HS256", "typ": "JWT"})
    payload = _encode_json({"sub": user_id, "exp": int(time.time()) + 8 * 3600})
    data = f"{header}.{payload}"
    signature = base64.urlsafe_b64encode(hmac.new(_jwt_secret, data.encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
    return f"{data}.{signature}"


def _decode_token(token: str) -> str:
    try:
        header, payload, signature = token.split(".")
        data = f"{header}.{payload}"
        expected = base64.urlsafe_b64encode(hmac.new(_jwt_secret, data.encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
        if not hmac.compare_digest(signature, expected):
            raise ValueError("Invalid signature")
        claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        if claims.get("exp", 0) <= time.time() or not isinstance(claims.get("sub"), str):
            raise ValueError("Expired token")
        return claims["sub"]
    except (ValueError, UnicodeDecodeError, json.JSONDecodeError, binascii.Error) as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired session") from exc


async def get_current_active_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: AsyncSession = Depends(get_db),
) -> User:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(status_code=401, detail="Sign in required")
    user = await db.get(User, _decode_token(credentials.credentials))
    if user is None:
        raise HTTPException(status_code=401, detail="Invalid session")
    if user.account_status != "active":
        raise HTTPException(status_code=403, detail="Account suspended")
    return user


async def get_optional_active_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: AsyncSession = Depends(get_db),
) -> User | None:
    if credentials is None:
        return None
    return await get_current_active_user(credentials, db)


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
        current_user = await get_current_active_user(credentials, db)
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
