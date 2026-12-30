import os
import unittest
from pathlib import Path
from unittest.mock import patch
from types import SimpleNamespace
from fastapi import HTTPException,Response
from sqlalchemy import text
from app.core.config import settings
from app.core.operations import Credentials,Login,login,session,start_login
from app.core.security import hash_password,encrypt_secret
from app.api.v1.operations import Entry,post,overview,authorize,records
from app.models.user import User,ServiceBalance
from app.services.prepaid import reserve_request,settle_request,check_tokens
from datetime import date, datetime, timedelta, timezone
import time,base64
from app.api.v1.voice_billing import record_order
from app.models.user import UserServiceSubscription
from cryptography.hazmat.primitives.twofactor.totp import TOTP
from cryptography.hazmat.primitives.hashes import SHA1


class PermissionTests(unittest.TestCase):
    def test_finance_read_only(self):
        with self.assertRaises(HTTPException):
            authorize({"permission":"finance","fresh":True},"topup")


@unittest.skipUnless(os.getenv("CC_DISPOSABLE_DB")=="1" and
    settings.DATABASE_URL.startswith("postgresql://cc_test@127.0.0.1:"),"Disposable database only")
class TestOperations(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        from app.core.database import Base, engine
        self.addAsyncCleanup(engine.dispose)
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all, tables=[
                table for table in Base.metadata.sorted_tables if table.name != "document_chunks"
            ])
            raw = await conn.get_raw_connection()
            await raw.driver_connection.execute(Path("migrations/013_operations.sql").read_text(encoding="utf-8-sig"))
            await raw.driver_connection.execute(Path("migrations/016_staff_invitations.sql").read_text(encoding="utf-8-sig"))
            await raw.driver_connection.execute(Path("migrations/018_ops_trusted_devices.sql").read_text(encoding="utf-8-sig"))
            await conn.execute(text(
                "TRUNCATE TABLE ops_events, ops_trusted_devices, ops_sessions, ops_staff, service_balances, "
                "user_service_subscriptions, cc_minute_recharges, cc_billing_events, cc_tenants, users "
                "RESTART IDENTITY CASCADE"
            ))

    async def asyncTearDown(self):
        from app.core.database import engine
        async with engine.begin() as conn:
            await conn.execute(text(
                "TRUNCATE TABLE ops_events, ops_trusted_devices, ops_sessions, ops_staff, service_balances, "
                "user_service_subscriptions, cc_minute_recharges, cc_billing_events, cc_tenants, users "
                "RESTART IDENTITY CASCADE"
            ))

    async def test_staff_mfa_lifecycle(self):
        from contextlib import redirect_stdout
        from io import StringIO
        import httpx
        from app.main import app
        from app.core.database import AsyncSessionLocal, Base, engine
        from app.core.operations import provision, recover_mfa

        self.addAsyncCleanup(engine.dispose)
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all, tables=[
                table for table in Base.metadata.sorted_tables if table.name != "document_chunks"
            ])
            raw = await conn.get_raw_connection()
            await raw.driver_connection.execute(Path("migrations/013_operations.sql").read_text(encoding="utf-8-sig"))
            await raw.driver_connection.execute(Path("migrations/018_ops_trusted_devices.sql").read_text(encoding="utf-8-sig"))
        email = "mfa-owner@example.test"
        customer = "mfa-customer@example.test"
        password = os.urandom(20).hex()
        async with AsyncSessionLocal.begin() as db:
            for addr, role in [(email, "admin"), (customer, "user")]:
                db.add(User(email=addr, full_name="MFA fixture", role=role, password_hash=hash_password(password)))

        async def invitation(command, *args):
            output = StringIO()
            with redirect_stdout(output):
                await command(*args)
            return output.getvalue().strip().split()[-1]

        prefix = "/api/v1/admin/session"
        now = int(time.time())
        def otp(key):
            return TOTP(base64.b32decode(key), 6, SHA1(), 30).generate(now).decode()

        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://test.local") as client:
            async def start(**extra):
                return await client.post(prefix+"/start", json={"email":email,"password":password,**extra})

            async def verify(challenge, code, path=""):
                return await client.post(prefix+path, json={"challenge":challenge,"code":code})

            async def sign_in(code):
                challenge = (await start()).json()["challenge"]
                return await verify(challenge, code)

            with patch("app.core.operations.time", SimpleNamespace(time=lambda:now)), \
                 patch("app.api.v1.staff_invites.time", SimpleNamespace(time=lambda:now)):
                token = await invitation(provision, email, "owner")
                self.assertTrue((await start()).json()["invitationRequired"])
                setup = (await start(invitation=token)).json()
                self.assertTrue(setup["qr"].startswith("data:image/svg+xml"))
                result = await verify(setup["challenge"], otp(setup["key"]), "/setup/confirm")
                codes = result.json()["codes"]
                self.assertEqual(len(set(codes)), 8)
                self.assertFalse(client.cookies)
                self.assertEqual((await sign_in(codes[0])).status_code, 200)
                self.assertEqual((await sign_in(codes[0])).status_code, 401)
                csrf = (await client.get(prefix)).json()["csrf"]
                client.headers["X-CSRF"] = csrf
                staff_path = "/api/v1/admin/staff-management"
                invite = {"email":"new-staff@example.test","login_path":"/secured/test/admin/login"}
                with patch.object(settings,"SMTP_HOST",""):
                    existing = await client.post(staff_path+"/invite", json={**invite,"email":customer})
                    self.assertEqual(existing.status_code,409)
                    async def issue_token():
                        result = await client.post(staff_path+"/invite", json=invite)
                        self.assertEqual(result.status_code,200,result.text)
                        return result.json()["path"].split("#invite=")[1]
                    old = await issue_token()
                    current = await issue_token()
                async def begin_activation(token):
                    return await client.post(staff_path+"/activate",json={"token":token,"password":password})
                self.assertEqual((await begin_activation(old)).status_code,410)
                enrollment = (await begin_activation(current)).json()
                confirm = {"challenge":enrollment["challenge"],"code":otp(enrollment["key"])}
                result = await client.post(staff_path+"/confirm",json=confirm)
                self.assertEqual(len(set(result.json()["codes"])),8)
                self.assertEqual((await client.post(staff_path+"/confirm",json=confirm)).status_code,410)
                accounts = (await client.get(staff_path)).json()["accounts"]
                self.assertEqual(next(a for a in accounts if a["email"]==invite["email"])["role"],"viewer")
                owner_id = next(a for a in accounts if a["email"]==email)["id"]
                denied = await client.patch(staff_path+"/accounts/"+owner_id,json={"role":"viewer","status":"active"})
                self.assertEqual(denied.status_code,409)
                now += 30
                abandoned = await client.post(prefix+"/replace", json={"code":otp(setup["key"])})
                self.assertEqual(abandoned.status_code, 200)
                now += 30
                self.assertEqual((await sign_in(otp(setup["key"]))).status_code, 200)
                client.headers["X-CSRF"] = (await client.get(prefix)).json()["csrf"]
                replacement = (await client.post(prefix+"/replace", json={"code":codes[1]})).json()
                result = await verify(replacement["challenge"], otp(replacement["key"]), "/setup/confirm")
                new_codes = result.json()["codes"]
                self.assertEqual((await client.get(prefix)).status_code, 401)
                now += 30
                self.assertEqual((await sign_in(codes[2])).status_code, 401)
                # Distinct authenticators can occasionally display the same six digits.
                while otp(setup["key"]) == otp(replacement["key"]):
                    now += 30
                self.assertEqual((await sign_in(otp(setup["key"]))).status_code, 401)
                self.assertEqual((await sign_in(otp(replacement["key"]))).status_code, 200)
                reset = await invitation(recover_mfa, email)
                self.assertEqual((await client.get(prefix)).status_code, 401)
                restored = (await start(invitation=reset)).json()
                self.assertEqual((await verify(restored["challenge"], otp(restored["key"]), "/setup/confirm")).status_code, 200)
                self.assertEqual((await sign_in(new_codes[0])).status_code, 401)
                now += 30
                self.assertEqual((await sign_in(otp(restored["key"]))).json()["permission"], "owner")
                client.cookies.clear()
                self.assertEqual((await start(email=customer)).status_code, 401)
                with self.assertRaises(SystemExit):
                    await provision(customer,"owner")
                with self.assertRaises(SystemExit):
                    await recover_mfa(customer)
                customer_login = await client.post("/api/v1/auth/login", json={"email":customer,"password":password})
                bearer = customer_login.json()["access_token"]
                denied = await client.get("/api/v1/admin/customers", headers={"Authorization":"Bearer "+bearer})
                self.assertIn(denied.status_code, (401,403,404))

    async def test_finance_reconciliation(self):
        from uuid import uuid4
        from app.api.v1.users import my_billing
        from app.core.database import AsyncSessionLocal

        staff = {"id":"finance-test-owner", "permission":"owner", "fresh":True}
        with patch.object(settings,"OPS_WRITES",True):
            async with AsyncSessionLocal() as db:
                buyer = User(id="finance-test",email="finance-test@example.test",full_name="Finance fixture")
                db.add(buyer)
                await db.commit()
                day = datetime.now(timezone.utc).date()
                async def record(action, cents, **fields):
                    entry = Entry(action=action,cents=cents,customer=buyer.id,source="manual",reason="Reconcile",
                                  reference=uuid4().hex,request_id=uuid4().hex,**fields)
                    return (await post(entry, staff, db))["id"]

                invoice = await record("invoice",10000,service="skybeak")
                payment = await record("payment",6000,service="skybeak",related=invoice)
                await record("topup",2000,service="marketplace",units=2000)
                await record("earned",3000,service="skybeak",related=payment)
                await record("expense",1000,service="skybeak")
                await record("refund",500,service="skybeak",related=payment)
                report = await overview(day,day,staff,db,customer=buyer.id)
                self.assertEqual(report["outstanding"],4000)
                self.assertEqual({(r.service,r.action):r.cents for r in report["totals"]},{
                    ("skybeak","invoice"):10000,("skybeak","payment"):6000,("marketplace","topup"):2000,
                    ("skybeak","earned"):3000,("skybeak","expense"):1000,("skybeak","refund"):500})
                customer_rows = await my_billing(buyer,db)
                self.assertEqual(len(customer_rows),4)
                self.assertEqual(10000-sum(r["cents"] for r in customer_rows if r["related"]==invoice),4000)
                audit = await records(day,day,customer=buyer.id,staff=staff,db=db)
                self.assertEqual(len(audit),6)
                prior = day-timedelta(days=1)
                excluded = await overview(prior,prior,staff,db,customer=buyer.id)
                self.assertEqual(excluded["totals"],[])
                self.assertEqual(excluded["outstanding"],4000)

    async def test_finance_reconciliation_full_surfaces_and_date_filters(self):
        from uuid import uuid4
        import httpx
        from app.main import app
        from app.core.database import AsyncSessionLocal
        from app.core.operations import digest
        from app.core.security import create_access_token

        with patch.object(settings, "OPS_WRITES", True):
            async with AsyncSessionLocal() as db:
                owner_id = "recon-owner"
                buyer_a_id = "recon-buyer-a"
                buyer_b_id = "recon-buyer-b"
                owner = User(id=owner_id, role="admin", email="recon-owner@example.test",
                             full_name="Recon Owner", password_hash=hash_password("pw-test-1234"))
                buyer_a = User(id=buyer_a_id, role="user", email="buyer-a@example.test", full_name="Buyer A")
                buyer_b = User(id=buyer_b_id, role="user", email="buyer-b@example.test", full_name="Buyer B")
                db.add_all([owner, buyer_a, buyer_b])
                await db.flush()
                raw_cookie = "recon-session-token-123456"
                await db.execute(text(
                    "INSERT INTO ops_staff(user_id, permission, secret, recovery, last_step) "
                    "VALUES(:uid, 'owner', :secret, '[]'::jsonb, 0)"
                ), {"uid": owner_id, "secret": encrypt_secret(base64.b32encode(os.urandom(20)).decode())})
                await db.execute(text(
                    "INSERT INTO ops_sessions(digest, staff_id) VALUES(:digest, :uid)"
                ), {"digest": digest(raw_cookie), "uid": owner_id})
                await db.commit()

                staff = {"id": owner_id, "permission": "owner", "fresh": True}
                day = datetime.now(timezone.utc).date()

                async def record(action, cents, service, customer=buyer_a_id, **fields):
                    entry = Entry(
                        action=action,
                        cents=cents,
                        customer=customer,
                        service=service,
                        source="manual",
                        reason="Recon scenario",
                        reference=fields.pop("reference", uuid4().hex),
                        request_id=uuid4().hex,
                        **fields,
                    )
                    return (await post(entry, staff, db))["id"]

                inv1 = await record("invoice", 10000, "skybeak")
                pay1 = await record("payment", 6000, "skybeak", related=inv1, reference="pay-ref-1")
                topup1 = await record("topup", 2000, "marketplace", units=2000, reference="topup-ref-1")
                await record("earned", 3000, "skybeak", related=pay1)
                await record("expense", 1000, "skybeak", reference="exp-sky-1")
                await record("refund", 500, "skybeak", related=pay1, reference="ref-sky-1")
                inv2 = await record("invoice", 4000, "marketplace")
                await record("topup", 2500, "marketplace", units=2500, related=inv2, reference="topup-ref-2")
                await record("expense", 1500, "shared", customer=None, reference="exp-shared-1")
                await record("payment", 5000, "call_colleague", customer=buyer_b_id, reference="pay-ref-b")

                # Ledger guardrails
                for bad_entry in [
                    dict(action="payment", cents=4001, service="skybeak", related=inv1),
                    dict(action="refund", cents=2501, service="skybeak", related=pay1),
                    dict(action="earned", cents=2501, service="skybeak", related=pay1),
                    dict(action="refund", cents=100, service="marketplace", related=topup1),
                    dict(action="payment", cents=100, service="skybeak", reference="pay-ref-1"),
                ]:
                    with self.assertRaises(HTTPException) as ctx:
                        await record(**bad_entry)
                    self.assertEqual(ctx.exception.status_code, 409)
                    await db.rollback()

                # Verify prepaid balance for buyer_a
                bal_a = await db.get(ServiceBalance, buyer_a_id)
                self.assertEqual(bal_a.prepaid_cents, 4500)

                bearer_a = create_access_token(buyer_a_id)

            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="https://test.local",
                cookies={"codos_ops": raw_cookie},
            ) as client:
                ds = day.isoformat()

                # Global overview (Dashboard / Finance / Service report)
                r_global = await client.get(f"/api/v1/admin/overview?start={ds}&end={ds}")
                self.assertEqual(r_global.status_code, 200)
                g = r_global.json()
                self.assertIs(type(g["outstanding"]), int)
                self.assertEqual(g["outstanding"], 5500)
                g_totals = {(t["service"], t["action"]): t["cents"] for t in g["totals"]}
                self.assertTrue(all(type(v) is int for v in g_totals.values()))

                def g_sum(act, svc=None):
                    return sum(v for (s, a), v in g_totals.items() if a == act and (svc is None or s == svc))

                g_cash = g_sum("payment") + g_sum("topup") - g_sum("refund")
                g_earned = g_sum("earned")
                g_cost = g_sum("expense")
                self.assertEqual(g_cash, 15000)
                self.assertEqual(g_earned, 3000)
                self.assertEqual(g_cost, 2500)
                self.assertEqual(g_earned - g_cost, 500)
                self.assertEqual(g_cash - g_cost, 12500)

                # Service report reconciliation
                svc_rows = {
                    svc: (g_sum("payment", svc) + g_sum("topup", svc) - g_sum("refund", svc), g_sum("earned", svc), g_sum("expense", svc))
                    for svc in ("call_colleague", "skybeak", "marketplace", "shared")
                }
                self.assertEqual(svc_rows, {
                    "call_colleague": (5000, 0, 0),
                    "skybeak": (5500, 3000, 1000),
                    "marketplace": (4500, 0, 0),
                    "shared": (0, 0, 1500),
                })
                self.assertEqual(sum(v[0] for v in svc_rows.values()), g_cash)
                self.assertEqual(sum(v[1] for v in svc_rows.values()), g_earned)
                self.assertEqual(sum(v[2] for v in svc_rows.values()), g_cost)

                # Customer-scoped overview (Finance view for buyer_a)
                r_cust = await client.get(f"/api/v1/admin/overview?start={ds}&end={ds}&customer={buyer_a_id}")
                self.assertEqual(r_cust.status_code, 200)
                c = r_cust.json()
                self.assertEqual(c["outstanding"], 5500)
                c_totals = {(t["service"], t["action"]): t["cents"] for t in c["totals"]}

                def c_sum(act):
                    return sum(v for (_, a), v in c_totals.items() if a == act)

                self.assertEqual(c_sum("payment") + c_sum("topup") - c_sum("refund"), 10000)
                self.assertEqual(c_sum("earned"), 3000)
                self.assertEqual(c_sum("expense"), 1000)

                # Audit log filters & counts
                for qs, expected_len in [
                    (f"start={ds}&end={ds}", 10),
                    (f"start={ds}&end={ds}&customer={buyer_a_id}", 8),
                    (f"start={ds}&end={ds}&service=skybeak", 5),
                    (f"start={ds}&end={ds}&action=payment", 4),
                    (f"start={ds}&end={ds}&action=topup", 2),
                    (f"start={ds}&end={ds}&action=refund", 1),
                    (f"start={ds}&end={ds}&action=expense", 2),
                    (f"start={ds}&end={ds}&action=earned", 1),
                    (f"start={ds}&end={ds}&action=invoice", 2),
                ]:
                    res = await client.get(f"/api/v1/admin/audit-logs?{qs}")
                    self.assertEqual(res.status_code, 200, qs)
                    self.assertEqual(len(res.json()), expected_len, qs)

                # Date validation on BOTH /overview and /audit-logs
                for endpoint in ("/api/v1/admin/overview", "/api/v1/admin/audit-logs"):
                    bad_order = await client.get(f"{endpoint}?start=2026-12-10&end=2026-12-09")
                    self.assertEqual(bad_order.status_code, 422, endpoint)
                    too_wide = await client.get(f"{endpoint}?start=2025-01-01&end=2026-12-31")
                    self.assertEqual(too_wide.status_code, 422, endpoint)

                # Customer billing/invoice endpoint as buyer_a
                r_bill = await client.get(
                    "/api/v1/users/me/billing",
                    headers={"Authorization": f"Bearer {bearer_a}"},
                )
                self.assertEqual(r_bill.status_code, 200)
                bill_rows = r_bill.json()
                self.assertEqual(len(bill_rows), 6)
                self.assertTrue(all(r["action"] in ("invoice", "payment", "topup", "refund") for r in bill_rows))
                inv_rows = [r for r in bill_rows if r["action"] == "invoice"]
                total_due = sum(
                    r["cents"] - sum(
                        p["cents"] for p in bill_rows
                        if p["related"] == r["id"] and p["action"] != "refund"
                    )
                    for r in inv_rows
                )
                self.assertEqual(total_due, 5500)
                self.assertEqual(total_due, g["outstanding"])
                self.assertEqual(total_due, c["outstanding"])

    async def test_date_filter_utc_consistency_across_pg_timezones(self):
        from app.core.database import AsyncSessionLocal

        staff = {"id": "tz-owner", "permission": "owner", "fresh": True}
        d9, d10, d11 = date(2026, 12, 9), date(2026, 12, 10), date(2026, 12, 11)
        t_day1 = datetime(2026, 12, 10, 21, 30, 0, tzinfo=timezone.utc)  # 2026-12-11 03:00 Asia/Colombo
        t_day2 = datetime(2026, 12, 11, 2, 0, 0, tzinfo=timezone.utc)    # 2026-12-10 21:00 America/New_York

        async with AsyncSessionLocal() as db:
            db.add(User(id="tz-buyer", role="user", email="tz-buyer@example.test", full_name="TZ Buyer"))
            await db.commit()
            inv_id = await db.scalar(text(
                "INSERT INTO ops_events(created_at, actor, action, customer, service, cents, source, reference, reason, request_id) "
                "VALUES(:ts, 'tz-owner', 'invoice', 'tz-buyer', 'skybeak', 5000, 'manual', 'tz-inv-1', 'Day 1 late UTC', 'tz-req-1') "
                "RETURNING id"
            ), {"ts": t_day1})
            await db.execute(text(
                "INSERT INTO ops_events(created_at, actor, action, customer, service, cents, source, reference, reason, request_id, related) "
                "VALUES(:ts, 'tz-owner', 'payment', 'tz-buyer', 'skybeak', 2000, 'manual', 'tz-pay-1', 'Day 2 early UTC', 'tz-req-2', :inv)"
            ), {"ts": t_day2, "inv": inv_id})
            await db.commit()

            for pg_tz in ("Asia/Colombo", "America/New_York"):
                async with db.begin():
                    await db.execute(text(f"SET LOCAL TIME ZONE '{pg_tz}'"))

                    o10 = await overview(d10, d10, staff, db, customer="tz-buyer")
                    self.assertEqual({(r.service, r.action): r.cents for r in o10["totals"]}, {("skybeak", "invoice"): 5000})
                    r10 = await records(d10, d10, customer="tz-buyer", staff=staff, db=db)
                    self.assertEqual([r["reference"] for r in r10], ["tz-inv-1"])
                    self.assertEqual(r10[0]["created_at"].utcoffset(), timedelta(0))

                    o11 = await overview(d11, d11, staff, db, customer="tz-buyer")
                    self.assertEqual({(r.service, r.action): r.cents for r in o11["totals"]}, {("skybeak", "payment"): 2000})
                    r11 = await records(d11, d11, customer="tz-buyer", staff=staff, db=db)
                    self.assertEqual([r["reference"] for r in r11], ["tz-pay-1"])
                    self.assertEqual(r11[0]["created_at"].utcoffset(), timedelta(0))

                    o_both = await overview(d10, d11, staff, db, customer="tz-buyer")
                    self.assertEqual({(r.service, r.action): r.cents for r in o_both["totals"]}, {
                        ("skybeak", "invoice"): 5000,
                        ("skybeak", "payment"): 2000,
                    })
                    r_both = await records(d10, d11, customer="tz-buyer", staff=staff, db=db)
                    self.assertEqual(len(r_both), 2)

                    o9 = await overview(d9, d9, staff, db, customer="tz-buyer")
                    self.assertEqual(o9["totals"], [])
                    self.assertEqual(o9["outstanding"], 3000)
                    r9 = await records(d9, d9, customer="tz-buyer", staff=staff, db=db)
                    self.assertEqual(r9, [])

    async def test_ledger(self):
        from app.core.database import engine,Base,AsyncSessionLocal
        self.addAsyncCleanup(engine.dispose)
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all, tables=[table for table in Base.metadata.sorted_tables if table.name != 'document_chunks'])
            raw=await conn.get_raw_connection()
            await raw.driver_connection.execute(Path("migrations/013_operations.sql").read_text(encoding="utf-8-sig"))
        with patch.multiple(settings,OPS_WRITES=True,OPS_MARKETPLACE_CENTS={"demo":5},OPS_ENFORCE_TOKENS=True):
            async with AsyncSessionLocal() as db:
                db.add(User(id="ops",role="admin",full_name="Owner",email="owner@test.local",password_hash=hash_password("testing")))
                db.add(User(id="buyer",full_name="Buyer",email="buyer@test.local"))
                await db.flush()
                secret=os.urandom(20)
                await db.execute(text("""insert into ops_staff values('ops','owner',:secret,'[]',0)"""),
                    dict(secret=encrypt_secret(base64.b32encode(secret).decode())))
                await db.commit()
                req=SimpleNamespace(client=None,url=SimpleNamespace(scheme="http"),cookies={},method="GET")
                res=Response()
                code=TOTP(secret,6,SHA1(),30).generate(int(time.time())).decode()
                challenge = await start_login(Credentials(email="owner@test.local", password="testing"),req,res,db)
                self.assertNotIn("set-cookie", res.headers)
                with self.assertRaises(HTTPException) as invalid:
                    await login(Login(**challenge,code="invalid"),req,res,db)
                self.assertEqual(invalid.exception.status_code, 401)
                self.assertNotIn("set-cookie", res.headers)
                await login(Login(**challenge,code=code),req,res,db)
                with self.assertRaises(HTTPException) as replay:
                    await login(Login(**challenge,code=code),req,res,db)
                self.assertEqual(replay.exception.status_code, 410)
                req.cookies["codos_ops"]=res.headers["set-cookie"].split(";")[0].split("=")[1]
                staff=await session(req,db)
                req.method="POST"
                req.headers={}
                with self.assertRaises(HTTPException):
                    await session(req,db)
                e=Entry(action="topup",customer="buyer",service="marketplace",cents=100,units=100,
                        source="Bank",reference="REF",request_id="a"*32,reason="verified")
                saved = await post(e,staff,db)
                self.assertEqual(await post(e,staff,db), saved)
                with self.assertRaises(HTTPException):
                    await post(e.model_copy(update={"request_id":"b"*32}),staff,db)
                r=await reserve_request(db,"buyer","demo","order")
                await settle_request(db,r,True)
                await db.commit()
                self.assertEqual((await db.get(ServiceBalance,"buyer")).prepaid_cents,95)
                await post(e.model_copy(update={"action":"promo","cents":0,"service":"skybeak","request_id":"c"*32}),staff,db)
                with self.assertRaises(HTTPException):
                    await check_tokens(db,"buyer",101,True)
                db.add(UserServiceSubscription(user_id="buyer",plan="starter",service_type="call_colleague"))
                await db.commit()
                await post(Entry(action="subscription",customer="buyer",service="call_colleague",
                    plan="pro",days=30,source="support",reason="manual plan",reference="subscription1",
                    request_id="d"*32),staff,db)
                await post(Entry(action="invoice",customer="buyer",service="skybeak",cents=500,
                    source="bank",reason="due",reference="invoice1",request_id="e"*32),staff,db)
                for _ in range(2):
                    await record_order(db,dict(id="order1",currency="usd",total_amount=200),"buyer",None)
                await db.commit()
                utc_day = datetime.now(timezone.utc).date()
                result=await overview(utc_day,utc_day,staff,db)
                self.assertEqual(result["outstanding"],500)
                self.assertEqual(sum(t.cents for t in result["totals"] if t.action=="payment"),200)
                self.assertTrue(await records(utc_day,utc_day,staff=staff,db=db))

    async def test_admin_call_colleague_usage_summary_requires_mfa_owner_session(self):
        import httpx
        from app.main import app
        from app.core.database import AsyncSessionLocal
        from app.core.operations import digest
        from app.core.security import create_access_token
        from app.models.call_colleague import CcTenant

        owner_id = "cc-usage-owner"
        finance_id = "cc-usage-finance"
        viewer_id = "cc-usage-viewer"
        customer_id = "cc-usage-customer"
        owner_cookie = "cc-owner-ops-cookie-123456"
        finance_cookie = "cc-finance-ops-cookie-123456"
        viewer_cookie = "cc-viewer-ops-cookie-123456"

        async with AsyncSessionLocal.begin() as db:
            db.add_all([
                User(id=owner_id, role="admin", email="cc-owner@example.test",
                     full_name="CC Owner", password_hash=hash_password("pw-test-1234")),
                User(id=finance_id, role="admin", email="cc-finance@example.test",
                     full_name="CC Finance", password_hash=hash_password("pw-test-1234")),
                User(id=viewer_id, role="admin", email="cc-viewer@example.test",
                     full_name="CC Viewer", password_hash=hash_password("pw-test-1234")),
                User(id=customer_id, role="user", email="cc-customer@example.test",
                     full_name="CC Customer"),
            ])
            await db.flush()
            db.add(CcTenant(
                id="cc-usage-tenant",
                user_id=customer_id,
                business_name="Acme Clinic",
                email="cc-customer@example.test",
                voice_persona={"name": "Sophia"},
            ))
            for uid, perm, tok in [
                (owner_id, "owner", owner_cookie),
                (finance_id, "finance", finance_cookie),
                (viewer_id, "viewer", viewer_cookie),
            ]:
                await db.execute(text(
                    "INSERT INTO ops_staff(user_id, permission, secret, recovery, last_step) "
                    "VALUES(:uid, :perm, :secret, '[]'::jsonb, 0)"
                ), {
                    "uid": uid,
                    "perm": perm,
                    "secret": encrypt_secret(base64.b32encode(os.urandom(20)).decode()),
                })
                await db.execute(text(
                    "INSERT INTO ops_sessions(digest, staff_id) VALUES(:digest, :uid)"
                ), {"digest": digest(tok), "uid": uid})

        owner_auth = {"Authorization": f"Bearer {create_access_token(owner_id)}"}
        viewer_auth = {"Authorization": f"Bearer {create_access_token(viewer_id)}"}
        customer_auth = {"Authorization": f"Bearer {create_access_token(customer_id)}"}
        summary_url = "/api/v1/admin/call-colleague/usage/summary"
        subs_url = "/api/v1/admin/call-colleague/subscriptions"

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="https://test.local"
        ) as client:
            unauth = await client.get(summary_url)
            self.assertEqual(unauth.status_code, 401)

            no_cookie = await client.get(summary_url, headers=owner_auth)
            self.assertEqual(no_cookie.status_code, 401)
            self.assertIn("MFA", no_cookie.json()["detail"])

            client.cookies.set("codos_ops", owner_cookie, path="/api/v1/admin")
            ok_summary = await client.get(summary_url, headers=owner_auth)
            self.assertEqual(ok_summary.status_code, 200, ok_summary.text)
            body = ok_summary.json()
            self.assertIn("totals", body)
            self.assertIn("customers", body)
            self.assertEqual(body["totals"]["totalCustomers"], 1)
            self.assertEqual(body["customers"][0]["userId"], customer_id)
            self.assertTrue(body["customers"][0]["canOpenCustomer"])

            # Cookie-only Admin Panel auth (no Authorization bearer header)
            cookie_only_summary = await client.get(summary_url)
            self.assertEqual(cookie_only_summary.status_code, 200, cookie_only_summary.text)

            cookie_only_subs = await client.get(subs_url)
            self.assertEqual(cookie_only_subs.status_code, 200, cookie_only_subs.text)

            csrf = (await client.get("/api/v1/admin/session")).json()["csrf"]
            cookie_no_csrf = await client.patch(
                f"{subs_url}/{customer_id}",
                json={"status": "active", "plan": "starter"},
            )
            self.assertEqual(cookie_no_csrf.status_code, 403)

            cookie_with_csrf = await client.patch(
                f"{subs_url}/{customer_id}",
                headers={"X-CSRF": csrf},
                json={"status": "active", "plan": "starter"},
            )
            self.assertEqual(cookie_with_csrf.status_code, 200, cookie_with_csrf.text)
            self.assertEqual(cookie_with_csrf.json()["subscription"]["status"], "active")

            ok_subs = await client.get(subs_url, headers=owner_auth)
            self.assertEqual(ok_subs.status_code, 200, ok_subs.text)

            no_csrf = await client.patch(
                f"{subs_url}/{customer_id}",
                headers=owner_auth,
                json={"status": "active", "plan": "starter"},
            )
            self.assertEqual(no_csrf.status_code, 403)

            with_csrf = await client.patch(
                f"{subs_url}/{customer_id}",
                headers={**owner_auth, "X-CSRF": csrf},
                json={"status": "active", "plan": "starter"},
            )
            self.assertEqual(with_csrf.status_code, 200, with_csrf.text)
            self.assertEqual(with_csrf.json()["subscription"]["status"], "active")

            # Finance cookie-only auth: read-only access allowed, mutations rejected
            client.cookies.set("codos_ops", finance_cookie, path="/api/v1/admin")
            fin_summary = await client.get(summary_url)
            self.assertEqual(fin_summary.status_code, 200, fin_summary.text)
            fin_subs = await client.get(subs_url)
            self.assertEqual(fin_subs.status_code, 200, fin_subs.text)
            fin_csrf = (await client.get("/api/v1/admin/session")).json()["csrf"]
            fin_patch = await client.patch(
                f"{subs_url}/{customer_id}",
                headers={"X-CSRF": fin_csrf},
                json={"status": "pending_billing"},
            )
            self.assertEqual(fin_patch.status_code, 403)

            client.cookies.set("codos_ops", viewer_cookie, path="/api/v1/admin")
            viewer_res = await client.get(summary_url, headers=viewer_auth)
            self.assertEqual(viewer_res.status_code, 403)

            client.cookies.clear()
            customer_res = await client.get(summary_url, headers=customer_auth)
            self.assertEqual(customer_res.status_code, 403)

    async def test_trusted_device_remembers_mfa_for_30_days(self):
        import httpx
        from app.main import app
        from app.core.database import AsyncSessionLocal
        from app.core.operations import device_cookie, digest

        email = "trusted-owner@example.test"
        password = os.urandom(20).hex()
        totp_key = base64.b32encode(os.urandom(20)).decode()
        now = int(time.time())
        owner_id = "trusted-owner-id"

        async with AsyncSessionLocal.begin() as db:
            db.add(User(
                id=owner_id,
                role="admin",
                email=email,
                full_name="Trusted Owner",
                password_hash=hash_password(password),
            ))
            await db.flush()
            await db.execute(text(
                "INSERT INTO ops_staff(user_id, permission, secret, recovery, last_step) "
                "VALUES(:uid, 'owner', :secret, '[]'::jsonb, 0)"
            ), {"uid": owner_id, "secret": encrypt_secret(totp_key)})

        otp_code = TOTP(base64.b32decode(totp_key), 6, SHA1(), 30).generate(now).decode()
        prefix = "/api/v1/admin/session"

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="https://test.local"
        ) as client:
            with patch("app.core.operations.time", SimpleNamespace(time=lambda: now)):
                start_res = await client.post(
                    prefix + "/start", json={"email": email, "password": password}
                )
                self.assertEqual(start_res.status_code, 200, start_res.text)
                challenge = start_res.json()["challenge"]

                verify_res = await client.post(
                    prefix,
                    json={"challenge": challenge, "code": otp_code, "remember_device": True},
                )
                self.assertEqual(verify_res.status_code, 200, verify_res.text)
                raw_device = client.cookies.get(device_cookie)
                self.assertTrue(raw_device)

                async with AsyncSessionLocal() as db:
                    stored = await db.scalar(
                        text("SELECT digest FROM ops_trusted_devices WHERE staff_id=:uid"),
                        {"uid": owner_id},
                    )
                self.assertEqual(stored, digest(raw_device))

                me = (await client.get(prefix)).json()
                self.assertEqual(me["trustedDevices"], 1)
                csrf = me["csrf"]

                # Drop session cookie while keeping trusted device cookie
                client.cookies.delete("codos_ops", path="/api/v1/admin")
                self.assertEqual((await client.get(prefix)).status_code, 404)

                # Wrong password still fails even on a trusted device
                bad_pw = await client.post(
                    prefix + "/start", json={"email": email, "password": "wrong-password"}
                )
                self.assertEqual(bad_pw.status_code, 401)

                # Valid password skips MFA and issues a fresh ops session cookie
                trusted_start = await client.post(
                    prefix + "/start", json={"email": email, "password": password}
                )
                self.assertEqual(trusted_start.status_code, 200, trusted_start.text)
                self.assertTrue(trusted_start.json().get("authenticated"))
                self.assertTrue(client.cookies.get("codos_ops"))

                fresh_me = (await client.get(prefix)).json()
                csrf = fresh_me["csrf"]

                # Revoking clears all trusted devices and forces MFA next sign-in
                revoke_res = await client.delete(
                    prefix + "/trusted-devices", headers={"X-CSRF": csrf}
                )
                self.assertEqual(revoke_res.status_code, 200, revoke_res.text)
                self.assertEqual(revoke_res.json()["revoked"], 1)

                client.cookies.delete("codos_ops", path="/api/v1/admin")
                next_start = await client.post(
                    prefix + "/start", json={"email": email, "password": password}
                )
                self.assertEqual(next_start.status_code, 200, next_start.text)
                self.assertIn("challenge", next_start.json())
