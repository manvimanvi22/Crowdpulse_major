from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthUser, require_admin

from app.infrastructure.persistence.database import get_db
from app.infrastructure.persistence.repository import VenueRepository, venue_to_dict
from app.infrastructure.persistence.seed import VENUE_ID, get_demo_venue
from app.infrastructure.persistence.twin_store import twin_store

router = APIRouter()


class ZoneUpdate(BaseModel):
    id: str
    name: str = Field(..., min_length=1, max_length=120)
    area_m2: float = Field(..., gt=0, le=1_000_000)
    capacity: int = Field(..., ge=1, le=1_000_000)


class CameraUpdate(BaseModel):
    id: str
    is_active: bool


class VenueUpdate(BaseModel):
    name: str | None = Field(None, max_length=200)
    location: str | None = Field(None, max_length=200)
    timezone: str | None = Field(None, max_length=64)
    zones: list[ZoneUpdate] = Field(default_factory=list)
    cameras: list[CameraUpdate] = Field(default_factory=list)


@router.get("/")
async def list_venues(db: AsyncSession = Depends(get_db)):
    repo = VenueRepository(db)
    return await repo.list_venues()


@router.get("/demo")
async def demo_venue(db: AsyncSession = Depends(get_db)):
    venue = await get_demo_venue(db)
    if not venue:
        raise HTTPException(status_code=404, detail="Demo venue not found")
    return venue_to_dict(venue, include_cameras=True)


@router.patch("/demo")
async def update_demo_venue(
    body: VenueUpdate,
    db: AsyncSession = Depends(get_db),
    _: AuthUser = Depends(require_admin),
):
    """Save venue settings (administrators only)."""
    venue = await get_demo_venue(db)
    if not venue:
        raise HTTPException(status_code=404, detail="Venue not found")

    if body.name is not None:
        if not body.name.strip():
            raise HTTPException(status_code=422, detail="Venue name cannot be empty")
        venue.name = body.name.strip()
    if body.timezone is not None and body.timezone.strip():
        venue.timezone = body.timezone.strip()
    if body.location is not None:
        # Kept inside the boundary JSON so existing databases need no migration.
        venue.boundary = {**(venue.boundary or {}), "location": body.location.strip()}

    zones = {str(z.id): z for z in venue.zones}
    for change in body.zones:
        zone = zones.get(change.id)
        if zone is None:
            raise HTTPException(status_code=404, detail="Zone not found")
        zone.name = change.name.strip() or zone.name
        zone.area_m2 = change.area_m2
        zone.capacity = change.capacity

    cameras = {str(c.id): c for c in venue.cameras}
    for change in body.cameras:
        camera = cameras.get(change.id)
        if camera is None:
            raise HTTPException(status_code=404, detail="Camera not found")
        camera.is_active = change.is_active

    await db.commit()
    saved = venue_to_dict(await get_demo_venue(db), include_cameras=True)
    twin_store.update_venue(saved)
    return saved


@router.get("/{venue_id}")
async def get_venue(venue_id: UUID, db: AsyncSession = Depends(get_db)):
    repo = VenueRepository(db)
    venue = await repo.get_venue(venue_id)
    if not venue:
        raise HTTPException(status_code=404, detail="Venue not found")
    return venue


@router.get("/{venue_id}/zones")
async def list_zones(venue_id: UUID, db: AsyncSession = Depends(get_db)):
    repo = VenueRepository(db)
    zones = await repo.list_zones(venue_id)
    if not zones and venue_id != VENUE_ID:
        # still return empty if venue missing
        venue = await repo.get_venue(venue_id)
        if not venue:
            raise HTTPException(status_code=404, detail="Venue not found")
    return zones


@router.get("/{venue_id}/cameras")
async def list_cameras(venue_id: UUID, db: AsyncSession = Depends(get_db)):
    repo = VenueRepository(db)
    venue = await repo.get_venue(venue_id)
    if not venue:
        raise HTTPException(status_code=404, detail="Venue not found")
    return await repo.list_cameras(venue_id)
