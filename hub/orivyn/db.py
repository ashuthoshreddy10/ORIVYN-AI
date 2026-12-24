from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

from .config import settings

_engine: AsyncEngine | None = None
_maker: async_sessionmaker[AsyncSession] | None = None


def session() -> AsyncSession:
    global _engine, _maker
    if _maker is None:
        _engine = create_async_engine(settings().database_url, pool_pre_ping=True, pool_size=5)
        _maker = async_sessionmaker(_engine, expire_on_commit=False)
    return _maker()


async def dispose() -> None:
    global _engine, _maker
    if _engine:
        await _engine.dispose()
    _engine = _maker = None


async def get_db() -> AsyncIterator[AsyncSession]:
    async with session() as db:
        yield db
