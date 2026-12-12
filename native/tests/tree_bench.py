"""Measure Windows job totals for the four-worker case, including child processes."""

import ctypes as c
import json
import subprocess
import sys
from ctypes import wintypes as w
from pathlib import Path
from time import perf_counter


class Accounting(c.Structure):
    _fields_ = [
        ("user", c.c_longlong),
        ("kernel", c.c_longlong),
        ("period_user", c.c_longlong),
        ("period_kernel", c.c_longlong),
        ("faults", w.DWORD),
        ("processes", w.DWORD),
        ("active", w.DWORD),
        ("terminated", w.DWORD),
    ]


class BasicLimits(c.Structure):
    _fields_ = [
        ("process_time", c.c_longlong),
        ("job_time", c.c_longlong),
        ("flags", w.DWORD),
        ("min_working_set", c.c_size_t),
        ("max_working_set", c.c_size_t),
        ("active_limit", w.DWORD),
        ("affinity", c.c_size_t),
        ("priority", w.DWORD),
        ("schedule", w.DWORD),
    ]


class Limits(c.Structure):
    _fields_ = [
        ("basic", BasicLimits),
        ("io_counters", c.c_ulonglong * 6),
        ("process_memory", c.c_size_t),
        ("job_memory", c.c_size_t),
        ("peak_process_memory", c.c_size_t),
        ("peak_job_memory", c.c_size_t),
    ]


def measure(argv):
    kernel = c.WinDLL("kernel32", use_last_error=True)
    kernel.CreateJobObjectW.restype = w.HANDLE
    kernel.AssignProcessToJobObject.argtypes = [w.HANDLE, w.HANDLE]
    kernel.CloseHandle.argtypes = [w.HANDLE]
    kernel.QueryInformationJobObject.argtypes = [w.HANDLE, c.c_int, c.c_void_p, w.DWORD, c.c_void_p]
    job = kernel.CreateJobObjectW(None, None)
    if not job:
        raise c.WinError(c.get_last_error())
    try:
        start = perf_counter()
        with subprocess.Popen(argv) as proc:
            if not kernel.AssignProcessToJobObject(job, int(proc._handle)):
                raise c.WinError(c.get_last_error())
            if proc.wait():
                raise subprocess.CalledProcessError(proc.returncode, argv)
        elapsed = perf_counter() - start
        accounting, limits = Accounting(), Limits()
        for kind, obj in ((1, accounting), (9, limits)):
            if not kernel.QueryInformationJobObject(job, kind, c.byref(obj), c.sizeof(obj), None):
                raise c.WinError(c.get_last_error())
        assert accounting.active == 0 and limits.peak_job_memory > 0
        return {
            "seconds": elapsed,
            "cpu_seconds": (accounting.user + accounting.kernel) / 1e7,
            "processes": accounting.processes,
            "peak_committed_mib": limits.peak_job_memory / 2**20,
        }
    finally:
        kernel.CloseHandle(job)


if __name__ == "__main__":
    engine = (
        [sys._base_executable, "-m", "citybake_cli"]
        if sys.argv[1] == "py"
        else ["target/release/citybake-rs.exe"]
    )
    folder = Path(sys.argv[2])
    folder.mkdir(parents=True)
    report = measure([*engine, "bake", sys.argv[3], "--workers", "4", "--baked-dir", str(folder)])
    (folder / "processes.json").write_text(json.dumps(report, indent=2), encoding="utf8")
