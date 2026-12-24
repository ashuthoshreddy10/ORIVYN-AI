import asyncio

from alembic import context
from sqlalchemy.ext.asyncio import create_async_engine

from orivyn.config import settings
from orivyn.models import Base


def run(connection):
    context.configure(connection=connection, target_metadata=Base.metadata, compare_type=True, compare_server_default=True)
    with context.begin_transaction():
        context.run_migrations()


async def online():
    engine = create_async_engine(settings().database_url)
    async with engine.connect() as conn:
        await conn.run_sync(run)
        await conn.commit()
    await engine.dispose()


asyncio.run(online())
