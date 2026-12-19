"""Terrain cases of both bakers on synthetic fetches and city tiles, each compared byte for
byte (reports left out):

- `fetch`: a Mapterhorn server whose finest zoom has a column of absent tiles; both terrain
  fetches store the same tiles, the coarser tiles under the stored tiles beside the absent
  ones among them, none under a stored tile away from them.
- `edge`: a terrain bake on that edge, from the fetch as made now and as fetches made before
  stored it (the coarser tile under the absent tile only); and an area widened past its
  fetch, which stops both.
- `anchors`: two areas in one strip, a deck of the first landing in a tile of the second
  past the first's fetch, their terrain baked in both orders, and with the second's tile
  naming sources the first's fetch lacks.
- `city`: two areas of a strip with their terrain baked, then the city of one baked from a
  synthetic release with a bridge across the two.
- `join`: an area baked with `[output] join = true` and `keep_tiles = false`, city then
  terrain.
- `large` (only when named): two tiles at opposite corners of a joined grid of 10 001 by
  10 001 points, joined by both bakers under `tools/measure-native.ps1`, which records their
  peak working set.

Cases where the bakers stop or warn, each compared by its files, its message (the program's
prefix left out, the program it tells the user to run as `citybake`, the run's folder as
`@`), its warning lines and report entries:

- `nocity`: terrain fetched, no city files: both stop and write nothing.
- `finer`: a spacing finer than the data (GSI; Mapterhorn with its zoom by hand; Mapterhorn
  fetched at a coarser zoom by its rule): equal `finer_than_data` entries and warning lines.
- `spacing`: a strip holding terrain tiles of 2 m, an area baked into it at 4 m: both stop,
  the strip as it was.
- `lacking`: two tiles of one chunk whose anchors copy points from tiles naming two sources
  the fetch lacks, the second tile naming them in the other order than the chunk.
- `wildcard`: a Mapterhorn source whose name holds wildcard characters.
- `latitude`: an area north of 85.0511 degrees.
- `widened`: an area widened past its fetch: both stop naming the same elevation tile.

Run after building the release CLI, from the repository root, with the native libraries on
the path: `.venv/Scripts/python.exe native/tests/terrain_parity.py
target/release/citybake-rs.exe <folder> [case ...] [--survey]`, where `<folder>` must not
exist; `--survey` runs every case named and lists those that differ instead of stopping at
the first."""

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tests"))
import numpy as np  # noqa: E402
from byte_parity import compare_files  # noqa: E402

from citybake.settings import TileSettings  # noqa: E402
from citybake.tiles.grid import TileGrid  # noqa: E402
from citybake_cli.areas import Area, Box, area_from_mapping  # noqa: E402
from citymap import read_terrain  # noqa: E402
from overture_fixture import write_release  # noqa: E402
from terrain_fixture import (  # noqa: E402
    TileServer,
    coverage_json,
    pmtiles,
    terrarium_webp,
    tile_lonlat,
    tiles_over,
    write_city_tiles,
)
from test_terrain_bake import (  # noqa: E402
    BOSTON,
    FAR,
    JAPAN,
    area_text,
    deck_in,
    far_pair,
    serve_boston,
    serve_japan,
)
from test_terrain_fetch import NOW, QUICK, box_of, settings_text  # noqa: E402
from test_terrain_fetch import run as fetch_terrain  # noqa: E402
from tile_bake_fixture import (  # noqa: E402
    RELEASE,
    TOKYO,
    Place,
    rich_rows,
    road,
    settings_file,
)

EXE = Path()
M = 4957  # at zoom 15 the column 2M + 1 is absent and 2M + 2 stored: their zoom-14 tiles differ
LAT = 42.355


def lon_of(x: int, z: int) -> float:
    return x / 2**z * 360.0 - 180.0


def bakers() -> dict[str, list[str]]:
    return {"py": [sys.executable, "-m", "citybake_cli"], "rs": [str(EXE)]}


def run(code: str, *args: object, fail: bool | None = False) -> subprocess.CompletedProcess:
    """One baker's run; `fail` None takes either outcome."""
    p = subprocess.run(
        [*bakers()[code], *map(str, args)],
        cwd=ROOT,
        capture_output=True,
        encoding="utf-8",
        errors="replace",
    )
    if fail is None:
        return p
    if fail:
        assert p.returncode != 0, (code, args, p.stdout)
    else:
        assert p.returncode == 0, (code, args, p.stderr)
    return p


def copies(prep: Path, out: Path) -> dict[str, Path]:
    found = {}
    for code in bakers():
        shutil.copytree(prep, out / code)
        found[code] = out / code
    return found


def same(folders: dict[str, Path], what: str) -> dict[str, int]:
    files = compare_files(folders["py"] / "baked", folders["rs"] / "baked")
    print(f"  {what}: files equal {files}", flush=True)
    return files


def report(folder: Path) -> dict:
    return json.loads(folder.read_text(encoding="utf-8"))


def area(key: str, box: tuple[float, float, float, float], size: tuple[float, float]) -> Area:
    w, s, e, n = box
    return Area(key, key, Box(w, s, e, n), ((w + e) / 2, (s + n) / 2), size)


def write_area(folder: Path, a: Area) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{a.key}.toml").write_text(area_text(a), encoding="utf-8")


def serve_edge(server: TileServer, box: tuple[float, float, float, float]) -> None:
    """Mapterhorn tiles over `box`: zoom 15 (20 m) without the column 2M + 1, zoom 14 (30 m)
    everywhere."""
    server.routes["/mt/download_urls.json"] = json.dumps({"version": "9.9.9"}).encode()
    server.routes["/mt/coverage-index.pmtiles"] = pmtiles(
        {(12, x, y): coverage_json({"us1zz": 1.0, "glo30": 30.0}) for x, y in tiles_over(box, 12)}
    )
    fine, coarse = (terrarium_webp(np.full((512, 512), v)) for v in (20.0, 30.0))
    for x, y in tiles_over(box, 15):
        if x != 2 * M + 1:
            server.routes[f"/mt/15/{x}/{y}.webp"] = fine
    for x, y in tiles_over(box, 14):
        server.routes[f"/mt/14/{x}/{y}.webp"] = coarse


WIDE = area(
    "wide-edge",
    (lon_of(2 * M + 1, 15) + 0.0005, LAT, lon_of(2 * M + 5, 15) - 0.0005, LAT + 0.0011),
    (3600.0, 120.0),
)
BOUNDARY = lon_of(2 * M + 2, 15)
NARROW = area("edge", (BOUNDARY - 0.0009, LAT, BOUNDARY + 0.0009, LAT + 0.0011), (150.0, 120.0))


def tiles_of(manifest: dict) -> list[tuple]:
    return sorted((t["zoom"], t["x"], t["y"], t["sha256"]) for t in manifest["tiles"])


def case_fetch(out: Path) -> None:
    print("fetch", flush=True)
    server = TileServer()
    try:
        w, _, e, _ = WIDE.box.as_list()
        serve_edge(server, (w - 0.01, LAT - 0.01, e + 0.01, LAT + 0.01))
        areas = out / "areas"
        write_area(areas, WIDE)
        terrain = out / "terrain.toml"
        terrain.write_text(settings_text(server.base), encoding="utf-8")
        bake = settings_file(out / "bake.toml", tiles={"size_m": 100.0})
        found = {}
        for code in bakers():
            data = out / code
            run(code, "fetch-terrain", WIDE.key, "--data-dir", data, "--areas-dir", areas,
                "--settings", terrain, "--bake-settings", bake)  # fmt: skip
            [manifest] = (data / "raw" / WIDE.key / "terrain").glob("*/manifest.json")
            found[code] = json.loads(manifest.read_text(encoding="utf-8"))
        py, rs = found["py"], found["rs"]
        assert tiles_of(py) == tiles_of(rs)
        absent = sorted((t["zoom"], t["x"], t["y"]) for t in py["absent"])
        assert absent == sorted((t["zoom"], t["x"], t["y"]) for t in rs["absent"])
        coarse = sorted({t["x"] for t in py["tiles"] if t["zoom"] == 14})
        fine = sorted({t["x"] for t in py["tiles"] if t["zoom"] == 15})
        assert coarse == [M, M + 1], coarse  # under the absent column, under its east side
        assert M + 2 in {x // 2 for x in fine}  # a stored column away from the absent one
        beside = sum(1 for t in py["tiles"] if t["zoom"] == 14 and t["x"] == M + 1)
        print(
            f"  both store {len(py['tiles'])} tiles ({len(absent)} absent): zoom 15 columns "
            f"{fine}, zoom 14 columns {coarse}; {beside} zoom-14 tiles more than before, "
            f"under the stored tiles beside the absent column; none under column {2 * M + 4}",
            flush=True,
        )
    finally:
        server.close()


def edge_counts(folder: Path) -> tuple[int, int, int]:
    """Points without data, points of 30 m east of the absent column, points in all."""
    without = coarse = total = 0
    grid = TileGrid.point(NARROW.anchor, 100.0, 0.1)
    for path in sorted((folder / "baked" / NARROW.key / "tiles").glob("*.terrain.parquet")):
        t = read_terrain(path)
        cell = float(t.header["cell_m"])
        i0, j0 = t.header["first_point"]
        h, s = np.asarray(t.heights), np.asarray(t.sources)
        jj, ii = np.indices(h.shape)
        lon, _ = grid.tm.inverse((ii + i0).ravel() * cell, (jj + j0).ravel() * cell)
        east = lon.reshape(h.shape) > BOUNDARY
        without += int((s == 0).sum())
        coarse += int(((h == 300) & east).sum())
        total += h.size
    return without, coarse, total


def case_edge(out: Path) -> None:
    print("edge", flush=True)
    server = TileServer()
    try:
        w, _, e, _ = NARROW.box.as_list()
        serve_edge(server, (w - 0.02, LAT - 0.01, e + 0.02, LAT + 0.01))
        for spacing, name in ((0.5, "prep"), (5.0, "prep5")):
            prep = out / name
            write_area(prep / "areas", NARROW)
            fetch_terrain(server, prep, [NARROW], tiles=TileSettings(size_m=100.0), cell_m=spacing)
            write_city_tiles(prep / "baked", NARROW, TileSettings(size_m=100.0))
            (prep / "terrain.toml").write_text(
                settings_text(server.base, cell_m=spacing), encoding="utf-8"
            )
            settings_file(prep / "bake.toml", tiles={"size_m": 100.0})
    finally:
        server.close()
    # as fetches made before stored it: the zoom-14 tiles under the stored column taken out
    old = out / "old-prep"
    shutil.copytree(out / "prep", old)
    [manifest] = (old / "raw" / NARROW.key / "terrain").glob("*/manifest.json")
    m = json.loads(manifest.read_text(encoding="utf-8"))
    beside = [t for t in m["tiles"] if t["zoom"] == 14 and t["x"] == M + 1]
    for t in beside:
        (manifest.parent / t["file"]).unlink()
    m["tiles"] = [t for t in m["tiles"] if t not in beside]
    manifest.write_text(json.dumps(m, indent=1), encoding="utf-8")
    args = ["bake-terrain", NARROW.key, "--settings", "@/terrain.toml", "--bake-settings",
            "@/bake.toml", "--areas-dir", "@/areas", "--data-dir", "@"]  # fmt: skip
    for label, prep in (("fetch as made now", out / "prep"), ("fetch made before", old)):
        folders = copies(prep, out / label.replace(" ", "-"))
        for code, folder in folders.items():
            run(code, *[a.replace("@", str(folder)) for a in args])
        same(folders, label)
        without, coarse, total = edge_counts(folders["py"])
        print(
            f"  {label}: {total} points, {without} without data, {coarse} east of the absent "
            "column from zoom 14",
            flush=True,
        )
        if prep == old:
            assert without > 0
        else:
            assert without == 0 and coarse > 0
    # widened past its fetch: both stop, naming the area and the fetch command
    wide = out / "widened"
    shutil.copytree(out / "prep5", wide)
    w, s, e, n = NARROW.box.as_list()
    widened = area(NARROW.key, (w - 0.015, s, e + 0.015, n), (2400.0, 120.0))
    write_area(wide / "areas", widened)
    write_city_tiles(wide / "baked", widened, TileSettings(size_m=100.0))
    for code in bakers():
        p = run(code, *[a.replace("@", str(wide)) for a in args], fail=True)
        line = p.stderr.strip().splitlines()[-1]
        assert NARROW.key in line and "fetch-terrain" in line and "--force" in line, line
        print(f"  widened, {code}: {line}", flush=True)
    assert not list((wide / "baked").rglob("*.terrain.parquet"))


def bake_terrain(folder: Path, key: str, code: str) -> None:
    run(code, "bake-terrain", key, "--settings", folder / "terrain.toml", "--bake-settings",
        folder / "bake.toml", "--areas-dir", folder / "areas", "--data-dir", folder)  # fmt: skip


def anchor_fields(folders: dict[str, Path]) -> str:
    strip = folders["py"] / "baked" / "grid" / "139"
    held = {}
    for path in sorted(strip.glob("*.terrain.parquet")):
        h = read_terrain(path).header
        if h.get("anchor_cells"):
            held[path.name] = h["anchor_sources"]
    return json.dumps(held)


def case_anchors(out: Path) -> None:
    print("anchors", flush=True)
    server = TileServer()
    prep = out / "prep"
    try:
        far_pair(server, prep)
        (prep / "terrain.toml").write_text(settings_text(server.base), encoding="utf-8")
    finally:
        server.close()
    (prep / "areas").mkdir(exist_ok=True)
    for a in (JAPAN, FAR):
        write_area(prep / "areas", a)
    settings_file(prep / "bake.toml", tiles={"size_m": 100.0, "mode": "grid"})
    for order in ((JAPAN, FAR), (FAR, JAPAN)):
        label = " then ".join(a.key for a in order)
        folders = copies(prep, out / "-".join(a.key for a in order))
        for a in order:
            for code, folder in folders.items():
                bake_terrain(folder, a.key, code)
            same(folders, f"{label}: after {a.key}")
            print(f"    anchor sources by tile: {anchor_fields(folders)}", flush=True)
            for code, folder in folders.items():
                r = report(folder / "baked" / "grid" / "139" / "terrain.report.json")
                print(
                    f"    {code} report: anchor cells without terrain "
                    f"{r['anchor_cells_without_terrain']}, tiles brought up to date "
                    f"{r['tiles_brought_up_to_date']}",
                    flush=True,
                )
    # the far area's tile naming sources the tiny area's fetch lacks
    from citybake_cli.terrain_bake import attribution_of
    from citymap.terrain import HEADER_KEY
    from citymap.writer import rewrite_header

    folders = copies(prep, out / "elsewhere")
    for code, folder in folders.items():
        bake_terrain(folder, FAR.key, code)
        for path in sorted((folder / "baked" / "grid" / "139").glob("*.terrain.parquet")):
            data = path.read_bytes()
            sources = [dict(s) for s in read_terrain(data).header["sources"]]
            for n, source in enumerate(sources):
                source.update(key=f"elsewhere-{n}", name=f"Elsewhere {n}", credit=f"Else {n}")
            changes = {"sources": sources, "attribution": attribution_of(sources)}
            path.write_bytes(rewrite_header(data, changes, HEADER_KEY))
        bake_terrain(folder, JAPAN.key, code)
    same(folders, "far area's tiles naming other sources, then the tiny area")
    print(f"    anchor sources by tile: {anchor_fields(folders)}", flush=True)


ANCHOR = TOKYO


def bridge_rows() -> dict:
    """The rows of the fixture's release and a bridge from south to north across y = 0,
    its ground ends 150 m from 0."""
    place = Place(ANCHOR)
    rows = rich_rows(place)
    rows["segment"] += [
        road("t-south", place.line((50, -400), (50, -150)), links=[("t1", 1.0)]),
        road(
            "t-bridge",
            place.line((50, -150), (50, 150)),
            links=[("t1", 0.0), ("t2", 1.0)],
            road_flags=[{"values": ["is_bridge"], "between": None}],
            level_rules=[{"value": 1, "between": None}],
        ),
        road("t-north", place.line((50, 150), (50, 400)), links=[("t2", 0.0)]),
    ]
    return rows


def raw_fetch(prep: Path, areas: list[Area], bake: Path, bucket: Path) -> None:
    from citybake_cli.bake import load_settings
    from citybake_cli.fetch import fetch

    s = load_settings(bake)
    fetch(areas, RELEASE, data_dir=prep, source=str(bucket), log=lambda _: None,
          tiles=s.tiles, unit_m=s.unit_m)  # fmt: skip


def case_city(out: Path, bucket: Path) -> None:
    print("city", flush=True)
    grid = TileGrid.grid(139, 100.0, 0.1)
    place = Place(ANCHOR)

    def tiles(ys: range) -> list[list[int]]:
        found = set()
        for x in (-50, 50, 150):
            for y in ys:
                gx, gy = grid.units(*([v] for v in place.at(x, y)))
                i, j = (int(v[0]) for v in grid.tile_of(gx, gy))
                found.add((139, i, j))
        return [list(t) for t in sorted(found)]

    south = tiles(range(-400, -40, 20))
    north = [t for t in tiles(range(40, 400, 20)) if t not in south]
    prep = out / "prep"
    areas = []
    for key, ts in (("south", south), ("north", north)):
        (prep / "areas").mkdir(parents=True, exist_ok=True)
        text = f'name = "{key}"\ntiles = [' + ", ".join(map(str, ts)) + "]\n"
        (prep / "areas" / f"{key}.toml").write_text(text, encoding="utf-8")
        areas.append(area_from_mapping(key, {"name": key, "tiles": ts}))
    bake = settings_file(prep / "bake.toml", tiles={"size_m": 100.0, "mode": "grid"})
    grid_tiles = TileSettings(mode="grid", size_m=100.0)
    server = TileServer()
    try:
        w, s = place.at(-600, -600)
        e, n = place.at(600, 600)
        serve_japan(server, (w, s, e, n))
        (prep / "terrain.toml").write_text(settings_text(server.base), encoding="utf-8")
        for a in areas:
            write_city_tiles(prep / "baked", a, grid_tiles)
        fetch_terrain(server, prep, areas, tiles=grid_tiles)
    finally:
        server.close()
    raw_fetch(prep, [areas[0]], bake, bucket)
    folders = copies(prep, out / "run")
    for a in areas:
        for code, folder in folders.items():
            bake_terrain(folder, a.key, code)
    same(folders, "terrain of both areas")
    for code, folder in folders.items():
        run(code, "bake", "south", "--settings", folder / "bake.toml", "--areas-dir",
            folder / "areas", "--data-dir", folder)  # fmt: skip
    same(folders, "city of the south area baked again from its release")
    print(f"    anchor sources by tile: {anchor_fields(folders)}", flush=True)


def case_join(out: Path, bucket: Path) -> None:
    print("join", flush=True)
    prep = out / "prep"
    place = Place(ANCHOR)
    key = "joined"
    (prep / "areas").mkdir(parents=True)
    (prep / "areas" / f"{key}.toml").write_text(
        f'name = "{key}"\nanchor = {list(ANCHOR)}\nsize_m = [200, 200]\n', encoding="utf-8"
    )
    a = area_from_mapping(key, {"name": key, "anchor": list(ANCHOR), "size_m": [200, 200]})
    bake = settings_file(
        prep / "bake.toml",
        tiles={"size_m": 100.0},
        output={"join": True, "keep_tiles": False},
    )
    server = TileServer()
    try:
        w, s = place.at(-600, -600)
        e, n = place.at(600, 600)
        serve_japan(server, (w, s, e, n))
        (prep / "terrain.toml").write_text(settings_text(server.base), encoding="utf-8")
        fetch_terrain(server, prep, [a], tiles=TileSettings(size_m=100.0))
    finally:
        server.close()
    raw_fetch(prep, [a], bake, bucket)
    folders = copies(prep, out / "run")
    for code, folder in folders.items():
        run(code, "bake", key, "--settings", folder / "bake.toml", "--areas-dir",
            folder / "areas", "--data-dir", folder)  # fmt: skip
    same(folders, "city joined, tiles removed")
    for code, folder in folders.items():
        bake_terrain(folder, key, code)
    files = same(folders, "terrain joined")
    assert files.get("terrain.parquet"), files
    h = read_terrain(folders["py"] / "baked" / f"{key}.terrain.parquet").header
    print(
        f"    joined anchors: cells {h.get('anchor_cells')}, sources {h.get('anchor_sources')}",
        flush=True,
    )


def case_large(out: Path) -> None:
    """Two terrain tiles of 3 x 3 points at opposite corners of a point set whose joined grid
    is 10 001 x 10 001 points; both bakers join it under `tools/measure-native.ps1`, which
    records their peak working set."""
    print("large", flush=True)
    from citymap.writer import file_header, rewrite_header

    data = (ROOT / "testdata" / "golden" / "tile_west.terrain.parquet").read_bytes()
    header, _ = file_header(data, b"cityterrain")
    assert header["points_x"] == header["points_y"] == 3
    prep = out / "prep" / "baked"
    tiles = prep / "sample" / "tiles"
    tiles.mkdir(parents=True)
    anchor = [10.0, 50.0]
    grid = TileGrid.point(anchor, 10.0, 0.1)
    descriptor = {
        "mode": "point",
        "anchor": anchor,
        "system": header["system"],
        "size_m": grid.size_m,
        "unit_m": grid.unit_m,
        "terrain": {
            k: header[k]
            for k in ("cell_m", "height_unit_m", "settings", "provider", "tool", "sources")
        },
    }
    (tiles.parent / "set.json").write_text(json.dumps(descriptor), encoding="utf8")
    last = 4999  # 5 000 tiles of 2 cells a side: 10 001 points
    for i in (0, last):
        fields = {
            "tile": {**header["tile"], "i": i, "j": i},
            "extent_m": grid.extent_m(i, i),
            "box": grid.box(i, i),
            "block_min": [i, i],
            "first_point": [2 * i, 2 * i],
        }
        tile = rewrite_header(data, fields, b"cityterrain")
        read_terrain(tile)
        (tiles / f"{i}_{i}.terrain.parquet").write_bytes(tile)
    folders = copies(out / "prep", out / "run")
    # the interpreter itself, not the virtual environment's launcher, which runs it as a child
    # process: it takes the environment's packages from the variable the launcher sets
    base = getattr(sys, "_base_executable", sys.executable)
    engines = {"py": [base, "-m", "citybake_cli"], "rs": [str(EXE)]}
    env = {**os.environ, "__PYVENV_LAUNCHER__": sys.executable}
    peaks = {}
    for code, folder in folders.items():
        counters = out / f"{code}-counters.json"
        engine, *first = engines[code]
        subprocess.run(
            [shutil.which("pwsh") or "powershell.exe", "-NoProfile", "-File",
             ROOT / "tools" / "measure-native.ps1",
             engine, counters, *first, "join", "sample", "--baked-dir", folder / "baked"],
            cwd=ROOT, check=True, stdout=subprocess.DEVNULL, env=env,
        )  # fmt: skip
        peaks[code] = json.loads(counters.read_text(encoding="utf8"))
        print(f"  {code}: {peaks[code]}", flush=True)
    files = same(folders, "joined 10 001 x 10 001 points")
    assert files.get("terrain.parquet"), files
    joined = (folders["py"] / "baked" / "sample.terrain.parquet").read_bytes()
    h, _ = file_header(joined, b"cityterrain")
    print(f"  joined points {h['points_x']} x {h['points_y']}", flush=True)
    assert h["points_x"] == h["points_y"] == 2 * (last + 1) + 1


# ------------------------------------------------------------- where the bakers stop or warn

POINT = TileSettings(size_m=100.0)
GRID = TileSettings(mode="grid", size_m=100.0)
PREFIXES = ("citybake: error: ", "citybake: warning: ", "citybake-rs: warning: ", "citybake-rs: ")


def program(line: str) -> str:
    """A line with the program it tells the user to run named as the reference names it: the
    native baker names its own."""
    return line.replace("`citybake-rs ", "`citybake ")


def message(p: subprocess.CompletedProcess, folder: Path) -> str:
    """The last line on standard error, the program's prefix left out, the program it names
    as the reference's, the run's folder as @."""
    line = program((p.stderr.strip().splitlines() or [""])[-1])
    for prefix in PREFIXES:
        if line.startswith(prefix):
            line = line[len(prefix) :]
            break
    return line.replace(str(folder), "@")


def warnings(p: subprocess.CompletedProcess) -> list[str]:
    """The warning lines on standard error, the program's prefix left out, the program they
    name as the reference's."""
    found = []
    for line in p.stderr.splitlines():
        for prefix in ("citybake: warning: ", "citybake-rs: warning: "):
            if line.startswith(prefix):
                found.append(program(line[len(prefix) :]))
    return found


def paths(folder: Path) -> list[str]:
    return sorted(p.relative_to(folder).as_posix() for p in folder.rglob("*"))


def contents(folder: Path) -> dict[str, bytes]:
    return {
        p.relative_to(folder).as_posix(): p.read_bytes() for p in folder.rglob("*") if p.is_file()
    }


def point_prep(prep: Path, server: TileServer, a: Area, fetch_kw: dict, bake_kw: dict) -> None:
    """An area's terrain fetched in point mode, its empty city tiles, terrain.toml with
    `bake_kw` and bake.toml of 100 m tiles."""
    write_area(prep / "areas", a)
    fetch_terrain(server, prep, [a], tiles=POINT, **fetch_kw)
    write_city_tiles(prep / "baked", a, POINT)
    (prep / "terrain.toml").write_text(settings_text(server.base, **bake_kw), encoding="utf-8")
    settings_file(prep / "bake.toml", tiles={"size_m": 100.0})


def both(
    prep: Path, out: Path, key: str, fail: bool | None = False, settings: str = "terrain.toml"
) -> tuple[dict[str, Path], dict[str, subprocess.CompletedProcess]]:
    """`prep` copied for each baker, the area's terrain baked in each copy."""
    folders = copies(prep, out)
    found = {}
    for code, folder in folders.items():
        found[code] = run(code, "bake-terrain", key, "--settings", folder / settings,
                          "--bake-settings", folder / "bake.toml", "--areas-dir",
                          folder / "areas", "--data-dir", folder, fail=fail)  # fmt: skip
    return folders, found


def equal_messages(folders: dict[str, Path], found: dict[str, subprocess.CompletedProcess]) -> str:
    lines = {code: message(p, folders[code]) for code, p in found.items()}
    for code, line in lines.items():
        print(f"  {code}: {line}", flush=True)
    assert lines["py"] == lines["rs"], lines
    return lines["py"]


def case_nocity(out: Path) -> None:
    print("nocity", flush=True)
    server = TileServer()
    prep = out / "prep"
    try:
        serve_japan(server)
        write_area(prep / "areas", JAPAN)
        fetch_terrain(server, prep, [JAPAN], tiles=POINT)
        (prep / "terrain.toml").write_text(settings_text(server.base), encoding="utf-8")
    finally:
        server.close()
    settings_file(prep / "bake.toml", tiles={"size_m": 100.0})
    folders, found = both(prep, out / "run", JAPAN.key, fail=True)
    line = equal_messages(folders, found)
    assert JAPAN.key in line and f"citybake bake {JAPAN.key}" in line, line
    for code, folder in folders.items():
        assert paths(folder) == paths(prep), (code, set(paths(folder)) ^ set(paths(prep)))
    print("  both wrote nothing", flush=True)


def serve_boston_zoom(server: TileServer, zoom: int) -> None:
    for x, y in tiles_over(box_of(BOSTON), zoom):
        _, lat = tile_lonlat(zoom, x, y, 512)
        server.routes[f"/mt/{zoom}/{x}/{y}.webp"] = terrarium_webp(20.0 + (lat - 42.355) * 1000.0)


def case_finer(out: Path) -> None:
    print("finer", flush=True)
    runs = (
        ("gsi", JAPAN, {"cell_m": 0.5}, {"cell_m": 0.5}),
        ("zoom-by-hand", BOSTON, {"cell_m": 0.5}, {"cell_m": 0.5}),
        ("zoom-by-rule", BOSTON, {"cell_m": 20.0, "zoom_keys": "max_zoom = 15"},
         {"cell_m": 0.5, "zoom_keys": "max_zoom = 15"}),
    )  # fmt: skip
    server = TileServer()
    try:
        serve_japan(server)
        serve_boston(server, {"us1zz": 1.0, "glo30": 30.0})
        serve_boston_zoom(server, 13)
        for name, a, fetch_kw, bake_kw in runs:
            point_prep(out / name / "prep", server, a, fetch_kw, bake_kw)
    finally:
        server.close()
    for name, a, _, _ in runs:
        folders, found = both(out / name / "prep", out / name / "run", a.key)
        same(folders, name)
        entries = {
            code: report(folder / "baked" / a.key / "terrain.report.json").get("finer_than_data")
            for code, folder in folders.items()
        }
        lines = {code: warnings(p) for code, p in found.items()}
        print(f"    py entries {json.dumps(entries['py'])}", flush=True)
        print(f"    rs entries {json.dumps(entries['rs'])}", flush=True)
        for code, ls in lines.items():
            for line in ls:
                print(f"    {code} warning: {line}", flush=True)
        assert entries["py"], name
        assert entries["py"] == entries["rs"], name
        assert lines["py"] and lines["py"] == lines["rs"], lines


def case_spacing(out: Path) -> None:
    print("spacing", flush=True)
    server = TileServer()
    prep = out / "prep"
    try:
        serve_japan(server, (139.7490, 35.6795, 139.7870, 35.6820))
        for a in (JAPAN, FAR):
            write_area(prep / "areas", a)
            write_city_tiles(prep / "baked", a, GRID)
        fetch_terrain(server, prep, [JAPAN, FAR], tiles=GRID)
        for cell in (2, 4):
            (prep / f"terrain{cell}.toml").write_text(
                settings_text(server.base, cell_m=float(cell)), encoding="utf-8"
            )
    finally:
        server.close()
    settings_file(prep / "bake.toml", tiles={"size_m": 100.0, "mode": "grid"})
    folders = copies(prep, out / "run")
    for code, folder in folders.items():
        run(code, "bake-terrain", JAPAN.key, "--settings", folder / "terrain2.toml",
            "--bake-settings", folder / "bake.toml", "--areas-dir", folder / "areas",
            "--data-dir", folder)  # fmt: skip
    same(folders, "tiny area at 2 m")
    before = {code: contents(folder / "baked") for code, folder in folders.items()}
    found = {}
    for code, folder in folders.items():
        found[code] = run(code, "bake-terrain", FAR.key, "--settings", folder / "terrain4.toml",
                          "--bake-settings", folder / "bake.toml", "--areas-dir",
                          folder / "areas", "--data-dir", folder, fail=True)  # fmt: skip
    equal_messages(folders, found)
    for code, folder in folders.items():
        assert contents(folder / "baked") == before[code], code
    print("  the strip as it was in both", flush=True)


RENAMED = {
    "gsi-dem1a": "elsewhere-beta",
    "gsi-dem5a": "elsewhere-alpha",
    "gsi-dem10b": "elsewhere-z",
}


def case_lacking(out: Path) -> None:
    """Tile A of the tiny area (south) holds a deck whose anchor's four points lie east of the
    meridian past which GSI's 1 m level holds data; tile B (north, after A in the chunk) one
    whose anchor's points straddle it, its west points from the 5 m level: both anchors in
    the far area's tiles, whose sources are renamed after its bake. A copies `beta`; B copies
    `alpha` then `beta`, the chunk `beta` then `alpha`."""
    print("lacking", flush=True)
    from citybake_cli.areas import area_tiles
    from citybake_cli.terrain_bake import attribution_of
    from citymap.terrain import HEADER_KEY
    from citymap.writer import rewrite_header

    prep = out / "prep"
    baked = prep / "baked"
    [(grid, cells)] = area_tiles(JAPAN, GRID, 0.1)
    [(_, far_cells)] = area_tiles(FAR, GRID, 0.1)
    ie = max(i for i, _ in cells)
    rows = sorted({j for i, j in cells if i == ie})
    south, north = (ie, rows[0]), (ie, rows[1])
    write_city_tiles(baked, FAR, GRID)
    target = min(c for c in far_cells if c[1] == north[1])
    dx = (target[0] - ie - 1) * grid.edge + grid.edge // 2
    cell_b, _ = deck_in(baked, JAPAN, GRID, north, dx)
    cell_a, _ = deck_in(baked, JAPAN, GRID, south, dx + 200)
    lon, _ = grid.tm.inverse(
        np.array([(cell_b[0] + 0.5) * 5.0]), np.array([(cell_b[1] + 0.5) * 5.0])
    )
    server = TileServer()
    try:
        serve_japan(server, (139.7490, 35.6795, 139.7870, 35.6820), dem1a_east_of=float(lon[0]))
        fetch_terrain(server, prep, [JAPAN], tiles=GRID)
        fetch_terrain(server, prep, [FAR], tiles=GRID)
        (prep / "terrain.toml").write_text(settings_text(server.base), encoding="utf-8")
    finally:
        server.close()
    for a in (JAPAN, FAR):
        write_area(prep / "areas", a)
    settings_file(prep / "bake.toml", tiles={"size_m": 100.0, "mode": "grid"})
    folders = copies(prep, out / "run")
    strip = Path("baked") / "grid" / str(grid.strip)
    for code, folder in folders.items():
        bake_terrain(folder, FAR.key, code)
        for path in sorted((folder / strip).glob("*.terrain.parquet")):
            data = path.read_bytes()
            sources = [dict(s) for s in read_terrain(data).header["sources"]]
            for source in sources:
                new = RENAMED[source["key"]]
                source.update(key=new, name=new.title(), credit=f"{new} data")
            changes = {"sources": sources, "attribution": attribution_of(sources)}
            path.write_bytes(rewrite_header(data, changes, HEADER_KEY))
    same(folders, "far area, its sources renamed")
    for code, folder in folders.items():
        bake_terrain(folder, JAPAN.key, code)
    for code, folder in folders.items():
        for tile, cell in ((south, cell_a), (north, cell_b)):
            h = read_terrain(folder / strip / f"{tile[0]}_{tile[1]}.terrain.parquet").header
            names = [""] + [s["key"] for s in h["sources"]]
            print(
                f"  {code} tile {tile} anchor {list(cell)}: sources "
                f"{[s['key'] for s in h['sources']]}, its points "
                f"{[names[s] if s >= 0 else None for s in h['anchor_sources']]}",
                flush=True,
            )
    same(folders, "tiny area after it")


def case_wildcard(out: Path) -> None:
    print("wildcard", flush=True)
    key = "us1*z?[x]"
    server = TileServer()
    try:
        serve_boston(server, {key: 1.0, "glo30": 30.0})
        point_prep(out / "prep", server, BOSTON, {}, {})
    finally:
        server.close()
    folders, _ = both(out / "prep", out / "run", BOSTON.key)
    same(folders, f"source {key}")
    h = read_terrain(folders["rs"] / "baked" / BOSTON.key / "tiles" / "0_0.terrain.parquet").header
    print(f"  its entry: {[(s['key'], s['name']) for s in h['sources']]}", flush=True)


POLAR = area("polar", (10.0, 85.060, 10.012, 85.061), (150.0, 120.0))


def case_latitude(out: Path) -> None:
    """An area north of 85.0511 degrees, Mapterhorn's boxes reaching the poles."""
    print("latitude", flush=True)
    import tomllib

    from citybake_cli.terrain_fetch import fetch_terrain as reference_fetch
    from citybake_cli.terrain_settings import terrain_settings_from

    prep = out / "prep"
    server = TileServer()
    try:
        server.routes["/mt/download_urls.json"] = json.dumps({"version": "9.9.9"}).encode()
        x12 = int((POLAR.box.west + 180.0) / 360.0 * 4096)
        server.routes["/mt/coverage-index.pmtiles"] = pmtiles(
            {
                (12, x, 0): coverage_json({"us1zz": 1.0, "glo30": 30.0})
                for x in range(x12 - 2, x12 + 3)
            }
        )
        x15 = int((POLAR.box.west + 180.0) / 360.0 * 32768)
        tile = terrarium_webp(np.full((512, 512), 100.0))
        for x in range(x15 - 4, x15 + 6):
            server.routes[f"/mt/15/{x}/0.webp"] = tile
        text = settings_text(server.base).replace(
            "[-180.0, -85.0511, 180.0, 85.0511]", "[-180.0, -90.0, 180.0, 90.0]"
        )
        (prep / "areas").mkdir(parents=True)
        (prep / "terrain.toml").write_text(text, encoding="utf-8")
        write_area(prep / "areas", POLAR)
        reference_fetch([POLAR], data_dir=prep, settings=terrain_settings_from(tomllib.loads(text)),
                        fetch_settings=QUICK, tiles=POINT, unit_m=0.1, now=lambda: NOW,
                        sleep=lambda _: None, log=lambda _: None)  # fmt: skip
    finally:
        server.close()
    write_city_tiles(prep / "baked", POLAR, POINT)
    settings_file(prep / "bake.toml", tiles={"size_m": 100.0})
    folders, found = both(prep, out / "run", POLAR.key, fail=None)
    codes = {code: p.returncode for code, p in found.items()}
    print(f"  exit codes {codes}", flush=True)
    if codes["py"] == 0:
        assert codes["rs"] == 0, message(found["rs"], folders["rs"])
        same(folders, "north of 85.0511 degrees")
    else:
        assert codes["rs"] != 0
        equal_messages(folders, found)


def case_widened(out: Path) -> None:
    print("widened", flush=True)
    prep = out / "prep"
    server = TileServer()
    try:
        w, _, e, _ = NARROW.box.as_list()
        serve_edge(server, (w - 0.02, LAT - 0.01, e + 0.02, LAT + 0.01))
        write_area(prep / "areas", NARROW)
        fetch_terrain(server, prep, [NARROW], tiles=POINT)
        (prep / "terrain.toml").write_text(settings_text(server.base), encoding="utf-8")
    finally:
        server.close()
    settings_file(prep / "bake.toml", tiles={"size_m": 100.0})
    w, s, e, n = NARROW.box.as_list()
    widened = area(NARROW.key, (w - 0.015, s, e + 0.015, n), (2400.0, 120.0))
    write_area(prep / "areas", widened)
    write_city_tiles(prep / "baked", widened, POINT)
    folders, found = both(prep, out / "run", NARROW.key, fail=True)
    line = equal_messages(folders, found)
    assert "fetch-terrain" in line and "--force" in line, line
    for folder in folders.values():
        assert not list((folder / "baked").rglob("*.terrain.parquet"))


CASES = ["fetch", "edge", "anchors", "city", "join", "nocity", "finer", "spacing", "lacking",
         "wildcard", "latitude", "widened"]  # fmt: skip


def main(exe: Path, out: Path, cases: list[str]) -> None:
    global EXE
    EXE = exe
    out.mkdir(parents=True)
    survey = "--survey" in cases
    cases = [c for c in cases if c != "--survey"] or CASES
    bucket = out / "bucket"
    if {"city", "join"} & set(cases):
        write_release(bucket, RELEASE, bridge_rows())
    differ = []
    for case in cases:
        folder = out / case
        folder.mkdir()
        try:
            if case in ("city", "join"):
                globals()[f"case_{case}"](folder, bucket)
            else:
                globals()[f"case_{case}"](folder)
        except (AssertionError, ValueError) as error:  # ValueError: files differ
            if not survey:
                raise
            print(f"  DIFFERS {case}: {error}", flush=True)
            differ.append(case)
    if survey:
        print(f"differ: {differ}; equal: {[c for c in cases if c not in differ]}", flush=True)
        return
    print("all equal", flush=True)
    assert NOW  # the reference fetches are dated by the fixture


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve(), sys.argv[3:])
