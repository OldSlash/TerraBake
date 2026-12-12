"""Seams of tile sets, on the sets in data/baked/ and on small bakes from each fetched area.

On every set or grid strip in data/baked/ (marked `realdata`): every border two tiles share
pairs ("Every border of a test area") and no building, tree or road point lies in two tiles,
the buildings adding up to what the report counts as written ("Buildings counted once").

Per fetched area, the five test areas and Kobe (marked `realdata`; each is skipped when the
area has no complete fetch, or when its fetch does not hold the region a check needs: fetch it
again with `citybake fetch <area> --margin 6000 --force`), baked into a temporary folder from
the area's own fetch through `citybake_cli.tile_bake.bake_area`:

- the 6 x 6 km area around the anchor at 1 km with margins of 3 and 6 km gives the same bytes
  ("Margins of 3 and 6 km");
- the 4 x 4 km area around the anchor at 500 m, 1 km and 2 km, each joined, gives the same
  buildings, points and lines ("Three tile sizes on real data"), and the joined polygons lie
  within the tolerance of the unsimplified ones ("Polygons against the unsimplified ones");
- in grid mode, a diamond inside the 6 km area gives the same tiles as the 6 km area ("Same
  tiles from two areas").

Each check is also shown, on synthetic sets, to pass on a set baked whole and to fail on a set
broken on purpose: a moved cut point, a building in two tiles, a changed tile, a changed line
and a moved polygon. No real map data is in the synthetic sets.
"""

from __future__ import annotations

import functools
import json
import shutil
import tomllib
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import shapely
from shapely import affinity

from citybake.geometry import POLYGON, simple_parts
from citybake.layers import LAYERS
from citybake.projection import AreaProjection, TransverseMercator
from citybake.settings import BakeSettings
from citybake.tiles import TileGrid
from citybake.tiles.join import concat_layers, take_layer
from citybake.timing import StepTimer
from citybake_cli.areas import Area, area_from_mapping, area_tiles, load_area
from citybake_cli.bake import load_attribution
from citybake_cli.errors import CliError
from citybake_cli.fetch import covers, fetch_region, latest_fetch
from citybake_cli.join import join_area
from citybake_cli.tile_bake import bake_area, read_chunk
from citybake_cli.warning import Chunk, chunks_of
from citymap import CityFile, LayerArrays, read_city
from seam_checks import (
    MERGED_BY_KIND,
    POLYGON_LAYERS,
    Dispute,
    SetSummary,
    TileFiles,
    border_problems,
    coverage,
    duplicate_problems,
    features_in,
    file_differences,
    filled_distance,
    joined_differences,
    layer_shapes,
    merged,
    near_a_corner,
    one_side_only,
    polygon_distances,
    read_set,
    summarise_set,
    unions_by_kind,
    within_filled,
)
from set_files import is_strip, read_set_json, stored_folders
from tile_bake_fixture import TOKYO, Place, area, fetched, rich_rows, shipped_settings
from tile_fixture import Row, rows_of

REPO = Path(__file__).resolve().parents[1]
DATA = REPO / "data"
BAKED = DATA / "baked"
TEST_AREAS = ("bangkok", "tokyo", "osaka", "kamikochi", "boston", "kobe")
AREA_DIRS = (REPO / "areas", DATA / "areas-extra")
SIZES_M = (500.0, 1000.0, 2000.0)


def stored_sets(baked: Path = BAKED) -> list[Path]:
    """Every point set in data/baked/ whose `set.json` has a city part, and every grid strip
    holding city tiles."""
    return stored_folders(baked)


def report_tiles(key: str, report: Mapping[str, Any], strip: int) -> list[tuple[int, int]]:
    """The tiles of a grid area in one strip, from the outline its report records."""
    from citybake.settings import TileSettings
    from citybake_cli.tile_bake import area_of_fetch

    held: dict[str, Any] = report["set"]
    outline = area_of_fetch(key, {"outline": held["outline"], "name": key}, None, "grid")
    tiles = TileSettings(mode="grid", size_m=float(held["size_m"]))
    for grid, places in area_tiles(outline, tiles, float(held["unit_m"])):
        if grid.strip == strip:
            return places
    return []


def _name(path: Path) -> str:
    return path.relative_to(BAKED).as_posix() if path.is_relative_to(BAKED) else path.name


@functools.cache
def stored_summary(folder: Path) -> SetSummary:
    """A stored set's tiles summed up once for both checks, read one tile after the other."""
    return summarise_set(folder)


def written_counts(
    folder: Path, summary: SetSummary | None = None
) -> list[tuple[str, Path, int, int]]:
    """Per report of the set (one per area for a strip): the area, the report, the buildings
    it counts as written, and the buildings in the area's tiles."""
    summary = summary or summarise_set(folder)
    if not is_strip(folder):
        reports = [(folder.name, folder / "report.json")]
    else:
        reports = [
            (path.name.removesuffix(".report.json"), path)
            for path in sorted(folder.parent.glob("*.report.json"))
        ]
    out: list[tuple[str, Path, int, int]] = []
    for key, path in reports:
        if not path.is_file():
            continue
        report = json.loads(path.read_text(encoding="utf-8"))
        tiles = None if not is_strip(folder) else report_tiles(key, report, int(folder.name))
        if tiles is not None and not tiles:
            continue
        layer = report["layers"].get("buildings")
        if layer is None:
            continue
        held = features_in(summary, "buildings", tiles)
        out.append((key, path, int(layer["written"]), held))
    return out


# ------------------------------------------------------------------------- stored sets


def _rounded_onto_a_corner(rows: list[Row], d: Dispute, edge: int, lo: int, hi: int) -> bool:
    """Whether a stretch from a tile corner along the border is a crossing rounded onto the
    corner: an outline edge passes within one unit of the corner and crosses the border line
    within one unit of the stretch's other end."""
    for corner, other in ((lo, hi), (hi, lo)):
        if corner % edge:
            continue
        cx, cy = (d.line, corner) if d.axis == 0 else (corner, d.line)
        for row in rows:
            for part in row.parts:
                for (ax, ay), (bx, by) in zip(part, part[1:] + part[:1], strict=True):
                    segment = shapely.LineString([(ax, ay), (bx, by)])
                    if shapely.distance(segment, shapely.Point(cx, cy)) > 1.0:
                        continue
                    on, off = ((ax, bx), (ay, by)) if d.axis == 0 else ((ay, by), (ax, bx))
                    if on[0] == on[1] or (on[0] - d.line) * (on[1] - d.line) > 0:
                        continue
                    across = off[0] + (off[1] - off[0]) * (d.line - on[0]) / (on[1] - on[0])
                    if abs(across - other) <= 1.0:
                        return True
    return False


def outlines_on_the_line(folder: Path) -> Callable[[Dispute], bool]:
    """For a point set with its area's fetch: whether a polygon stretch covered from one side
    only is what the tile grid's rounding leaves by construction. The layer's whole polygons
    of the two tiles (rounded at full detail, as the tiles take them) are baked again from the
    fetch: every such stretch must be covered by edges of that kind lying on the line (an
    outline on the border line), or be a crossing rounded onto a tile corner
    (`_rounded_onto_a_corner`)."""
    if is_strip(folder) or not (DATA / "raw" / folder.name).is_dir():
        return lambda _: False
    index = read_set_json(folder)
    fetch = latest_fetch(DATA, folder.name)
    settings = BakeSettings.from_mapping(
        tomllib.loads((REPO / "bake.toml").read_text(encoding="utf-8"))
    )
    anchor = (float(index["anchor"][0]), float(index["anchor"][1]))
    grid = TileGrid.point(anchor, float(index["size_m"]), float(index["unit_m"]))

    def accept(d: Dispute) -> bool:
        tiles = tuple(sorted(d.tiles, key=lambda t: (t[1], t[0])))
        chunk = Chunk(
            grid,
            (min(t[0] for t in tiles), max(t[0] for t in tiles)),
            (min(t[1] for t in tiles), max(t[1] for t in tiles)),
            tiles,
        )
        raws, _ = read_chunk(fetch, chunk, [d.layer], settings.tiles.margin_m)
        projection = AreaProjection(grid.tm, chunk.region_m(0.0))
        out = LAYERS[d.layer].bake(raws[d.layer], projection, settings, StepTimer())
        geometry = out.geometry
        layer = LayerArrays(
            code=out.code,
            block=np.zeros(geometry.feature_count, dtype=np.int64),
            kind=np.asarray(out.kind, dtype=np.int64),
            part_offsets=geometry.part_offsets,
            vertex_offsets=geometry.vertex_offsets,
            x=geometry.x,
            y=geometry.y,
            roles=geometry.roles,
        )
        rows = [r for r in rows_of(layer) if not MERGED_BY_KIND[d.layer] or r.kind == d.kind]
        on_line = merged(s for found in (coverage(rows, d.axis, d.line).values()) for s in found)
        return all(
            any(s <= lo and hi <= e for s, e in on_line)
            or _rounded_onto_a_corner(rows, d, grid.edge, lo, hi)
            for lo, hi in d.differing
        )

    return accept


@pytest.mark.realdata
@pytest.mark.parametrize("folder", stored_sets(), ids=_name)
def test_every_border_of_a_test_area(folder: Path) -> None:
    """Scenario: Every border of a test area."""
    problems = border_problems(stored_summary(folder), outlines_on_the_line(folder))
    assert problems == [], "\n".join(problems[:20])


@pytest.mark.realdata
@pytest.mark.parametrize("folder", stored_sets(), ids=_name)
def test_buildings_counted_once(folder: Path) -> None:
    """Scenario: Buildings counted once."""
    summary = stored_summary(folder)
    problems = duplicate_problems(summary)
    assert problems == [], "\n".join(problems[:20])
    for key, path, written, held in written_counts(folder, summary):
        assert held == written, (
            f"area {key}: {held} buildings in the tiles, {path} counts {written}"
        )


# ----------------------------------------------------------------- per fetched area


def fetch_of(key: str) -> tuple[Path, Area]:
    """The area's newest complete fetch and its area file; skips without them."""
    if not (DATA / "raw" / key).is_dir():
        pytest.skip(f"needs fetched data in data/raw/{key}/ (run `citybake fetch {key}`)")
    try:
        folder = latest_fetch(DATA, key)
    except CliError as error:
        pytest.skip(str(error))
    for areas_dir in AREA_DIRS:
        if (areas_dir / f"{key}.toml").is_file():
            return folder, load_area(areas_dir, key)
    pytest.skip(f"no area file of {key}")


def around(key: str, anchor: tuple[float, float], size_m: float) -> Area:
    return area_from_mapping(key, {"name": key, "anchor": list(anchor), "size_m": [size_m, size_m]})


def diamond(key: str, anchor: tuple[float, float], half_m: float) -> Area:
    """A diamond around the anchor, its corners `half_m` from it on each axis."""
    tm = TransverseMercator(*anchor)
    corners = [(0.0, -half_m), (half_m, 0.0), (0.0, half_m), (-half_m, 0.0)]
    lon, lat = tm.inverse(np.array([c[0] for c in corners]), np.array([c[1] for c in corners]))
    return area_from_mapping(
        key, {"name": key, "polygon": [[float(a), float(b)] for a, b in zip(lon, lat, strict=True)]}
    )


def bake(
    fetch: Path, the_area: Area, baked: Path, settings: BakeSettings, need: str = ""
) -> tuple[Path, dict[str, Any]]:
    """Bake an area from a fetch into `baked`; skips when the fetch does not hold the
    region the bake needs."""
    manifest = json.loads((fetch / "manifest.json").read_text(encoding="utf-8"))
    if not covers(manifest, fetch_region(the_area, settings.tiles, settings.unit_m)):
        pytest.skip(
            f"the fetch in {fetch} does not hold {need or 'the region'} of {the_area.key}; "
            f"run `citybake fetch {the_area.key} --margin 6000 --force`"
        )
    table, attribution = load_attribution()
    return bake_area(the_area, fetch, baked, settings, table, attribution, log=lambda _: None)


@pytest.mark.realdata
@pytest.mark.parametrize("key", TEST_AREAS)
def test_margins_of_3_and_6_km(key: str, tmp_path: Path) -> None:
    """Scenario: Margins of 3 and 6 km."""
    fetch, the_area = fetch_of(key)
    six = around(key, the_area.anchor, 6000.0)
    for margin in (3000.0, 6000.0):
        settings = shipped_settings(tiles={"mode": "point", "size_m": 1000.0, "margin_m": margin})
        bake(fetch, six, tmp_path / str(int(margin)), settings, "the 6 km area with a 6 km margin")
    problems = file_differences(
        tmp_path / "3000" / key / "tiles", tmp_path / "6000" / key / "tiles"
    )
    assert problems == [], "\n".join(problems)


def reference_polygons(
    fetch: Path, grid: TileGrid, tiles: list[tuple[int, int]], settings: BakeSettings
) -> dict[str, dict[int, Any]]:
    """The polygons of the set's tiles rounded and merged but not simplified: each polygon
    layer's whole features as the layer gives them to the tiles, clipped to the rectangle of
    the tiles and unioned per kind (water areas all together)."""
    (chunk,) = chunks_of(grid, tiles, 10_000)
    raws, _ = read_chunk(fetch, chunk, list(POLYGON_LAYERS), settings.tiles.margin_m)
    west, south, east, north = chunk.region_m(0.0)
    projection = AreaProjection(grid.tm, (west, south, east, north))
    x0, y0, x1, y1 = (round(v / grid.unit_m) for v in (west, south, east, north))
    frame = shapely.box(x0, y0, x1, y1)
    out: dict[str, dict[int, Any]] = {}
    for name in POLYGON_LAYERS:
        baked = LAYERS[name].bake(raws[name], projection, settings, StepTimer())
        geometry = baked.geometry
        layer = LayerArrays(
            code=baked.code,
            block=np.zeros(geometry.feature_count, dtype=np.int64),
            kind=np.asarray(baked.kind, dtype=np.int64),
            part_offsets=geometry.part_offsets,
            vertex_offsets=geometry.vertex_offsets,
            x=geometry.x,
            y=geometry.y,
            roles=geometry.roles,
        )
        shapes: list[tuple[int, Any]] = []
        for kind, shape in layer_shapes(layer) if geometry.feature_count else []:
            clipped = shapely.intersection(shapely.make_valid(shape), frame, grid_size=1.0)
            parts, _ = simple_parts(np.array([clipped], dtype=object), POLYGON)
            shapes += [(kind, part) for part in parts if shapely.area(part) > 0]
        out[name] = unions_by_kind(name, shapes)
    return out


def bounds_m(settings: BakeSettings) -> dict[str, float]:
    """Per polygon layer: its tolerance plus one unit's diagonal (0.15 m at 0.1 m)."""
    return {
        name: settings.tolerance(LAYERS[name].TOLERANCE_KEY) + 1.5 * settings.unit_m
        for name in POLYGON_LAYERS
    }


def tile_sizes(
    fetch: Path, the_area: Area, root: Path, settings_of: Callable[[float], BakeSettings]
) -> dict[str, Any]:
    """The area baked at 500 m, 1 km and 2 km and each set joined; the unsimplified
    polygons of its tiles."""
    table, attribution = load_attribution()
    joined: dict[float, CityFile] = {}
    reference: dict[str, dict[int, Any]] = {}
    for size in SIZES_M:
        settings = settings_of(size)
        baked = root / str(int(size))
        bake(fetch, the_area, baked, settings, f"the {the_area.size_m[0]:g} m area")
        path, _ = join_area(baked, the_area.key, "point", table, attribution, log=lambda _: None)
        joined[size] = read_city(path)
        if size == SIZES_M[0]:
            ((grid, tiles),) = area_tiles(the_area, settings.tiles, settings.unit_m)
            reference = reference_polygons(fetch, grid, tiles, settings)
    return {"joined": joined, "reference": reference, "bounds": bounds_m(settings_of(SIZES_M[0]))}


def sized(size: float) -> BakeSettings:
    return shipped_settings(tiles={"mode": "point", "size_m": size})


@pytest.fixture(scope="module", params=TEST_AREAS)
def real_sizes(
    request: pytest.FixtureRequest, tmp_path_factory: pytest.TempPathFactory
) -> dict[str, Any]:
    """The 4 x 4 km area around a test area's anchor at three tile sizes, joined."""
    key = str(request.param)
    fetch, the_area = fetch_of(key)
    four = around(key, the_area.anchor, 4000.0)
    return tile_sizes(fetch, four, tmp_path_factory.mktemp(f"sizes-{key}"), sized)


@pytest.mark.realdata
def test_three_tile_sizes_on_real_data(real_sizes: dict[str, Any]) -> None:
    """Scenario: Three tile sizes on real data."""
    joined = real_sizes["joined"]
    finest = joined[SIZES_M[0]]
    problems = [
        f"{size:g} m: {problem}"
        for size in SIZES_M[1:]
        for problem in joined_differences(finest, joined[size], SIZES_M[0])
    ]
    assert problems == [], "\n".join(problems[:20])


def distance_problems(
    joined: Mapping[float, CityFile], reference: Mapping[str, Any], bounds: Mapping[str, float]
) -> tuple[list[str], dict[str, float]]:
    """Every joined polygon layer and kind farther from the reference than its bound, and
    the largest distance per layer and kind."""
    problems: list[str] = []
    largest: dict[str, float] = {}
    for size, city in joined.items():
        for (name, kind), distance in polygon_distances(city, reference, bounds).items():
            label = f"{name}/{kind}"
            largest[label] = max(largest.get(label, 0.0), distance)
            if not distance <= bounds[name]:
                problems.append(
                    f"{size:g} m tiles, layer {name}, kind {kind}: {distance:.3f} m from the "
                    f"unsimplified polygons (filled shapes), above {bounds[name]:.2f} m"
                )
    return problems, largest


@pytest.mark.realdata
def test_polygons_against_the_unsimplified_ones(real_sizes: dict[str, Any]) -> None:
    """Scenario: Polygons against the unsimplified ones."""
    problems, largest = distance_problems(
        real_sizes["joined"], real_sizes["reference"], real_sizes["bounds"]
    )
    print("largest distance per layer and kind (m):", json.dumps(largest, sort_keys=True))
    assert problems == [], "\n".join(problems)


@pytest.mark.realdata
@pytest.mark.parametrize("key", TEST_AREAS)
def test_same_tiles_from_two_areas(key: str, tmp_path: Path) -> None:
    """Scenario: Same tiles from two areas."""
    fetch, the_area = fetch_of(key)
    settings = shipped_settings(tiles={"mode": "grid", "size_m": 1000.0})
    bake(fetch, around(key, the_area.anchor, 6000.0), tmp_path / "large", settings, "the 6 km area")
    bake(fetch, diamond(key, the_area.anchor, 2500.0), tmp_path / "diamond", settings)
    # baked into two folders: the diamond's tiles the same as the larger area's but for the
    # anchors of cut ends whose line leaves the diamond's tiles
    problems = file_differences(
        tmp_path / "diamond" / "grid", tmp_path / "large" / "grid", subset=True, but_seams=True
    )
    assert problems == [], "\n".join(problems)


# --------------------------------------------------- the checks on synthetic sets


@pytest.fixture(scope="module")
def synthetic(tmp_path_factory: pytest.TempPathFactory) -> dict[str, Any]:
    """A synthetic fetch around Tokyo's anchor, its 4 km area baked at three tile sizes and
    joined; the 1 km set kept as `folder`."""
    root = tmp_path_factory.mktemp("synthetic")
    the_area = area("synthetic", TOKYO, 4000.0)
    data = fetched(root, [the_area], rich_rows(Place()))
    fetch = latest_fetch(data, "synthetic")
    sizes = tile_sizes(fetch, the_area, root / "sizes", sized)
    return {**sizes, "root": root, "fetch": fetch, "folder": root / "sizes" / "1000" / "synthetic"}


def test_checks_pass_on_a_synthetic_set(synthetic: dict[str, Any]) -> None:
    files = read_set(synthetic["folder"])
    assert border_problems(files) == []
    assert duplicate_problems(files) == []
    ((_, _, written, held),) = written_counts(synthetic["folder"])
    assert written == held == 3
    finest = synthetic["joined"][SIZES_M[0]]
    for size in SIZES_M[1:]:
        assert joined_differences(finest, synthetic["joined"][size], SIZES_M[0]) == []
    problems, largest = distance_problems(
        synthetic["joined"], synthetic["reference"], synthetic["bounds"]
    )
    assert problems == [] and "water_areas/0" in largest


def moved(files: TileFiles, name: str) -> tuple[tuple[int, int], tuple[int, int]]:
    """Move the last vertex of the first piece of a layer ending on a cut one unit along its
    border; return its tile and the old point."""
    for tile, city in sorted(files.tiles.items()):
        layer = city.layers.get(name)
        if layer is None:
            continue
        for f in range(layer.feature_count):
            if int(layer.columns["cut_end"][f]) == 0:
                continue
            last = int(layer.vertex_offsets[layer.part_offsets[f + 1]]) - 1
            point = (int(layer.x[last]), int(layer.y[last]))
            if point[0] % files.edge == 0:
                layer.y[last] += 1
            else:
                layer.x[last] += 1
            return tile, point
    raise AssertionError(f"no piece of {name} ends on a cut")


def test_a_moved_cut_point_is_found(synthetic: dict[str, Any]) -> None:
    files = read_set(synthetic["folder"])
    tile, point = moved(files, "segments")
    problems = border_problems(files)
    assert problems, "a moved cut point went unnoticed"
    assert any(
        f"({tile[0]}, {tile[1]})" in p and "layer segments" in p and "and (" in p for p in problems
    )
    assert any(str(point) in p for p in problems)


def test_a_building_in_two_tiles_is_found(synthetic: dict[str, Any]) -> None:
    files = read_set(synthetic["folder"])
    (source, city), (target, other) = [
        (t, c) for t, c in sorted(files.tiles.items()) if "buildings" in c.layers
    ][:2]
    building = take_layer(city.layers["buildings"], [0])
    other.layers["buildings"] = concat_layers(1, [other.layers["buildings"], building])
    problems = duplicate_problems(files)
    assert len(problems) == 1
    assert (
        f"({source[0]}, {source[1]})" in problems[0]
        and f"({target[0]}, {target[1]})" in problems[0]
    )


def test_a_changed_tile_is_found(synthetic: dict[str, Any], tmp_path: Path) -> None:
    copy = tmp_path / "copy"
    shutil.copytree(synthetic["folder"] / "tiles", copy)
    tile = copy / "0_0.city.parquet"
    raw = bytearray(tile.read_bytes())
    raw[200] ^= 0x01
    tile.write_bytes(bytes(raw))
    problems = file_differences(synthetic["folder"] / "tiles", copy)
    assert len(problems) == 1 and problems[0].startswith("0_0.city.parquet: SHA-256")
    (subset,) = file_differences(copy, synthetic["folder"] / "tiles", subset=True)
    assert subset.startswith("0_0.city.parquet: SHA-256")


def test_a_changed_line_is_found(synthetic: dict[str, Any]) -> None:
    finest = synthetic["joined"][SIZES_M[0]]
    other = read_city(synthetic["root"] / "sizes" / "1000" / "synthetic.city.parquet")
    other.layers["segments"].x[0] += 1
    problems = joined_differences(finest, other, SIZES_M[0])
    assert problems and "layer segments" in problems[0]


def test_a_polygon_beyond_the_tolerance_is_found(synthetic: dict[str, Any]) -> None:
    shifted = {
        name: {kind: affinity.translate(shape, 50.0, 0.0) for kind, shape in kinds.items()}
        for name, kinds in synthetic["reference"].items()
    }
    problems, largest = distance_problems(synthetic["joined"], shifted, synthetic["bounds"])
    assert problems and all(value > 4.9 for value in largest.values())


def test_a_closed_gap_is_within_the_bound() -> None:
    """Two polygons 3 units apart, joined into one: no point moves more than 1.5 units,
    though the gap's outline lies 50 units from the joined one."""
    reference = shapely.union_all([shapely.box(0, 0, 100, 100), shapely.box(103, 0, 203, 100)])
    joined = shapely.box(0, 0, 203, 100)
    assert within_filled(joined, reference, 21.5)
    assert within_filled(joined, reference, 1.55) and not within_filled(joined, reference, 1.45)
    assert filled_distance(joined, reference) == 0.0  # the samples lie on the outlines only
    outline = shapely.hausdorff_distance(
        shapely.boundary(joined), shapely.boundary(reference), densify=0.05
    )
    assert outline > 21.5


def test_a_filled_hole_is_beyond_the_bound() -> None:
    """A hole 100 units wide that the other shape fills: the outline samples lie on or in
    the other shape, but the hole's middle lies 50 units from the shape with the hole."""
    reference = shapely.Polygon(
        [(0, 0), (400, 0), (400, 400), (0, 400)], [[(150, 150), (250, 150), (250, 250), (150, 250)]]
    )
    joined = shapely.box(0, 0, 400, 400)
    assert filled_distance(joined, reference) == pytest.approx(0.0)
    assert not within_filled(joined, reference, 21.5)
    assert within_filled(joined, reference, 51.0)


def test_a_thin_tip_stays_in_the_union() -> None:
    """A wedge narrower than a unit for its last units keeps its tip in the check's union."""
    wedge = shapely.Polygon([(0, 0), (1000, 12), (1000, 30)])
    (union,) = unions_by_kind("green_areas", [(2, wedge)]).values()
    assert shapely.distance(union, shapely.Point(0, 0)) == 0.0


def test_a_polygon_stretch_off_a_corner_is_a_problem() -> None:
    """A stretch covered from one side only is a seam problem unless it lies within one
    unit of a tile corner."""
    assert one_side_only([(0, 500)], [(0, 400)]) == [(400, 500)]
    assert one_side_only([(0, 100), (200, 300)], [(0, 300)]) == [(100, 200)]
    far = Dispute(
        "green_areas", 1, 0, 10_000, ((0, 0), (1, 0)), ((0, 500),), ((0, 400),), ((400, 500),)
    )
    assert not near_a_corner(far, 10_000)
    corner = Dispute(
        "land_use",
        3,
        0,
        10_000,
        ((0, 0), (1, 0)),
        ((9_000, 10_000),),
        ((9_000, 9_999),),
        ((9_999, 10_000),),
    )
    assert near_a_corner(corner, 10_000)


def test_stored_sets_are_found(tmp_path: Path) -> None:
    """The stored-set checks find point sets and grid strips with a city part, and leave out
    folders without one."""
    for folder, data, tile in (
        (tmp_path / "tokyo", {"mode": "point", "city": {}}, "tiles/0_0.city.parquet"),
        (tmp_path / "grid", {"mode": "grid", "city": {}}, "139/3_-4.city.parquet"),
        (tmp_path / "boston", {"mode": "point", "terrain": {}}, "tiles/0_0.terrain.parquet"),
    ):
        (folder / tile).parent.mkdir(parents=True)
        (folder / tile).write_bytes(b"")
        (folder / "set.json").write_text(json.dumps(data), encoding="utf-8")
    (tmp_path / "grid" / "140").mkdir()  # a strip without city tiles
    assert stored_sets(tmp_path) == [tmp_path / "tokyo", tmp_path / "grid" / "139"]
