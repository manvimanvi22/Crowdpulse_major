"""Reads the computer's webcam and writes JPEG pictures to standard output.

It runs as its own small program because macOS only shows the camera permission question
to a program's main thread, which the backend's web server does not offer.
Each picture is sent as 4 length bytes followed by the JPEG data.
"""
import struct
import sys
import time

import cv2

MAX_SIDE = 1280
PER_SECOND = 10


def open_camera(test_file: str | None):
    if test_file:  # only used by automatic tests
        return cv2.VideoCapture(test_file)
    for index in range(3):  # camera 0 can be a phone or a virtual camera
        cap = cv2.VideoCapture(index)
        if cap.isOpened():
            for _ in range(40):  # the first pictures are often dark or empty
                ok, frame = cap.read()
                if ok and frame is not None:
                    return cap
                time.sleep(0.1)
        cap.release()
    return None


def main() -> int:
    test_file = sys.argv[1] if len(sys.argv) > 1 else None
    cap = open_camera(test_file)
    if cap is None:
        return 2
    out = sys.stdout.buffer
    while True:
        ok, frame = cap.read()
        if not ok or frame is None:
            if test_file:
                cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                continue
            return 3
        scale = min(1.0, MAX_SIDE / max(frame.shape[:2]))
        if scale < 1:
            frame = cv2.resize(frame, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
        ok, data = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 90])
        if not ok:
            continue
        try:
            out.write(struct.pack(">I", len(data)) + data.tobytes())
            out.flush()
        except (BrokenPipeError, OSError):
            return 0  # the backend has gone away
        time.sleep(1.0 / PER_SECOND)


if __name__ == "__main__":
    sys.exit(main())