"""Entry point of the command `citybake`.

Every subcommand is a `Command`: a name, a one-line help text, a function that adds its
arguments and a function that runs it. Errors raised on purpose by the two libraries become
one line on standard error and exit code 1, as do the command line's own errors
(`CliError`); anything else is a bug and keeps its traceback.
"""

from __future__ import annotations

import argparse
import sys
import traceback
from collections.abc import Sequence

from citybake import CitybakeError
from citybake_cli import __version__
from citybake_cli.command import Command
from citybake_cli.errors import CliError
from citymap import CitymapError

__all__ = ["Command", "build_parser", "default_commands", "main"]

EXIT_OK = 0
EXIT_ERROR = 1
EXIT_USAGE = 2  # argparse's own exit code for usage errors


def default_commands() -> list[Command]:
    """The subcommands of this build, in the order `--help` lists them."""
    from citybake_cli.commands import COMMANDS

    return list(COMMANDS)


def build_parser(commands: Sequence[Command]) -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="citybake",
        description="Fetch open map data and bake it into one city file per area.",
    )
    parser.add_argument("--version", action="version", version=f"citybake {__version__}")
    parser.add_argument(
        "--debug", action="store_true", help="print the full traceback when a command fails"
    )
    sub = parser.add_subparsers(dest="command", metavar="<command>", title="commands")
    sub.required = True
    for command in commands:
        child = sub.add_parser(command.name, help=command.help, description=command.help)
        command.configure(child)
        child.set_defaults(_run=command.run)
    return parser


def main(argv: Sequence[str] | None = None, commands: Sequence[Command] | None = None) -> int:
    """Run `citybake` with `argv` (default: the process arguments) and return the exit code."""
    parser = build_parser(default_commands() if commands is None else commands)
    try:
        args = parser.parse_args(argv)
    except SystemExit as exit_:
        # argparse exits 0 for --help and --version and 2 for usage errors.
        return exit_.code if isinstance(exit_.code, int) else EXIT_USAGE
    try:
        result = args._run(args)
    except (CitymapError, CitybakeError, CliError) as error:
        if args.debug:
            traceback.print_exc(file=sys.stderr)
        print(f"citybake: error: {error}", file=sys.stderr)
        return EXIT_ERROR
    return EXIT_OK if result is None else result
