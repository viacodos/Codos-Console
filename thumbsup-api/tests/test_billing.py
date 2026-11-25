"""Demo billing: plans, checkout, payment history, key labels and history."""


def test_prices_are_public_but_the_rest_needs_login(client):
    assert client.get("/dashboard/billing/plans").status_code == 200
    assert client.get("/dashboard/billing/subscriptions").status_code == 401
    assert client.get("/dashboard/billing/payments").status_code == 401
    assert client.post("/dashboard/billing/checkout", json={"product": "email", "plan": "pro"}).status_code == 401


def test_plans_have_three_tiers_per_service(alice):
    r = alice.get("/dashboard/billing/plans").json()
    assert r["mode"] == "demo"
    for product in ("email", "drive", "sheets"):
        assert [p["id"] for p in r["data"][product]] == ["free", "starter", "pro"]
        assert r["data"][product][0]["price_cents"] == 0


def test_everyone_starts_free(alice):
    subs = alice.get("/dashboard/billing/subscriptions").json()["data"]
    assert {s["product"]: s["plan"] for s in subs} == {"email": "free", "drive": "free", "sheets": "free"}
    assert alice.get("/dashboard/billing/payments").json()["data"] == []


def test_checkout_records_payment_and_plan(alice):
    r = alice.post("/dashboard/billing/checkout", json={"product": "sheets", "plan": "starter"})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["subscription"]["plan"] == "starter"
    assert body["payment"]["amount_cents"] == 1200 and body["payment"]["method"] == "demo"
    subs = {s["product"]: s for s in alice.get("/dashboard/billing/subscriptions").json()["data"]}
    assert subs["sheets"]["plan"] == "starter" and subs["sheets"]["renews_at"]
    assert subs["email"]["plan"] == "free"
    # Same plan again is refused, upgrade works
    assert alice.post("/dashboard/billing/checkout", json={"product": "sheets", "plan": "starter"}).status_code == 409
    assert alice.post("/dashboard/billing/checkout", json={"product": "sheets", "plan": "pro"}).status_code == 201
    pays = alice.get("/dashboard/billing/payments").json()["data"]
    assert [p["plan"] for p in pays] == ["pro", "starter"]
    assert len(alice.get("/dashboard/billing/payments?product=email").json()["data"]) == 0
    # Back to Free: no payment
    r = alice.post("/dashboard/billing/checkout", json={"product": "sheets", "plan": "free"})
    assert r.status_code == 201 and r.json()["payment"] is None


def test_payments_are_private(alice, bob):
    alice.post("/dashboard/billing/checkout", json={"product": "email", "plan": "pro"})
    assert bob.get("/dashboard/billing/payments").json()["data"] == []
    subs = {s["product"]: s["plan"] for s in bob.get("/dashboard/billing/subscriptions").json()["data"]}
    assert subs["email"] == "free"


def test_bad_checkout_input(alice):
    assert alice.post("/dashboard/billing/checkout", json={"product": "voice", "plan": "pro"}).status_code == 422
    assert alice.post("/dashboard/billing/checkout", json={"product": "email", "plan": "gold"}).status_code == 422
    assert alice.get("/dashboard/billing/payments?product=voice").status_code == 422


def test_checkout_can_be_switched_off(alice, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "BILLING_MODE", "off")
    r = alice.post("/dashboard/billing/checkout", json={"product": "email", "plan": "pro"})
    assert r.status_code == 503 and r.json()["error"]["code"] == "billing_disabled"


def test_key_product_label_and_history(alice):
    k = alice.post("/dashboard/keys", json={"name": "Shop", "kind": "secret", "product": "sheets"}).json()["data"]
    assert k["product"] == "sheets" and k["key"].startswith("tu_")
    assert alice.post("/dashboard/keys", json={"name": "x", "kind": "secret", "product": "voice"}).status_code == 422
    alice.delete(f"/dashboard/keys/{k['id']}")
    assert alice.get("/dashboard/keys").json()["data"] == []
    hist = alice.get("/dashboard/keys?include_revoked=true").json()["data"]
    assert len(hist) == 1 and hist[0]["revoked"] and hist[0]["revoked_at"] and hist[0]["key"] is None


def test_public_key_rejects_things_that_are_not_websites(alice):
    for bad in ["not a website!!", "website!!", "https://not", "https://-x.com", "https://a..b", "<script>.com", "https://shop.com:99999"]:
        r = alice.post("/dashboard/keys", json={"name": "w", "kind": "public", "allowed_origins": [bad]})
        assert r.status_code == 422, (bad, r.text)
        assert r.json()["error"]["code"] == "invalid_origin"
    ok = alice.post(
        "/dashboard/keys",
        json={"name": "w", "kind": "public", "allowed_origins": ["shop.example.com", "http://localhost:5500", "http://127.0.0.1:8080", "https://Shop.COM/"]},
    )
    assert ok.status_code == 201, ok.text
    assert ok.json()["data"]["allowed_origins"] == ["https://shop.example.com", "http://localhost:5500", "http://127.0.0.1:8080", "https://shop.com"]
