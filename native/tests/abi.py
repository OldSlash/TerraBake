"""Exercise the packaged C ABI across simultaneous city and terrain requests."""

import ctypes as c
import sys
import time
from collections import deque
from pathlib import Path

READY, FAILED = 1, 2


def bind(library):
    api = c.CDLL(str(library.resolve()))
    job, buf, size = c.c_uint64, c.c_void_p, c.c_size_t
    for name, ret, parameters in (
        ("cb_abi_version", c.c_uint32, []),
        ("cb_start", job, [buf, size]),
        ("cb_poll", c.c_int32, [job]),
        ("cb_size", job, [job]),
        ("cb_copy", size, [job, job, buf, size]),
        ("cb_release", c.c_int32, [job]),
        ("cb_cancel", c.c_int32, [job]),
    ):
        fn = getattr(api, name)
        fn.restype, fn.argtypes = ret, parameters
    return api


def check(library):
    dll = bind(library)
    assert dll.cb_abi_version() == 1 and dll.cb_start(None, 0) == 0
    root = Path(__file__).resolve().parents[2] / "testdata/golden"
    expected = {
        b"load\0" + str(p).encode(): p.read_bytes()
        for p in sorted(root.glob("*.parquet"))
        if p.name.endswith((".city.parquet", ".terrain.parquet"))
    }
    assert expected
    pending = deque(list(expected) * 4)
    running = {}
    completed = []
    deadline = time.monotonic() + 30
    while pending or running:
        assert time.monotonic() < deadline
        while pending and len(running) < 4:
            data = pending[0]
            job = dll.cb_start(data, len(data))
            if not job:
                break
            running[job] = expected[pending.popleft()]
        for job, want in list(running.items()):
            state = dll.cb_poll(job)
            if not state:
                continue
            n = dll.cb_size(job)
            assert state == READY and n == len(want)
            output = c.create_string_buffer(n)
            for pos in range(0, n, 4096):
                count = min(n - pos, 4096)
                assert dll.cb_copy(job, pos, c.byref(output, pos), count) == count
            assert output.raw == want and dll.cb_copy(job, n, output, n) == 0
            assert dll.cb_release(job) == READY
            assert dll.cb_cancel(job) == dll.cb_poll(job) == -1
            completed.append(job)
            del running[job]
        time.sleep(0.001)
    assert len(set(completed)) == 4 * len(expected)
    # A client must release even failed jobs. Verify the handle cap and safe reuse.
    handles = []
    try:
        for _ in range(32):
            job = dll.cb_start(b"load\0", 5)
            assert job
            handles.append(job)
            while dll.cb_poll(job) == 0:
                assert time.monotonic() < deadline
                time.sleep(0.001)
            assert dll.cb_poll(job) == FAILED and dll.cb_size(job)
        assert dll.cb_start(b"load\0", 5) == 0
    finally:
        for job in handles:
            assert dll.cb_release(job) == READY
    print(f"{len(completed)} byte-checked loads, four concurrent jobs, 32 retained errors")


if __name__ == "__main__":
    check(Path(sys.argv[1]))
