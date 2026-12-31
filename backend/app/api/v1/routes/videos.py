"""CCTV video ingest APIs."""

from __future__ import annotations

import json
import logging
import shutil
from pathlib import Path
from uuid import UUID, uuid4

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    UploadFile,
)
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities.batch import BatchJobResponse, BatchVideoItemOut

from app.api.deps import AuthUser, get_current_user, require_admin, require_operator
from app.core.config import settings
from app.infrastructure.persistence.database import get_db
from app.infrastructure.persistence.models import (
    BatchJobModel,
    BatchVideoItemModel,
    DetectionRunModel,
    RiskSnapshotModel,
    VideoAssetModel,
    ZoneModel,
)
from app.infrastructure.persistence.seed import VENUE_ID
from app.infrastructure.storage.video_storage import LocalVideoStorage, VideoStorageError
from app.application.use_cases.process_video import ProcessVideoUseCase
from app.application.use_cases.batch_video_processor import run_batch_job
from app.ai.perception.detector import detector_status

logger = logging.getLogger(__name__)
router = APIRouter()
media_router = APIRouter()
storage = LocalVideoStorage()


class VideoOut(BaseModel):
    id: str
    venue_id: str | None = None
    original_filename: str
    stored_filename: str
    content_type: str
    size_bytes: int
    source: str
    status: str
    notes: str | None = None
    created_at: str | None = None
    storage_path: str | None = None
    # extra facts for the Recent uploads list (all optional, only filled by the list endpoint)
    has_preview: bool = False
    peak_count: int | None = None
    peak_risk: float | None = None
    peak_band: str | None = None
    duration_s: float | None = None
    width: int | None = None
    height: int | None = None


class RegisterSampleRequest(BaseModel):
    filename: str = Field(..., description="File name inside data/uploads/samples/")
    venue_id: str | None = None


def _to_out(row: VideoAssetModel, *, include_path: bool = False) -> VideoOut:
    return VideoOut(
        id=str(row.id),
        venue_id=str(row.venue_id) if row.venue_id else None,
        original_filename=row.original_filename,
        stored_filename=row.stored_filename,
        content_type=row.content_type,
        size_bytes=row.size_bytes,
        source=row.source,
        status=row.status,
        notes=row.notes,
        created_at=row.created_at.isoformat() if row.created_at else None,
        storage_path=row.storage_path if include_path else None,
    )


@router.post("/upload", response_model=VideoOut)
async def upload_video(
    file: UploadFile = File(...),
    venue_id: str | None = Form(default=None),
    notes: str | None = Form(default=None),
    db: AsyncSession = Depends(get_db),
    _: AuthUser = Depends(require_operator),
):
    try:
        saved = await storage.save_upload(file)
    except VideoStorageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        logger.exception("Upload failed")
        raise HTTPException(status_code=500, detail=f"Upload failed: {exc}") from exc

    vid = UUID(venue_id) if venue_id else VENUE_ID
    row = VideoAssetModel(
        id=saved["id"],
        venue_id=vid,
        original_filename=saved["original_filename"],
        stored_filename=saved["stored_filename"],
        content_type=saved["content_type"],
        size_bytes=saved["size_bytes"],
        storage_path=saved["storage_path"],
        source="upload",
        status="uploaded",
        notes=notes,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _to_out(row)


@router.post("/batch-upload", response_model=BatchJobResponse)
async def batch_upload_videos(
    background_tasks: BackgroundTasks,
    files: list[UploadFile] = File(...),
    manifest: str = Form(...),
    db: AsyncSession = Depends(get_db),
    _: AuthUser = Depends(require_operator),
):
    """Upload 1–8 CCTV videos and assign one video to each venue zone."""

    if not 1 <= len(files) <= 8:
        raise HTTPException(
            status_code=400,
            detail="Batch upload must contain between 1 and 8 files.",
        )

    try:
        assignments = json.loads(manifest)
    except (json.JSONDecodeError, TypeError) as exc:
        raise HTTPException(status_code=400, detail="Invalid manifest JSON.") from exc

    if not isinstance(assignments, dict):
        raise HTTPException(
            status_code=400,
            detail="Manifest must be a JSON object mapping filenames to zone codes.",
        )

    filenames = [file.filename or "" for file in files]
    missing = [name for name in filenames if name not in assignments]
    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"Missing zone assignment for: {', '.join(missing)}",
        )

    assigned_zones = [str(assignments[name]).strip() for name in filenames]

    zone_counts = {}
    for zone_code in assigned_zones:
        zone_counts[zone_code] = zone_counts.get(zone_code, 0) + 1

    duplicates = [
        zone_code for zone_code, count in zone_counts.items() if count > 1
    ]
    if duplicates:
        zone_code = duplicates[0]
        raise HTTPException(
            status_code=400,
            detail=(
                "Duplicate zone assignment: "
                f"Zone '{zone_code}' is assigned to multiple videos."
            ),
        )

    zone_result = await db.execute(
        select(ZoneModel.code).where(ZoneModel.venue_id == VENUE_ID)
    )
    valid_zones = set(zone_result.scalars().all())

    for zone_code in assigned_zones:
        if zone_code not in valid_zones:
            raise HTTPException(
                status_code=400,
                detail=f"Unknown zone code '{zone_code}' in venue topology.",
            )

    saved_files = []
    try:
        for upload in files:
            saved_files.append(await storage.save_upload(upload))
    except VideoStorageError as exc:
        for saved in saved_files:
            Path(saved["storage_path"]).unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        for saved in saved_files:
            Path(saved["storage_path"]).unlink(missing_ok=True)
        logger.exception("Batch upload failed")
        raise HTTPException(
            status_code=500,
            detail=f"Batch upload failed: {exc}",
        ) from exc

    batch_id = uuid4()
    job = BatchJobModel(
        id=batch_id,
        venue_id=VENUE_ID,
        status="pending",
        total_files=len(saved_files),
        estimated_time_s=0.0,
        completed_files=0,
        failed_files=0,
    )
    db.add(job)

    items = []
    try:
        for saved in saved_files:
            zone_code = str(
                assignments[saved["original_filename"]]
            ).strip()

            item = BatchVideoItemModel(
                id=saved["id"],
                batch_id=batch_id,
                original_filename=saved["original_filename"],
                stored_filename=saved["stored_filename"],
                storage_path=saved["storage_path"],
                zone_code=zone_code,
                status="pending",
                progress=0.0,
                frame_count=0,
                processed_frames=0,
                count=0,
                density=0.0,
            )
            db.add(item)
            items.append(item)

        await db.commit()
        for item in items:
            await db.refresh(item)
    except Exception as exc:  # noqa: BLE001
        await db.rollback()
        for saved in saved_files:
            Path(saved["storage_path"]).unlink(missing_ok=True)
        logger.exception("Could not persist batch upload")
        raise HTTPException(
            status_code=500,
            detail="Could not save batch upload records.",
        ) from exc

    background_tasks.add_task(run_batch_job, batch_id, VENUE_ID)

    return BatchJobResponse(
        batch_id=str(batch_id),
        status=job.status,
        total_files=job.total_files,
        completed_files=job.completed_files,
        failed_files=job.failed_files,
        estimated_time_s=job.estimated_time_s,
        error=job.error,
        created_at=job.created_at.isoformat() if job.created_at else None,
        completed_at=job.completed_at.isoformat() if job.completed_at else None,
        items=[
            BatchVideoItemOut(
                id=str(item.id),
                original_filename=item.original_filename,
                stored_filename=item.stored_filename,
                zone_code=item.zone_code,
                status=item.status,
                progress=item.progress,
                frame_count=item.frame_count,
                processed_frames=item.processed_frames,
                density=item.density,
                count=item.count,
                error=item.error,
                created_at=item.created_at.isoformat() if item.created_at else None,
                completed_at=item.completed_at.isoformat() if item.completed_at else None,
            )
            for item in items
        ],
    )



_PROBE_CACHE: dict[str, tuple[int | None, int | None, float | None]] = {}


def _probe(path: str) -> tuple[int | None, int | None, float | None]:
    """Width, height and length of a clip. Read once from the file header, then remembered."""
    if path in _PROBE_CACHE:
        return _PROBE_CACHE[path]
    out: tuple[int | None, int | None, float | None] = (None, None, None)
    try:
        import cv2

        cap = cv2.VideoCapture(path)
        if cap.isOpened():
            w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0) or None
            h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0) or None
            fps = float(cap.get(cv2.CAP_PROP_FPS) or 0)
            n = float(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
            dur = round(n / fps, 1) if fps > 0 and n > 0 else None
            out = (w, h, dur)
        cap.release()
    except Exception:  # noqa: BLE001 - a clip we cannot read just shows no extra facts
        pass
    if out[0] is not None:
        _PROBE_CACHE[path] = out
    return out


@router.get("/", response_model=list[VideoOut])
async def list_videos(limit: int = 50, db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(VideoAssetModel).order_by(VideoAssetModel.created_at.desc()).limit(min(limit, 200))
    )
    rows = result.scalars().all()
    outs = [_to_out(r) for r in rows]
    ids = [r.id for r in rows]
    if not ids:
        return outs
    try:
        latest_run: dict[str, dict] = {}
        runs = await db.execute(
            select(DetectionRunModel)
            .where(DetectionRunModel.video_id.in_(ids))
            .order_by(DetectionRunModel.created_at.desc())
        )
        for run in runs.scalars().all():
            latest_run.setdefault(str(run.video_id), dict(run.summary or {}))
        best: dict[str, tuple[float, str]] = {}
        snaps = await db.execute(
            select(RiskSnapshotModel.video_id, RiskSnapshotModel.dcrs, RiskSnapshotModel.band).where(
                RiskSnapshotModel.video_id.in_(ids)
            )
        )
        for vid, dcrs, band in snaps.all():
            if vid is None:
                continue
            k = str(vid)
            if k not in best or dcrs > best[k][0]:
                best[k] = (float(dcrs), str(band))
        ann_dir = Path(settings.video_upload_dir) / "annotated"
        for out, row in zip(outs, rows):
            summ = latest_run.get(out.id)
            if summ and summ.get("max_count") is not None:
                out.peak_count = int(summ["max_count"])
            if out.id in best:
                out.peak_risk, out.peak_band = best[out.id]
            out.has_preview = (ann_dir / f"{out.id}_preview.jpg").exists()
            out.width, out.height, out.duration_s = _probe(row.storage_path)
    except Exception:  # noqa: BLE001 - the list must still load if the extra facts fail
        logger.exception("list_videos: could not add extra facts")
    return outs


@router.delete("/{video_id}")
async def delete_unfinished_video(
    video_id: UUID,
    db: AsyncSession = Depends(get_db),
    _: AuthUser = Depends(require_operator),
):
    """Remove a clip that never finished (uploaded, queued, processing or failed).

    Clips with finished results cannot be removed here, because reports and risk history rely on them.
    """
    row = await db.get(VideoAssetModel, video_id)
    if not row:
        raise HTTPException(status_code=404, detail="Video not found")
    if row.status == "processing":
        raise HTTPException(status_code=409, detail="This clip is being analysed right now. Remove it after the analysis ends.")
    if row.status == "completed":
        raise HTTPException(status_code=409, detail="This clip has finished results, so it cannot be removed here.")
    try:
        runs = await db.execute(select(DetectionRunModel).where(DetectionRunModel.video_id == video_id))
        for run in runs.scalars().all():
            await db.delete(run)
        stored = row.storage_path
        await db.delete(row)
        await db.commit()
    except Exception as exc:  # noqa: BLE001
        await db.rollback()
        logger.exception("delete video failed video_id=%s", video_id)
        raise HTTPException(status_code=409, detail="This clip is linked to saved results, so it was not removed.") from exc
    for p in (
        Path(stored),
        Path(settings.video_upload_dir) / "annotated" / f"{video_id}_annotated.mp4",
        Path(settings.video_upload_dir) / "annotated" / f"{video_id}_preview.jpg",
    ):
        try:
            p.unlink(missing_ok=True)
        except OSError:
            logger.warning("could not delete file %s", p)
    _PROBE_CACHE.pop(stored, None)
    return {"ok": True, "id": str(video_id)}


@router.get("/samples")
async def list_samples():
    return {
        "samples": storage.list_sample_files(),
        "hint": "Place CCTV clips in backend/data/uploads/samples/ then register via POST /videos/samples/register",
    }


@router.post("/samples/register", response_model=VideoOut)
async def register_sample(
    body: RegisterSampleRequest,
    db: AsyncSession = Depends(get_db),
    _: AuthUser = Depends(require_admin),
):
    import uuid as uuid_mod

    samples_dir = Path(storage.root) / "samples"
    src = samples_dir / Path(body.filename).name
    if not src.exists() or not src.is_file():
        raise HTTPException(status_code=404, detail=f"Sample not found: {body.filename}")

    try:
        storage.validate(src.name, None, src.stat().st_size)
    except VideoStorageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    asset_id = uuid_mod.uuid4()
    dest_name = f"{asset_id.hex}{src.suffix.lower()}"
    dest = Path(storage.root) / dest_name
    shutil.copy2(src, dest)

    row = VideoAssetModel(
        id=asset_id,
        venue_id=UUID(body.venue_id) if body.venue_id else VENUE_ID,
        original_filename=src.name,
        stored_filename=dest_name,
        content_type="video/mp4",
        size_bytes=dest.stat().st_size,
        storage_path=str(dest.resolve()),
        source="sample",
        status="uploaded",
        notes="Registered from samples folder",
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _to_out(row)


@router.get("/detector/status")
async def get_detector_status():
    return detector_status()


@router.get("/{video_id}", response_model=VideoOut)
async def get_video(video_id: UUID, db: AsyncSession = Depends(get_db)):
    row = await db.get(VideoAssetModel, video_id)
    if not row:
        raise HTTPException(status_code=404, detail="Video not found")
    return _to_out(row, include_path=True)


@router.post("/{video_id}/queue", response_model=VideoOut)
async def queue_processing(
    video_id: UUID,
    db: AsyncSession = Depends(get_db),
    _: AuthUser = Depends(require_operator),
):
    """Mark video ready for detection pipeline."""
    row = await db.get(VideoAssetModel, video_id)
    if not row:
        raise HTTPException(status_code=404, detail="Video not found")
    if row.status not in {"uploaded", "failed", "queued", "completed"}:
        raise HTTPException(status_code=409, detail=f"Cannot queue from status={row.status}")
    row.status = "queued"
    row.notes = ((row.notes or "") + " | queued for detection pipeline").strip(" |")
    await db.commit()
    await db.refresh(row)
    return _to_out(row)


@media_router.get("/{video_id}/annotated")
async def get_annotated_video(
    video_id: UUID,
    _: AuthUser = Depends(get_current_user),
):
    """Stream annotated MP4 with numbered person boxes (proof-of-detection).

    Auth via Bearer header *or* ?token= (needed for HTML5 <video src>).
    Mounted outside the global protected dependency so query-token works.
    """
    path = Path(settings.video_upload_dir) / "annotated" / f"{video_id}_annotated.mp4"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Annotated video not ready. Run Process / Pipeline first.")
    return FileResponse(
        path,
        media_type="video/mp4",
        filename=f"{video_id}_annotated.mp4",
        headers={"Cache-Control": "no-store"},
    )


@media_router.get("/{video_id}/preview")
async def get_preview_frame(
    video_id: UUID,
    _: AuthUser = Depends(get_current_user),
):
    """Best annotated still frame (people counted with IDs)."""
    path = Path(settings.video_upload_dir) / "annotated" / f"{video_id}_preview.jpg"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Preview frame not ready. Run Process / Pipeline first.")
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@router.post("/{video_id}/process")
async def process_video(
    video_id: UUID,
    frame_stride: int | None = None,
    max_frames: int | None = None,
    db: AsyncSession = Depends(get_db),
    _: AuthUser = Depends(require_operator),
):
    """Run YOLO/HOG person detection and return count timeline."""
    stride = frame_stride if frame_stride is not None else settings.demo_frame_stride
    frames = max_frames if max_frames is not None else settings.demo_max_frames
    try:
        uc = ProcessVideoUseCase(db)
        return await uc.execute(video_id, frame_stride=stride, max_frames=frames)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        logger.exception("process endpoint failed video_id=%s", video_id)
        raise HTTPException(status_code=500, detail=f"Detection failed: {exc}") from exc


@router.get("/{video_id}/detections")
async def get_detections(video_id: UUID, db: AsyncSession = Depends(get_db)):
    row = await db.get(VideoAssetModel, video_id)
    if not row:
        raise HTTPException(status_code=404, detail="Video not found")
    result = await db.execute(
        select(DetectionRunModel)
        .where(DetectionRunModel.video_id == video_id)
        .order_by(DetectionRunModel.created_at.desc())
        .limit(1)
    )
    run = result.scalar_one_or_none()
    if not run:
        raise HTTPException(status_code=404, detail="No detection run yet. Call /process first.")
    summary = dict(run.summary or {})
    ann_path = Path(settings.video_upload_dir) / "annotated" / f"{video_id}_annotated.mp4"
    prev_path = Path(settings.video_upload_dir) / "annotated" / f"{video_id}_preview.jpg"
    annotated_url = summary.get("annotated_url") or (
        f"/api/v1/videos/{video_id}/annotated" if ann_path.exists() else None
    )
    preview_url = summary.get("preview_url") or (
        f"/api/v1/videos/{video_id}/preview" if prev_path.exists() else None
    )
    return {
        "video_id": str(video_id),
        "run_id": str(run.id),
        "engine": run.engine,
        "backend": run.backend,
        "status": run.status,
        "summary": summary,
        "timeline": run.timeline,
        "annotated_url": annotated_url,
        "preview_url": preview_url,
        "error": run.error,
        "created_at": run.created_at.isoformat() if run.created_at else None,
    }
