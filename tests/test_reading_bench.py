"""The reading bench in experiments/reading-bench, on a synthetic fetch."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path
from types import ModuleType

import pyarrow.parquet as pq

from tile_bake_fixture import TOKYO, Place, area, fetched, rich_rows, write_area

REPO = Path(__file__).resolve().parents[1]


def bench() -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        "reading_bench", REPO / "experiments" / "reading-bench" / "bench.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def setup(tmp_path: Path) -> tuple[Path, Path]:
    the_area = area("small", TOKYO, 2000)
    data = fetched(tmp_path, [the_area], rich_rows(Place()))
    areas = write_area(
        tmp_path / "areas", "small", f"anchor = {list(TOKYO)}\nsize_m = [2000, 2000]\n"
    )
    return data, areas


def test_item_1_copies_hold_the_same_rows(tmp_path: Path) -> None:
    data, areas = setup(tmp_path)
    module = bench()
    common = ["--data-dir", str(data), "--areas-dir", str(areas)]
    assert module.main(["--item", "1", "small", "--sizes", "8,3", *common]) == 0
    results = json.loads((data / "reading-bench" / "1" / "results.json").read_text("utf-8"))
    runs = results["small"]
    assert [(r["order"], r["rows"]) for r in runs] == [
        ("fetch", None),
        ("morton", 8),
        ("morton", 3),
        ("hilbert", 8),
        ("hilbert", 3),
    ]
    assert all(r["same_layers_as_fetch"] for r in runs[1:])
    fetch = next((data / "raw" / "small").iterdir())
    for run in runs[1:]:
        copy = data / "reading-bench" / "1" / "small" / f"{run['order']}-{run['rows']}" / fetch.name
        for raw_type in module.bake_types():
            original = pq.read_table(fetch / f"{raw_type}.parquet")
            rewritten = pq.ParquetFile(copy / f"{raw_type}.parquet")
            assert rewritten.metadata.num_rows == original.num_rows
            # DuckDB cuts row groups at its vectors of 2 048 rows, so these few rows stay one
            # group; the sizes of the bench are multiples of 2 048
            ids = sorted(rewritten.read(columns=["id"]).column("id").to_pylist())
            assert ids == sorted(original.column("id").to_pylist())


def test_item_2_settings_differ_only_in_the_chunk(tmp_path: Path) -> None:
    data, areas = setup(tmp_path)
    module = bench()
    common = ["--data-dir", str(data), "--areas-dir", str(areas)]
    assert module.main(["--item", "2", "small", "--chunks", "1,2", *common]) == 0
    results = json.loads((data / "reading-bench" / "2" / "results.json").read_text("utf-8"))
    one, two = results["small"]
    assert (one["chunks"], two["chunks"]) == (4, 1)
    assert two["tiles_differing_from_first"] == []
    settings = [
        json.loads(
            (data / "reading-bench" / "2" / str(c) / "small" / "report.json").read_text("utf-8")
        )["settings"]
        for c in (1, 2)
    ]
    assert settings[0]["tiles"]["chunk"] == 1 and settings[1]["tiles"]["chunk"] == 2
    settings[1]["tiles"]["chunk"] = 1
    assert settings[0] == settings[1]
