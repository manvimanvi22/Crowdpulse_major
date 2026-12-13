"""Live CCTV camera APIs."""

from __future__ import annotations

import asyncio
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app.api.deps import AuthUser, get_current_user, require_operator
from app.application.use_cases import live_monitor as live
from app.core.config import settings

router = APIRouter(dependencies=[Depends(require_operator)])
media_router = APIRouter()  # <video> tags pass the token in the address, as for uploaded videos


@media_router.get("/window/{number}/{kind}")
async def window_file(number: int, kind: str, _: AuthUser = Depends(get_current_user)):
    ext, mime = {"annotated": ("mp4", "video/mp4"), "preview": ("jpg", "image/jpeg")}.get(kind, (None, None))
    path = Path(settings.video_upload_dir) / "live" / f"{number}_{kind}.{ext}"
    if not ext or not path.exists():
        raise HTTPException(status_code=404, detail="Not ready")
    return FileResponse(path, media_type=mime, headers={"Cache-Control": "no-store"})


class CameraInput(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    address: str = Field(..., min_length=1, max_length=500)
    username: str = Field("", max_length=100)
    password: str = Field("", max_length=200)
    area_m2: float | None = Field(None, gt=0, le=1_000_000)  # optional, as for uploads


def _checked(body: CameraInput) -> dict:
    camera = body.model_dump()
    try:
        camera["address"] = live.clean_address(camera["address"])
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return camera


@router.get("/cameras")
async def list_cameras():
    return [live.public(c) for c in live.camera_store.all()]


@router.post("/cameras")
async def save_camera(body: CameraInput):
    return live.public(live.camera_store.save(_checked(body)))


@router.delete("/cameras/{camera_id}")
async def delete_camera(camera_id: str):
    if (live.live_monitor.camera or {}).get("id") == camera_id:
        live.live_monitor.stop()
    live.camera_store.delete(camera_id)
    return {"ok": True}


@router.post("/test")
async def test_camera(body: CameraInput):
    ok, message = await asyncio.to_thread(live.test_connection, _checked(body))
    return {"ok": ok, "message": message}


@router.post("/start/{camera_id}")
async def start(camera_id: str):
    camera = live.camera_store.get(camera_id)
    if not camera:
        raise HTTPException(status_code=404, detail="Camera not found")
    live.live_monitor.start(camera)
    return live.live_monitor.status()


@router.post("/stop")
async def stop():
    live.live_monitor.stop()
    return live.live_monitor.status()


@router.get("/status")
async def status():
    return live.live_monitor.status()


@router.get("/frame")
async def frame():
    data = live.live_monitor.jpeg()
    if data is None:
        return Response(status_code=204)
    return Response(content=data, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@router.post("/browser/pictures")
async def browser_pictures(pictures: list[UploadFile] = File(...), area_m2: float | None = Form(None)):
    """Pictures from the webcam of the computer the operator is using, analysed like an uploaded video."""
    if not pictures or len(pictures) > live.BrowserWebcam.MAX_PICTURES:
        raise HTTPException(status_code=422, detail="Send between 1 and 12 pictures")
    if area_m2 is not None and not 0 < area_m2 <= 1_000_000:
        raise HTTPException(status_code=422, detail="Ground area must be above 0")
    data = [await p.read() for p in pictures]
    try:
        return await live.browser_webcam.analyse(data, area_m2)
    except live.BusyError as exc:
        raise HTTPException(status_code=409, detail="Still analysing the previous pictures") from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
