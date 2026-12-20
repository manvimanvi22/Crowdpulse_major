import asyncio

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.infrastructure.persistence.models import Base, ZoneModel
from app.infrastructure.persistence.seed import (
    DEMO_ZONES, LEGACY_ZONE_NAMES, rename_legacy_zone_names, seed_demo_venue_if_empty,
)


def test_demo_zones_use_generic_names():
    assert [z["name"] for z in DEMO_ZONES] == ["Zone A", "Zone B", "Zone C", "Zone D"]


def test_old_demo_names_renamed_custom_names_kept():
    async def go():
        eng = create_async_engine("sqlite+aiosqlite:///:memory:")
        async with eng.begin() as c:
            await c.run_sync(Base.metadata.create_all)
        Session = async_sessionmaker(eng, class_=AsyncSession, expire_on_commit=False)
        async with Session() as s:
            await seed_demo_venue_if_empty(s)
            zs = {z.code: z for z in (await s.execute(__import__("sqlalchemy").select(ZoneModel))).scalars().all()}
            zs["A"].name = LEGACY_ZONE_NAMES["A"]      # old demo name
            zs["B"].name = "Main Stand"                 # typed by the user
            await s.commit()
            n = await rename_legacy_zone_names(s)
            names = {z.code: z.name for z in (await s.execute(__import__("sqlalchemy").select(ZoneModel))).scalars().all()}
            return n, names
    n, names = asyncio.run(go())
    assert n == 1 and names["A"] == "Zone A" and names["B"] == "Main Stand"
