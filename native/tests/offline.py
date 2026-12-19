"""Small, offline end-to-end test. Run after building the release CLI; cases named after the
executable run alone (without the golden and synthetic join checks of `verify`)."""

import hashlib
import json
import os
import subprocess
import sys
import tomllib
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
from byte_parity import compare_files
from compare import compare
from shapely import MultiLineString, MultiPolygon, Polygon

from citybake.errors import CitybakeError
from citybake.tiles.grid import grid_tiles
from citybake_cli.areas import area_from_mapping
from citybake_cli.errors import CliError
from citybake_cli.join import join_area
from citymap import read_city
from citymap.writer import rewrite_header

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tests"))
import tile_bake_fixture as fixture  # noqa: E402


def reject_bad_joins(exe, rs, args):
    published = {p: p.read_bytes() for p in rs.glob("synthetic.*")}
    folder = rs / "synthetic"

    def reject(path, data, message):
        original = path.read_bytes()
        try:
            path.write_bytes(data)
            result = subprocess.run([exe, "join", "synthetic", "--ids", *args], capture_output=True)
            assert result.returncode and message in result.stderr, (message, result.stderr)
            assert all(p.read_bytes() == old for p, old in published.items())
        finally:
            path.write_bytes(original)

    descriptor = folder / "set.json"
    for field, wrong in [
        ("release", "2099-02-01.0"),
        ("settings", {}),
        ("tool", {"version": "unknown"}),
    ]:
        meta = json.loads(descriptor.read_bytes())
        meta["city"][field] = wrong
        reject(descriptor, json.dumps(meta).encode(), f"set {field}".encode())

    tile = next((folder / "tiles").glob("*.city.parquet"))
    reject(
        tile,
        rewrite_header(tile.read_bytes(), {"tool": {"version": "unknown"}}),
        b"unsupported tool",
    )
    for ids in (folder / "tiles").glob("*.ids.tsv"):
        lines = ids.read_bytes().splitlines(keepends=True)
        for i in range(1, len(lines) - 1):
            if lines[i].split(b"\t")[0] == lines[i + 1].split(b"\t")[0]:
                break
        else:
            continue
        reject(ids, b"broken\n" + b"".join(lines[1:]), b"header")
        reject(ids, b"".join(lines[:-1]), b"missing id")
        reject(
            ids,
            b"".join(lines).replace(lines[1], lines[1].rstrip() + b"\textra\n"),
            b"extra id fields",
        )
        reject(ids, b"".join(lines) + lines[1], b"extra ids")
        reject(ids, b"".join(lines).replace(lines[1], b"junk\t" + lines[1]), b"id layer")
        lines[i], lines[i + 1] = lines[i + 1], lines[i]
        reject(ids, b"".join(lines), b"id index")
        sources = ids.with_name(ids.name.replace(".ids.tsv", ".sources.parquet"))
        table = pq.read_table(sources)
        order = list(range(len(table)))
        order[i - 1], order[i] = order[i], order[i - 1]
        tmp = rs.parent / "swapped.parquet"
        pq.write_table(table.take(order), tmp, row_group_size=1)
        reject(sources, tmp.read_bytes(), b"source key")
        pq.write_table(table.slice(0, len(table) - 1), tmp)
        reject(sources, tmp.read_bytes(), b"missing sources")
        return
    raise AssertionError("fixture lacks a same-layer pair")


def verify(exe, root):
    for pattern in ("*.city.parquet", "*.terrain.parquet"):
        for p in (ROOT / "testdata/golden").glob(pattern):
            assert subprocess.check_output([exe, "load", p]) == p.read_bytes(), p

    area = fixture.area("synthetic", fixture.TOKYO, 4000.0)
    data = fixture.fetched(root, [area], fixture.rich_rows(fixture.Place()))
    (root / "synthetic.toml").write_text(
        f'name = "synthetic"\nanchor = {json.dumps(fixture.TOKYO)}\nsize_m = [4000, 4000]\n',
        encoding="utf8",
    )
    for size in (500, 1000, 2000):
        options = {"size_m": size, "chunk": 2}
        config = fixture.settings_file(
            root / "bake.toml",
            tiles=options,
            format={"block_m": 2000},
            buildings={"floor_height_m": 3},
            heights={"low_bridge_m": 3},
            walls={"wall_m": 2},
            tolerance_m={"segments": 1},
            **{"buildings.class_height_m": {"house": 6}},
        )
        py, rs = root / f"reference-{size}", root / f"native-{size}"
        fixture.bake_into(
            data, area.key, area, py, fixture.shipped_settings(tiles=options), write_ids=True
        )
        args = ["--data-dir", data, "--areas-dir", root, "--settings", config, "--baked-dir", rs]
        subprocess.run(
            [exe, "bake", area.key, "--ids", "--workers", "2", *args],
            check=True,
            stdout=subprocess.DEVNULL,
        )
        stats = compare(py, rs)
        print(size, stats)
        assert not stats["header_differences"] and not stats["sidecar_differences"]
        assert all(
            not s.get("python_only") and not s.get("rust_only") for s in stats["layers"].values()
        )
        subprocess.run([exe, "join", area.key, "--ids", *args], check=True)
        join_area(
            py,
            area.key,
            "point",
            *fixture.load_attribution(),
            tool_source=fixture.shipped_settings().tool_source,
            write_ids=True,
            log=lambda _: None,
        )
        assert compare_files(py, rs)["city.parquet"] == stats["tiles"] + 1
        assert (rs / "synthetic.ids.tsv").exists()
        joined = rs / "synthetic.city.parquet"
        assert read_city(joined).header["layers"]["segments"] == 2
        if size == 1000:
            reject_bad_joins(exe, rs, args)
        fixture.settings_file(config, tiles=options, output={"join": True, "keep_tiles": False})
        subprocess.run([exe, "bake", area.key, *args], check=True, stdout=subprocess.DEVNULL)
        assert not (rs / "synthetic.ids.tsv").exists()
        assert not list(rs.rglob("*.sources.parquet"))
        no_ids = root / f"no-ids-{size}"
        fixture.bake_into(data, area.key, area, no_ids, fixture.shipped_settings(tiles=options))
        join_area(
            no_ids,
            area.key,
            "point",
            *fixture.load_attribution(),
            tool_source=fixture.shipped_settings().tool_source,
            log=lambda _: None,
        )
        for suffix in ("city.parquet", "NOTICE.txt"):
            path = f"synthetic.{suffix}"
            assert (rs / path).read_bytes() == (no_ids / path).read_bytes(), path
        before = joined.read_bytes()
        manifest = next((data / "raw" / area.key).glob("*/manifest.json"))
        original = manifest.read_bytes()
        bad = json.loads(original)
        bad["types"]["building"]["sha256"] = "0" * 64
        manifest.write_text(json.dumps(bad), encoding="utf8")
        result = subprocess.run([exe, "bake", area.key, *args], capture_output=True, check=False)
        assert result.returncode and b"SHA-256" in result.stderr
        assert before == joined.read_bytes()
        manifest.write_bytes(original)


def baked_ids(folder):
    """Every identifier the id files under a baked folder name."""
    return {
        line.split("\t")[2]
        for path in folder.rglob("*.ids.tsv")
        for line in path.read_text(encoding="utf8").splitlines()[1:]
    }


def wide_chunk(exe, root):
    """A grid set of one chunk of 8 x 8 tiles of 4 km, 32 km wide across the central
    meridian of strip 8 at 47° N, with a building, a tree and a crossing 2 to 9 m south of the
    middle of the chunk's north edge. A box from the rectangle's four corners ends some 20 m
    short of that point in degrees: more than the read margin of 10 m."""
    strip, size = 8, 4000.0
    place = fixture.Place((strip + 0.5, 0.0))  # the strip's system: origin on the equator
    _, y = place.tm.forward([strip + 0.5], [47.0])
    j0 = int(y[0] // size) - 4
    north = (j0 + 8) * size
    tiles = [[strip, i, j] for i in range(-4, 4) for j in range(j0, j0 + 8)]
    rows = {
        "building": [
            {
                "id": "b-edge",
                "geometry": place.rect(-3.5, north - 9, 3.5, north - 2),
                "sources": fixture.source(record="b-edge"),
            }
        ],
        "land": [
            {
                "id": "t-edge",
                "geometry": place.point(10, north - 5),
                "subtype": "tree",
                "sources": fixture.source(record="t-edge"),
            }
        ],
        "infrastructure": [
            {
                "id": "rp-edge",
                "geometry": place.point(-10, north - 5),
                "subtype": "transportation",
                "class": "crossing",
                "sources": fixture.source(record="rp-edge"),
            }
        ],
    }
    options = {"mode": "grid", "size_m": size, "chunk": 8}
    settings = fixture.shipped_settings(tiles=options)
    area = fixture.area_from_mapping("wide", {"name": "wide", "tiles": tiles})
    data = fixture.fetched(root, [area], rows, settings=settings)
    areas = fixture.write_area(root / "wide-areas", "wide", f"tiles = {json.dumps(tiles)}\n")
    config = fixture.settings_file(root / "wide.toml", tiles=options)
    py, rs = root / "wide-reference", root / "wide-native"
    fixture.bake_into(data, area.key, area, py, settings, write_ids=True)
    args = ["--data-dir", data, "--areas-dir", areas, "--settings", config, "--baked-dir", rs]
    subprocess.run([exe, "bake", area.key, "--ids", *args], check=True, stdout=subprocess.DEVNULL)
    edge = {"b-edge", "t-edge", "rp-edge"}
    held = {"reference": edge & baked_ids(py), "native": edge & baked_ids(rs)}
    print("wide chunk: objects at the north edge held", {k: sorted(v) for k, v in held.items()})
    assert held["reference"] == held["native"] == edge
    print("wide chunk files equal:", compare_files(py, rs))


def paired(exe, root, name, rows, tables, extra_toml=""):
    """Bake a synthetic area of 4 x 4 tiles around Tokyo's anchor with both bakers, the
    shipped settings with `tables` over them (and `extra_toml` appended to the native's
    file); return the two folders and the native process."""
    area = fixture.area(name, fixture.TOKYO, 4000.0)
    settings = fixture.shipped_settings(**tables)
    data = fixture.fetched(root / name, [area], rows, settings=settings)
    areas = fixture.write_area(
        root / name / "areas",
        name,
        f"anchor = {json.dumps(fixture.TOKYO)}\nsize_m = [4000, 4000]\n",
    )
    config = fixture.settings_file(root / name / "bake.toml", **tables)
    if extra_toml:
        config.write_text(config.read_text(encoding="utf8") + extra_toml, encoding="utf8")
    py, rs = root / name / "reference", root / name / "native"
    try:
        fixture.bake_into(data, area.key, area, py, settings, write_ids=True)
        error = None
    except CitybakeError as stop:
        error = stop
    args = ["--data-dir", data, "--areas-dir", areas, "--settings", config, "--baked-dir", rs]
    native = subprocess.run([exe, "bake", area.key, "--ids", *args], capture_output=True)
    return py, rs, error, native


def infrastructure_order(exe, root):
    """Infrastructure types listed in another order than the type table, one of them twice:
    the native header, set descriptor and notice hold them as the reference does."""
    p = fixture.Place()
    rows = fixture.rich_rows(p)
    rows["infrastructure"] += [
        {
            "id": "i-power",
            "geometry": p.line((-600, 800), (600, 900)),
            "subtype": "power",
            "class": "minor_line",
            "sources": fixture.source(record="i-power"),
        },
        {
            "id": "i-tower",
            "geometry": p.point(250, -250),
            "subtype": "tower",
            "class": "observation",
            "sources": fixture.source(record="i-tower"),
        },
    ]
    types = ["tower", "power", "tower"]
    py, rs, error, native = paired(
        exe,
        root,
        "infra",
        rows,
        {"infrastructure": {"types": types}},
        f"\n[infrastructure]\ntypes = {json.dumps(types)}\n",
    )
    assert error is None and native.returncode == 0, (error, native.stderr)
    tile = next((py / "infra" / "tiles").glob("*.city.parquet"))
    assert read_city(tile).header["settings"]["infrastructure"]["types"] == ["power", "tower"]
    print("infrastructure types in another order, files equal:", compare_files(py, rs))


def coordinate_range(exe, root):
    """A grid tile at 47° N with a unit of 0.001 m: its northing is over 2^29 units, and both
    bakers stop before they cut, naming the range, and write no tile."""
    strip, size = 8, 1000.0
    place = fixture.Place((strip + 0.5, 0.0))
    _, y = place.tm.forward([strip + 0.5], [47.0])
    j = int(y[0] // size)
    tiles = [[strip, 0, j]]
    rows = {
        "building": [
            {
                "id": "b-far",
                "geometry": place.rect(400, j * size + 400, 420, j * size + 420),
                "sources": fixture.source(record="b-far"),
            }
        ]
    }
    options = {"mode": "grid", "size_m": size}
    settings = fixture.shipped_settings(tiles=options, format={"unit_m": 0.001})
    area = fixture.area_from_mapping("far", {"name": "far", "tiles": tiles})
    data = fixture.fetched(root / "far", [area], rows, settings=settings)
    areas = fixture.write_area(root / "far" / "areas", "far", f"tiles = {json.dumps(tiles)}\n")
    config = fixture.settings_file(
        root / "far" / "bake.toml", tiles=options, format={"unit_m": 0.001}
    )
    py, rs = root / "far" / "reference", root / "far" / "native"
    try:
        fixture.bake_into(data, area.key, area, py, settings)
    except CitybakeError as error:
        stopped = str(error)
    else:
        raise AssertionError("the reference baked a tile past the cut's range")
    args = ["--data-dir", data, "--areas-dir", areas, "--settings", config, "--baked-dir", rs]
    native = subprocess.run([exe, "bake", area.key, *args], capture_output=True)
    print("coordinate range:", stopped, "|", native.stderr.decode().strip())
    limit = "within +-536870912 units"
    assert limit in stopped and native.returncode == 1 and limit.encode() in native.stderr
    assert not list(py.rglob("*.city.parquet")) and not list(rs.rglob("*.city.parquet"))


def edges_along_one_line(exe, root):
    """A level-1 road drawn on a level-0 railway over one edge of 200 m crosses it: the deck
    is raised to 7.5 m (rail clearance 6 m and deck 1.5 m) at an end of the stretch. A
    level-1 road 5 m beside another railway crosses nothing and keeps 6.5 m."""
    p = fixture.Place()

    def rail(identifier, y):
        # one edge from x = 200 to 400: the road on it takes the same points in degrees, so
        # that both project to the same edge, and no other edge of the rail meets the road
        return {
            "id": identifier,
            "geometry": p.line((200, y), (400, y)),
            "subtype": "rail",
            "class": "standard_gauge",
            "sources": fixture.source(record=identifier),
        }

    level = [{"value": 1, "between": None}]
    rows = {
        "segment": [
            rail("r-under", 300),
            fixture.road("s-on", p.line((200, 300), (400, 300)), level_rules=level),
            rail("r-beside", 600),
            fixture.road("s-beside", p.line((200, 605), (400, 605)), level_rules=level),
        ]
    }
    py, rs, error, native = paired(exe, root, "along", rows, {})
    assert error is None and native.returncode == 0, (error, native.stderr)

    def heights(folder):
        out = {}
        for ids in (folder / "along" / "tiles").glob("*.ids.tsv"):
            city = read_city(ids.with_name(ids.name.replace(".ids.tsv", ".city.parquet")))
            for line in ids.read_text(encoding="utf8").splitlines()[1:]:
                layer, number, identifier = line.split("\t")
                if layer == "segments" and identifier.startswith("s-"):
                    zs = city.layers["segments"].lists["zs"].of(int(number))
                    out.setdefault(identifier, []).extend(zs.tolist())
        return out

    found = {"reference": heights(py), "native": heights(rs)}
    print("edges along one line, heights in dm:", found)
    for zs in found.values():
        assert max(zs["s-on"]) == 75 and zs["s-on"].index(75) in (0, len(zs["s-on"]) - 1)
        assert max(zs["s-beside"]) == 65
    print("edges along one line, files equal:", compare_files(py, rs))


def fold_tiles(root):
    """Tiles of 1 km of the reference around Tokyo's anchor, with the road graph: a road that
    goes east over the border x = 0 and comes back (three pieces: west, east, west) and a park
    across that border (two pieces). Return the baked folder, the area and the join's
    arguments of the native baker."""
    p = fixture.Place()
    rows = {
        "segment": [
            fixture.road(
                "s-fold",
                p.line((-100, 300), (40, 300), (40, 320), (-100, 320)),
                links=[("c1", 0.0), ("c2", 1.0)],
            )
        ],
        "land_use": [
            {
                "id": "lu-across",
                "geometry": p.rect(-200, 500, 200, 600),
                "subtype": "park",
                "class": "park",
                "sources": fixture.source(record="lu-across"),
            }
        ],
    }
    tables = {"tiles": {"size_m": 1000.0}}
    area = fixture.area("fold", fixture.TOKYO, 4000.0)
    settings = fixture.shipped_settings(**tables, segments={"graph": True})
    data = fixture.fetched(root, [area], rows, settings=settings)
    areas = fixture.write_area(
        root / "areas", "fold", f"anchor = {json.dumps(fixture.TOKYO)}\nsize_m = [4000, 4000]\n"
    )
    config = fixture.settings_file(root / "bake.toml", **tables)
    baked = root / "tiles"
    fixture.bake_into(data, area.key, area, baked, settings, write_ids=True)
    args = ["--data-dir", data, "--areas-dir", areas, "--settings", config]
    return baked, args


def rows_of(folder, layer, identifier):
    """Per tile file holding pieces of `identifier`, their row numbers in `layer`."""
    found = {}
    for ids in sorted((folder / "fold" / "tiles").glob("*.ids.tsv")):
        for line in ids.read_text(encoding="utf8").splitlines()[1:]:
            name, number, ident = line.split("\t")
            if name == layer and ident == identifier:
                city = ids.with_name(ids.name.replace(".ids.tsv", ".city.parquet"))
                found.setdefault(city, []).append(int(number))
    return found


def edit_tile(path, layer, change):
    """Write a city tile again with `change` applied to one of its layers."""
    from dataclasses import replace

    from citymap.writer import city_bytes

    city = read_city(path)
    layers = dict(city.layers)
    layers[layer] = change(layers[layer], replace)
    header = {k: v for k, v in city.header.items() if k not in ("row_groups", "format")}
    path.write_bytes(
        city_bytes(header, list(layers.values()), city.header["settings"]["zstd_level"])
    )


def joined_by_both(exe, root, name, base, args, edit):
    """The reference's tiles of `base` edited by `edit` in two copies, joined by each baker;
    the two folders, the reference's stop (or None) and the native process."""
    import shutil

    folders = {}
    for code in ("reference", "native"):
        folders[code] = root / name / code
        shutil.copytree(base, folders[code])
        edit(folders[code])
    py, rs = folders["reference"], folders["native"]
    try:
        join_area(
            py,
            "fold",
            "point",
            *fixture.load_attribution(),
            tool_source=fixture.shipped_settings().tool_source,
            write_ids=True,
            log=lambda _: None,
        )
        error = None
    except (CitybakeError, CliError) as stop:
        error = stop
    native = subprocess.run(
        [exe, "join", "fold", "--ids", *args, "--baked-dir", rs], capture_output=True
    )
    return py, rs, error, native


def segment_rows(folder):
    joined = read_city(folder / "fold.city.parquet")
    return joined.layers["segments"].feature_count


def equal_distance(exe, root):
    """The road's pieces east and back west given the same start distance: the reference
    puts first the one the line goes on with and joins the road as one row."""
    base, args = fold_tiles(root / "base")

    def edit(folder):
        for path, rows in rows_of(folder, "segments", "s-fold").items():
            west = read_city(path).layers["segments"]
            if len(rows) == 2:  # the west tile: the first and the last piece
                starts = west.columns["piece_start_dm"]
                back = max(rows, key=lambda r: int(starts[r]))
                east = next(p for p in rows_of(folder, "segments", "s-fold") if p != path)
                east_start = read_city(east).layers["segments"].columns["piece_start_dm"]
                [r_east] = rows_of(folder, "segments", "s-fold")[east]

                def change(layer, replace, back=back, value=east_start[r_east]):
                    columns = dict(layer.columns)
                    values = columns["piece_start_dm"].copy()
                    values[back] = value
                    columns["piece_start_dm"] = values
                    return replace(layer, columns=columns)

                edit_tile(path, "segments", change)

    py, rs, error, native = joined_by_both(exe, root, "equal", base, args, edit)
    print("equal distance:", error, "|", native.returncode, native.stderr.decode().strip())
    assert error is None and native.returncode == 0
    counts = {"reference": segment_rows(py), "native": segment_rows(rs)}
    print("equal distance: joined segment rows", counts)
    print("equal distance, files equal:", compare_files(py, rs))


def two_nodes(exe, root):
    """A second, different node on the first vertex of the road's first piece. Nodes on a
    tile border take their identity from their place, so two tiles give one node for a joint
    vertex; and a tile cannot hold two nodes on one vertex: both bakers refuse the edited tile
    when they read it, and write no joined file."""
    base, args = fold_tiles(root / "base")

    def edit(folder):
        for path, rows in rows_of(folder, "segments", "s-fold").items():
            if len(rows) != 2:
                continue
            layer = read_city(path).layers["segments"]
            first = min(rows, key=lambda r: int(layer.columns["piece_start_dm"][r]))

            def change(layer, replace, first=first):
                from citymap.types import ListValues

                lists = dict(layer.lists)
                vertex, node = lists["node_vertex"], lists["node"]
                vs, ns, counts = [], [], []
                for r in range(layer.feature_count):
                    v = list(vertex.of(r))
                    n = list(node.of(r))
                    if r == first:
                        v, n = [0, *v], [int(max(node.values)) + 1, *n]
                    vs += v
                    ns += n
                    counts.append(len(v))
                offsets = np.concatenate([[0], np.cumsum(counts)]).astype(np.int64)
                lists["node_vertex"] = ListValues(offsets, np.array(vs, dtype=np.int64))
                lists["node"] = ListValues(offsets.copy(), np.array(ns, dtype=np.int64))
                return replace(layer, lists=lists)

            edit_tile(path, "segments", change)

    py, rs, error, native = joined_by_both(exe, root, "nodes", base, args, edit)
    stopped = native.stderr.decode().strip()
    print("two nodes:", error, "|", native.returncode, stopped)
    refused = "a feature's node vertices are not in increasing order"
    assert error is not None and refused in str(error)
    assert native.returncode and refused in stopped
    assert not (py / "fold.city.parquet").exists() and not (rs / "fold.city.parquet").exists()


def part_without_area(exe, root):
    """The park's east piece drawn without area (its four points on the border x = 0): the
    group to merge holds a part without area."""
    base, args = fold_tiles(root / "base")

    def edit(folder):
        for path, rows in rows_of(folder, "land_use", "lu-across").items():
            layer = read_city(path).layers["land_use"]
            if int(np.asarray(layer.x)[layer.vertex_offsets[layer.part_offsets[rows[0]]]]) < 0:
                continue  # the west piece stays

            def change(layer, replace, row=rows[0]):
                x = np.asarray(layer.x).copy()
                y = np.asarray(layer.y).copy()
                part = int(layer.part_offsets[row])
                a, b = int(layer.vertex_offsets[part]), int(layer.vertex_offsets[part + 1])
                low, high = int(y[a:b].min()), int(y[a:b].max())
                x[a:b] = 0
                y[a:b] = np.linspace(low, high, b - a).round().astype(y.dtype)
                return replace(layer, x=x, y=y)

            edit_tile(path, "land_use", change)

    py, rs, error, native = joined_by_both(exe, root, "area", base, args, edit)
    print("part without area:", error, "|", native.returncode, native.stderr.decode().strip())
    assert error is None and native.returncode == 0
    print("part without area, files equal:", compare_files(py, rs))


def block_edge(exe, root):
    """A join asked for with blocks of 1 500 m over tiles of 1 000 m: both bakers stop
    naming block_m before reading the fetch (there is none), and write nothing."""
    tables = {"tiles": {"size_m": 1000.0}, "format": {"block_m": 1500.0}, "output": {"join": True}}
    config = fixture.settings_file(root / "bake.toml", **tables)
    areas = fixture.write_area(
        root / "areas", "edge", f"anchor = {json.dumps(fixture.TOKYO)}\nsize_m = [2000, 2000]\n"
    )
    found = {}
    for code, command in (
        ("reference", [sys.executable, "-m", "citybake_cli"]),
        ("native", [str(exe)]),
    ):
        baked = root / code
        p = subprocess.run(
            [*command, "bake", "edge", "--settings", config, "--areas-dir", areas,
             "--data-dir", root / "no-fetch", "--baked-dir", baked],
            capture_output=True, encoding="utf-8", errors="replace", cwd=ROOT,
        )  # fmt: skip
        found[code] = (p.returncode, (p.stderr.strip().splitlines() or [""])[-1])
        assert not baked.exists() or not any(baked.rglob("*")), code
    print("block edge:", found)
    for code, (status, line) in found.items():
        assert status and "block_m" in line, (code, line)


def grid_without_terrain(exe, root):
    """A grid whose set.json has a terrain part, an area of two tiles there without terrain
    tiles: both bakers join its city alone, to equal files."""
    from citybake_cli.join import run_join

    strip, size = 8, 1000.0
    place = fixture.Place((strip + 0.5, 0.0))
    _, y = place.tm.forward([strip + 0.5], [47.0])
    j = int(y[0] // size)
    tiles = [[strip, 0, j], [strip, 1, j]]
    rows = {
        "building": [
            {
                "id": "b-across",
                "geometry": place.rect(900, j * size + 400, 1100, j * size + 420),
                "sources": fixture.source(record="b-across"),
            }
        ]
    }
    options = {"mode": "grid", "size_m": size}
    settings = fixture.shipped_settings(tiles=options)
    area = fixture.area_from_mapping("near", {"name": "near", "tiles": tiles})
    data = fixture.fetched(root, [area], rows, settings=settings)
    areas = fixture.write_area(root / "areas", "near", f"tiles = {json.dumps(tiles)}\n")
    config = fixture.settings_file(root / "bake.toml", tiles=options)
    py, rs = root / "reference", root / "native"
    fixture.bake_into(data, area.key, area, py, settings)
    args = ["--data-dir", data, "--areas-dir", areas, "--settings", config, "--baked-dir", rs]
    subprocess.run([exe, "bake", area.key, *args], check=True, stdout=subprocess.DEVNULL)
    from citymap.writer import file_header

    terrain, _ = file_header(
        (ROOT / "testdata/golden/tile_west.terrain.parquet").read_bytes(), b"cityterrain"
    )
    part = {k: terrain[k] for k in ("cell_m", "height_unit_m", "settings", "provider", "tool")}
    for folder in (py, rs):
        [descriptor] = folder.rglob("set.json")
        meta = json.loads(descriptor.read_text(encoding="utf8"))
        meta["terrain"] = part
        descriptor.write_text(json.dumps(meta, indent=1), encoding="utf8")
    run_join("near", data, config, baked_dir=py, areas_dir=areas, log=lambda _: None)
    native = subprocess.run([exe, "join", "near", *args], capture_output=True)
    print("grid without terrain:", native.returncode, native.stderr.decode().strip())
    assert native.returncode == 0 and (rs / "near.city.parquet").is_file()
    print("grid without terrain, files equal:", compare_files(py, rs))


JOIN_CASES = (equal_distance, two_nodes, part_without_area, block_edge, grid_without_terrain)


def segment_zs(folder, name):
    """Heights in decimetres of every segment row of a paired bake, by identifier."""
    out = {}
    for ids in (folder / name / "tiles").glob("*.ids.tsv"):
        city = read_city(ids.with_name(ids.name.replace(".ids.tsv", ".city.parquet")))
        for line in ids.read_text(encoding="utf8").splitlines()[1:]:
            layer, number, identifier = line.split("\t")
            if layer == "segments":
                zs = city.layers["segments"].lists["zs"].of(int(number))
                out.setdefault(identifier, []).append(zs.tolist())
    return out


def segments_paired(exe, root, name, rows, heights=None):
    """Bake `rows` with both bakers, `heights` over the shipped `[heights]`; both bake and
    every file but the reports is equal. Returns the two folders."""
    tables = {"heights": heights} if heights else {}
    py, rs, error, native = paired(exe, root, name, rows, tables)
    assert error is None and native.returncode == 0, (error, native.stderr.decode())
    print(f"{name}: files equal:", compare_files(py, rs))
    return py, rs


def light_deck(exe, root):
    """`light_deck_thickness_m` as thick as `deck_thickness_m`: a footbridge over a railway
    counts as a heavy line in both bakers and has the same heights."""
    p = fixture.Place()
    rows = {
        "segment": [
            {
                "id": "r-under",
                "geometry": p.line((300, 0), (300, 600)),
                "subtype": "rail",
                "class": "standard_gauge",
                "sources": fixture.source(record="r-under"),
            },
            fixture.road(
                "s-foot",
                p.line((0, 300), (600, 300)),
                cls="footway",
                road_flags=[{"values": ["is_bridge"], "between": [0.3, 0.7]}],
                level_rules=[{"value": 1, "between": [0.3, 0.7]}],
            ),
        ]
    }
    py, rs = segments_paired(exe, root, "light", rows, {"light_deck_thickness_m": 1.5})
    found = {"reference": segment_zs(py, "light"), "native": segment_zs(rs, "light")}
    print("light deck, footbridge heights in dm:", {k: v["s-foot"] for k, v in found.items()})
    assert found["reference"]["s-foot"] == found["native"]["s-foot"]


def low_bridge_zero(exe, root):
    """`low_bridge_m = 0`: both bakers bake a bridge without a level, to equal files."""
    p = fixture.Place()
    bridge = [{"values": ["is_bridge"], "between": [0.3, 0.7]}]
    rows = {"segment": [fixture.road("s-low", p.line((0, 300), (600, 300)), road_flags=bridge)]}
    segments_paired(exe, root, "lowbridge", rows, {"low_bridge_m": 0})


def two_parts(exe, root):
    """A raw segment of two lines: neither baker writes a row for it."""
    p = fixture.Place()
    two = MultiLineString([p.line((0, 300), (200, 300)), p.line((300, 300), (500, 300))])
    rows = {
        "segment": [
            fixture.road("s-two", two),
            fixture.road("s-one", p.line((0, 600), (500, 600))),
        ]
    }
    py, rs = segments_paired(exe, root, "parts", rows)
    held = {"reference": baked_ids(py), "native": baked_ids(rs)}
    print("two parts, segments held:", {k: sorted(v) for k, v in held.items()})
    assert all("s-two" not in v and "s-one" in v for v in held.values())


def three_numbers(exe, root):
    """A width rule whose stretch holds three numbers: both bakers drop the rule."""
    p = fixture.Place()
    widths = [{"value": 9.0, "between": [0.0, 0.5, 1.0]}, {"value": 4.0, "between": None}]
    rows = {"segment": [fixture.road("s-wide", p.line((0, 300), (600, 300)), width_rules=widths)]}
    segments_paired(exe, root, "stretch", rows)


def links(exe, root):
    """`is_link` on a motorway with a subclass outside the table (not a link in the
    reference) and on a motorway without a subclass whose flag entry has an empty stretch (a
    link in the reference): both bakers write the same subclass."""
    p = fixture.Place()
    whole = [{"values": ["is_link"], "between": None}]
    empty = [{"values": ["is_link"], "between": [0.4, 0.4]}]
    rows = {
        "segment": [
            fixture.road(
                "s-named",
                p.line((0, 300), (600, 300)),
                cls="motorway",
                subclass="no_such_subclass",
                road_flags=whole,
            ),
            fixture.road("s-empty", p.line((0, 600), (600, 600)), cls="motorway", road_flags=empty),
        ]
    }
    segments_paired(exe, root, "links", rows)


def long_hump(exe, root):
    """A level-1 deck 5 km long, its vertices off whole units, crossing a railway: the hump
    and its knees lie at the same coordinates in both bakers' tiles."""
    p = fixture.Place()
    deck = p.line((-2500.0137, -300.0291), (-1234.5678, -299.9817), (2499.9871, -300.0473))
    rows = {
        "segment": [
            {
                "id": "r-cross",
                "geometry": p.line((123.4567, -800.0), (123.4567, 200.0)),
                "subtype": "rail",
                "class": "standard_gauge",
                "sources": fixture.source(record="r-cross"),
            },
            fixture.road("s-long", deck, level_rules=[{"value": 1, "between": None}]),
        ]
    }
    py, rs = segments_paired(exe, root, "hump", rows)
    found = {"reference": segment_zs(py, "hump"), "native": segment_zs(rs, "hump")}
    tops = {k: max(max(zs) for zs in v["s-long"]) for k, v in found.items()}
    print("long hump, highest point of the deck in dm:", tops)
    assert found["reference"]["s-long"] == found["native"]["s-long"] and tops["native"] == 75


def small_loop(exe, root):
    """A closed service road 2 m across at the shipped tolerance of 1 m: both bakers write
    the same row."""
    p = fixture.Place()
    ring = [(500, 500), (500.3, 500.67), (501, 500.95), (501.7, 500.67), (502, 500)]
    ring += [(501.7, 499.33), (501, 499.05), (500.3, 499.33), (500, 500)]
    rows = {"segment": [fixture.road("s-loop", p.line(*ring), cls="service")]}
    py, rs = segments_paired(exe, root, "loop", rows)
    held = {"reference": baked_ids(py), "native": baked_ids(rs)}
    print("small loop, segments held:", {k: sorted(v) for k, v in held.items()})
    assert held["reference"] == held["native"]


SEGMENT_CASES = (light_deck, low_bridge_zero, two_parts, three_numbers, links, long_hump)
SEGMENT_CASES += (small_loop,)


def layers_paired(exe, root, name, rows, tables=None):
    """Bake `rows` with both bakers, `tables` over the shipped settings; both bake and every
    file but the reports is equal."""
    py, rs, error, native = paired(exe, root, name, rows, tables or {})
    assert error is None and native.returncode == 0, (error, native.stderr.decode())
    print(f"{name}: files equal:", compare_files(py, rs))


def crossing_markings(exe, root):
    """A crossing marked `dashes:x` (the reference's "other"), one marked `yes:left` (also
    "other") and one whose `crossing` is not listed beside a `crossing_ref` of zebra (the
    reference's "unknown"): both bakers write the same markings."""
    p = fixture.Place()

    def crossing(identifier, x, tags):
        return {
            "id": identifier,
            "geometry": p.point(x, 300),
            "subtype": "transportation",
            "class": "crossing",
            "source_tags": tags,
            "sources": fixture.source(record=identifier),
        }

    rows = {
        "infrastructure": [
            crossing("c-dashes", 100, {"crossing:markings": "dashes:x"}),
            crossing("c-yes", 200, {"crossing:markings": "yes:left"}),
            crossing("c-informal", 300, {"crossing": "informal", "crossing_ref": "zebra"}),
        ]
    }
    layers_paired(exe, root, "markings", rows)


def first_dataset(exe, root):
    """A building whose first source entry names no dataset, its second OpenStreetMap: both
    bakers write the same sources file."""
    p = fixture.Place()
    entries = [{**fixture.source(record="b-first")[0], "dataset": None}]
    entries += fixture.source(record="b-first")
    rows = {
        "building": [{"id": "b-first", "geometry": p.rect(100, 100, 120, 120), "sources": entries}]
    }
    layers_paired(exe, root, "firstset", rows)


def piece_distances(exe, root):
    """A wall and a river of three parts, the second 50 m off the line and going 0.36 m out and
    back (simplification leaves one point of it, so the bake drops it), cut at the tile border
    x = 0 in their third part: the pieces start at the same distances in both bakers' tiles."""
    p = fixture.Place()

    def three(y):
        return MultiLineString(
            [
                p.line((-900, y), (-600, y)),
                p.line((-500, y + 50), (-499.7, y + 50.2), (-500, y + 50)),
                p.line((-400, y), (400, y + 30)),
            ]
        )

    rows = {
        "infrastructure": [
            {
                "id": "i-wall3",
                "geometry": three(-500),
                "subtype": "barrier",
                "class": "wall",
                "sources": fixture.source(record="i-wall3"),
            }
        ],
        "water": [
            {
                "id": "w-river3",
                "geometry": three(-700),
                "subtype": "river",
                "class": "river",
                "sources": fixture.source(record="w-river3"),
            }
        ],
    }
    layers_paired(exe, root, "pieces", rows)


def bowtie_building(exe, root):
    """A building whose outline crosses itself, baked with `min_area_m2 = 0`: both bakers
    treat it alike."""
    p = fixture.Place()
    ring = [p.at(100, 100), p.at(130, 130), p.at(130, 100), p.at(100, 130), p.at(100, 100)]
    rows = {
        "building": [
            {"id": "b-bowtie", "geometry": Polygon(ring), "sources": fixture.source(record="b-bt")},
            {"id": "b-plain", "geometry": p.rect(200, 100, 220, 120), "sources": fixture.source()},
        ]
    }
    layers_paired(exe, root, "bowtie", rows, {"buildings": {"min_area_m2": 0}})


def split_part(exe, root):
    """A building of two parts, one of them 30 x 10 m with a notch from the north whose tip
    stops 0.15 m above a dip of 0.25 m in the south side: simplification at 0.3 m drops the
    dip, the notch then crosses the south side and the part splits in two. Both bakers write
    the same building."""
    p = fixture.Place()
    notch = [(100, 100.5), (115, 100.25), (130, 100.5), (130, 110), (115.5, 110)]
    notch += [(115, 100.4), (114.5, 110), (100, 110), (100, 100.5)]
    dumbbell = Polygon([p.at(x, y) for x, y in notch])
    shape = MultiPolygon([p.rect(200, 100, 220, 120), dumbbell])
    rows = {"building": [{"id": "b-neck", "geometry": shape, "sources": fixture.source()}]}
    layers_paired(exe, root, "split", rows)


def native_tiles(root, runs):
    """The tiles the native baker lists (its `grids`, through the ignored test
    `outline_tiles`) for each `{"key", "area", "settings"}` of `runs`, in their order."""
    request, listing = root / "areas.json", root / "area-tiles.json"
    request.write_text(json.dumps(runs), encoding="utf8")
    env = {**os.environ, "CITYBAKE_OUTLINE_AREA": str(request)}
    env["CITYBAKE_OUTLINE_TILES"] = str(listing)
    cargo = ["cargo", "test", "--locked", "--release", "--lib", "outline_tiles", "--"]
    subprocess.run([*cargo, "--ignored", "--exact", "tests::outline_tiles"], check=True, env=env)
    found = json.loads(listing.read_text(encoding="utf8"))
    return [found[run["key"]] for run in runs]


def outline_across_strips(exe, root):
    """An outline 1 000 km from south to north (40° to 49° N) across strips 8, 9 and 10: the
    tiles the reference lists for it (`grid_tiles`) and those the native baker lists (its
    `grids`, through the ignored test `outline_tiles`) per strip, and the tiles that differ."""
    ring = [[8.9, 40.0], [10.1, 40.0], [10.1, 49.0], [8.9, 49.0]]
    shipped = fixture.shipped_settings()
    outline = area_from_mapping("long", {"name": "long", "polygon": ring}).outline()
    reference = {
        int(g.strip): set(ts) for g, ts in grid_tiles(outline, shipped.tiles.size_m, shipped.unit_m)
    }
    settings = tomllib.loads((ROOT / "bake.toml").read_text(encoding="utf8"))
    settings["tiles"]["mode"] = "grid"
    [listing] = native_tiles(
        root, [{"key": "long", "area": {"polygon": ring}, "settings": settings}]
    )
    native = {e["strip"]: {tuple(t) for t in e["tiles"]} for e in listing}
    print("outline across strips, tiles per strip:")
    for strip in sorted(reference.keys() | native.keys()):
        ref, nat = reference.get(strip, set()), native.get(strip, set())
        print(f"  strip {strip}: reference {len(ref)}, native {len(nat)}")
        print(f"    reference only: {sorted(ref - nat)}")
        print(f"    native only: {sorted(nat - ref)}")
    assert reference == native


# The latitude where meridian 9 meets northing 5 207 km in strip 9's system.
SLIVER_LAT = 46.996686507096115


def tiles_paired(exe, root, key, ring):
    """A grid area given by `ring` near meridian 9 with a building at 8.995° E, the ring's mean
    latitude: the tiles per strip both bakers list (the native's through the ignored test
    `outline_tiles`), equal, and the files both bake, equal; returns the reference's tiles per
    strip."""
    options = {"mode": "grid"}
    settings = fixture.shipped_settings(tiles=options)
    area = area_from_mapping(key, {"name": key, "polygon": ring})
    found = grid_tiles(area.outline(), settings.tiles.size_m, settings.unit_m)
    reference = {int(g.strip): set(ts) for g, ts in found}
    toml = tomllib.loads((ROOT / "bake.toml").read_text(encoding="utf8"))
    toml["tiles"]["mode"] = "grid"
    [listing] = native_tiles(root, [{"key": key, "area": {"polygon": ring}, "settings": toml}])
    native = (
        {e["strip"]: {tuple(t) for t in e["tiles"]} for e in listing}
        if isinstance(listing, list)
        else listing
    )
    print(f"{key}: reference", reference, "native", native)
    place = fixture.Place((8.995, sum(p[1] for p in ring) / len(ring)))
    rows = {
        "building": [
            {
                "id": f"b-{key}",
                "geometry": place.rect(-10, -10, 10, 10),
                "sources": fixture.source(record=f"b-{key}"),
            }
        ]
    }
    data = fixture.fetched(root, [area], rows, settings=settings)
    areas = fixture.write_area(root / "areas", key, f"polygon = {json.dumps(ring)}\n")
    config = fixture.settings_file(root / "bake.toml", tiles=options)
    py, rs = root / "reference", root / "native"
    fixture.bake_into(data, area.key, area, py, settings, write_ids=True)
    args = ["--data-dir", data, "--areas-dir", areas, "--settings", config, "--baked-dir", rs]
    baked = subprocess.run([exe, "bake", key, "--ids", *args], capture_output=True)
    print(f"{key}: native exit", baked.returncode, baked.stderr.decode().strip())
    assert reference == native and baked.returncode == 0
    print(f"{key}, files equal:", compare_files(py, rs))
    return reference


def strip_without_tile(exe, root):
    """An area in grid mode, a triangle in strip 8 whose tip crosses meridian 9 by 1e-7°: the
    tip's part in strip 9 has an area in degrees but rounds to one point on the edge of two
    tiles (northing 5 207 km at `SLIVER_LAT`), so it holds none of strip 9's tiles. Both
    bakers leave strip 9 out: they list the same tiles and write the same files."""
    lat = SLIVER_LAT
    ring = [[8.99, lat - 0.001], [9.0000001, lat], [8.99, lat + 0.001]]
    assert list(tiles_paired(exe, root, "sliver", ring)) == [8]


def line_in_tile(exe, root):
    """An area in grid mode, a rectangle reaching 1e-7° past meridian 9 over 0.001° of
    latitude from 47.003° N: its part in strip 9 rounds to a line inside tile (-39, 5207).
    Both bakers count a tile whose interior meets the part's interior (DE-9IM `T********`), so
    both list that tile and write the same files."""
    ring = [[8.99, 47.003], [9.0000001, 47.003], [9.0000001, 47.004], [8.99, 47.004]]
    assert tiles_paired(exe, root, "line", ring)[9] == {(-39, 5207)}


def point_without_tile(exe, root):
    """A point-mode area whose polygon (1e-9° across, 1 000 m east and 300 m north of Tokyo's
    anchor) rounds to a point on the edge of two tiles: both bakers stop with the same message
    (the reference's "its outline meets no tile", the program's prefix left out as in
    `terrain_parity.message`) and write nothing. The fetch is of a valid area of that key."""
    from terrain_parity import message

    data = fixture.fetched(root, [fixture.area("tiny", fixture.TOKYO, 1000.0)], {})
    lon, lat = fixture.Place().at(1000.0, 300.0)
    ring = [[lon, lat], [lon + 1e-9, lat], [lon, lat + 1e-9]]
    text = f"anchor = {json.dumps(fixture.TOKYO)}\npolygon = {json.dumps(ring)}\n"
    areas = fixture.write_area(root / "areas", "tiny", text)
    found = {}
    for code, command in (
        ("reference", [sys.executable, "-m", "citybake_cli"]),
        ("native", [str(exe)]),
    ):
        baked = root / code
        p = subprocess.run(
            [*command, "bake", "tiny", "--settings", ROOT / "bake.toml", "--areas-dir", areas,
             "--data-dir", data, "--baked-dir", baked],
            capture_output=True, encoding="utf-8", errors="replace", cwd=ROOT,
        )  # fmt: skip
        found[code] = (p.returncode, message(p, root))
        assert not baked.exists() or not any(baked.rglob("*")), code
    print("point without tile:", found)
    assert found["reference"] == found["native"]
    assert found["native"][0] and found["native"][1] == "area tiny: its outline meets no tile"


def large_text(exe, root):
    """A raw building file whose `class` is large UTF-8 text: the native bake stops naming
    `building.parquet` and `class`, and writes nothing."""
    p = fixture.Place()
    rows = {
        "building": [
            {
                "id": "b-class",
                "geometry": p.rect(100, 100, 120, 120),
                "class": "house",
                "sources": fixture.source(),
            }
        ]
    }
    area = fixture.area("large", fixture.TOKYO, 4000.0)
    data = fixture.fetched(root / "large", [area], rows)
    areas = fixture.write_area(
        root / "large" / "areas",
        "large",
        f"anchor = {json.dumps(fixture.TOKYO)}\nsize_m = [4000, 4000]\n",
    )
    [path] = (data / "raw" / "large").rglob("building.parquet")
    table = pq.read_table(path)
    at = table.schema.get_field_index("class")
    column = table["class"].cast(pa.large_string())
    pq.write_table(table.set_column(at, pa.field("class", pa.large_string()), column), path)
    manifest = path.parent / "manifest.json"
    meta = json.loads(manifest.read_text(encoding="utf8"))
    meta["types"]["building"]["sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
    meta["types"]["building"]["file_bytes"] = path.stat().st_size
    manifest.write_text(json.dumps(meta, indent=2), encoding="utf8")
    baked = root / "large" / "native"
    args = ["--data-dir", data, "--areas-dir", areas, "--baked-dir", baked]
    native = subprocess.run(
        [exe, "bake", "large", "--settings", ROOT / "bake.toml", *args], capture_output=True
    )
    message = native.stderr.decode()
    written = [f for f in baked.rglob("*") if f.is_file()] if baked.exists() else []
    print("large text class: exit", native.returncode, "message:", message.strip())
    print("large text class: files written", len(written))
    assert native.returncode != 0 and "building.parquet" in message and "class" in message
    assert not any(f.name.endswith((".city.parquet", ".sources.parquet")) for f in written)


LAYER_CASES = (crossing_markings, first_dataset, piece_distances, bowtie_building, split_part)
LAYER_CASES += (outline_across_strips, strip_without_tile, line_in_tile, point_without_tile)
LAYER_CASES += (large_text,)


if __name__ == "__main__":
    named = sys.argv[2:]
    if not named:
        with TemporaryDirectory(dir=ROOT / "target") as folder:
            verify(Path(sys.argv[1]).resolve(), Path(folder))
    cases = (wide_chunk, infrastructure_order, coordinate_range, edges_along_one_line)
    cases += JOIN_CASES + SEGMENT_CASES + LAYER_CASES
    for case in [c for c in cases if c.__name__ in named] if named else cases:
        with TemporaryDirectory(dir=ROOT / "target") as folder:
            case(Path(sys.argv[1]).resolve(), Path(folder))
