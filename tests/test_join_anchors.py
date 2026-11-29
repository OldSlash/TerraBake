"""Anchors beyond cut ends through the bake and the join of synthetic sets: a viaduct leaving
the set, a viaduct leaving it and coming back, a tunnel leaving it, a set without cut ends
off the ground, a grid tile with a deck baked for two areas with different chunks, and two
areas baked into one strip in either order."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

from citybake_cli.areas import area_from_mapping
from citybake_cli.bake import load_attribution
from citybake_cli.join import join_area
from citybake_cli.tile_bake import same_but_seams
from citymap import CityFile, read_city
from citymap.schema import ANCHORLESS_ROWS, CUT_ANCHORS, off_ground_cut_ends
from golden_cities import rewrite_city
from tile_bake_fixture import (
    TOKYO,
    Place,
    area,
    bake_into,
    fetched,
    hashes,
    rich_rows,
    road,
    shipped_settings,
)

PLACE = Place()
BRIDGE = [{"values": ["is_bridge"], "between": None}]
TUNNEL = [{"values": ["is_tunnel"], "between": None}]
LEVEL_1 = [{"value": 1, "between": None}]
LEVEL_DOWN = [{"value": -1, "between": None}]
KEY = "viaduct"


def viaduct(identifier: str, *points: tuple[float, float]) -> dict[str, Any]:
    return road(identifier, PLACE.line(*points), road_flags=BRIDGE, level_rules=LEVEL_1)


def tunnel(identifier: str, *points: tuple[float, float]) -> dict[str, Any]:
    return road(identifier, PLACE.line(*points), road_flags=TUNNEL, level_rules=LEVEL_DOWN)


def cut_ends(city: CityFile) -> list[tuple[tuple[int, int, int, int], list[int]]]:
    """Every cut end off the ground of a city file's segments with its three integers, by its
    line's key, its cut point and its side, in file order."""
    values = city.header.get(CUT_ANCHORS, [])
    segments = city.layers.get("segments")
    if segments is None:
        return []
    zs = segments.lists.get("zs")
    ends = off_ground_cut_ends(
        segments.columns["cut_start"],
        segments.columns["cut_end"],
        None if zs is None else zs.offsets,
        None if zs is None else zs.values,
    )
    out = []
    for n, (row, side) in enumerate(ends):
        first = int(segments.vertex_offsets[int(segments.part_offsets[row])])
        last = int(segments.vertex_offsets[int(segments.part_offsets[row + 1])]) - 1
        v = first if side == 0 else last
        key = int(segments.columns["line_key"][row])
        identity = (key, int(segments.x[v]), int(segments.y[v]), side)
        out.append((identity, [int(x) for x in values[3 * n : 3 * n + 3]]))
    return out


def baked_set(tmp_path: Path, rows: dict[str, list[dict[str, Any]]]) -> tuple[Path, Path]:
    """A 3 km area around Tokyo's anchor in tiles of 1 km, (−2, −2) to (1, 1), baked and
    joined: its set folder and its joined city file."""
    the_area = area(KEY, TOKYO, 3000)
    data = fetched(tmp_path, [the_area], rows)
    baked = tmp_path / "baked"
    bake_into(data, KEY, the_area, baked)
    table, attribution = load_attribution()
    path, _ = join_area(baked, KEY, "point", table, attribution, log=lambda _: None)
    return baked / KEY, path


def tile_cut_ends(folder: Path) -> dict[tuple[int, int, int, int], list[int]]:
    index = json.loads((folder / "index.json").read_text(encoding="utf-8"))
    found: dict[tuple[int, int, int, int], list[int]] = {}
    for entry in index["city"]["tiles"]:
        found.update(cut_ends(read_city(folder / entry["file"])))
    return found


def test_viaduct_leaving_the_set(tmp_path: Path) -> None:
    """Scenario: Viaduct leaving the set: it crosses the inner borders x = 0 and x = 1 000 m
    and leaves at the east border x = 2 000 m off the ground."""
    folder, path = baked_set(tmp_path, {"segment": [viaduct("s-v", (-500, 500), (2600, 500))]})
    in_tiles = tile_cut_ends(folder)
    edge = 10_000  # 1 km in units of 0.1 m
    assert {x for _, x, _, _ in in_tiles} == {0, edge, 2 * edge}  # every cut off the ground
    joined = read_city(path)
    ends = cut_ends(joined)
    assert [identity[1] for identity, _ in ends] == [2 * edge]  # the east border's alone
    [(identity, values)] = ends
    assert values == in_tiles[identity]
    assert values == [-1, 0, 0]  # no tile is baked beyond the set: no anchor there
    assert len(joined.header[CUT_ANCHORS]) == 3
    # the inner cut ends look back to the viaduct's own start at x = −500 m
    starts = [v for (_, x, _, side), v in in_tiles.items() if side == 0]
    assert sorted(v[0] for v in starts) == [50000, 150000]


def test_tunnel_leaving_the_set(tmp_path: Path) -> None:
    """Scenario: Tunnel leaving the set: a road in a tunnel all the way from x = −500 m to
    beyond the east border; its row in the joined file is listed and its cut end holds its
    own cut point at distance 0."""
    folder, path = baked_set(tmp_path, {"segment": [tunnel("s-t", (-500, 500), (2600, 500))]})
    joined = read_city(path)
    segments = joined.layers["segments"]
    [row] = joined.header[ANCHORLESS_ROWS]
    assert (int(segments.columns["cut_start"][row]), int(segments.columns["cut_end"][row])) == (
        0,
        1,
    )
    [(identity, values)] = cut_ends(joined)
    assert values == [0, 0, 0] == tile_cut_ends(folder)[identity]
    # the tile with the tunnel's own start lists its row, the middle tiles do not
    index = json.loads((folder / "index.json").read_text(encoding="utf-8"))
    listed = {
        (e["i"], e["j"]): read_city(folder / e["file"]).header.get(ANCHORLESS_ROWS)
        for e in index["city"]["tiles"]
    }
    assert listed[(-1, 0)] is not None and listed[(0, 0)] is None and listed[(1, 0)] is None


def test_line_leaving_and_coming_back(tmp_path: Path) -> None:
    """Scenario: Line leaving and coming back."""
    line = [(1200, 300), (2600, 300), (2600, 800), (1200, 800)]
    folder, path = baked_set(tmp_path, {"segment": [viaduct("s-v", *line)]})
    joined = read_city(path)
    segments = joined.layers["segments"]
    keys = segments.columns["line_key"].tolist()
    assert len(keys) == 2 and len(set(keys)) == 1  # two rows of one key
    # the leaving end and the returning start, each its row's, in the rows' order
    ends = cut_ends(joined)
    in_tiles = tile_cut_ends(folder)
    assert sorted(identity[3] for identity, _ in ends) == [0, 1]
    assert {identity[1] for identity, _ in ends} == {20_000}  # both on the east border
    assert [v for _, values in ends for v in values] == joined.header[CUT_ANCHORS]
    for identity, values in ends:
        assert values == in_tiles[identity]


def test_set_without_cut_ends_off_the_ground(tmp_path: Path) -> None:
    """Scenario: Set without cut ends off the ground: no field, no byte of it."""
    rows = {"segment": [road("s-r", PLACE.line((-1500, 300), (2600, 300)))]}
    folder, path = baked_set(tmp_path, rows)
    assert tile_cut_ends(folder) == {}
    data = path.read_bytes()
    assert CUT_ANCHORS not in read_city(data).header and b"cut_anchors" not in data


def test_grid_tile_of_two_areas(tmp_path: Path) -> None:
    """Scenario: Grid tile of two areas: a deck cut off the ground in grid tiles baked for a
    6 km square in chunks of 8 tiles and for a diamond inside it tile by tile."""
    grid = {"mode": "grid"}
    whole = shipped_settings(tiles=grid)
    one_by_one = shipped_settings(tiles={**grid, "chunk": 1})
    large = area("six", TOKYO, 6000)
    corners = [PLACE.at(x, y) for x, y in ((0, -2500), (2500, 0), (0, 2500), (-2500, 0))]
    diamond = area_from_mapping(
        "diamond", {"name": "Diamond", "polygon": [list(c) for c in corners]}
    )
    rows = rich_rows(PLACE)
    rows["segment"].append(viaduct("s-long", (-2400, 200), (2400, 200)))
    data = fetched(tmp_path, [large], rows, settings=whole)
    bake_into(data, "six", large, tmp_path / "large", whole)
    bake_into(data, "six", diamond, tmp_path / "diamond", one_by_one)
    big = hashes(tmp_path / "large" / "grid", "*_*.city.parquet")
    small = hashes(tmp_path / "diamond" / "grid", "*_*.city.parquet")
    assert small and set(small) < set(big)
    # baked apart: the same tiles but for the anchors of cut ends whose line leaves the
    # diamond's tiles (here the deck lands inside them: every tile the same bytes)
    for name in small:
        old = (tmp_path / "large" / "grid" / name).read_bytes()
        assert same_but_seams(old, (tmp_path / "diamond" / "grid" / name).read_bytes()), name
    assert all(big[name] == digest for name, digest in small.items())
    with_anchors = [
        name
        for name in small
        if CUT_ANCHORS in read_city(tmp_path / "diamond" / "grid" / name).header
    ]
    assert with_anchors, "no shared tile holds a deck cut off the ground"


def test_two_areas_in_either_order(tmp_path: Path) -> None:
    """Scenarios: Two areas in either order; Neighbour baked later; Neighbour area completes
    a seam: a deck from the west area into the east one, the two areas baked into one strip
    folder one way round and the other."""
    grid = shipped_settings(tiles={"mode": "grid"})
    west = area_from_mapping(
        "west",
        {"name": "West", "polygon": [list(PLACE.at(x, y)) for x, y in _square(-2500, -100)]},
    )
    east = area_from_mapping(
        "east",
        {"name": "East", "polygon": [list(PLACE.at(x, y)) for x, y in _square(100, 2500)]},
    )
    rows = rich_rows(PLACE)
    rows["segment"].append(viaduct("s-cross", (-1800, 200), (1800, 200)))
    large = area("both", TOKYO, 6000)
    data = fetched(tmp_path, [large], rows, settings=grid)
    first = tmp_path / "first"
    bake_into(data, "both", west, first, grid)
    alone = hashes(first / "grid", "*_*.city.parquet")
    bake_into(data, "both", east, first, grid)
    after = hashes(first / "grid", "*_*.city.parquet")
    other = tmp_path / "other"
    bake_into(data, "both", east, other, grid)
    bake_into(data, "both", west, other, grid)
    assert after == hashes(other / "grid", "*_*.city.parquet")
    # the west area's edge tile changed only in its header when the east area was baked
    changed = [name for name in alone if alone[name] != after[name]]
    assert changed
    for name in changed:
        assert CUT_ANCHORS in read_city(first / "grid" / name).header
    for name in changed:
        strip = Path(name).parent
        index = json.loads((first / "grid" / strip / "index.json").read_text(encoding="utf-8"))
        by_name = {Path(e["file"]).name: e for e in index["city"]["tiles"]}
        data_now = (first / "grid" / name).read_bytes()
        assert by_name[Path(name).name]["sha256"] == hashlib.sha256(data_now).hexdigest()


def _square(west_m: float, east_m: float) -> list[tuple[float, float]]:
    return [(west_m, -1500), (east_m, -1500), (east_m, 1500), (west_m, 1500)]


TERRAIN = ".terrain.parquet"
GROUND = 500  # the terrain beside the west area: 50 m everywhere, in height units


def terrain_beside(
    baked: Path, the_area: Any, settings: Any, key: str = "gsi-dem5a"
) -> tuple[Path, int, float]:
    """Terrain tiles of one source (`key`) at 50 m beside every city tile of an area in its
    strip, answering their anchors, added to the strip index's terrain part, as a terrain
    bake leaves them: the strip folder, the grid points per tile edge and the spacing."""
    import tomllib

    import numpy as np

    from citybake_cli.anchors import anchor_cells, cell_units, read_anchor_points
    from citybake_cli.areas import area_tiles
    from citybake_cli.terrain_bake import (
        TERRAIN_PART,
        load_source_table,
        part_identity,
        source_entry,
        tile_header,
    )
    from citybake_cli.terrain_settings import terrain_settings_from
    from citybake_cli.tile_set import CITY, relative_tile, strip_folder
    from citymap import terrain_bytes
    from citymap.terrain import tile_points
    from test_terrain_fetch import settings_text

    terrain = terrain_settings_from(tomllib.loads(settings_text("http://127.0.0.1:9")))
    table, _ = load_source_table()
    manifest = {"provider": {"name": "gsi", "version": ""}, "date": "2099-01-02"}
    source = source_entry(table, manifest, key)
    [(grid, cells)] = area_tiles(the_area, settings.tiles, settings.unit_m)
    assert grid.strip is not None
    folder = strip_folder(baked, int(grid.strip))
    k = tile_points(float(grid.size_m), terrain.cell_m)
    unit = cell_units(terrain.cell_m, settings.unit_m)
    entries = []
    for i, j in cells:
        anchors = anchor_cells(read_anchor_points(folder / relative_tile("grid", i, j, CITY)), unit)
        header = tile_header(grid, i, j, terrain, [dict(source)], manifest)
        if anchors:
            header.update(
                anchor_cells=[v for c in anchors for v in c],
                anchor_heights=[GROUND] * (4 * len(anchors)),
                anchor_sources=[1] * (4 * len(anchors)),
            )
        grid_points = np.full((k + 1, k + 1), GROUND, dtype=np.int64)
        data = terrain_bytes(header, grid_points, np.ones_like(grid_points))
        (folder / relative_tile("grid", i, j, TERRAIN)).write_bytes(data)
        entries.append(
            {
                "i": i,
                "j": j,
                "file": relative_tile("grid", i, j, TERRAIN),
                "bytes": len(data),
                "sha256": hashlib.sha256(data).hexdigest(),
                "points": {key: k * k},
                "without_data": 0,
                "credit": header["attribution"],
            }
        )
    index = json.loads((folder / "index.json").read_text(encoding="utf-8"))
    part = index.get(TERRAIN_PART) or {**part_identity(manifest, terrain), "tiles": [], "areas": {}}
    part["tiles"] = [*part["tiles"], *entries]
    part["areas"] = {
        **part["areas"],
        the_area.key: {"name": the_area.name, "box": [0.0, 0.0, 0.0, 0.0]},
    }
    part["attribution"] = "; ".join(dict.fromkeys(e["credit"] for e in part["tiles"]))
    index[TERRAIN_PART] = part
    (folder / "index.json").write_text(json.dumps(index), encoding="utf-8")
    return folder, k, terrain.cell_m


def test_city_bake_brings_the_strips_terrain_up_to_date(tmp_path: Path) -> None:
    """Scenario: Terrain of a neighbour brought up to date: the west area baked with its
    terrain, then the east area's city alone, whose seams give the west edge tile's deck its
    anchor in an east tile without terrain. The west terrain tile beside it answers its city
    tile again: its points from the west terrain where it holds them, without data in the east
    tile; only its header written again, and the strip index gives its new SHA-256."""
    from citybake_cli.anchors import anchor_cells, cell_units, read_anchor_points
    from citymap import read_terrain

    grid = shipped_settings(tiles={"mode": "grid"})
    west = area_from_mapping(
        "west",
        {"name": "West", "polygon": [list(PLACE.at(x, y)) for x, y in _square(-2500, -100)]},
    )
    east = area_from_mapping(
        "east",
        {"name": "East", "polygon": [list(PLACE.at(x, y)) for x, y in _square(100, 2500)]},
    )
    rows = rich_rows(PLACE)
    rows["segment"].append(viaduct("s-cross", (-1800, 200), (1800, 200)))
    data = fetched(tmp_path, [area("both", TOKYO, 6000)], rows, settings=grid)
    baked = tmp_path / "baked"
    bake_into(data, "both", west, baked, grid)
    alone = hashes(baked / "grid", "*_*.city.parquet")
    folder, k, cell_m = terrain_beside(baked, west, grid)
    before = {p.name: p.read_bytes() for p in folder.glob("*" + TERRAIN)}
    bake_into(data, "both", east, baked, grid)
    after = hashes(baked / "grid", "*_*.city.parquet")
    changed = [Path(n).name for n in alone if alone[n] != after[n]]
    assert changed
    unit = cell_units(cell_m, grid.unit_m)
    index = json.loads((folder / "index.json").read_text(encoding="utf-8"))
    by_name = {Path(e["file"]).name: e for e in index["terrain"]["tiles"]}
    without = 0
    for name in changed:
        terrain_name = name.replace(".city.parquet", TERRAIN)
        new = (folder / terrain_name).read_bytes()
        old = before[terrain_name]
        start = len(old) - 8 - int.from_bytes(old[-8:-4], "little")
        assert new[:start] == old[:start]  # only its header written again
        assert by_name[terrain_name]["sha256"] == hashlib.sha256(new).hexdigest()
        header = read_terrain(new).header
        cells = anchor_cells(read_anchor_points(folder / name), unit)
        assert header["anchor_cells"] == [v for c in cells for v in c]
        for n, (i, j) in enumerate(cells):
            holder = f"{i // k}_{j // k}{TERRAIN}"
            points = header["anchor_heights"][4 * n : 4 * n + 4]
            numbers = header["anchor_sources"][4 * n : 4 * n + 4]
            if holder in before:
                assert (points, numbers) == ([GROUND] * 4, [1] * 4)
            else:
                assert (points, numbers) == ([0] * 4, [-1] * 4)  # no terrain baked there
                without += 1
    assert without, "no anchor of the west area lies in the east area's tiles"


def test_source_added_by_an_anchor(tmp_path: Path) -> None:
    """Scenario: Source added by an anchor: the west area's terrain of one source, the east
    area's city and then its terrain of another; the west city baked again fills the west edge
    tile's anchor without data from the east terrain tile, lists the east source with `points`
    0, and the strip's terrain part, its entry and its notice credit that source."""
    from citymap import read_terrain

    grid = shipped_settings(tiles={"mode": "grid"})
    west = area_from_mapping(
        "west",
        {"name": "West", "polygon": [list(PLACE.at(x, y)) for x, y in _square(-2500, -100)]},
    )
    east = area_from_mapping(
        "east",
        {"name": "East", "polygon": [list(PLACE.at(x, y)) for x, y in _square(100, 2500)]},
    )
    rows = rich_rows(PLACE)
    rows["segment"].append(viaduct("s-cross", (-1800, 200), (1800, 200)))
    data = fetched(tmp_path, [area("both", TOKYO, 6000)], rows, settings=grid)
    baked = tmp_path / "baked"
    bake_into(data, "both", west, baked, grid)
    folder, _, _ = terrain_beside(baked, west, grid)
    bake_into(data, "both", east, baked, grid)
    terrain_beside(baked, east, grid, key="gsi-dem10b")
    bake_into(data, "both", west, baked, grid)
    index = json.loads((folder / "index.json").read_text(encoding="utf-8"))
    part = index["terrain"]
    gained = []
    credits = set()
    for entry in part["tiles"]:
        header = read_terrain(folder / entry["file"]).header
        keys = [s["key"] for s in header["sources"]]
        if keys[0] == "gsi-dem5a" and "gsi-dem10b" in keys:
            listed = header["sources"][keys.index("gsi-dem10b")]
            credits.add(listed["credit"])
            assert listed["points"] == 0
            assert keys.index("gsi-dem10b") + 1 in header["anchor_sources"]
            assert entry["points"]["gsi-dem10b"] == 0
            assert entry["credit"] == header["attribution"]
            assert (
                entry["sha256"] == hashlib.sha256((folder / entry["file"]).read_bytes()).hexdigest()
            )
            gained.append(entry["file"])
    assert gained, "no west terrain tile took a point of the east terrain"
    assert credits and all(credit in part["attribution"] for credit in credits)
    notice = (folder / "terrain.NOTICE.txt").read_text(encoding="utf-8")
    assert "- gsi-dem10b:" in notice and "- gsi-dem5a:" in notice


def test_old_set_joins_without_the_field(tmp_path: Path) -> None:
    """A set whose tiles hold no `cut_anchors` (baked before the field existed) joins as it
    did then, without the field."""
    folder, _ = baked_set(tmp_path, {"segment": [viaduct("s-v", (-500, 500), (2600, 500))]})
    index = json.loads((folder / "index.json").read_text(encoding="utf-8"))

    def without_seams(header: dict[str, Any]) -> None:
        for name in (CUT_ANCHORS, ANCHORLESS_ROWS):
            header.pop(name, None)

    for entry in index["city"]["tiles"]:
        path = folder / entry["file"]
        data = rewrite_city(path.read_bytes(), header_change=without_seams)
        path.write_bytes(data)
        entry["bytes"] = len(data)
        entry["sha256"] = hashlib.sha256(data).hexdigest()
    (folder / "index.json").write_text(json.dumps(index), encoding="utf-8")
    table, attribution = load_attribution()
    path, _ = join_area(folder.parent, KEY, "point", table, attribution, log=lambda _: None)
    assert CUT_ANCHORS not in read_city(path).header
