"""The tile measurement in experiments/tile-bench, run on a golden city in a temporary
folder."""

from __future__ import annotations

import importlib.util
import json
import shutil
from pathlib import Path
from types import ModuleType

import pytest

from citymap import read_city

REPO = Path(__file__).resolve().parents[1]
GOLDEN = REPO / "testdata" / "golden"


def bench() -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        "tile_bench", REPO / "experiments" / "tile-bench" / "bench.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_bench_on_a_golden_city(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    baked = tmp_path / "data" / "baked"
    baked.mkdir(parents=True)
    shutil.copy(GOLDEN / "segments.city.parquet", baked / "x.city.parquet")
    city = read_city(baked / "x.city.parquet")
    lines = ["layer\tindex\tid"]
    for name, layer in city.layers.items():
        lines += [f"{name}\t{k}\t{name}-{k}" for k in range(layer.feature_count)]
    (baked / "x.ids.tsv").write_text("\n".join(lines) + "\n", encoding="utf-8")
    code = bench().main(["x", "--data-dir", str(tmp_path / "data"), "--edges", "50,100"])
    assert code == 0
    results = json.loads(
        (tmp_path / "data" / "tile-bench" / "x" / "results.json").read_text("utf-8")
    )
    assert [e["edge_m"] for e in results["edges"]] == [50, 100]
    for edge in results["edges"]:
        files = list(
            (tmp_path / "data" / "tile-bench" / "x" / str(edge["edge_m"])).glob("*.parquet")
        )
        assert len(files) == edge["tiles"] > 0
        assert edge["bytes"] == sum(f.stat().st_size for f in files)
        for f in files:
            read_city(f)  # every tile reads back
    assert results["edges"][0]["pieces"]["segments"] > 0  # 50 m tiles cut the golden roads
    assert results["inputs"]["release"] == city.header["release"]
    assert "x 50 m:" in capsys.readouterr().out


def test_help_names_the_documented_command(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit):
        bench().main(["--help"])
    text = capsys.readouterr().out
    assert "--all" in text and "--areas-dir" in text and "--edges" in text
