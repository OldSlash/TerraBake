"""The subcommands of `citybake`."""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any

from citybake_cli.areas import all_area_keys, load_area
from citybake_cli.command import Command
from citybake_cli.errors import CliError
from citybake_cli.overture import BUCKET, CATALOG_URL, latest_release


def _add_dirs(parser: argparse.ArgumentParser) -> None:
    parser.add_argument(
        "--areas-dir", type=Path, default=Path("areas"), help="folder of area files (areas)"
    )
    parser.add_argument(
        "--data-dir", type=Path, default=Path("data"), help="folder of local data (data)"
    )


def _add_baked_dir(parser: argparse.ArgumentParser) -> None:
    parser.add_argument(
        "--baked-dir",
        type=Path,
        default=None,
        help="folder of the baked files (default: <data-dir>/baked); the raw data stays in "
        "<data-dir>/raw",
    )


def _area_keys(args: argparse.Namespace) -> list[str]:
    keys: list[str] = list(args.areas)
    if args.all:
        if keys:
            raise CliError("give area names or --all, not both")
        keys = all_area_keys(args.areas_dir)
        if not keys:
            raise CliError(f"no area files in {args.areas_dir}")
    if not keys:
        raise CliError("name at least one area, or give --all")
    return keys


def _configure_fetch(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("areas", nargs="*", help="area names, as in areas/<name>.toml")
    parser.add_argument("--all", action="store_true", help="fetch every area in the areas folder")
    parser.add_argument(
        "--force", action="store_true", help="fetch again although the release is already there"
    )
    parser.add_argument(
        "--source", default=BUCKET, help=f"release root: the bucket ({BUCKET}) or a local folder"
    )
    parser.add_argument(
        "--catalog", default=CATALOG_URL, help="STAC catalogue (URL or file) that names the release"
    )
    parser.add_argument(
        "--settings",
        type=Path,
        default=None,
        help="retry settings (fetch.toml; without the file, the defaults)",
    )
    parser.add_argument(
        "--bake-settings",
        type=Path,
        default=Path("bake.toml"),
        help="bake settings whose [tiles] and unit give the tiles the fetch covers (bake.toml)",
    )
    parser.add_argument(
        "--margin",
        type=float,
        default=None,
        help="metres fetched around the area's tiles (default: [tiles] margin_m)",
    )
    _add_dirs(parser)


def _run_fetch(args: argparse.Namespace) -> int:
    from citybake_cli.fetch import check_margin, fetch, read_bake_settings
    from citybake_cli.retries import load_fetch_settings
    from citybake_cli.warning import warn

    given: Path | None = args.settings
    settings = load_fetch_settings(given or Path("fetch.toml"), required=given is not None)
    bake_settings = read_bake_settings(args.bake_settings)
    tiles = bake_settings.tiles
    margin = None if args.margin is None else check_margin(args.margin, "--margin")
    areas = [load_area(args.areas_dir, key, mode=tiles.mode) for key in _area_keys(args)]
    for area in areas:
        warn(area, tiles, bake_settings.unit_m, margin)
    retries: list[dict[str, Any]] = []
    release = latest_release(args.catalog, settings, record=retries)
    print(f"release {release}; areas: {', '.join(a.key for a in areas)}")
    fetch(
        areas,
        release,
        data_dir=args.data_dir,
        source=args.source,
        force=args.force,
        catalog=args.catalog,
        settings=settings,
        retries=retries,
        tiles=tiles,
        unit_m=bake_settings.unit_m,
        margin_m=margin,
    )
    return 0


def _configure_fetch_terrain(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("areas", nargs="*", help="area names, as in areas/<name>.toml")
    parser.add_argument("--all", action="store_true", help="fetch every area in the areas folder")
    parser.add_argument(
        "--force", action="store_true", help="fetch again although today's fetch is there"
    )
    parser.add_argument(
        "--settings",
        type=Path,
        default=Path("terrain.toml"),
        help="providers and grid (terrain.toml)",
    )
    parser.add_argument(
        "--fetch-settings",
        type=Path,
        default=None,
        help="retry settings (fetch.toml; without the file, the defaults)",
    )
    parser.add_argument(
        "--bake-settings",
        type=Path,
        default=Path("bake.toml"),
        help="bake settings whose [tiles] give the tiles the fetch covers (bake.toml)",
    )
    _add_dirs(parser)


def _run_fetch_terrain(args: argparse.Namespace) -> int:
    from citybake_cli.bake import load_settings
    from citybake_cli.retries import load_fetch_settings
    from citybake_cli.terrain_fetch import fetch_terrain
    from citybake_cli.terrain_settings import load_terrain_settings

    settings = load_terrain_settings(args.settings)
    bake = load_settings(args.bake_settings)
    given: Path | None = args.fetch_settings
    fetch_settings = load_fetch_settings(given or Path("fetch.toml"), required=given is not None)
    areas = [load_area(args.areas_dir, key, bake.tiles.mode) for key in _area_keys(args)]
    fetch_terrain(
        areas,
        data_dir=args.data_dir,
        settings=settings,
        fetch_settings=fetch_settings,
        force=args.force,
        tiles=bake.tiles,
        unit_m=bake.unit_m,
    )
    return 0


def _configure_fetch_basemap(parser: argparse.ArgumentParser) -> None:
    parser.add_argument(
        "--force", action="store_true", help="fetch again although the base map is complete"
    )
    parser.add_argument(
        "--settings",
        type=Path,
        default=Path("basemap.toml"),
        help="source, version and files (basemap.toml)",
    )
    parser.add_argument(
        "--fetch-settings",
        type=Path,
        default=None,
        help="retry settings (fetch.toml; without the file, the defaults)",
    )
    parser.add_argument(
        "--data-dir", type=Path, default=Path("data"), help="folder of local data (data)"
    )


def _run_fetch_basemap(args: argparse.Namespace) -> int:
    from citybake_cli.basemap import fetch_basemap, load_basemap_settings
    from citybake_cli.retries import load_fetch_settings

    settings = load_basemap_settings(args.settings)
    given: Path | None = args.fetch_settings
    fetch_settings = load_fetch_settings(given or Path("fetch.toml"), required=given is not None)
    fetch_basemap(settings, fetch_settings, data_dir=args.data_dir, force=args.force)
    return 0


def _configure_inspect(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("areas", nargs="*", help="area names, as in areas/<name>.toml")
    parser.add_argument("--all", action="store_true", help="inspect every area in the areas folder")
    _add_dirs(parser)


def _run_inspect(args: argparse.Namespace) -> int:
    from citybake_cli.fetch import latest_fetch
    from citybake_cli.inspect_data import write_inspection

    for key in _area_keys(args):
        folder = latest_fetch(args.data_dir, key)
        target = write_inspection(folder)
        print(f"{key}: {target}")
    return 0


def _configure_dump(parser: argparse.ArgumentParser) -> None:
    parser.add_argument(
        "file", type=Path, help="a city file (.city.parquet) or a terrain file (.terrain.parquet)"
    )


def _read_file(path: Path) -> bytes:
    try:
        return path.read_bytes()
    except OSError as error:
        raise CliError(f"cannot read {path}: {error}") from error


def _run_dump(args: argparse.Namespace) -> int:
    import sys

    from citymap import dump, is_terrain, read_city, read_terrain, terrain_dump

    data = _read_file(args.file)
    text = terrain_dump(read_terrain(data)) if is_terrain(data) else dump(read_city(data))
    sys.stdout.flush()
    sys.stdout.buffer.write(text.encode("utf-8"))
    sys.stdout.buffer.flush()
    return 0


def _configure_bake(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("areas", nargs="*", help="area names, as fetched")
    parser.add_argument("--all", action="store_true", help="bake every area in the areas folder")
    parser.add_argument("--layers", help="comma-separated layers to bake (default: all)")
    parser.add_argument("--ids", action="store_true", help="also write the id file of every tile")
    parser.add_argument(
        "--settings", type=Path, default=Path("bake.toml"), help="bake settings (bake.toml)"
    )
    _add_trace_memory(parser)
    parser.add_argument(
        "--workers",
        type=int,
        default=1,
        help=(
            "bake this many chunks at once in separate processes (1: one process); each "
            "worker holds a chunk, and the files written do not change"
        ),
    )
    _add_dirs(parser)
    _add_baked_dir(parser)


def _add_trace_memory(parser: argparse.ArgumentParser) -> None:
    parser.add_argument(
        "--trace-memory",
        action="store_true",
        help=(
            "trace Python's allocations and give their peaks in the report (slows the run "
            "several times; the files written do not change)"
        ),
    )


def _run_bake(args: argparse.Namespace) -> int:
    from citybake_cli.bake import run_bake

    layers = [n.strip() for n in args.layers.split(",") if n.strip()] if args.layers else None
    for key in _area_keys(args):
        run_bake(
            key,
            args.data_dir,
            args.settings,
            layers=layers,
            write_ids=args.ids,
            areas_dir=args.areas_dir,
            trace_memory=args.trace_memory,
            workers=args.workers,
            baked_dir=args.baked_dir,
        )
    return 0


def _configure_join(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("areas", nargs="*", help="area names, as baked")
    parser.add_argument("--all", action="store_true", help="join every area in the areas folder")
    parser.add_argument(
        "--ids", action="store_true", help="also write the id file of the joined file"
    )
    parser.add_argument(
        "--settings",
        type=Path,
        default=Path("bake.toml"),
        help="bake settings whose [tiles] mode says where the tiles are (bake.toml)",
    )
    parser.add_argument(
        "--terrain-settings",
        type=Path,
        default=Path("terrain.toml"),
        help="terrain settings whose [grid] block_m the joined terrain file takes (terrain.toml)",
    )
    _add_trace_memory(parser)
    _add_dirs(parser)
    _add_baked_dir(parser)


def _run_join(args: argparse.Namespace) -> int:
    from citybake_cli.join import run_join

    for key in _area_keys(args):
        run_join(
            key,
            args.data_dir,
            args.settings,
            write_ids=args.ids,
            terrain_settings_path=args.terrain_settings,
            trace_memory=args.trace_memory,
            baked_dir=args.baked_dir,
            areas_dir=args.areas_dir,
        )
    return 0


def _configure_bake_terrain(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("areas", nargs="*", help="area names, as fetched with fetch-terrain")
    parser.add_argument("--all", action="store_true", help="bake every area in the areas folder")
    parser.add_argument(
        "--settings", type=Path, default=Path("terrain.toml"), help="grid (terrain.toml)"
    )
    parser.add_argument(
        "--bake-settings",
        type=Path,
        default=Path("bake.toml"),
        help="bake settings: [tiles], [output] and the tool's source (bake.toml)",
    )
    _add_dirs(parser)
    _add_baked_dir(parser)


def _run_bake_terrain(args: argparse.Namespace) -> int:
    from citybake_cli.terrain_bake import run_terrain_bake
    from citybake_cli.terrain_settings import load_terrain_settings

    settings = load_terrain_settings(args.settings)
    for key in _area_keys(args):
        run_terrain_bake(
            key,
            args.data_dir,
            settings,
            args.bake_settings,
            areas_dir=args.areas_dir,
            baked_dir=args.baked_dir,
        )
    return 0


def _configure_stats(parser: argparse.ArgumentParser) -> None:
    parser.add_argument(
        "file", type=Path, help="a city file (.city.parquet) or a terrain file (.terrain.parquet)"
    )


def _run_stats(args: argparse.Namespace) -> int:
    import json
    import sys

    from citybake_cli.bake import stats_of
    from citybake_cli.terrain_bake import terrain_stats_of
    from citymap import is_terrain

    data = _read_file(args.file)
    figures = terrain_stats_of(data) if is_terrain(data) else stats_of(data)
    sys.stdout.write(json.dumps(figures, indent=1) + chr(10))
    return 0


def _configure_serve(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--port", type=int, default=8000, help="port (8000)")
    parser.add_argument(
        "--bind", default="127.0.0.1", help="loopback address to listen on (127.0.0.1)"
    )
    parser.add_argument(
        "--areas-dir",
        type=Path,
        action="append",
        default=None,
        help="an area folder; give it again for more (areas and data/areas-extra)",
    )
    parser.add_argument(
        "--data-dir", type=Path, default=Path("data"), help="folder of local data (data)"
    )


def _run_serve(args: argparse.Namespace) -> int:
    from citybake_cli.serve import serve

    return serve(
        port=args.port, bind=args.bind, area_folders=args.areas_dir, data_dir=args.data_dir
    )


def _box_of(text: str) -> tuple[float, float, float, float]:
    try:
        values = [float(v) for v in text.replace(",", " ").split()]
    except ValueError:
        raise argparse.ArgumentTypeError(f"--box {text!r}: four numbers W S E N") from None
    if len(values) != 4:
        raise argparse.ArgumentTypeError(f"--box {text!r}: four numbers W S E N")
    west, south, east, north = values
    if not (-180 <= west < east <= 180 and -90 <= south < north <= 90):
        raise argparse.ArgumentTypeError(f"--box {text!r}: not a box of longitudes and latitudes")
    return west, south, east, north


def _configure_world(parser: argparse.ArgumentParser) -> None:
    steps = parser.add_subparsers(dest="world_step", required=True)
    plan = steps.add_parser("plan", help="choose tiles of the world and group them into pieces")
    plan.add_argument("name", help="the plan's name: lower-case letters, digits and hyphens")
    plan.add_argument(
        "--box",
        type=_box_of,
        action="append",
        default=[],
        help='keep the land cells in a box "W,S,E,N" (repeatable)',
    )
    plan.add_argument(
        "--country",
        action="append",
        default=[],
        help="keep the cells with land of a country, ISO 3166-1 alpha-3 (repeatable)",
    )
    plan.add_argument("--cells", type=Path, default=None, help="file of cells to add")
    plan.add_argument("--tiles", type=Path, default=None, help="file of tiles to add")
    plan.add_argument("--skip-tiles", type=Path, default=None, help="file of tiles to leave out")
    plan.add_argument("--release", default=None, help="the release (default: the newest)")
    plan.add_argument("--force", action="store_true", help="make an existing plan again")
    plan.add_argument(
        "--source", default=BUCKET, help=f"release root: the bucket ({BUCKET}) or a local folder"
    )
    plan.add_argument(
        "--catalog", default=CATALOG_URL, help="STAC catalogue (URL or file) naming the newest"
    )
    run = steps.add_parser("run", help="fetch, bake and clear the pieces of a plan in turn")
    run.add_argument("name", help="the plan's name")
    run.add_argument("--pieces", type=int, default=None, help="stop after this many pieces")
    run.add_argument("--keep-raw", action="store_true", help="keep the raw data of each piece")
    run.add_argument(
        "--again",
        action="store_true",
        help="bake every tile of the plan again, although the grid holds it from the same "
        "release, settings and tool version",
    )
    run.add_argument(
        "--recheck",
        action="store_true",
        help="check the tiles of the pieces that have their marker too, and remove the marker "
        "of a piece holding a tile that is not done",
    )
    run.add_argument("--workers", type=int, default=1, help="the bake's workers (1)")
    _add_baked_dir(run)
    for sub in (plan, run):
        sub.add_argument(
            "--world", type=Path, default=Path("world.toml"), help="world settings (world.toml)"
        )
        sub.add_argument(
            "--settings", type=Path, default=Path("bake.toml"), help="bake settings (bake.toml)"
        )
        sub.add_argument(
            "--fetch-settings", type=Path, default=None, help="retry settings (fetch.toml)"
        )
        sub.add_argument(
            "--data-dir", type=Path, default=Path("data"), help="folder of local data (data)"
        )


def _run_world(args: argparse.Namespace) -> int:
    from citybake_cli.retries import load_fetch_settings
    from citybake_cli.world import WORLD, Choice, load_world_settings, make_plan, run_plan

    given: Path | None = args.fetch_settings
    fetch_settings = load_fetch_settings(given or Path("fetch.toml"), required=given is not None)
    world_dir = args.data_dir / WORLD
    if args.world_step == "plan":
        choice = Choice(
            boxes=list(args.box),
            countries=[c.upper() for c in args.country],
            cells_file=args.cells,
            tiles_file=args.tiles,
            skip_file=args.skip_tiles,
        )
        make_plan(
            args.name,
            choice,
            world_dir=world_dir,
            world_settings=load_world_settings(args.world),
            bake_settings_path=args.settings,
            release=args.release,
            catalog=args.catalog,
            source=args.source,
            fetch_settings=fetch_settings,
            force=args.force,
        )
        return 0
    if args.pieces is not None and args.pieces < 1:
        raise CliError(f"--pieces must be 1 or more, not {args.pieces}")
    run_plan(
        args.name,
        world_dir=world_dir,
        baked=args.baked_dir,
        pieces=args.pieces,
        keep_raw=args.keep_raw,
        workers=args.workers,
        fetch_settings=fetch_settings,
        again=args.again,
        recheck=args.recheck,
    )
    return 0


COMMANDS: tuple[Command, ...] = (
    Command(
        name="fetch",
        help="fetch the raw Overture data of areas from the current release",
        configure=_configure_fetch,
        run=_run_fetch,
    ),
    Command(
        name="fetch-terrain",
        help="fetch the elevation tiles of areas from the provider their box falls in",
        configure=_configure_fetch_terrain,
        run=_run_fetch_terrain,
    ),
    Command(
        name="fetch-basemap",
        help="fetch the coarse map of the world on which the bake panel shows an area",
        configure=_configure_fetch_basemap,
        run=_run_fetch_basemap,
    ),
    Command(
        name="inspect",
        help="measure the fetched data of areas and write inspection.json",
        configure=_configure_inspect,
        run=_run_inspect,
    ),
    Command(
        name="dump",
        help="print the canonical dump of a city file or a terrain file",
        configure=_configure_dump,
        run=_run_dump,
    ),
    Command(
        name="bake",
        help="bake fetched areas by tiles into tile sets with set.json, notice and report",
        configure=_configure_bake,
        run=_run_bake,
    ),
    Command(
        name="join",
        help="join the tiles of baked areas into one city file (and one terrain file) each",
        configure=_configure_join,
        run=_run_join,
    ),
    Command(
        name="bake-terrain",
        help="bake the fetched elevation tiles of areas into terrain tiles beside their city tiles",
        configure=_configure_bake_terrain,
        run=_run_bake_terrain,
    ),
    Command(
        name="stats",
        help="print the size figures of a city file or a terrain file",
        configure=_configure_stats,
        run=_run_stats,
    ),
    Command(
        name="world",
        help="plan the tiles of the world in pieces, and run a plan piece by piece",
        configure=_configure_world,
        run=_run_world,
    ),
    Command(
        name="serve",
        help="serve the repository and the bake API on a loopback address",
        configure=_configure_serve,
        run=_run_serve,
    ),
)
