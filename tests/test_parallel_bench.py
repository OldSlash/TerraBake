"""The parallel bench in experiments/parallel-bench, on a synthetic area."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path
from types import ModuleType

from tile_bake_fixture import (
    TOKYO,
    Place,
    area,
    bake_into,
    fetched,
    hashes,
    rich_rows,
    settings_file,
    shipped_settings,
    write_area,
)

REPO = Path(__file__).resolve().parents[1]


def bench() -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        "parallel_bench", REPO / "experiments" / "parallel-bench" / "bench.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_one_and_two_processes_give_the_product_s_tiles(tmp_path: Path) -> None:
    the_area = area("small", TOKYO, 2000)
    data = fetched(tmp_path, [the_area], rich_rows(Place()))
    areas = write_area(
        tmp_path / "areas", "small", f"anchor = {list(TOKYO)}\nsize_m = [2000, 2000]\n"
    )
    settings = settings_file(tmp_path / "bake.toml", tiles={"chunk": 1})
    code = bench().main(
        ["small", "--data-dir", str(data), "--areas-dir", str(areas)]
        + ["--settings", str(settings), "--workers", "1,2"]
    )
    assert code == 0
    out = data / "parallel-bench" / "small"
    results = json.loads((out / "results.json").read_text(encoding="utf-8"))
    one, two = results["runs"]
    assert (one["processes"], two["processes"]) == (1, 2)
    assert one["chunks"] == two["chunks"] == 4 and one["tiles"] == two["tiles"] == 4
    assert two["equal_to_first"] and len(two["workers"]) == 2
    assert hashes(out / "1" / "tiles") == hashes(out / "2" / "tiles")
    folder, _ = bake_into(
        data, "small", the_area, tmp_path / "product", shipped_settings(tiles={"chunk": 1})
    )
    product = {
        name: digest
        for name, digest in hashes(folder / "tiles").items()
        if name.endswith((".city.parquet", ".sources.parquet"))
    }
    assert hashes(out / "1" / "tiles") == product
