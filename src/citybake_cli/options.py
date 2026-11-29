"""The options of the five commands that a run can set, described for a program: name, kind,
choices, default and one line of help, the defaults being the commands' own (a test reads
them from the parsers).

The settings files, the area folder, the data folder and the output folder of a command are
set by the run itself and are not options here.
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from citybake.layers import LAYERS
from citybake_cli.errors import CliError
from citybake_cli.overture import BUCKET, CATALOG_URL

STEPS = ("fetch", "fetch-terrain", "bake", "bake-terrain", "join")
# a run of its own: this step alone, with no area
BASEMAP_STEP = "fetch-basemap"


@dataclass(frozen=True)
class OptionInfo:
    """One option of a command. `kind` is `bool`, `whole`, `number`, `text` or `names`
    (a list of the `choices`); `default` None means the option is not given."""

    name: str
    flag: str
    kind: str
    default: Any
    help: str
    choices: tuple[str, ...] = ()
    minimum: float | None = None
    may_be_none: bool = False

    def as_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "flag": self.flag,
            "kind": self.kind,
            "default": list(self.default) if isinstance(self.default, tuple) else self.default,
            "help": self.help,
            "choices": list(self.choices),
            "minimum": self.minimum,
            "may_be_none": self.may_be_none,
        }


OPTIONS: dict[str, tuple[OptionInfo, ...]] = {
    "fetch": (
        OptionInfo("force", "--force", "bool", False, "fetch again although the release is there"),
        OptionInfo(
            "margin",
            "--margin",
            "number",
            None,
            "metres fetched around the area's tiles; none: bake.tiles.margin_m",
            minimum=0.0,
            may_be_none=True,
        ),
        OptionInfo("source", "--source", "text", BUCKET, "release root: the bucket or a folder"),
        OptionInfo("catalog", "--catalog", "text", CATALOG_URL, "catalogue naming the release"),
    ),
    "fetch-terrain": (
        OptionInfo(
            "force", "--force", "bool", False, "fetch again although today's fetch is there"
        ),
    ),
    "bake": (
        OptionInfo(
            "layers",
            "--layers",
            "names",
            None,
            "layers to bake; none: every layer",
            choices=tuple(LAYERS),
            may_be_none=True,
        ),
        OptionInfo("ids", "--ids", "bool", False, "also write the id file of every tile"),
        OptionInfo(
            "workers",
            "--workers",
            "whole",
            1,
            "chunks baked at once in separate processes; the files do not change",
            minimum=1,
        ),
        OptionInfo(
            "trace_memory",
            "--trace-memory",
            "bool",
            False,
            "trace Python's allocations for the report (several times slower)",
        ),
    ),
    "bake-terrain": (),
    "join": (
        OptionInfo("ids", "--ids", "bool", False, "also write the id file of the joined file"),
        OptionInfo(
            "trace_memory",
            "--trace-memory",
            "bool",
            False,
            "trace Python's allocations for the report (several times slower)",
        ),
    ),
    BASEMAP_STEP: (
        OptionInfo(
            "force", "--force", "bool", False, "fetch again although the base map is complete"
        ),
    ),
}


def _checked(option: OptionInfo, value: Any, where: str) -> Any:
    if value is None:
        if option.may_be_none:
            return None
        raise CliError(f"{where} must be given")
    if option.kind == "bool":
        if not isinstance(value, bool):
            raise CliError(f"{where} must be true or false")
        return value
    if option.kind in ("whole", "number"):
        whole = option.kind == "whole"
        if (
            isinstance(value, bool)
            or not isinstance(value, int | float)
            or (whole and not isinstance(value, int))
            or not math.isfinite(value)
        ):
            raise CliError(f"{where} must be a {'whole number' if whole else 'number'}")
        if option.minimum is not None and value < option.minimum:
            raise CliError(f"{where} must be {option.minimum:g} or more, not {value}")
        return value
    if option.kind == "text":
        if not isinstance(value, str) or not value:
            raise CliError(f"{where} must be text")
        return value
    names: list[Any] = list(value) if isinstance(value, list) else []  # pyright: ignore[reportUnknownArgumentType]
    if not isinstance(value, list) or not names or not all(isinstance(v, str) for v in names):
        raise CliError(f"{where} must be a list of names")
    unknown = [v for v in names if v not in option.choices]
    if unknown:
        raise CliError(
            f"{where} names unknown {', '.join(unknown)}; one of {', '.join(option.choices)}"
        )
    return names


def check_options(given: Mapping[str, Any]) -> dict[str, dict[str, Any]]:
    """The options of a run, per command, checked; every option not given takes its
    default. A command or option not described is refused, naming it."""
    if not isinstance(given, Mapping):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise CliError("options must be a table of commands")
    unknown = sorted(set(given) - set(OPTIONS))
    if unknown:
        raise CliError(f"options: no command {', '.join(unknown)}; commands: {', '.join(OPTIONS)}")
    out: dict[str, dict[str, Any]] = {}
    for command, options in OPTIONS.items():
        values = given.get(command, {})
        if not isinstance(values, Mapping):
            raise CliError(f"options.{command} must be a table")
        names = {o.name for o in options}
        extra = sorted(set(values) - names)  # pyright: ignore[reportUnknownArgumentType]
        if extra:
            raise CliError(
                f"options.{command}: unknown option {', '.join(extra)}; options: "
                + (", ".join(sorted(names)) or "none")
            )
        out[command] = {
            o.name: _checked(o, values[o.name], f"options.{command}.{o.name}")
            if o.name in values
            else o.default
            for o in options
        }
    return out


def option_arguments(command: str, values: Mapping[str, Any]) -> list[str]:
    """The command-line arguments of a command's checked options, leaving out every option
    at its default so that the command reads as a person would type it."""
    args: list[str] = []
    for option in OPTIONS[command]:
        value = values.get(option.name, option.default)
        if value == option.default and type(value) is type(option.default):
            continue
        if option.kind == "bool":
            if value:
                args.append(option.flag)
        elif option.kind == "names":
            args += [option.flag, ",".join(value)]
        elif value is not None:
            args += [option.flag, repr(value) if isinstance(value, float) else str(value)]
    return args


def description() -> dict[str, list[dict[str, Any]]]:
    """The options of the five steps (the base map's fetch is a run of its own)."""
    return {command: [o.as_dict() for o in OPTIONS[command]] for command in STEPS}
