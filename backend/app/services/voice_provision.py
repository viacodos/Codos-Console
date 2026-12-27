"""Checkpoint remote operations before local configuration is committed."""
from hashlib import sha256
import json

from fastapi import HTTPException
from sqlalchemy.dialects.postgresql import insert

from app.models.call_colleague import CcProvisionOperation
from app.services.twilio_telephony import purchase_twilio_number


async def operation(db, owner, payload):
    fingerprint = json.dumps([owner, payload], sort_keys=True, separators=(",", ":"))
    key = sha256(fingerprint.encode()).hexdigest()
    await db.execute(insert(CcProvisionOperation).values(
        id=key, owner=owner, stage="ready"
    ).on_conflict_do_nothing())
    op = await db.get(CcProvisionOperation, key, with_for_update=True)
    if op.stage in ("creating", "purchasing", "binding"):
        raise HTTPException(409, "Provider operation in progress or awaiting reconciliation")
    return op


async def checkpoint(db, op, stage):
    op.stage = stage
    await db.commit()
    await db.refresh(op, with_for_update=True)


async def purchase(db, op, number, country, name):
    if op.phone_sid:
        return {"phoneNumber": op.number, "sid": op.phone_sid, "mode": "twilio"}
    await checkpoint(db, op, "purchasing")
    try:
        result = await purchase_twilio_number(number, country, name)
    except RuntimeError as exc:
        await checkpoint(db, op, "rejected")
        raise HTTPException(400, "Phone purchase was rejected") from exc
    op.number = result["phoneNumber"]
    op.phone_sid = result.get("sid")
    await checkpoint(db, op, "purchased")
    return result
