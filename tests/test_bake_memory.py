"""The bake in bounded memory: the reader row group by row group and each row's last reading
chunk, the outcomes and owned features released when final, figures and index entries on
disk. Every result is compared with the way it was computed before, kept here as a
reference."""

from __future__ import annotations

import json
import shutil
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq
import pytest

import citybake_cli.tile_bake as tile_bake_module
from citybake.figures import (
    ERRORS,
    GRADES,
    SUMMARY,
    Area,
    Items,
    Values,
    combine,
    finish,
)
from citybake.layers import LAYERS
from citybake.pipeline import (
    OUTSIDE,
    OUTSIDE_CODE,
    SKIPPED,
    WRITTEN,
    ChunkLayer,
    deduplicated,
    finish_polygon_figures,
)
from citybake.tiles.tiling import POLYGON_LAYERS
from citybake_cli.areas import Box
from citybake_cli.figure_store import FigureStore
from citybake_cli.raw_read import LAST_READER, read_region
from citybake_cli.tile_set import json_text, streamed_index_text
from tile_bake_fixture import (
    TOKYO,
    Place,
    area,
    bake_into,
    fetched,
    hashes,
    rich_rows,
    shipped_settings,
)

PLACE = Place()


# ----------------------------------------------------------------------------- the reader


def write_rows(path: Path, boxes: list[tuple[float, float, float, float]], group: int) -> Path:
    """A fetched-like file: ids, a value and `bbox`, in row groups of `group` rows."""
    ids = [f"id-{n:04d}" for n in range(len(boxes))][::-1]  # not in id order
    table = pa.table(
        {
            "id": pa.array(ids),
            "value": pa.array([float(n) for n in range(len(boxes))]),
            "bbox": pa.array(
                [{"xmin": a, "ymin": b, "xmax": c, "ymax": d} for a, b, c, d in boxes],
                type=pa.struct(
                    [
                        ("xmin", pa.float64()),
                        ("ymin", pa.float64()),
                        ("xmax", pa.float64()),
                        ("ymax", pa.float64()),
                    ]
                ),
            ),
        }
    )
    pq.write_table(table, path, row_group_size=group, write_statistics=True)
    return path


def read_region_whole(path: Path, columns: list[str], box: Box) -> pa.Table:
    """The reader before this change: every overlapping row group read at once, then
    filtered and sorted by id."""
    handle = pq.ParquetFile(path)
    metadata = handle.metadata
    leaf = {metadata.schema.column(k).path: k for k in range(metadata.num_columns)}
    from citybake_cli.raw_read import _overlaps  # pyright: ignore[reportPrivateUsage]

    groups = [
        g for g in range(metadata.num_row_groups) if _overlaps(metadata.row_group(g), leaf, box)
    ]
    table = handle.read_row_groups(groups, columns=[*columns, "bbox"])
    bbox = table.column("bbox").combine_chunks()
    assert isinstance(bbox, pa.StructArray)

    def part(name: str) -> np.ndarray:
        return np.asarray(bbox.field(name).to_numpy(zero_copy_only=False), dtype=np.float64)

    keep = (
        (part("xmin") <= box.east)
        & (part("xmax") >= box.west)
        & (part("ymin") <= box.north)
        & (part("ymax") >= box.south)
    )
    table = table.filter(pa.array(keep)).drop_columns(["bbox"])
    return table.take(pc.sort_indices(table.column("id")))  # pyright: ignore[reportAttributeAccessIssue]


def test_reader_row_group_by_row_group(tmp_path: Path) -> None:
    """The reader keeps the same rows in the same order as reading the groups at once."""
    rng = np.random.default_rng(30)
    boxes = []
    for _ in range(400):
        x, y = rng.uniform(0.0, 10.0, 2)
        w, h = rng.uniform(0.0, 0.8, 2)
        boxes.append((float(x), float(y), float(x + w), float(y + h)))
    path = write_rows(tmp_path / "rows.parquet", sorted(boxes), group=37)
    assert pq.ParquetFile(path).metadata.num_row_groups > 5
    for box in (Box(2.0, 2.0, 4.0, 3.5), Box(0.0, 0.0, 10.0, 10.0), Box(20.0, 20.0, 21.0, 21.0)):
        table, figures = read_region(path, ["id", "value"], box)
        whole = read_region_whole(path, ["id", "value"], box)
        assert table.column_names == whole.column_names
        for name in table.column_names:
            assert table.column(name).to_pylist() == whole.column(name).to_pylist()
        assert figures.rows == table.num_rows


# Nine chunks of one degree, three rows of three, baked from south to north and each row from
# west to east; a segment box is the tiles' box widened by 0.1 degree.
TILES = [Box(100.0 + c, 10.0 + r, 101.0 + c, 11.0 + r) for r in range(3) for c in range(3)]
NETWORK = [Box(b.west - 0.1, b.south - 0.1, b.east + 0.1, b.north + 0.1) for b in TILES]
ROWS = {
    "inside": (100.2, 10.2, 100.3, 10.3),
    "across": (100.8, 10.2, 101.2, 10.3),
    "margin": (100.95, 10.2, 100.98, 10.3),
    "touching": (100.5, 10.5, 101.0, 10.6),
    "three rows": (100.2, 10.2, 100.3, 12.5),
    "north-east": (101.5, 11.5, 102.5, 12.5),
}


@pytest.mark.parametrize(
    ("boxes", "expected"),
    [
        (
            TILES,
            {
                "inside": 0,
                "across": 1,
                "margin": 0,
                "touching": 1,
                "three rows": 6,
                "north-east": 8,
            },
        ),
        (
            NETWORK,
            {
                "inside": 0,
                "across": 1,
                "margin": 1,
                "touching": 1,
                "three rows": 6,
                "north-east": 8,
            },
        ),
    ],
)
def test_last_reading_chunk(tmp_path: Path, boxes: list[Box], expected: dict[str, int]) -> None:
    """Each row's last reading chunk, by the reader's own overlap test."""
    names = list(ROWS)
    path = tmp_path / "rows.parquet"
    pa_ids = pa.array(names)
    table = pa.table(
        {
            "id": pa_ids,
            "bbox": pa.array(
                [
                    {"xmin": a, "ymin": b, "xmax": c, "ymax": d}
                    for a, b, c, d in (ROWS[n] for n in names)
                ]
            ),
        }
    )
    pq.write_table(table, path, row_group_size=2)
    found: dict[str, int] = {}
    for number, box in enumerate(boxes):
        read, _ = read_region(path, ["id"], box, readers=boxes, number=number)
        for name, last in zip(
            read.column("id").to_pylist(), read.column(LAST_READER).to_pylist(), strict=True
        ):
            assert last >= number
            found.setdefault(name, last)
            assert found[name] == last  # every chunk that reads a row gives the same answer
    assert found == expected
    plain, _ = read_region(path, ["id"], boxes[0])
    assert LAST_READER not in plain.column_names


# ------------------------------------------------------------ the accumulators before this


NO_LABEL = np.uint32(0xFFFFFFFF)


class OldKeySet:
    def __init__(self) -> None:
        self.keys = np.zeros(0, dtype=np.uint64)

    def contains(self, keys: np.ndarray) -> np.ndarray:
        if len(self.keys) == 0 or len(keys) == 0:
            return np.zeros(len(keys), dtype=bool)
        position = np.searchsorted(self.keys, keys)
        inside = position < len(self.keys)
        found = np.zeros(len(keys), dtype=bool)
        found[inside] = self.keys[position[inside]] == keys[inside]
        return found

    def add(self, keys: np.ndarray) -> None:
        if len(keys):
            self.keys = np.union1d(self.keys, np.asarray(keys, dtype=np.uint64))


class OldOutcomes:
    """The outcomes as kept before this change: every row of every chunk, compacted to one
    entry per key (the smallest code, the earlier entry on a tie)."""

    def __init__(self) -> None:
        self.reasons: list[str] = []
        self.tables: dict[str, dict[str, int]] = {}
        self.tally_names: list[str] = []
        self.parts: list[tuple[np.ndarray, np.ndarray, dict[str, np.ndarray]]] = []

    def add(self, layer: ChunkLayer) -> None:
        mapping = np.arange(256, dtype=np.uint8)
        for number, reason in enumerate(layer.reasons):
            if reason not in self.reasons:
                self.reasons.append(reason)
            mapping[number + 1] = self.reasons.index(reason) + 1
        codes = mapping[layer.codes]
        columns: dict[str, np.ndarray] = {}
        for name, values in layer.labels.items():
            table = self.tables.setdefault(name, {})
            column = np.full(len(values), NO_LABEL, dtype=np.uint32)
            for n, value in enumerate(values.tolist()):
                if value is not None:
                    column[n] = table.setdefault(str(value), len(table))
            columns["label:" + name] = column
        for name, values in layer.tallies.items():
            if name not in self.tally_names:
                self.tally_names.append(name)
            columns["tally:" + name] = np.asarray(values, dtype=bool).astype(np.uint32)
        self.parts.append((np.asarray(layer.keys, dtype=np.uint64), codes, columns))

    def result(self) -> tuple[dict[str, Any], dict[str, Any]]:
        names = sorted({n for _, _, columns in self.parts for n in columns})
        keys = np.concatenate([k for k, _, _ in self.parts])
        codes = np.concatenate([c for _, c, _ in self.parts])
        columns = {
            n: np.concatenate(
                [
                    c[n] if n in c else np.full(len(k), NO_LABEL, dtype=np.uint32)
                    for k, _, c in self.parts
                ]
            )
            for n in names
        }
        order = np.lexsort((codes, keys))
        first = np.ones(len(order), dtype=bool)
        first[1:] = keys[order][1:] != keys[order][:-1]
        chosen = order[first]
        codes = codes[chosen]
        columns = {n: v[chosen] for n, v in columns.items()}
        dropped = {
            reason: int((codes == number + 1).sum()) for number, reason in enumerate(self.reasons)
        }
        dropped[OUTSIDE] = int((codes == OUTSIDE_CODE).sum())
        read = int((codes != SKIPPED).sum())
        written = int((codes == WRITTEN).sum())
        accounting = {
            "read": read,
            "written": written,
            "dropped": dropped,
            "adds_up": written + sum(dropped.values()) == read,
        }
        figures: dict[str, Any] = {}
        for name, table in self.tables.items():
            column = columns.get("label:" + name, np.zeros(0, dtype=np.uint32))
            labels = {code: label for label, code in table.items()}
            found = np.bincount(column[column != NO_LABEL].astype(np.int64), minlength=len(table))
            figures[name] = {
                labels[code]: int(found[code]) for code in sorted(labels, key=lambda c: labels[c])
            }
        for name in self.tally_names:
            column = columns.get("tally:" + name, np.zeros(0, dtype=np.uint32))
            figures[name] = int((column == 1).sum())
        return accounting, figures


@dataclass
class OldTotals:
    outcomes: OldOutcomes = field(default_factory=OldOutcomes)
    figures: Any = None
    tiles: Any = None
    rows: int = 0
    seen: OldKeySet = field(default_factory=OldKeySet)

    def add(self, layer: ChunkLayer, dedupe: bool) -> None:
        self.outcomes.add(layer)
        owned = layer.written.copy()
        if dedupe and owned.any():
            owned[owned] = ~self.seen.contains(layer.feature_keys[owned])
            self.seen.add(layer.feature_keys[owned])
        self.figures = combine(self.figures, layer.summarise(owned))
        self.tiles = combine(self.tiles, layer.tiles or None)
        self.rows += layer.rows


def old_report_parts(
    totals: Mapping[str, OldTotals], layers: list[str], settings: Any
) -> tuple[dict[str, Any], dict[str, Any]]:
    accounting: dict[str, Any] = {}
    figures: dict[str, Any] = {}
    for name in layers:
        old = totals.get(name, OldTotals())
        entry, rows = old.outcomes.result()
        entry["rows_in_tiles"] = old.rows
        accounting[name] = entry
        done = finish(combine(combine(old.figures, rows), {"in_tiles": old.tiles or {}}))
        if LAYERS[name].CODE in POLYGON_LAYERS:
            done = finish_polygon_figures(done, settings.tolerance(LAYERS[name].TOLERANCE_KEY))
        figures[name] = done
    return accounting, figures


@pytest.fixture(scope="module")
def tokyo_data(tmp_path_factory: pytest.TempPathFactory) -> dict[str, Any]:
    root = tmp_path_factory.mktemp("bounded")
    the_area = area("tokyo", TOKYO, 10_000)
    return {"area": the_area, "data": fetched(root, [the_area], rich_rows(PLACE)), "root": root}


@pytest.mark.parametrize("chunk", [2, 8])
def test_accounting_as_before(
    tokyo_data: dict[str, Any], chunk: int, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    """A synthetic set baked with chunks of 2 and of 8 tiles gives the accounting and
    figures the accumulators before this change gave, and nothing waits after the last
    chunk."""
    old: dict[str, OldTotals] = {}
    add = tile_bake_module.LayerTotals.add

    def both(self: Any, layer: ChunkLayer, dedupe: bool, number: int) -> None:
        old.setdefault(layer.name, OldTotals()).add(layer, dedupe)
        add(self, layer, dedupe, number)

    monkeypatch.setattr(tile_bake_module.LayerTotals, "add", both)
    settings = shipped_settings(tiles={"chunk": chunk})
    _, report = bake_into(
        tokyo_data["data"], "tokyo", tokyo_data["area"], tmp_path / "baked", settings
    )
    accounting, figures = old_report_parts(old, report["layers_baked"], settings)
    assert report["layers"] == accounting
    assert report["figures"] == figures
    waiting = [
        (c["memory"]["waiting_rows"], c["memory"]["waiting_features"]) for c in report["chunks"]
    ]
    assert waiting[-1] == (0, 0)
    assert any(rows > 0 for rows, _ in waiting[:-1])  # rows near later chunks did wait
    assert set(report["layers_baked"]) >= {n for n in LAYERS if deduplicated(n)}


def test_chunk_size_does_not_change_the_report(tokyo_data: dict[str, Any], tmp_path: Path) -> None:
    reports = []
    for chunk in (2, 8):
        settings = shipped_settings(tiles={"chunk": chunk})
        _, report = bake_into(
            tokyo_data["data"], "tokyo", tokyo_data["area"], tmp_path / str(chunk), settings
        )
        reports.append(report)
    assert reports[0]["layers"] == reports[1]["layers"]
    assert reports[0]["figures"] == reports[1]["figures"]


# ------------------------------------------------------------------------ figures on disk


def random_tree(rng: np.random.Generator) -> dict[str, Any]:
    n = int(rng.integers(0, 50))
    grades = rng.uniform(0.0, 0.3, int(rng.integers(0, 30)))
    return {
        "count": int(rng.integers(0, 100)),
        "length_km": float(rng.uniform(0.0, 5.0)),
        "vertices": Values(rng.integers(2, 400, n)),
        "simplified": Values(rng.integers(2, 400, n).astype(np.float64)),
        "nested": {
            "road/motorway": Values(grades, GRADES),
            "placement error <m>": Values(rng.uniform(0.0, 0.1, n), ERRORS, 0.2),
            "flags": Values(rng.random(n) < 0.5, SUMMARY),
        },
        "ramps": Items(
            [
                {"id": f"s{int(rng.integers(0, 5))}", "grade": round(float(rng.uniform(0, 1)), 4)}
                for _ in range(int(rng.integers(0, 6)))
            ]
        ),
        "area": Area(int(rng.integers(0, 10**12)), 0.1),
        "kind": "line",
    }


@pytest.mark.parametrize("seed", [1, 2, 3, 30])
def test_stored_values_finish_as_in_memory(tmp_path: Path, seed: int) -> None:
    rng = np.random.default_rng(seed)
    trees = [random_tree(rng) for _ in range(int(rng.integers(1, 7)))]
    in_memory: Any = None
    for tree in trees:
        in_memory = combine(in_memory, tree)
    store = FigureStore(tmp_path / "figures")
    on_disk: Any = None
    for tree in trees:
        on_disk = combine(on_disk, store.put(tree, "segments", "figures"))
    assert json.dumps(finish(on_disk)) == json.dumps(finish(in_memory))
    assert not any(isinstance(v, Values) for v in _leaves(on_disk))


def _leaves(tree: Any) -> list[Any]:
    if isinstance(tree, Mapping):
        return [leaf for value in tree.values() for leaf in _leaves(value)]  # pyright: ignore[reportUnknownVariableType]
    return [tree]


def test_figure_files_removed_with_the_partial_folder(
    tokyo_data: dict[str, Any], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    baked = tmp_path / "baked"
    settings = shipped_settings(tiles={"chunk": 4})
    folder, _ = bake_into(tokyo_data["data"], "tokyo", tokyo_data["area"], baked, settings)
    assert not (baked / ".tokyo.partial").exists()
    assert not (folder / "figures").exists() and not (folder / "index-entries.jsonl").exists()
    before = hashes(folder)
    calls = {"n": 0}
    bake_chunk = tile_bake_module.bake_chunk

    def failing(*args: Any, **kwargs: Any) -> Any:
        calls["n"] += 1
        if calls["n"] == 3:
            partial = baked / ".tokyo.partial"
            assert (partial / "figures").is_dir()
            assert (partial / "index-entries.jsonl").is_file()
            raise RuntimeError("a chunk failed")
        return bake_chunk(*args, **kwargs)

    monkeypatch.setattr(tile_bake_module, "bake_chunk", failing)
    with pytest.raises(RuntimeError, match="a chunk failed"):
        bake_into(tokyo_data["data"], "tokyo", tokyo_data["area"], baked, settings)
    assert not (baked / ".tokyo.partial").exists()
    assert hashes(folder) == before


# --------------------------------------------------------------------------- the index


def index_cases() -> list[tuple[dict[str, Any], list[dict[str, Any]]]]:
    entries = [
        {
            "i": i,
            "j": j,
            "file": f"tiles/{i}_{j}.city.parquet",
            "bytes": 1000 + i,
            "sha256": f"{i:02x}" * 32,
            "features": {"buildings": i * 3, "segments": j},
            "overhang_m": round(0.1 * i + 0.0001, 4),
            "credit": '© OpenStreetMap contributors, Kōchi ⟨test⟩, "quoted"',
            "datasets": ["OpenStreetMap", "Esri Community Maps"][: 1 + (i % 2)],
            "sources": {"file": f"tiles/{i}_{j}.sources.parquet", "bytes": 12, "sha256": "ab"},
            "empty": [],
            "nothing": {},
            "none": None,
            "flag": i % 2 == 0,
        }
        for j in (-1, 0, 1)
        for i in (-2, 0, 3)
    ]
    common = {
        "format": "citymap-tiles",
        "system": {"ellipsoid": "WGS84", "longitude_of_origin": 139.753, "scale": 1.0},
        "size_m": 1000.0,
    }
    terrain = {"tiles": [{"i": 0, "j": 0, "file": "tiles/0_0.terrain.parquet"}], "step_m": 5.0}
    city = {
        "release": "2099-01-01.0",
        "settings": {"unit_m": 0.1, "nested": {"deep": [1, 2.5, {"x": "Ångström"}]}},
        "layers": ["buildings", "segments"],
        "overhang_m": 0.3,
        "area": {"key": "kobe", "name": "神戸, harbour to Mount Maya"},
    }
    return [
        ({**common, "city": city}, entries),
        ({**common, "terrain": terrain, "city": city}, entries[:1]),
        ({**common, "city": city}, []),
        ({"city": {"tiles": None}}, entries[2:5]),
    ]


@pytest.mark.parametrize("case", range(4))
def test_streamed_index_equals_json_text(case: int) -> None:
    index, entries = index_cases()[case]
    expected = json_text({**index, "city": {**index["city"], "tiles": entries}})
    assert "".join(streamed_index_text(index, "city", entries)) == expected


def test_index_of_a_set_written_from_its_entries(
    tokyo_data: dict[str, Any], tmp_path: Path
) -> None:
    """The index the bake streams from its entry file equals the index written whole."""
    folder, _ = bake_into(tokyo_data["data"], "tokyo", tokyo_data["area"], tmp_path / "baked")
    text = (folder / "index.json").read_text(encoding="utf-8")
    assert text == json_text(json.loads(text))
    shutil.rmtree(folder)
