from datetime import datetime, timedelta
from types import SimpleNamespace

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.api.v1.users import my_balances
from app.models.skybeak import UsageLog
from app.models.user import ServiceBalance


def test_account_balances():
    engine = create_engine("sqlite://")
    ServiceBalance.__table__.create(engine)
    UsageLog.__table__.create(engine)
    with Session(engine) as session:
        class Database:
            async def get(self, model, key):
                return session.get(model, key)

            async def scalar(self, query):
                if query.column_descriptions[0]["name"] == "CcTenant":
                    return None
                return session.scalar(query)

        def read():
            # The synchronous SQLite adapter completes without yielding.
            try:
                my_balances(SimpleNamespace(id="a"), Database()).send(None)
            except StopIteration as result:
                return result.value

        assert read() == dict(tokens=None, minutes=None, prepaidCents=None)
        start = datetime(2026, 1, 1)
        balance = ServiceBalance(user_id="a", opening_tokens=100, tokens_as_of=start, prepaid_cents=0)
        session.add(balance)
        for owner, status, days in [("a", 200, 0), ("b", 200, 1), ("a", 500, 1), ("a", 200, -1)]:
            session.add(UsageLog(user_id=owner, configured_model_id="model", channel="web_chat",
                                 status_code=status, created_at=start + timedelta(days=days),
                                 prompt_tokens=30, completion_tokens=10))
        session.flush()
        assert read() == dict(tokens=60, minutes=None, prepaidCents=0)
        balance.opening_tokens = 10
        balance.prepaid_cents = 1250
        assert read() == dict(tokens=0, minutes=None, prepaidCents=1250)
