"""The process's memory as the operating system counts it."""

from __future__ import annotations

import sys

import pytest

from citybake_cli.process_memory import KEYS, process_memory


@pytest.mark.skipif(
    sys.platform != "win32" and not sys.platform.startswith("linux"),
    reason="no reader of the process's memory on this system",
)
def test_resident_memory_of_the_running_process() -> None:
    memory = process_memory()
    assert set(memory) == set(KEYS)
    resident, peak = memory["resident"], memory["peak_resident"]
    assert resident is not None and peak is not None
    assert 0 < resident <= peak
    if sys.platform == "win32":
        assert memory["peak_private"] is not None and memory["peak_private"] > 0
    else:
        assert memory["peak_private"] is None


def test_peak_does_not_fall() -> None:
    first = process_memory()["peak_resident"]
    block = bytearray(32 * 2**20)  # touched, so that it is resident
    block[::4096] = b"\x01" * len(block[::4096])
    second = process_memory()["peak_resident"]
    del block
    third = process_memory()["peak_resident"]
    if first is None or second is None or third is None:
        pytest.skip("no reader of the process's memory on this system")
    assert first <= second <= third


def test_nulls_when_no_reader_fits() -> None:
    assert process_memory("plan9") == dict.fromkeys(KEYS)
