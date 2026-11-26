"""Chunks baked in parallel processes (`citybake bake --workers N`): the same set as one
process, and a failing worker leaves the set as it was."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from citybake_cli.main import main
from tile_bake_fixture import (
    TOKYO,
    Place,
    area,
    fetched,
    hashes,
    rich_rows,
    settings_file,
    source,
    write_area,
)

LEFT_OUT = ("steps_seconds", "total_seconds", "memory", "placement_error_m")


def without_run(value: Any) -> Any:  # noqa: ANN401
    if isinstance(value, dict):
        return {k: without_run(v) for k, v in value.items() if k not in LEFT_OUT}  # pyright: ignore[reportUnknownVariableType]
    if isinstance(value, list):
        return [without_run(v) for v in value]  # pyright: ignore[reportUnknownVariableType]
    return value


def bake(data: Path, areas: Path, settings: Path, *extra: str) -> int:
    return main(
        ["bake", "tokyo", "--data-dir", str(data), "--areas-dir", str(areas)]
        + ["--settings", str(settings), "--ids", *extra]
    )


@pytest.fixture(scope="module")
def tokyo(tmp_path_factory: pytest.TempPathFactory) -> dict[str, Path]:
    root = tmp_path_factory.mktemp("workers")
    text = f"anchor = {list(TOKYO)}\nsize_m = [4000, 4000]\n"
    areas = write_area(root / "areas", "tokyo", text)
    the_area = area("tokyo", TOKYO, 4000)
    data = fetched(root, [the_area], rich_rows(Place()))
    settings = settings_file(root / "bake.toml", tiles={"chunk": 1})
    return {"root": root, "data": data, "areas": areas, "settings": settings}


def test_same_set_with_four_workers(tokyo: dict[str, Path]) -> None:
    """Scenario: Same set with four workers."""
    data, areas, settings = tokyo["data"], tokyo["areas"], tokyo["settings"]
    folder = data / "baked" / "tokyo"
    assert bake(data, areas, settings, "--workers", "1") == 0
    one = hashes(folder)
    one_report = json.loads((folder / "report.json").read_text(encoding="utf-8"))
    assert bake(data, areas, settings, "--workers", "4") == 0
    four = hashes(folder)
    four_report = json.loads((folder / "report.json").read_text(encoding="utf-8"))
    del one["report.json"], four["report.json"]
    assert four == one
    assert len(one_report["chunks"]) > 4  # more chunks than workers
    assert without_run(four_report) == without_run(one_report)
    assert four_report["memory"]["workers"] == 4
    assert 1 <= len(four_report["memory"]["worker_peaks"]) <= 4
    assert "workers" not in one_report["memory"]


def test_a_worker_fails(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """Scenario: A worker fails. A building of a dataset the attribution table does not know
    stops the bake of its chunk in a worker."""
    place = Place()
    rows = rich_rows(place)
    rows["building"].append(
        {
            "id": "b-unknown",
            "geometry": place.rect(1400, 1400, 1420, 1420),
            "subtype": "residential",
            "class": "house",
            "sources": source("Example Survey 2099", "b-unknown"),
        }
    )
    the_area = area("small", TOKYO, 4000)
    data = fetched(tmp_path, [the_area], rows)
    areas = write_area(
        tmp_path / "areas", "small", f"anchor = {list(TOKYO)}\nsize_m = [4000, 4000]\n"
    )
    settings = settings_file(tmp_path / "bake.toml", tiles={"chunk": 2})
    common = ["--data-dir", str(data), "--areas-dir", str(areas), "--settings", str(settings)]
    folder = data / "baked" / "small"
    assert main(["bake", "small", *common, "--layers", "trees,water_areas"]) == 0
    before = hashes(folder)
    capsys.readouterr()
    code = main(["bake", "small", *common, "--workers", "3"])
    assert code == 1
    err = capsys.readouterr().err
    assert "Example Survey 2099" in err and "chunk " in err
    assert hashes(folder) == before
    assert not (data / "baked" / ".small.partial").exists()
