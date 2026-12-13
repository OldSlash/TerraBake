"""Isolated test of the standalone job API and its ownership rules."""

import ctypes as c
import os
import struct
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
cases = ROOT / "target/reader-cases"
dll = Path(sys.argv[1]).resolve()
os.environ["PATH"] = os.environ["SystemRoot"] + r"\System32"
os.chdir(dll.parent)
lib = c.CDLL(str(dll))
p, z, h, u, i = c.c_void_p, c.c_size_t, c.c_uint64, c.c_uint32, c.c_int32


def bind(name, result, *args):
    f = getattr(lib, "wm_" + name)
    f.argtypes = args
    f.restype = result
    return f


start = bind("start", h, p, z, i, u, p, z, u)
size = bind("size", h, h)
copy = bind("copy", z, h, h, p, z)
poll, release, cancel = (bind(n, i, h) for n in ("poll", "release", "cancel"))
assert bind("abi_version", u)() == 1 and not start(None, 0, 0, 1, None, 0, 0)
for attempt in range(72):
    name = ["mixed", "graph", "empty", "damaged", "mixed", "mixed"][attempt % 6]
    path = cases / (name + ".city.parquet")
    disk = attempt % 6 == 4
    b = str(path).encode() if disk else path.read_bytes()
    src = c.create_string_buffer(b)
    job = start(src, len(b), disk, 2047, None, 0, 0)
    assert job
    c.memset(src, 0, len(b))
    stopped = attempt % 6 == 5
    if stopped:
        cancel(job)
    while (state := poll(job)) == 0:
        time.sleep(0.001)
    assert state in ((1, 3) if stopped else (2,) if name == "damaged" else (1,))
    n = size(job)
    buf = c.create_string_buffer(n)
    assert copy(job, n + 10, buf, n) == 0 and copy(job, 0, buf, n) == n
    if state == 1:
        assert struct.unpack_from("<d", buf)[0] > 0
    assert release(job) == 1 and poll(job) == -1 and release(job) == -1
print("Standalone reader ABI verified through 72 terminal releases")
