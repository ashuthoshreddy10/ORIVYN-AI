import asyncio
import os
import uuid

import asyncpg
import httpx
import pytest

ADMIN = os.environ.get("ORIVYN_TEST_ADMIN_DSN", "postgresql://orivyn:orivyn-dev@127.0.0.1:55432/postgres")


@pytest.fixture(scope="session", autouse=True)
def database(tmp_path_factory):
    """A private database per test process, built by the real migrations."""
    name = f"orivyn_test_{uuid.uuid4().hex[:10]}"

    async def admin(sql):
        c = await asyncpg.connect(ADMIN)
        await c.execute(sql)
        await c.close()
    asyncio.run(admin(f"create database {name}"))
    os.environ["ORIVYN_DATABASE_URL"] = ADMIN.replace("postgresql://", "postgresql+asyncpg://").rsplit("/", 1)[0] + f"/{name}"
    os.environ["ORIVYN_DATA_DIR"] = str(tmp_path_factory.mktemp("data"))
    from orivyn.config import settings
    settings.cache_clear()
    from alembic import command
    from alembic.config import Config
    command.upgrade(Config("alembic.ini"), "head")
    yield
    asyncio.run(admin(f"drop database {name} with (force)"))


@pytest.fixture
async def client(monkeypatch):
    from orivyn import db, security
    from orivyn.api import app
    security.limiter.hits.clear()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://hub") as c:
        yield c
    await db.dispose()


class Account:
    def __init__(self, client, session, email, password):
        self.client, self.session, self.email, self.password = client, session, email, password
        self.cursor, self.n = 0, 0

    @property
    def headers(self):
        return {"Authorization": f"Bearer {self.session['access_token']}"}

    async def req(self, method, path, **kw):
        return await self.client.request(method, path, headers=self.headers, **kw)

    def op(self, kind, id=None, clock=None, op_id=None, **fields):
        from orivyn.sync import now_ms
        self.n += 1
        deleted, base = fields.pop("deleted", False), fields.pop("base_body", None)
        return {"op_id": op_id or str(uuid.uuid4()), "kind": kind, "id": id or str(uuid.uuid4()),
                "clock": clock or f"{now_ms():013d}-{self.n:04d}-dev", "fields": fields, "deleted": deleted, "base_body": base}

    async def sync(self, *ops, cursor=None):
        r = await self.req("POST", "/v1/sync", json={"cursor": self.cursor if cursor is None else cursor, "ops": list(ops)})
        assert r.status_code == 200, r.text
        return r.json()

    async def rows(self, kind=None):
        out = (await self.sync(cursor=0))["changes"]
        return [r for r in out if kind in (None, r["kind"])]


@pytest.fixture
def make_account(client):
    async def make(email=None):
        email, password = email or f"{uuid.uuid4().hex[:10]}@example.com", "correct horse battery"
        r = await client.post("/v1/auth/register", json={"email": email, "password": password, "device_name": "Test"})
        assert r.status_code == 201, r.text
        return Account(client, r.json(), email, password)
    return make


@pytest.fixture
async def ana(make_account):
    return await make_account()
