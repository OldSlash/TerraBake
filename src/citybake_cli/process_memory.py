"""The process's memory as the operating system counts it.

Windows: the working set now, its peak, and the peak of private bytes (the commit charge of
the process), from `GetProcessMemoryInfo`. Linux: the resident set now (`/proc/self/statm`)
and its peak (`getrusage`); Linux keeps no peak of private memory, which is then null. On any
other system every figure is null. The system keeps one peak per process and never resets it.
Only the standard library is used.
"""

from __future__ import annotations

import sys

KEYS = ("resident", "peak_resident", "peak_private")


def _nulls() -> dict[str, int | None]:
    return dict.fromkeys(KEYS)


def _windows() -> dict[str, int | None]:
    if sys.platform != "win32":
        return _nulls()
    import ctypes
    from ctypes import wintypes

    class Counters(ctypes.Structure):
        _fields_ = (
            ("cb", wintypes.DWORD),
            ("PageFaultCount", wintypes.DWORD),
            ("PeakWorkingSetSize", ctypes.c_size_t),
            ("WorkingSetSize", ctypes.c_size_t),
            ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
            ("QuotaPagedPoolUsage", ctypes.c_size_t),
            ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
            ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
            ("PagefileUsage", ctypes.c_size_t),
            ("PeakPagefileUsage", ctypes.c_size_t),
        )

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    psapi = ctypes.WinDLL("psapi", use_last_error=True)
    current = kernel32.GetCurrentProcess
    current.argtypes = ()
    current.restype = wintypes.HANDLE
    info = psapi.GetProcessMemoryInfo
    # without these the pseudo-handle of the current process overflows ctypes' default int
    info.argtypes = (wintypes.HANDLE, ctypes.POINTER(Counters), wintypes.DWORD)
    info.restype = wintypes.BOOL
    counters = Counters()
    counters.cb = ctypes.sizeof(Counters)
    if not info(current(), ctypes.byref(counters), counters.cb):
        return _nulls()
    return {
        "resident": int(counters.WorkingSetSize),
        "peak_resident": int(counters.PeakWorkingSetSize),
        "peak_private": int(counters.PeakPagefileUsage),
    }


def _linux() -> dict[str, int | None]:
    if sys.platform == "win32":
        return _nulls()
    import os
    import resource
    from pathlib import Path

    try:
        pages = int(Path("/proc/self/statm").read_text(encoding="ascii").split()[1])
        resident: int | None = pages * os.sysconf("SC_PAGE_SIZE")
    except OSError, ValueError, IndexError:
        resident = None
    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * 1024  # kibibytes on Linux
    return {"resident": resident, "peak_resident": int(peak), "peak_private": None}


def process_memory(system: str | None = None) -> dict[str, int | None]:
    """`resident`, `peak_resident` and `peak_private` of this process in bytes, null where
    the system gives no figure. `system` (a `sys.platform` value) picks the reader; it is
    the running system unless a test names another."""
    name = sys.platform if system is None else system
    if name == "win32":
        return _windows()
    if name.startswith("linux"):
        return _linux()
    return _nulls()
