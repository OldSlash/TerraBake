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
    _add_dirs(parser)


def _run_fetch(args: argparse.Namespace) -> int:
    from citybake_cli.fetch import fetch
    from citybake_cli.retries import load_fetch_settings

    given: Path | None = args.settings
    settings = load_fetch_settings(given or Path("fetch.toml"), required=given is not None)
    areas = [load_area(args.areas_dir, key) for key in _area_keys(args)]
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
    )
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
    parser.add_argument("file", type=Path, help="a city file (.city.parquet)")


def _run_dump(args: argparse.Namespace) -> int:
    import sys

    from citymap import dump, read_city

    text = dump(read_city(args.file))
    sys.stdout.flush()
    sys.stdout.buffer.write(text.encode("utf-8"))
    sys.stdout.buffer.flush()
    return 0


def _configure_bake(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("areas", nargs="*", help="area names, as fetched")
    parser.add_argument("--all", action="store_true", help="bake every area in the areas folder")
    parser.add_argument("--layers", help="comma-separated layers to bake (default: all)")
    parser.add_argument("--ids", action="store_true", help="also write the ids side file")
    parser.add_argument(
        "--settings", type=Path, default=Path("bake.toml"), help="bake settings (bake.toml)"
    )
    _add_dirs(parser)


def _run_bake(args: argparse.Namespace) -> int:
    from citybake_cli.bake import run_bake

    layers = [n.strip() for n in args.layers.split(",") if n.strip()] if args.layers else None
    for key in _area_keys(args):
        run_bake(key, args.data_dir, args.settings, layers=layers, write_ids=args.ids)
    return 0


def _configure_stats(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("file", type=Path, help="a city file (.city.parquet)")


def _run_stats(args: argparse.Namespace) -> int:
    import json
    import sys

    from citybake_cli.bake import stats_of

    try:
        data = args.file.read_bytes()
    except OSError as error:
        raise CliError(f"cannot read {args.file}: {error}") from error
    sys.stdout.write(json.dumps(stats_of(data), indent=1) + chr(10))
    return 0


COMMANDS: tuple[Command, ...] = (
    Command(
        name="fetch",
        help="fetch the raw Overture data of areas from the current release",
        configure=_configure_fetch,
        run=_run_fetch,
    ),
    Command(
        name="inspect",
        help="measure the fetched data of areas and write inspection.json",
        configure=_configure_inspect,
        run=_run_inspect,
    ),
    Command(
        name="dump",
        help="print the canonical dump of a city file",
        configure=_configure_dump,
        run=_run_dump,
    ),
    Command(
        name="bake",
        help="bake fetched areas into city files with report and notice",
        configure=_configure_bake,
        run=_run_bake,
    ),
    Command(
        name="stats",
        help="print the size figures of a city file",
        configure=_configure_stats,
        run=_run_stats,
    ),
)
