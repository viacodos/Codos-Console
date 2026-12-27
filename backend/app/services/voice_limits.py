"""Atomic shared request budgets. Use a separate transaction for rejected requests."""
from datetime import datetime
from hashlib import sha256
import time

from fastapi import HTTPException
from sqlalchemy.dialects.postgresql import insert

from app.core.database import AsyncSessionLocal
from app.models.call_colleague import CcRateBucket


async def consume(scope, subject, maximum, seconds):
    now = int(time.time())
    window = now // seconds
    key = sha256(f"{scope}:{subject}:{window}".encode()).hexdigest()
    reset = (window + 1) * seconds
    query = insert(CcRateBucket).values(id=key, hits=1, expires_at=datetime.utcfromtimestamp(reset))
    query = query.on_conflict_do_update(index_elements=["id"], set_={"hits": CcRateBucket.hits + 1})
    async with AsyncSessionLocal.begin() as session:
        hits = await session.scalar(query.returning(CcRateBucket.hits))
    if hits > maximum:
        raise HTTPException(429, "Request limit reached", headers={"Retry-After": str(reset - now)})
    return maximum - hits
