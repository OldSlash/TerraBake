"""`citybake fetch` on small synthetic releases in a local folder."""

from __future__ import annotations

import hashlib
import io
import json
import os
import threading
import urllib.error
from collections import Counter
from collections.abc import Callable
from email.message import Message
from pathlib import Path
from typing import Any

import pyarrow.fs as pafs
import pyarrow.parquet as pq
import pytest
from shapely.geometry import LineString, Point, Polygon

import citybake_cli.fetch as fetch_module
import citybake_cli.overture as overture_module
from citybake.settings import TileSettings
from citybake_cli.areas import Area, Box, load_area
from citybake_cli.errors import CliError
from citybake_cli.fetch import fetch, fetch_region, filesystem_and_root, latest_fetch
from citybake_cli.main import main
from citybake_cli.overture import CATALOG_URL, TYPES, latest_release
from citybake_cli.retries import FetchSettings, fetch_settings_from, load_fetch_settings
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
    bake_settings = (
        [] if "--bake-settings" in extra else ["--bake-settings", str(REPO / "bake.toml")]
    )
    return main(
        [
            "fetch",
            *extra,
            *bake_settings,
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
        region = fetch_region(load_area(setup["areas"], key), TileSettings(), 0.1)
        assert manifest["box"] == region.box.as_list()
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


def test_test_areas_have_their_box_centre_as_anchor_and_10_km() -> None:
    for key in ("bangkok", "tokyo", "osaka", "kamikochi", "boston"):
        area = load_area(REPO / "areas", key)
        west, south, east, north = area.box.as_list()
        assert area.anchor == pytest.approx(((west + east) / 2, (south + north) / 2), abs=1e-9)
        assert area.size_m == (10_000.0, 10_000.0)
    assert load_area(REPO / "areas", "tokyo").anchor == (139.753, 35.685)


def test_defaults_from_the_box(tmp_path: Path) -> None:
    (tmp_path / "x.toml").write_text(
        'name = "X"\nbox = [10.0, 20.0, 10.01, 20.01]\n', encoding="utf-8"
    )
    area = load_area(tmp_path, "x")
    assert area.anchor == pytest.approx((10.005, 20.005), abs=1e-12)
    width, height = area.box.side_lengths_m(area.anchor)
    assert area.size_m == (float(round(width)), float(round(height)))
    assert 1_000 < width < 1_100 and 1_100 < height < 1_120


@pytest.mark.parametrize(
    ("extra", "message"),
    [
        ("anchor = [9.99, 20.005]\n", "anchor"),
        ("anchor = [10.005]\n", "anchor"),
        ("size_m = [0, 100]\n", "size_m"),
    ],
)
def test_anchor_outside_the_box_and_bad_sizes_are_refused(
    tmp_path: Path, extra: str, message: str
) -> None:
    (tmp_path / "x.toml").write_text(
        'name = "X"\nbox = [10.0, 20.0, 10.01, 20.01]\n' + extra, encoding="utf-8"
    )
    with pytest.raises(CliError, match=message) as error:
        load_area(tmp_path, "x")
    assert "area x" in str(error.value)


def test_area_dataclass_round_trip() -> None:
    area = Area("k", "K", Box(1.0, 2.0, 1.1, 2.1))
    assert area.box.as_list() == [1.0, 2.0, 1.1, 2.1]


@pytest.mark.realdata
@pytest.mark.parametrize("area", ["bangkok", "tokyo", "osaka", "kamikochi", "boston"])
def test_fetched_area_matches_its_manifest(raw_area: Callable[[str], Path], area: str) -> None:
    raw_area(area)
    folder = latest_fetch(REPO / "data", area)
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    place = load_area(REPO / "areas", area)
    if "region" in manifest:  # a fetch of the area's tiles plus a margin
        recorded = manifest["region"]
        tiles = TileSettings(mode=recorded["mode"], size_m=recorded["size_m"])
        region = fetch_region(place, tiles, recorded["unit_m"], recorded["margin_m"])
        assert manifest["box"] == region.box.as_list()
    else:  # a fetch made before regions: the area file's box
        assert manifest["box"] == place.box.as_list()
    for entry in manifest["types"].values():
        path = folder / entry["file"]
        assert pq.read_metadata(path).num_rows == entry["rows"]
        assert hashlib.sha256(path.read_bytes()).hexdigest() == entry["sha256"]
    inspection = json.loads((folder / "inspection.json").read_text(encoding="utf-8"))
    assert inspection["release"] == manifest["release"]
    sources = {row[0]: row[1] for row in inspection["queries"]["building_height_source"]}
    assert sum(sources.values()) == manifest["types"]["building"]["rows"]


# Retries after network drops. The text is what pyarrow 26 raised on 2026-11-24 when the
# connection to the bucket dropped.
DROP = (
    "AWS Error NETWORK_CONNECTION during GetObject operation: "
    "Encountered network error when sending http request"
)


class DroppingHandler(pafs.FileSystemHandler):
    """The local filesystem, except that opening a file of one type fails with a network
    drop the first `drops` times. Counts the listings of each type's folder: one listing
    per read of a type."""

    def __init__(self, type_name: str, drops: int, error: str = DROP) -> None:
        self.local = pafs.LocalFileSystem()
        self.marker = f"type={type_name}/"
        self.drops = drops
        self.error = error
        self.listings: Counter[str] = Counter()
        self.lock = threading.Lock()

    def get_type_name(self) -> str:
        return "dropping"

    def equals(self, other: object) -> bool:
        return self is other

    def normalize_path(self, path: str) -> str:
        return self.local.normalize_path(path)

    def get_file_info(self, paths: list[str]) -> list[pafs.FileInfo]:
        return self.local.get_file_info(paths)

    def get_file_info_selector(self, selector: pafs.FileSelector) -> list[pafs.FileInfo]:
        self.listings[selector.base_dir.rsplit("type=", 1)[-1]] += 1
        return self.local.get_file_info(selector)

    def open_input_file(self, path: str) -> Any:
        with self.lock:
            if self.marker in path and self.drops > 0:
                self.drops -= 1
                raise OSError(self.error)
        return self.local.open_input_file(path)

    def open_input_stream(self, path: str) -> Any:
        return self.local.open_input_stream(path)

    def create_dir(self, path: str, recursive: bool) -> None:
        raise NotImplementedError

    def delete_dir(self, path: str) -> None:
        raise NotImplementedError

    def delete_dir_contents(self, path: str, missing_dir_ok: bool = False) -> None:
        raise NotImplementedError

    def delete_root_dir_contents(self) -> None:
        raise NotImplementedError

    def delete_file(self, path: str) -> None:
        raise NotImplementedError

    def move(self, src: str, dest: str) -> None:
        raise NotImplementedError

    def copy_file(self, src: str, dest: str) -> None:
        raise NotImplementedError

    def open_output_stream(self, path: str, metadata: Any) -> Any:
        raise NotImplementedError

    def open_append_stream(self, path: str, metadata: Any) -> Any:
        raise NotImplementedError


def dropping(
    monkeypatch: pytest.MonkeyPatch, setup: dict[str, Path], type_name: str, drops: int
) -> DroppingHandler:
    """Put a dropping filesystem in place of the one the fetch opens."""
    handler = DroppingHandler(type_name, drops)
    root = Path(setup["source"]).resolve().as_posix()
    monkeypatch.setattr(
        fetch_module,
        "filesystem_and_root",
        lambda source, settings=None: (pafs.PyFileSystem(handler), root),
    )
    return handler


def fetch_one(
    setup: dict[str, Path],
    pauses: list[float],
    settings: FetchSettings | None = None,
    data: Path | None = None,
) -> list[Path]:
    return fetch(
        [load_area(setup["areas"], "one")],
        RELEASE,
        data_dir=data or setup["data"],
        source=str(setup["source"]),
        settings=settings,
        sleep=pauses.append,
        log=lambda _: None,
    )


def file_hashes(folder: Path) -> dict[str, str]:
    return {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(folder.glob("*.parquet"))
    }


def read_manifest(setup: dict[str, Path]) -> dict[str, Any]:
    path = setup["data"] / "raw" / "one" / RELEASE / "manifest.json"
    return json.loads(path.read_text(encoding="utf-8"))


def test_settings_default_without_a_file(tmp_path: Path) -> None:
    settings = load_fetch_settings(tmp_path / "fetch.toml", required=False)
    assert settings == FetchSettings()
    assert settings.client_attempts == 10
    assert (settings.type_retries, settings.catalog_retries) == (3, 3)
    assert settings.pauses_s == (10.0, 30.0, 90.0)
    assert (settings.catalog_s, settings.s3_connect_s, settings.s3_request_s) == (60.0, 0.0, 0.0)


def test_settings_missing_key_gives_its_default() -> None:
    settings = fetch_settings_from({"retries": {"type_retries": 5}})
    assert settings == FetchSettings(type_retries=5)


def test_repository_fetch_toml_holds_the_defaults() -> None:
    assert load_fetch_settings(REPO / "fetch.toml", required=True) == FetchSettings()


def test_last_pause_repeats() -> None:
    settings = FetchSettings(type_retries=5, pauses_s=(2.0, 4.0))
    assert [settings.pause(n) for n in range(1, 6)] == [2.0, 4.0, 4.0, 4.0, 4.0]


@pytest.mark.parametrize(
    ("data", "key"),
    [
        ({"retries": {"pauses_s": [10, -1]}}, "retries.pauses_s"),
        ({"retries": {"pauses_s": -1}}, "retries.pauses_s"),
        ({"retries": {"pauses_s": []}}, "retries.pauses_s"),
        ({"retries": {"type_retries": 1.5}}, "retries.type_retries"),
        ({"retries": {"client_attempts": 0}}, "retries.client_attempts"),
        ({"retries": {"tries": 3}}, "retries.tries"),
        ({"timeouts": {"catalog_s": "60"}}, "timeouts.catalog_s"),
        ({"network": {}}, "network"),
    ],
)
def test_bad_setting_names_the_key(data: dict[str, Any], key: str) -> None:
    with pytest.raises(CliError, match=key.replace(".", r"\.")):
        fetch_settings_from(data)


def test_bad_settings_file_exits_1_before_any_network(
    setup: dict[str, Path], tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    bad = tmp_path / "fetch.toml"
    bad.write_text("[retries]\npauses_s = [-5]\n", encoding="utf-8")
    setup["catalog"].unlink()  # reading the catalogue would fail; the settings come first
    assert run_fetch(setup, "one", "--settings", str(bad)) == 1
    assert "retries.pauses_s" in capsys.readouterr().err


def test_named_settings_file_must_exist(
    setup: dict[str, Path], tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert run_fetch(setup, "one", "--settings", str(tmp_path / "missing.toml")) == 1
    assert "missing.toml" in capsys.readouterr().err


def test_bucket_filesystem_gets_the_retry_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    opened: list[dict[str, Any]] = []

    def s3(**kwargs: Any) -> str:
        opened.append(kwargs)
        return "s3"

    monkeypatch.setattr(pafs, "S3FileSystem", s3)
    filesystem_and_root("s3://overturemaps-us-west-2/release")
    assert opened[-1]["retry_strategy"].max_attempts == 10
    assert "connect_timeout" not in opened[-1] and "request_timeout" not in opened[-1]
    filesystem_and_root(
        "s3://overturemaps-us-west-2/release",
        FetchSettings(client_attempts=4, s3_connect_s=5.0, s3_request_s=30.0),
    )
    assert opened[-1]["retry_strategy"].max_attempts == 4
    assert (opened[-1]["connect_timeout"], opened[-1]["request_timeout"]) == (5.0, 30.0)


def test_drop_at_one_type(
    setup: dict[str, Path], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    clean: list[float] = []
    fetch_one(setup, clean, data=tmp_path / "clean")
    handler = dropping(monkeypatch, setup, "building", 2)
    pauses: list[float] = []
    fetch_one(setup, pauses)
    assert pauses == [10.0, 30.0] and clean == []
    assert handler.listings["building"] == 3
    assert all(handler.listings[t.name] == 1 for t in TYPES if t.name != "building")
    assert file_hashes(setup["data"] / "raw" / "one" / RELEASE) == file_hashes(
        tmp_path / "clean" / "raw" / "one" / RELEASE
    )


def test_types_read_before_a_drop_are_read_once(
    setup: dict[str, Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    handler = dropping(monkeypatch, setup, "water", 2)
    fetch_one(setup, [])
    names = [t.name for t in TYPES]
    before = names[: names.index("water")]
    assert before and all(handler.listings[name] == 1 for name in before)
    assert handler.listings["water"] == 3


def test_drop_that_lasts(setup: dict[str, Path], monkeypatch: pytest.MonkeyPatch) -> None:
    dropping(monkeypatch, setup, "water", 4)
    pauses: list[float] = []
    with pytest.raises(CliError, match=r"at type water: .*NETWORK_CONNECTION.*after 4 attempts"):
        fetch_one(setup, pauses)
    assert pauses == [10.0, 30.0, 90.0]
    folder = setup["data"] / "raw" / "one"
    assert not (folder / RELEASE).exists()
    assert not any(p.name.endswith(".partial") for p in folder.iterdir())


def test_not_a_network_error_is_not_retried(setup: dict[str, Path]) -> None:
    (setup["source"] / RELEASE / "theme=base" / "type=water" / "part-0.parquet").unlink()
    pauses: list[float] = []
    with pytest.raises(CliError, match="at type water"):
        fetch_one(setup, pauses)
    assert pauses == []


def test_access_denied_is_not_retried(
    setup: dict[str, Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    handler = dropping(monkeypatch, setup, "building", 1)
    handler.error = "AWS Error ACCESS_DENIED during GetObject operation: Access Denied"
    pauses: list[float] = []
    with pytest.raises(CliError, match="ACCESS_DENIED"):
        fetch_one(setup, pauses)
    assert pauses == [] and handler.listings["building"] == 1


def test_retries_changed_without_code(
    setup: dict[str, Path], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "fetch.toml"
    path.write_text("[retries]\ntype_retries = 5\npauses_s = [2, 4]\n", encoding="utf-8")
    settings = load_fetch_settings(path, required=True)
    dropping(monkeypatch, setup, "building", 4)
    pauses: list[float] = []
    fetch_one(setup, pauses, settings)
    assert pauses == [2.0, 4.0, 4.0, 4.0]
    manifest = read_manifest(setup)
    assert manifest["settings"]["retries"]["type_retries"] == 5
    assert manifest["settings"]["retries"]["pauses_s"] == [2.0, 4.0]


def test_retries_in_the_manifest(setup: dict[str, Path], monkeypatch: pytest.MonkeyPatch) -> None:
    dropping(monkeypatch, setup, "building", 2)
    fetch_one(setup, [])
    retries = read_manifest(setup)["run"]["retries"]
    assert [(r["type"], r["attempt"], r["pause_seconds"]) for r in retries] == [
        ("building", 1, 10.0),
        ("building", 2, 30.0),
    ]
    assert all("NETWORK_CONNECTION" in r["error"] for r in retries)


def test_fetch_without_drops_lists_no_retries(setup: dict[str, Path]) -> None:
    assert run_fetch(setup, "one") == 0
    manifest = read_manifest(setup)
    assert manifest["run"]["retries"] == []
    assert manifest["settings"] == FetchSettings().as_dict()


def test_retries_are_logged(setup: dict[str, Path], monkeypatch: pytest.MonkeyPatch) -> None:
    dropping(monkeypatch, setup, "building", 1)
    lines: list[str] = []
    fetch(
        [load_area(setup["areas"], "one")],
        RELEASE,
        data_dir=setup["data"],
        source=str(setup["source"]),
        sleep=lambda _: None,
        log=lines.append,
    )
    assert any(
        line.startswith("building: network error on attempt 1:") and "again in 10 s" in line
        for line in lines
    )


def test_catalogue_read_retried_after_a_timeout(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[float | None] = []

    def urlopen(location: str, timeout: float | None = None) -> io.BytesIO:
        calls.append(timeout)
        if len(calls) == 1:
            raise urllib.error.URLError(TimeoutError("timed out"))
        return io.BytesIO(json.dumps({"latest": "2026-11-18.0"}).encode())

    monkeypatch.setattr(overture_module.urllib.request, "urlopen", urlopen)
    record: list[dict[str, Any]] = []
    pauses: list[float] = []
    release = latest_release(CATALOG_URL, record=record, sleep=pauses.append, log=lambda _: None)
    assert release == "2026-11-18.0"
    assert calls == [60.0, 60.0] and pauses == [10.0]
    assert [(r["type"], r["attempt"]) for r in record] == [("catalog", 1)]


def test_catalogue_not_found_is_not_retried(monkeypatch: pytest.MonkeyPatch) -> None:
    def urlopen(location: str, timeout: float | None = None) -> io.BytesIO:
        raise urllib.error.HTTPError(location, 404, "Not Found", Message(), None)

    monkeypatch.setattr(overture_module.urllib.request, "urlopen", urlopen)
    pauses: list[float] = []
    with pytest.raises(CliError, match="404"):
        latest_release(CATALOG_URL, sleep=pauses.append, log=lambda _: None)
    assert pauses == []
