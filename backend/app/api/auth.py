"""Account creation and Google sign-in for the shared Codos session."""

import base64
import binascii
from datetime import datetime, timezone
import json
import time

import httpx
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives import hashes

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.users import RegisterRequest, register, user_profile
from app.core.config import settings
from app.core.database import get_db
from app.core.security import create_access_token_with_expiry, set_session_cookie
from app.models.user import User

router = APIRouter(tags=["auth"])


class SignupRequest(RegisterRequest):
    country: str = Field(min_length=1, max_length=120)
    contact_number: str = Field(min_length=1, max_length=40)


class GoogleRequest(BaseModel):
    credential: str = Field(min_length=1)


@router.post("/auth/signup", status_code=201)
async def signup(body: SignupRequest, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    if not body.country.strip() or not body.contact_number.strip():
        raise HTTPException(status_code=422, detail="Country and WhatsApp / Telegram number are required")
    return await register(body, request, response, db)


def decode_segment(value: str) -> dict:
    return json.loads(base64.urlsafe_b64decode(value + "=" * (-len(value) % 4)))


async def verify_google_credential(credential: str) -> dict:
    try:
        header_part, claims_part, signature_part = credential.split(".")
        header = decode_segment(header_part)
        claims = decode_segment(claims_part)
        if not isinstance(header, dict) or not isinstance(claims, dict):
            raise ValueError("Invalid Google token structure")
        if header.get("alg") != "RS256" or not isinstance(header.get("kid"), str):
            raise ValueError("Unsupported Google token")
        async with httpx.AsyncClient(timeout=8) as client:
            response = await client.get("https://www.googleapis.com/oauth2/v3/certs")
            response.raise_for_status()
        key = next((item for item in response.json().get("keys", [])
                    if item.get("kid") == header["kid"] and item.get("kty") == "RSA"), None)
        if key is None:
            raise ValueError("Unknown Google signing key")
        modulus = int.from_bytes(base64.urlsafe_b64decode(key["n"] + "=" * (-len(key["n"]) % 4)), "big")
        exponent = int.from_bytes(base64.urlsafe_b64decode(key["e"] + "=" * (-len(key["e"]) % 4)), "big")
        public_key = rsa.RSAPublicNumbers(exponent, modulus).public_key()
        signed = f"{header_part}.{claims_part}".encode()
        signature = base64.urlsafe_b64decode(signature_part + "=" * (-len(signature_part) % 4))
        public_key.verify(signature, signed, padding.PKCS1v15(), hashes.SHA256())
        now = time.time()
        if (claims.get("aud") != settings.GOOGLE_CLIENT_ID
                or claims.get("iss") not in {"accounts.google.com", "https://accounts.google.com"}
                or not isinstance(claims.get("exp"), (int, float)) or claims["exp"] <= now
                or not isinstance(claims.get("iat"), (int, float)) or claims["iat"] > now + 60):
            raise ValueError("Invalid Google token claims")
        return claims
    except (ValueError, KeyError, TypeError, binascii.Error, json.JSONDecodeError, InvalidSignature) as exc:
        raise HTTPException(status_code=401, detail="Invalid Google ID token") from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail="Google verification is temporarily unavailable") from exc


@router.post("/auth/google")
async def google_sign_in(body: GoogleRequest, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    if not settings.GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=503, detail="Google sign-in is not configured in this environment")
    claims = await verify_google_credential(body.credential)

    google_sub = claims.get("sub")
    email = (claims.get("email") or "").strip().lower()
    if not google_sub or not email or claims.get("email_verified") not in (True, "true"):
        raise HTTPException(status_code=401, detail="A verified Google email is required")

    user = await db.scalar(select(User).where(User.google_sub == google_sub))
    if user is None:
        user = await db.scalar(select(User).where(User.email == email))
        if user is not None and user.google_sub and user.google_sub != google_sub:
            raise HTTPException(status_code=409, detail="Email is linked to another Google account")
    verified_now = datetime.now(timezone.utc)
    if user is None:
        user = User(full_name=(claims.get("name") or email.split("@")[0])[:180],
                    email=email, password_hash=None, auth_provider="google", google_sub=google_sub,
                    email_verified_at=verified_now, verified_email=email)
        db.add(user)
    else:
        if user.account_status != "active":
            raise HTTPException(status_code=403, detail="Account suspended")
        user.google_sub = google_sub
        user.auth_provider = "google"
        user.email_verified_at = verified_now
        user.verified_email = email
        if not user.full_name.strip() and claims.get("name"):
            user.full_name = claims["name"][:180]
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        user = await db.scalar(select(User).where(User.google_sub == google_sub))
        if user is None:
            raise HTTPException(status_code=409, detail="Google account could not be linked") from exc
        if user.account_status != "active":
            raise HTTPException(status_code=403, detail="Account suspended") from exc
    await db.refresh(user)
    profile = user_profile(user)
    picture = claims.get("picture")
    if isinstance(picture, str) and picture.startswith("https://"):
        profile["picture"] = picture
    token, exp = create_access_token_with_expiry(user.id)
    set_session_cookie(response, request, token)
    return {"access_token": token, "token_type": "bearer", "session_expires_at": exp, "user": profile}
