"""The frame reader must not hang when counting one frame takes longer than its wait limit."""
import time

from app.ai.perception.video_processor import _PrefetchCap


class FakeCap:
    def __init__(self, n):
        self.i = 0
        self.n = n

    def read(self):
        if self.i >= self.n:
            return False, None
        self.i += 1
        return True, self.i


def test_slow_consumer_still_gets_every_frame_in_order(monkeypatch):
    monkeypatch.setattr(_PrefetchCap, "GIVE_UP_TRIES", 2)  # about 0.4 s instead of 60 s
    rd = _PrefetchCap(FakeCap(7), depth=2)
    got = []
    while True:
        ok, frame = rd.read()
        if not ok:
            break
        got.append(frame)
        time.sleep(1.0)  # slower than the wait limit
        if len(got) > 12:
            break
    rd.close()
    assert got == [1, 2, 3, 4, 5, 6, 7]


def test_normal_speed_unchanged():
    rd = _PrefetchCap(FakeCap(5), depth=2)
    out = [rd.read() for _ in range(6)]
    rd.close()
    assert [f for ok, f in out if ok] == [1, 2, 3, 4, 5] and out[-1] == (False, None)
