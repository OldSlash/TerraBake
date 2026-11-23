"""Shared fixtures."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = REPO_ROOT / "data" / "raw"


@pytest.fixture
def raw_area() -> Callable[[str], Path]:
    """Return a function that gives the fetched folder of an area, or skips the test.

    Tests that read real map data are marked `realdata` and call `raw_area("<name>")`.
    On a fresh clone `data/raw/<name>/` does not exist and the test is skipped with a note
    that names the data it needs.
    """

    def get(area: str) -> Path:
        path = RAW_DIR / area
        if not path.is_dir():
            pytest.skip(f"needs fetched data in data/raw/{area}/ (run `citybake fetch {area}`)")
        return path

    return get
