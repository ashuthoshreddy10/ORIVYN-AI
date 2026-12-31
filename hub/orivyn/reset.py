"""Sets a new password for an account. For the person at the hub's computer, when the password is lost:

    docker compose exec api python -m orivyn.reset you@example.com
"""
import asyncio
import getpass
import sys

from sqlalchemy import delete, select

from .db import dispose, session
from .models import Device, User
from .security import MIN_PASSWORD, audit, hash_password


async def reset(email: str, password: str) -> bool:
    """Every device is signed out: whoever knew the old password must not stay in."""
    async with session() as db:
        user = (await db.execute(select(User).where(User.email == email.strip().lower()))).scalar_one_or_none()
        if user is None:
            return False
        user.password_hash = hash_password(password)
        await db.execute(delete(Device).where(Device.user_id == user.id))
        audit(db, user.id, "password_reset")
        await db.commit()
        return True


async def main() -> None:
    if len(sys.argv) != 2:
        sys.exit("Usage: python -m orivyn.reset EMAIL")
    password = getpass.getpass(f"New password, at least {MIN_PASSWORD} characters (it is not shown): ")
    if not MIN_PASSWORD <= len(password) <= 200:
        sys.exit(f"Nothing was changed. The password needs {MIN_PASSWORD} to 200 characters.")
    if getpass.getpass("Once more: ") != password:
        sys.exit("Nothing was changed. The two were not the same.")
    try:
        found = await reset(sys.argv[1], password)
    finally:
        await dispose()
    if not found:
        sys.exit("Nothing was changed. There is no account with this email.")
    print("Done. Sign in again on your phones, in Settings, Hub.")


if __name__ == "__main__":
    asyncio.run(main())
