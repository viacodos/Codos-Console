"""Manage database-backed administrator passwords from a trusted terminal."""

import argparse
import asyncio
from getpass import getpass

from sqlalchemy import select, text

from app.core.database import AsyncSessionLocal
from app.core.security import hash_password
from app.models.user import User


async def manage(action: str, email: str, password: str):
    async with AsyncSessionLocal.begin() as db:
        account = await db.scalar(select(User).where(User.email == email).with_for_update())
        if action == "create":
            if account:
                raise SystemExit("This email already belongs to an account.")
            account = User(email=email, full_name="Administrator", role="admin")
            db.add(account)
        else:
            if not account or account.role != "admin" or account.account_status != "active":
                raise SystemExit("An active administrator account is required.")
            await db.execute(text("delete from ops_sessions where staff_id=:uid"), {"uid": account.id})
            await db.execute(text("delete from ops_trusted_devices where staff_id=:uid"), {"uid": account.id})
        account.password_hash = hash_password(password)
    print("Administrator password saved.")
    if action == "create":
        print("Enroll the new staff member using python -m app.core.operations EMAIL owner")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["create", "change-password"])
    parser.add_argument("email")
    args = parser.parse_args()
    secret = getpass("New administrator password: ")
    if not 12 <= len(secret) <= 512 or secret != getpass("Confirm password: "):
        raise SystemExit("Enter matching passwords of 12 to 512 characters.")
    asyncio.run(manage(args.action, args.email.strip().lower(), secret))
