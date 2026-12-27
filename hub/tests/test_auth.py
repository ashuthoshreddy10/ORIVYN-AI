import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select, update

from orivyn.db import session
from orivyn.models import AuditEvent, RefreshToken
from orivyn.reset import reset


async def test_register_login_and_wrong_password(client, ana):
    body = {"email": ana.email.upper(), "password": ana.password}
    assert (await client.post("/v1/auth/login", json=body)).status_code == 200
    r = await client.post("/v1/auth/login", json={**body, "password": "wrong password"})
    assert r.status_code == 401 and r.json()["error"]["code"] == "bad_credentials"
    unknown = await client.post("/v1/auth/login", json={"email": "nobody@example.com", "password": "wrong password"})
    assert unknown.json()["error"] == r.json()["error"]  # does not reveal which accounts exist


async def test_duplicate_email_and_weak_password(client, ana):
    assert (await client.post("/v1/auth/register", json={"email": ana.email, "password": "another password"})).status_code == 409
    r = await client.post("/v1/auth/register", json={"email": "x@example.com", "password": "short"})
    assert r.status_code == 422 and "short" not in r.text.replace("at least", "")


async def test_every_private_route_needs_a_token(client):
    from orivyn.api import app
    public = {"/healthz", "/v1/schema", "/v1/auth/register", "/v1/auth/login", "/v1/auth/refresh"}
    seen = 0
    for path, methods in app.openapi()["paths"].items():
        if path in public:
            continue
        for method in methods:
            url = path.replace("{device_id}", str(uuid.uuid4())).replace("{attachment_id}", str(uuid.uuid4())).replace("{item_id}", str(uuid.uuid4()))
            r = await client.request(method.upper(), url, json={})
            assert r.status_code == 401, (method, path, r.status_code)
            seen += 1
    assert seen >= 12


async def test_refresh_rotates_and_reuse_signs_the_device_out(client, ana):
    first = ana.session["refresh_token"]
    second = (await client.post("/v1/auth/refresh", json={"refresh_token": first})).json()["refresh_token"]
    assert second != first
    # A lost response is retried within the grace period.
    assert (await client.post("/v1/auth/refresh", json={"refresh_token": first})).status_code == 200
    async with session() as db:
        await db.execute(update(RefreshToken).where(RefreshToken.used_at.is_not(None)).values(used_at=datetime.now(UTC) - timedelta(minutes=5)))
        await db.commit()
    assert (await client.post("/v1/auth/refresh", json={"refresh_token": first})).status_code == 401
    assert (await client.post("/v1/auth/refresh", json={"refresh_token": second})).status_code == 401
    async with session() as db:
        assert (await db.execute(select(AuditEvent).where(AuditEvent.action == "refresh_reuse_detected"))).scalars().first()


async def test_logout_stops_access_token_immediately(ana):
    assert (await ana.req("GET", "/v1/me")).status_code == 200
    assert (await ana.req("POST", "/v1/auth/logout")).status_code == 204
    assert (await ana.req("GET", "/v1/me")).status_code == 401


async def test_forged_tokens_are_rejected(client, ana):
    import jwt
    claims = jwt.decode(ana.session["access_token"], options={"verify_signature": False})
    for token in (jwt.encode(claims, "x" * 40, "HS256"), jwt.encode(claims, None, "none"), "garbage", ""):
        assert (await client.get("/v1/me", headers={"Authorization": f"Bearer {token}"})).status_code == 401


async def test_login_rate_limit(client, ana):
    codes = [(await client.post("/v1/auth/login", json={"email": ana.email, "password": "wrong password"})).status_code for _ in range(9)]
    assert codes[:8] == [401] * 8 and codes[8] == 429


def test_production_refuses_the_development_secret():
    import pytest

    from orivyn.config import Settings
    with pytest.raises(ValueError):
        Settings(env="prod")
    assert Settings(env="prod", secret="s" * 40).env == "prod"


async def test_change_password_keeps_this_phone_and_signs_out_the_others(client, ana):
    old, new = {"email": ana.email, "password": ana.password}, {"email": ana.email, "password": "a brand new password"}
    other = (await client.post("/v1/auth/login", json=old)).json()
    change = {"password": ana.password, "new_password": new["password"]}
    assert (await ana.req("POST", "/v1/me/password", json={**change, "password": "wrong password"})).status_code == 403
    assert (await ana.req("POST", "/v1/me/password", json={**change, "new_password": "short"})).status_code == 422
    assert (await client.post("/v1/auth/login", json=old)).status_code == 200  # nothing changed so far
    assert (await ana.req("POST", "/v1/me/password", json=change)).status_code == 204
    assert (await ana.req("GET", "/v1/me")).status_code == 200
    assert (await client.post("/v1/auth/refresh", json={"refresh_token": ana.session["refresh_token"]})).status_code == 200
    assert (await client.get("/v1/me", headers={"Authorization": f"Bearer {other['access_token']}"})).status_code == 401
    assert (await client.post("/v1/auth/refresh", json={"refresh_token": other["refresh_token"]})).status_code == 401
    assert (await client.post("/v1/auth/login", json=old)).status_code == 401
    assert (await client.post("/v1/auth/login", json=new)).status_code == 200


async def test_reset_from_the_computer_signs_everyone_out_and_keeps_the_data(client, ana, make_account):
    ben = await make_account()
    op = ana.op("item", title="Kept", body="Kept")
    op["fields"]["kind"] = "note"
    await ana.sync(op)
    assert not await reset("nobody@example.com", "a brand new password")
    assert await reset(ana.email.upper(), "a brand new password")
    assert (await ana.req("GET", "/v1/me")).status_code == 401
    assert (await ben.req("GET", "/v1/me")).status_code == 200
    assert (await client.post("/v1/auth/login", json={"email": ana.email, "password": ana.password})).status_code == 401
    ana.session = (await client.post("/v1/auth/login", json={"email": ana.email, "password": "a brand new password"})).json()
    assert [r["fields"]["title"] for r in await ana.rows("item")] == ["Kept"]


async def test_the_app_can_see_the_last_backup(ana):
    async with session() as db:
        db.add(AuditEvent(action="backup"))
        await db.commit()
    assert (await ana.req("GET", "/v1/me")).json()["last_backup_at"] is not None
