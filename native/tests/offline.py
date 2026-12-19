"""Small, offline end-to-end test. Run after building the release CLI."""

import json
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import pyarrow.parquet as pq
from byte_parity import compare_files
from compare import compare

from citybake.errors import CitybakeError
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


if __name__ == "__main__":
    with TemporaryDirectory(dir=ROOT / "target") as folder:
        verify(Path(sys.argv[1]).resolve(), Path(folder))
    for case in (wide_chunk, infrastructure_order, coordinate_range, edges_along_one_line):
        with TemporaryDirectory(dir=ROOT / "target") as folder:
            case(Path(sys.argv[1]).resolve(), Path(folder))
