"""A writer of the TOML the project's own files use: the settings files, presets and area
files.

Python reads TOML (`tomllib`) but does not write it. The files written here hold tables,
text, true and false, whole numbers, floats, lists of those, inline tables inside lists and
arrays of tables (`[[providers]]`). Floats are written by `repr`, which reads back to the
same double; text with the escapes of TOML's basic strings. `write_toml` reads what it wrote
back with `tomllib` and compares it, kind and value, before it replaces anything.
"""

from __future__ import annotations

import math
import os
import re
import tomllib
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

from citybake_cli.errors import CliError

BARE_KEY = re.compile(r"^[A-Za-z0-9_-]+$")
ESCAPES = {
    '"': '\\"',
    "\\": "\\\\",
    "\b": "\\b",
    "\t": "\\t",
    "\n": "\\n",
    "\f": "\\f",
    "\r": "\\r",
}


def _key(name: object) -> str:
    if not isinstance(name, str):
        raise CliError(f"TOML: a key must be text, not {name!r}")
    return name if BARE_KEY.match(name) else _string(name)


def _string(text: str) -> str:
    out = ['"']
    for char in text:
        if char in ESCAPES:
            out.append(ESCAPES[char])
        elif ord(char) < 0x20 or ord(char) == 0x7F:
            out.append(f"\\u{ord(char):04X}")
        else:
            out.append(char)
    out.append('"')
    return "".join(out)


def _is_table(value: object) -> bool:
    return isinstance(value, Mapping)


def _is_table_array(value: object) -> bool:
    return (
        isinstance(value, list)
        and bool(value)  # pyright: ignore[reportUnknownArgumentType]
        and all(isinstance(v, Mapping) for v in value)  # pyright: ignore[reportUnknownVariableType]
    )


def value_text(value: object, where: str = "value") -> str:
    """One value in TOML's inline form."""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if not math.isfinite(value):
            raise CliError(f"TOML: {where} is {value!r}, which the project's files never hold")
        return repr(value)
    if isinstance(value, str):
        return _string(value)
    if isinstance(value, Mapping):
        items = ", ".join(
            f"{_key(k)} = {value_text(v, f'{where}.{k}')}"
            for k, v in value.items()  # pyright: ignore[reportUnknownVariableType, reportUnknownArgumentType]
        )
        return "{ " + items + " }" if items else "{}"
    if isinstance(value, Sequence):
        return (
            "["
            + ", ".join(value_text(v, f"{where}[{i}]") for i, v in enumerate(value))  # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType]
            + "]"
        )
    raise CliError(f"TOML: {where} is a {type(value).__name__}, which cannot be written")


def _table_lines(table: Mapping[str, Any], path: list[str], out: list[str]) -> None:
    plain = [(k, v) for k, v in table.items() if not _is_table(v) and not _is_table_array(v)]
    tables = [(k, v) for k, v in table.items() if _is_table(v)]
    arrays = [(k, v) for k, v in table.items() if _is_table_array(v)]
    for key, value in plain:
        out.append(f"{_key(key)} = {value_text(value, '.'.join([*path, key]))}")
    for key, value in tables:
        inner = [*path, key]
        holds_plain = any(not _is_table(v) and not _is_table_array(v) for v in value.values())
        if holds_plain or not value:
            # a table of tables only needs no header of its own
            if out:
                out.append("")
            out.append("[" + ".".join(_key(k) for k in inner) + "]")
        _table_lines(value, inner, out)
    for key, value in arrays:
        inner = [*path, key]
        for element in value:
            if out:
                out.append("")
            out.append("[[" + ".".join(_key(k) for k in inner) + "]]")
            _table_lines(element, inner, out)


def dumps(data: Mapping[str, Any], header: Sequence[str] = ()) -> str:
    """The mapping as TOML text, with `header` as comment lines at the top."""
    out: list[str] = [f"# {line}" if line else "#" for line in header]
    if out:
        out.append("")
    body: list[str] = []
    _table_lines(data, [], body)
    out.extend(body)
    return "\n".join(out).rstrip("\n") + "\n"


def same(a: object, b: object) -> bool:
    """Equal in value and kind: a whole number is not a float, true is not 1, floats bit for
    bit."""
    if isinstance(a, bool) or isinstance(b, bool):
        return type(a) is type(b) and a == b
    if isinstance(a, float) or isinstance(b, float):
        return (
            isinstance(a, float)
            and isinstance(b, float)
            and (a == b and math.copysign(1.0, a) == math.copysign(1.0, b))
        )
    if isinstance(a, Mapping) and isinstance(b, Mapping):
        return list(a) == list(b) and all(same(a[k], b[k]) for k in a)  # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType]
    if isinstance(a, list | tuple) and isinstance(b, list | tuple):
        return len(a) == len(b) and all(same(x, y) for x, y in zip(a, b, strict=True))  # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType]
    return type(a) is type(b) and a == b


def _unordered(value: object) -> object:
    """Tables compared without their key order: `tomllib` gives a table's plain keys
    before its sub-tables, whatever order they were meant in."""
    if isinstance(value, Mapping):
        return {k: _unordered(value[k]) for k in sorted(value)}  # pyright: ignore[reportUnknownVariableType, reportUnknownArgumentType]
    if isinstance(value, list | tuple):
        return [_unordered(v) for v in value]  # pyright: ignore[reportUnknownVariableType]
    return value


def checked_text(data: Mapping[str, Any], header: Sequence[str] = ()) -> str:
    """`dumps`, read back with `tomllib` and refused unless it gives the same values."""
    text = dumps(data, header)
    try:
        back = tomllib.loads(text)
    except tomllib.TOMLDecodeError as error:  # pragma: no cover - a bug of this writer
        raise CliError(f"TOML: the text written does not read back: {error}") from error
    if not same(_unordered(back), _unordered(dict(data))):
        raise CliError("TOML: the text written does not read back to the same values")
    return text


def write_toml(path: Path, data: Mapping[str, Any], header: Sequence[str] = ()) -> None:
    """Write `data` to `path` through a file beside it, replacing `path` only once the text
    reads back to the same values."""
    text = checked_text(data, header)
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_name(f".{path.name}.partial")
    partial.write_text(text, encoding="utf-8", newline="\n")
    os.replace(partial, path)
