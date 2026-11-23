"""The subcommands of `citybake`."""

from __future__ import annotations

import argparse
from pathlib import Path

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
    _add_dirs(parser)


def _run_fetch(args: argparse.Namespace) -> int:
    from citybake_cli.fetch import fetch

    areas = [load_area(args.areas_dir, key) for key in _area_keys(args)]
    release = latest_release(args.catalog)
    print(f"release {release}; areas: {', '.join(a.key for a in areas)}")
    fetch(
        areas,
        release,
        data_dir=args.data_dir,
        source=args.source,
        force=args.force,
        catalog=args.catalog,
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
)
