"""`citybake fetch` on small synthetic releases in a local folder."""

from __future__ import annotations

import hashlib
import json
import os
from collections.abc import Callable
from pathlib import Path

import pyarrow.fs as pafs
import pyarrow.parquet as pq
import pytest
from shapely.geometry import LineString, Point, Polygon

from citybake_cli.areas import Area, Box, load_area
from citybake_cli.errors import CliError
from citybake_cli.fetch import fetch, filesystem_and_root, latest_fetch
from citybake_cli.main import main
from citybake_cli.overture import TYPES, latest_release
from overture_fixture import osm_source, write_release

REPO = Path(__file__).resolve().parents[1]
RELEASE = "2099-01-01.0"


def square(x: float, y: float, d: float = 0.001) -> Polygon:
    return Polygon([(x, y), (x + d, y), (x + d, y + d), (x, y + d)])


def rows() -> dict[str, list[dict[str, object]]]:
    return {
        "building": [
            {"id": "b-in", "geometry": square(10.002, 20.002), "sources": osm_source()},
            {"id": "b-west", "geometry": square(9.5, 20.002), "sources": osm_source()},
            {"id": "b-east-area", "geometry": square(30.002, 20.002), "sources": osm_source()},
        ],
        "segment": [
            {
                "id": "s-edge",
                "subtype": "road",
                "class": "primary",
                "geometry": LineString([(10.005, 20.005), (10.05, 20.005)]),
                "road_flags": [{"values": ["is_bridge"], "between": [0.2, 0.4]}],
                "connectors": [
                    {"connector_id": "c-a", "at": 0.0},
                    {"connector_id": "c-b", "at": 1.0},
                ],
                "access_restrictions": [
                    {
                        "access_type": "denied",
                        "when": {"heading": "backward"},
                        "between": None,
                    }
                ],
                "sources": osm_source(),
            },
        ],
        "water": [{"id": "w-in", "subtype": "lake", "geometry": square(10.003, 20.003)}],
        "land_use": [
            {
                "id": "lu-in",
                "subtype": "residential",
                "class": "residential",
                "source_tags": {"historic": "castle", "landuse": "residential"},
                "geometry": square(10.002, 20.006),
                "sources": osm_source(),
            }
        ],
        "infrastructure": [
            {
                "id": "i-wall",
                "subtype": "barrier",
                "class": "retaining_wall",
                "height": 2.5,
                "geometry": LineString([(10.001, 20.001), (10.003, 20.001)]),
                "sources": osm_source(),
            },
            {"id": "i-far", "subtype": "barrier", "class": "wall", "geometry": square(9.0, 20.0)},
        ],
        "place": [{"id": "p-in", "geometry": Point(10.004, 20.004)}],
    }


def write_areas(folder: Path) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "one.toml").write_text(
        'name = "One"\nbox = [10.0, 20.0, 10.01, 20.01]\n', encoding="utf-8"
    )
    (folder / "two.toml").write_text(
        'name = "Two"\nbox = [30.0, 20.0, 30.01, 20.01]\n', encoding="utf-8"
    )
    return folder


def write_catalog(path: Path, release: str = RELEASE) -> str:
    path.write_text(json.dumps({"latest": release}), encoding="utf-8")
    return str(path)


@pytest.fixture
def setup(tmp_path: Path) -> dict[str, Path]:
    source = write_release(tmp_path / "bucket", RELEASE, rows())
    return {
        "source": source,
        "areas": write_areas(tmp_path / "areas"),
        "data": tmp_path / "data",
        "catalog": Path(write_catalog(tmp_path / "catalog.json")),
    }


def run_fetch(setup: dict[str, Path], *extra: str) -> int:
    return main(
        [
            "fetch",
            *extra,
            "--source",
            str(setup["source"]),
            "--catalog",
            str(setup["catalog"]),
            "--areas-dir",
            str(setup["areas"]),
            "--data-dir",
            str(setup["data"]),
        ]
    )


def test_latest_release_from_the_stored_catalogue() -> None:
    assert latest_release(str(REPO / "testdata" / "overture" / "catalog.json")) == "2026-11-18.0"


def test_edge_crossing_kept_whole_and_outside_dropped(setup: dict[str, Path]) -> None:
    assert run_fetch(setup, "one") == 0
    folder = setup["data"] / "raw" / "one" / RELEASE
    buildings = pq.read_table(folder / "building.parquet")
    assert buildings.column("id").to_pylist() == ["b-in"]
    segments = pq.read_table(folder / "segment.parquet")
    assert segments.column("id").to_pylist() == ["s-edge"]
    import shapely

    line = shapely.from_wkb(segments.column("geometry_wkb")[0].as_py())
    assert line.coords[-1] == (10.05, 20.005)  # the part outside the box is still there


def test_columns_kept_with_wkb_and_json_copies(setup: dict[str, Path]) -> None:
    assert run_fetch(setup, "one") == 0
    names = pq.read_schema(setup["data"] / "raw" / "one" / RELEASE / "segment.parquet").names
    for column in ("id", "geometry", "bbox", "road_flags", "connectors", "geometry_wkb"):
        assert column in names
    nested_columns = (
        "road_flags",
        "rail_flags",
        "level_rules",
        "subclass_rules",
        "width_rules",
        "connectors",
        "access_restrictions",
        "sources",
    )
    assert [n for n in names if n.endswith("_json")] == [f"{n}_json" for n in nested_columns]
    assert "theme" not in names and "type" not in names and "_area" not in names
    table = pq.read_table(setup["data"] / "raw" / "one" / RELEASE / "segment.parquet")
    flags = json.loads(table.column("road_flags_json")[0].as_py())
    assert flags == [{"values": ["is_bridge"], "between": [0.2, 0.4]}]
    connectors = json.loads(table.column("connectors_json")[0].as_py())
    assert connectors == [{"connector_id": "c-a", "at": 0.0}, {"connector_id": "c-b", "at": 1.0}]
    access = json.loads(table.column("access_restrictions_json")[0].as_py())
    assert access[0]["access_type"] == "denied" and access[0]["when"]["heading"] == "backward"
    assert access[0]["when"]["mode"] is None


def test_land_use_tags_copied(setup: dict[str, Path]) -> None:
    assert run_fetch(setup, "one") == 0
    table = pq.read_table(setup["data"] / "raw" / "one" / RELEASE / "land_use.parquet")
    assert {"source_tags", "source_tags_json", "sources_json"} <= set(table.schema.names)
    tags = json.loads(table.column("source_tags_json")[0].as_py())
    assert tags == {"historic": "castle", "landuse": "residential"}


def test_infrastructure_fetched(setup: dict[str, Path]) -> None:
    assert run_fetch(setup, "one") == 0
    folder = setup["data"] / "raw" / "one" / RELEASE
    table = pq.read_table(folder / "infrastructure.parquet")
    assert table.column("id").to_pylist() == ["i-wall"]
    for column in ("geometry", "geometry_wkb", "sources_json", "subtype", "class", "height"):
        assert column in table.schema.names
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    assert len(manifest["types"]) == 10
    assert manifest["types"]["infrastructure"]["rows"] == 1


def test_all_areas_same_release_and_manifest_matches_files(setup: dict[str, Path]) -> None:
    assert run_fetch(setup, "--all") == 0
    for key in ("one", "two"):
        folder = setup["data"] / "raw" / key / RELEASE
        manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
        assert manifest["release"] == RELEASE
        assert manifest["box"] == load_area(setup["areas"], key).box.as_list()
        assert set(manifest["types"]) == {t.name for t in TYPES}
        for name, entry in manifest["types"].items():
            path = folder / entry["file"]
            assert pq.read_metadata(path).num_rows == entry["rows"]
            assert hashlib.sha256(path.read_bytes()).hexdigest() == entry["sha256"]
            assert (folder / "plans" / f"{name}.txt").is_file()
    two = pq.read_table(setup["data"] / "raw" / "two" / RELEASE / "building.parquet")
    assert two.column("id").to_pylist() == ["b-east-area"]
    assert latest_fetch(setup["data"], "two") == setup["data"] / "raw" / "two" / RELEASE


def test_already_fetched_does_nothing(
    setup: dict[str, Path], capsys: pytest.CaptureFixture[str]
) -> None:
    assert run_fetch(setup, "one") == 0
    manifest = setup["data"] / "raw" / "one" / RELEASE / "manifest.json"
    before = manifest.stat().st_mtime_ns
    capsys.readouterr()
    assert run_fetch(setup, "one") == 0
    assert "already fetched" in capsys.readouterr().out
    assert manifest.stat().st_mtime_ns == before
    assert run_fetch(setup, "one", "--force") == 0
    assert manifest.stat().st_mtime_ns != before


def test_failure_after_some_types_leaves_nothing(setup: dict[str, Path]) -> None:
    # The fifth type's files are gone: the fetch fails after four types are written.
    broken = setup["source"] / RELEASE / "theme=base" / "type=water" / "part-0.parquet"
    broken.unlink()
    area = load_area(setup["areas"], "one")
    with pytest.raises(CliError, match="at type water"):
        fetch(
            [area], RELEASE, data_dir=setup["data"], source=str(setup["source"]), log=lambda _: None
        )
    folder = setup["data"] / "raw" / "one"
    assert not (folder / RELEASE).exists()
    assert not any(p.name.endswith(".partial") for p in folder.iterdir())


def test_failure_exits_1_naming_the_type(
    setup: dict[str, Path], capsys: pytest.CaptureFixture[str]
) -> None:
    (setup["source"] / RELEASE / "theme=base" / "type=water" / "part-0.parquet").unlink()
    assert run_fetch(setup, "one") == 1
    assert "fetch failed at type water" in capsys.readouterr().err


def test_aws_credentials_are_not_used(
    setup: dict[str, Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "AKIAFAKEFAKEFAKE")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "fake-secret")
    monkeypatch.setenv("AWS_SESSION_TOKEN", "fake-token")
    assert run_fetch(setup, "one") == 0  # a local source runs with them set
    filesystem, root = filesystem_and_root("s3://overturemaps-us-west-2/release")
    assert isinstance(filesystem, pafs.S3FileSystem)
    assert root == "overturemaps-us-west-2/release"
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        assert name not in os.environ


def test_unknown_area_exits_1_naming_the_file(
    setup: dict[str, Path], capsys: pytest.CaptureFixture[str]
) -> None:
    assert run_fetch(setup, "nowhere") == 1
    err = capsys.readouterr().err
    assert "nowhere.toml" in err


def test_inverted_box_refused_before_any_network(
    setup: dict[str, Path], capsys: pytest.CaptureFixture[str]
) -> None:
    (setup["areas"] / "bad.toml").write_text(
        'name = "Bad"\nbox = [10.01, 20.0, 10.0, 20.01]\n', encoding="utf-8"
    )
    setup["catalog"].unlink()  # reading the catalogue would fail; the box check comes first
    assert run_fetch(setup, "bad") == 1
    err = capsys.readouterr().err
    assert "area bad" in err and "west edge" in err


@pytest.mark.parametrize(
    ("box", "message"),
    [
        ([10.0, 20.0, 10.0, 20.01], "west edge"),
        ([10.0, 20.01, 10.01, 20.0], "south edge"),
        ([10.0, 20.0, 10.6, 20.01], "50 km"),
        ([10.0, 20.0, 10.01, 95.0], "latitudes"),
    ],
)
def test_box_checks(tmp_path: Path, box: list[float], message: str) -> None:
    (tmp_path / "x.toml").write_text(f'name = "X"\nbox = {box}\n', encoding="utf-8")
    with pytest.raises(CliError, match=message):
        load_area(tmp_path, "x")


def test_the_five_area_files_load() -> None:
    for key in ("bangkok", "tokyo", "osaka", "kamikochi", "boston"):
        area = load_area(REPO / "areas", key)
        width, height = area.box.side_lengths_m()
        assert 9_900 < width < 10_100 and 9_900 < height < 10_100, (key, width, height)


def test_area_dataclass_round_trip() -> None:
    area = Area("k", "K", Box(1.0, 2.0, 1.1, 2.1))
    assert area.box.as_list() == [1.0, 2.0, 1.1, 2.1]


@pytest.mark.realdata
@pytest.mark.parametrize("area", ["bangkok", "tokyo", "osaka", "kamikochi", "boston"])
def test_fetched_area_matches_its_manifest(raw_area: Callable[[str], Path], area: str) -> None:
    raw_area(area)
    folder = latest_fetch(REPO / "data", area)
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["box"] == load_area(REPO / "areas", area).box.as_list()
    for entry in manifest["types"].values():
        path = folder / entry["file"]
        assert pq.read_metadata(path).num_rows == entry["rows"]
        assert hashlib.sha256(path.read_bytes()).hexdigest() == entry["sha256"]
    inspection = json.loads((folder / "inspection.json").read_text(encoding="utf-8"))
    assert inspection["release"] == manifest["release"]
    sources = {row[0]: row[1] for row in inspection["queries"]["building_height_source"]}
    assert sum(sources.values()) == manifest["types"]["building"]["rows"]
