"""Tests that need fetched map data are skipped with a note when it is absent."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

import pytest


@pytest.mark.realdata
def test_fetched_area_is_a_folder(raw_area: Callable[[str], Path]) -> None:
    path = raw_area("bangkok")
    assert path.is_dir()
