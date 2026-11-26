"""The tool that compares two folders of baked files (`tools/compare_bakes.py`)."""

from __future__ import annotations

import importlib.util
import json
import shutil
from pathlib import Path
from types import ModuleType

REPO = Path(__file__).resolve().parents[1]
GOLDEN = REPO / "testdata" / "golden"


def tool() -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        "compare_bakes", REPO / "tools" / "compare_bakes.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def folders(tmp_path: Path) -> tuple[Path, Path]:
    a, b = tmp_path / "a", tmp_path / "b"
    for folder in (a, b):
        folder.mkdir()
        shutil.copy(GOLDEN / "full.city.parquet", folder / "full.city.parquet")
        shutil.copy(GOLDEN / "full.terrain.parquet", folder / "full.terrain.parquet")
        (folder / "full.NOTICE.txt").write_text("notice\n", encoding="utf-8")
    report = {
        "layers": {"buildings": {"read": 3}},
        "figures": {"segments": {"placement_error_m": 0.01}},
    }
    (a / "full.report.json").write_text(
        json.dumps({**report, "steps_seconds": {"read": 1.0}, "total_seconds": 2.0}),
        encoding="utf-8",
    )
    (b / "full.report.json").write_text(
        json.dumps(
            {
                **report,
                "steps_seconds": {"read": 1.5},
                "total_seconds": 3.0,
                "memory": {"process_peak_resident": 5, "tracemalloc_peak": 5},
                "figures": {"segments": {"placement_error_m": 0.02}},
            }
        ),
        encoding="utf-8",
    )
    return a, b


def test_equal_folders_with_other_run_figures(tmp_path: Path) -> None:
    a, b = folders(tmp_path)
    assert tool().compare(a, b) == []
    assert tool().main([str(a), str(b)]) == 0


def test_one_byte_differs(tmp_path: Path) -> None:
    a, b = folders(tmp_path)
    notice = b / "full.NOTICE.txt"
    notice.write_bytes(notice.read_bytes().replace(b"notice", b"Notice"))
    problems = tool().compare(a, b)
    assert len(problems) == 1 and problems[0].startswith("full.NOTICE.txt: SHA-256")
    assert tool().main([str(a), str(b)]) == 1


def test_report_differs_beyond_the_run(tmp_path: Path) -> None:
    a, b = folders(tmp_path)
    data = json.loads((b / "full.report.json").read_text(encoding="utf-8"))
    data["layers"]["buildings"]["read"] = 4
    (b / "full.report.json").write_text(json.dumps(data), encoding="utf-8")
    assert tool().compare(a, b) == [
        "full.report.json: the reports differ beyond the run's own figures"
    ]


def test_city_file_differs_names_the_first_dump_line(tmp_path: Path) -> None:
    a, b = folders(tmp_path)
    shutil.copy(GOLDEN / "buildings.city.parquet", b / "full.city.parquet")
    problems = tool().compare(a, b)
    assert len(problems) == 1
    assert "first difference of the dumps at line" in problems[0]


def test_two_set_folders_differing_in_one_byte_of_one_tile(tmp_path: Path) -> None:
    """Two synthetic set folders, compared recursively: one byte of one tile differs."""
    from tile_bake_fixture import TOKYO, Place, area, bake_into, fetched, rich_rows

    the_area = area("pair", TOKYO, 2000)
    data = fetched(tmp_path, [the_area], rich_rows(Place()))
    bake_into(data, "pair", the_area, tmp_path / "a", write_ids=True)
    bake_into(data, "pair", the_area, tmp_path / "b", write_ids=True)
    a, b = tmp_path / "a", tmp_path / "b"
    assert tool().compare(a, b) == []  # the reports differ in their times and peaks only
    tile = b / "pair" / "tiles" / "0_0.city.parquet"
    data_bytes = bytearray(tile.read_bytes())
    data_bytes[len(data_bytes) // 2] ^= 0x01
    tile.write_bytes(bytes(data_bytes))
    problems = tool().compare(a, b)
    assert len(problems) == 1
    assert problems[0].startswith("pair/tiles/0_0.city.parquet: SHA-256 ")
    assert tool().main([str(a), str(b)]) == 1
    (b / "pair" / "tiles" / "0_0.sources.parquet").unlink()
    assert any(
        p.startswith("pair/tiles/0_0.sources.parquet: only in") for p in tool().compare(a, b)
    )


def test_two_terrain_sets_differing_in_one_height(tmp_path: Path) -> None:
    """Two synthetic terrain sets differing in one height: the tile is named with the first
    line of its dump that differs; the terrain reports differ in their times only."""
    import numpy as np

    from citymap import read_terrain, terrain_bytes

    golden = read_terrain(GOLDEN / "tile_east.terrain.parquet")
    header = {
        k: v
        for k, v in golden.header.items()
        if k not in ("format", "format_version", "first_point", "points_x", "points_y", "blocks_x")
        and k not in ("block_min", "row_groups")
    }
    header["sources"] = [{f: v for f, v in s.items() if f != "points"} for s in header["sources"]]
    for name, step in (("a", 1.0), ("b", 2.0)):
        folder = tmp_path / name / "pair"
        (folder / "tiles").mkdir(parents=True)
        heights = golden.heights.copy()
        if name == "b":
            heights[1, 2] += 1
        data = terrain_bytes(header, heights, golden.sources.astype(np.int64))
        (folder / "tiles" / "1_0.terrain.parquet").write_bytes(data)
        (folder / "terrain.report.json").write_text(
            json.dumps({"points": {"total": 9}, "steps_seconds": {"sample": step}}),
            encoding="utf-8",
        )
    problems = tool().compare(tmp_path / "a", tmp_path / "b")
    assert len(problems) == 1
    assert problems[0].startswith("pair/tiles/1_0.terrain.parquet: SHA-256 ")
    assert "first difference of the dumps at line" in problems[0]
