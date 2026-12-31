import base64
import hashlib
import secrets
import time
import uuid
from collections import defaultdict, deque
from datetime import UTC, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession

from .config import settings
from .db import get_db
from .models import AuditEvent, Device, RefreshToken, User

MIN_PASSWORD = 10
_ph = PasswordHasher()
_DUMMY_HASH = _ph.hash(secrets.token_hex(16))
_bearer = HTTPBearer(auto_error=False)


def derive_key(purpose: str) -> bytes:
    return HKDF(hashes.SHA256(), 32, None, f"orivyn/{purpose}".encode()).derive(
        settings().secret.get_secret_value().encode())


def hash_password(pw: str) -> str:
    return _ph.hash(pw)


def verify_password(pw: str, hashed: str | None) -> bool:
    """Always does the hashing work, so timing does not reveal whether an account exists."""
    try:
        return _ph.verify(hashed or _DUMMY_HASH, pw) and hashed is not None
    except (VerificationError, InvalidHashError):
        return False


def error(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status, {"code": code, "message": message})


def make_access(user_id: uuid.UUID, device_id: uuid.UUID) -> str:
    now = datetime.now(UTC)
    return jwt.encode({"sub": str(user_id), "dev": str(device_id), "iat": now, "aud": "orivyn",
                       "exp": now + timedelta(minutes=settings().access_minutes)}, derive_key("jwt"), "HS256")


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def new_refresh(db: AsyncSession, user_id: uuid.UUID, device_id: uuid.UUID) -> str:
    token = base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip("=")
    db.add(RefreshToken(user_id=user_id, device_id=device_id, token_hash=_token_hash(token),
                        expires_at=datetime.now(UTC) + timedelta(days=settings().refresh_days)))
    return token


async def rotate_refresh(db: AsyncSession, token: str) -> tuple[uuid.UUID, uuid.UUID, str]:
    """Single use. Replaying a used token revokes every session of that device.

    A 60 second grace lets a client retry when the response to a rotation was lost.
    """
    now = datetime.now(UTC)
    row = (await db.execute(update(RefreshToken).where(
        RefreshToken.token_hash == _token_hash(token), RefreshToken.used_at.is_(None), RefreshToken.expires_at > now,
    ).values(used_at=now).returning(RefreshToken))).scalar_one_or_none()
    if row is None:
        from sqlalchemy import select
        old = (await db.execute(select(RefreshToken).where(RefreshToken.token_hash == _token_hash(token)))).scalar_one_or_none()
        if old and old.used_at and now - old.used_at < timedelta(seconds=60) and old.expires_at > now:
            row = old
        else:
            if old:
                await db.execute(delete(RefreshToken).where(RefreshToken.device_id == old.device_id))
                audit(db, old.user_id, "refresh_reuse_detected")
                await db.commit()
            raise error(401, "session_expired", "Sign in again to continue.")
    return row.user_id, row.device_id, new_refresh(db, row.user_id, row.device_id)


class Principal:
    def __init__(self, user_id: uuid.UUID, device_id: uuid.UUID):
        self.user_id, self.device_id = user_id, device_id


async def principal(cred: HTTPAuthorizationCredentials | None = Depends(_bearer),
                    db: AsyncSession = Depends(get_db)) -> Principal:
    try:
        claims = jwt.decode(cred.credentials if cred else "", derive_key("jwt"), ["HS256"], audience="orivyn")
        who = Principal(uuid.UUID(claims["sub"]), uuid.UUID(claims["dev"]))
    except (jwt.PyJWTError, KeyError, ValueError):
        raise error(401, "unauthorized", "Sign in to continue.") from None
    # The device row disappears on sign-out and account deletion, so access tokens stop at once.
    device = await db.get(Device, who.device_id)
    if device is None or device.user_id != who.user_id:
        raise error(401, "unauthorized", "This device was signed out.")
    return who


def audit(db: AsyncSession, user_id: uuid.UUID | None, action: str, **detail) -> None:
    db.add(AuditEvent(user_id=user_id, action=action, detail=detail or None))


class RateLimiter:
    """Sliding window, in memory. Correct for the single API process this hub runs as."""

    def __init__(self):
        self.hits: dict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str, limit: int, window_s: int) -> None:
        now = time.monotonic()
        if len(self.hits) > 10_000:
            for k in [k for k, q in self.hits.items() if not q or q[-1] < now - 3600]:
                del self.hits[k]
        q = self.hits[key]
        while q and q[0] <= now - window_s:
            q.popleft()
        if len(q) >= limit:
            exc = error(429, "rate_limited", "Too many attempts. Wait a little and try again.")
            exc.headers = {"Retry-After": str(int(window_s - (now - q[0])) + 1)}
            raise exc
        q.append(now)


limiter = RateLimiter()


def client_ip(request: Request) -> str:
    if settings().trust_proxy and (fwd := request.headers.get("x-forwarded-for")):
        return fwd.split(",")[-1].strip()
    return request.client.host if request.client else "?"


async def load_user(db: AsyncSession, who: Principal) -> User:
    user = await db.get(User, who.user_id)
    if user is None:
        raise error(401, "unauthorized", "Sign in to continue.")
    return user
