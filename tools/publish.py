"""Stage an explicit selection and atomically publish it. Run as python -m tools.publish."""

import argparse
import hashlib
import json
import re
import shutil
import tempfile
import tomllib
from collections.abc import Callable
from pathlib import Path
from typing import Any

from tools.check_seams import StripCheck

from citybake.settings import BakeSettings
from citybake.tiles.grid import TileGrid
from citybake_cli.areas import area_from_mapping, area_tiles, load_area
from citybake_cli.bake import load_settings
from citybake_cli.errors import CliError
from citybake_cli.tile_set import CITY, SOURCES, common_fields, tile_stem
from citybake_cli.verify_tile import verify_tile
from citybake_cli.world import (
    _toml_tables,
    check_name,
    plan_bake_settings,
    plan_folder,
    read_plan,
    world_settings_from,
)
from citymap.extras import SUFFIX


def safe_id(value: str) -> str:
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}", value):
        raise CliError(f"invalid dataset ID: {value}")
    return value


def pin(root: Path, dataset: str) -> dict[str, Any]:
    folder = root / safe_id(dataset)
    m = json.loads((folder / "manifest.json").read_bytes())
    if (
        m.get("id") != dataset
        or m.get("version") != 1
        or m.get("citymap") != 0
        or m.get("required") != ["citymap-v0"]
    ):
        raise CliError("incompatible dataset or required capability")
    return m


def planned(
    world: Path, name: str
) -> tuple[BakeSettings, str, list[tuple[TileGrid, list[tuple[int, int]]]]]:
    check_name(name)
    plan = read_plan(world, name)
    folder = plan_folder(world, name)
    cfg = world_settings_from(_toml_tables(plan["world"]))
    bake = plan_bake_settings((folder / "bake.toml").read_text(encoding="utf8"), cfg)
    tiles = []
    for n, piece in enumerate(plan["pieces"], 1):
        key = f"{name}-{n:04d}"
        if key != piece["key"]:
            raise CliError("invalid plan key")
        path = folder / "areas" / f"{key}.toml"
        part = area_from_mapping(key, tomllib.loads(path.read_text(encoding="utf8"))).tiles
        if not part or len(part) != piece["tiles"]:
            raise CliError(f"incomplete plan {key}")
        tiles.extend(part)
    if len(tiles) != plan["tiles"] or len(set(tiles)) != len(tiles):
        raise CliError("invalid plan selection")
    area = area_from_mapping(name, {"name": name, "tiles": [list(t) for t in tiles]})
    return bake, plan["release"], area_tiles(area, bake.tiles, bake.unit_m)


def publish(
    root: Path,
    dataset: str,
    *,
    area: str | None = None,
    plan: str | None = None,
    world: Path = Path("data/world"),
    baked: Path | None = None,
    settings: Path = Path("bake.toml"),
    areas: Path = Path("areas"),
    cancelled: Callable[[], bool] = lambda: False,
) -> Path:
    dest = root / safe_id(dataset)
    if dest.exists():
        raise CliError(f"dataset already exists: {dataset}")
    if bool(area) == bool(plan):
        raise CliError("select exactly one area or plan")
    release = None
    if plan:
        bake, release, selection = planned(world, plan)
        source = (baked or world / "baked") / "grid"
    else:
        assert area
        safe_id(area)
        bake = load_settings(settings)
        selection = area_tiles(load_area(areas, area, bake.tiles.mode), bake.tiles, bake.unit_m)
        source = (baked or Path("data/baked")) / ("grid" if bake.tiles.mode == "grid" else area)
    if not selection or source.resolve() in (dest.resolve(), *dest.resolve().parents):
        raise CliError("empty selection or snapshot inside working set")
    common = common_fields(selection[0][0], bake.tiles.size_m, bake.unit_m)
    descriptor = json.loads((source / "set.json").read_bytes())
    if any(descriptor.get(k) != v for k, v in common.items()):
        raise CliError("incompatible working grid")
    root.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=root, prefix=".stage-") as tmp:
        stage = Path(tmp) / "snapshot"
        stage.mkdir()
        count = 0
        notices = set()

        def check():
            if cancelled():
                raise CliError("publication cancelled")

        for grid, tiles in selection:
            sub = "tiles" if grid.strip is None else str(grid.strip)
            out = stage / sub
            out.mkdir()
            seams = StripCheck(grid.strip or 0, set(tiles), grid.edge, bake.unit_m)
            previous = None
            for i, j in sorted(tiles, key=lambda t: (t[1], t[0])):
                check()
                stem = tile_stem(i, j)
                for suffix in [CITY, SOURCES, *([SUFFIX] if bake.extras else [])]:
                    path = source / sub / (stem + suffix)
                    if not path.is_file():
                        raise CliError(f"missing tile component: {path}")
                    shutil.copyfile(path, out / path.name)
                h, credits = verify_tile(out, grid, i, j, bake, release)
                release = h["release"]
                notices.update(credits)
                if previous is not None and previous != j:
                    seams.row_done(previous)
                previous = j
                seams.add_tile((i, j), out / (stem + CITY))
                count += 1
            if seams.finish().failures:
                raise CliError(f"invalid internal seam: {seams.failures[0]}")
        credit = (source / "NOTICE.txt").read_text(encoding="utf8")
        if not count or not release or release not in credit:
            raise CliError("missing release notice")
        if notices:
            credit += "\n" + "\n".join(sorted(notices)) + "\n"
        (stage / "NOTICE.txt").write_text(credit, encoding="utf8", newline="\n")
        effective = bake.as_dict()
        digest = hashlib.sha256(json.dumps(effective, sort_keys=True).encode()).hexdigest()
        manifest = dict(
            id=dataset,
            version=1,
            citymap=0,
            required=["citymap-v0"],
            release=release,
            grid=common,
            settings=effective,
            settings_sha256=digest,
            optional=list(bake.extras),
            credits=["NOTICE.txt"],
            tiles=count,
            selection=area or plan,
        )
        (stage / "manifest.json").write_text(
            json.dumps(manifest, sort_keys=True, indent=1) + "\n", encoding="utf8", newline="\n"
        )
        check()
        if dest.exists():
            raise CliError(f"dataset already exists: {dataset}")
        stage.rename(dest)
    return dest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("dataset")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--area")
    group.add_argument("--plan")
    for option, default in {
        "baked": None,
        "world": "data/world",
        "areas": "areas",
        "settings": "bake.toml",
    }.items():
        parser.add_argument("--" + option, type=Path, default=default)
    try:
        print(publish(**vars(parser.parse_args())))
    except (OSError, CliError, ValueError) as e:
        parser.error(str(e))


if __name__ == "__main__":
    main()
