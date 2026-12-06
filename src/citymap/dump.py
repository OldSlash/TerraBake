"""The canonical dump of a city file: one fixed text notation that every reader prints the
same way, so that two readers can be compared byte for byte."""

from __future__ import annotations

import struct
from collections.abc import Iterator
from typing import Any

import numpy as np

from citymap.schema import DECIMAL_COLUMNS, LAYER_COLUMNS, ROLE_NAMES
from citymap.types import CityFile

_SHORT_ESCAPES = {
    '"': '\\"',
    "\\": "\\\\",
    "\b": "\\b",
    "\f": "\\f",
    "\n": "\\n",
    "\r": "\\r",
    "\t": "\\t",
}


def dump_string(text: str) -> str:
    """A JSON string that escapes only quotes, backslashes and control characters."""
    out = ['"']
    for char in text:
        if char in _SHORT_ESCAPES:
            out.append(_SHORT_ESCAPES[char])
        elif ord(char) < 0x20:
            out.append(f"\\u{ord(char):04x}")
        else:
            out.append(char)
    out.append('"')
    return "".join(out)


def dump_value(value: Any) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool | np.bool_):
        return "true" if value else "false"
    if isinstance(value, int | np.integer):
        number = int(value)
        if abs(number) < 2**53:
            return str(number)
        return "f64:" + struct.pack(">d", float(number)).hex()
    if isinstance(value, float | np.floating):
        number = float(value)
        if number.is_integer() and abs(number) < 2**53:
            return str(int(number))
        return "f64:" + struct.pack(">d", number).hex()
    if isinstance(value, str):
        return dump_string(value)
    raise TypeError(f"no dump notation for {type(value).__name__}")


def _leaves(value: Any, path: str) -> Iterator[tuple[str, str]]:
    if isinstance(value, dict):
        if not value:
            yield path, "{}"
        for key, item in value.items():
            yield from _leaves(item, f"{path}.{key}" if path else str(key))
    elif isinstance(value, list):
        if not value:
            yield path, "[]"
        for index, item in enumerate(value):
            yield from _leaves(item, f"{path}.{index}" if path else str(index))
    else:
        yield path, dump_value(value)


def header_lines(header: dict[str, Any]) -> Iterator[str]:
    """The header's lines of a dump: every leaf by its path, in sorted order."""
    for path, value in sorted(_leaves(header, "")):
        yield f"header {path} {value}"


def dump_lines(city: CityFile) -> Iterator[str]:
    yield "citymap-dump 0"
    yield from header_lines(city.header)
    for name, layer in sorted(city.layers.items(), key=lambda item: item[1].code):
        known = sorted(
            c.name
            for c in LAYER_COLUMNS.get(layer.code, ())
            if c.name in layer.columns or c.name in layer.lists
        )
        yield f"layer {name} {layer.code} {layer.feature_count}"
        part_offsets = layer.part_offsets.tolist()
        vertex_offsets = layer.vertex_offsets.tolist()
        xs = layer.x.tolist()
        ys = layer.y.tolist()
        roles = layer.roles.tolist()
        blocks = layer.block.tolist()
        kinds = layer.kind.tolist()
        columns = {n: layer.columns[n].tolist() for n in known if n in layer.columns}
        nulls = {n: layer.nulls[n].tolist() for n in known if n in layer.nulls}
        lists = {
            n: (layer.lists[n].offsets.tolist(), layer.lists[n].values.tolist())
            for n in known
            if n in layer.lists
        }
        for feature in range(layer.feature_count):
            yield f"feature {feature} block {blocks[feature]} kind {kinds[feature]}"
            for name in known:
                if name in lists:
                    offsets, values = lists[name]
                    items = values[offsets[feature] : offsets[feature + 1]]
                    yield " ".join(["attr", name, *(dump_value(v) for v in items)])
                elif name in nulls and nulls[name][feature]:
                    yield f"attr {name} null"
                elif name in DECIMAL_COLUMNS:
                    yield f"attr {name} {int(columns[name][feature])}"
                else:
                    yield f"attr {name} {dump_value(columns[name][feature])}"
            for part in range(part_offsets[feature], part_offsets[feature + 1]):
                first, last = vertex_offsets[part], vertex_offsets[part + 1]
                yield f"part {ROLE_NAMES.get(roles[part], 'outer')} {last - first}"
                for v in range(first, last):
                    yield f"vertex {xs[v]} {ys[v]}"


def dump(city: CityFile) -> str:
    """The whole dump as text, every line ending with a newline."""
    return "".join(line + "\n" for line in dump_lines(city))
