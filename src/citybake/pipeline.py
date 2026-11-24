"""The bake: raw layers in, city file layers, header and report data out.

Every feature passes the steps in one fixed order: decode, project, place span
boundaries (layers with spans), clip, filter by metric rules, merge (water polygons),
simplify, round, clean, validate, wind, assign to a block, sort; the command line
encodes. The library reads no
file: the command line passes the raw arrays, the settings and the attribution table.
"""

from __future__ import annotations

import math
from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from citybake.blocks import assign_blocks, blocks_across, sort_order
from citybake.errors import CitybakeError
from citybake.geometry import take_features
from citybake.layers import LAYERS, is_enabled
from citybake.layers.base import LayerOutput, RawLayer
from citybake.projection import LocalProjection
from citybake.settings import BakeSettings
from citybake.timing import StepTimer
from citymap import LayerArrays

STEP_ORDER = (
    "decode",
    "project",
    "spans",
    "heights",
    "clip",
    "filter",
    "merge",
    "simplify",
    "round",
    "clean",
    "validate",
    "wind",
    "assign",
    "sort",
    "encode",
)


@dataclass(frozen=True)
class Credit:
    """One dataset of the attribution table: how it is credited and under what licence."""

    credit: str
    licence: str
    url: str = ""


@dataclass
class BakeInput:
    area: str
    name: str
    box: Sequence[float]
    release: str
    layers: dict[str, RawLayer]


@dataclass
class BakeResult:
    header: dict[str, Any]
    layers: list[LayerArrays]
    ids: dict[str, list[str]]
    accounting: dict[str, dict[str, Any]]
    figures: dict[str, dict[str, Any]]
    sources: dict[str, dict[str, Any]]
    timer: StepTimer = field(default_factory=StepTimer)


def attribution_line(release: str, overture: str, credits: Sequence[Credit]) -> str:
    """The credit line: Overture with its release first, then each dataset's credit."""
    parts = [f"{overture} (release {release})", *(c.credit for c in credits)]
    return "; ".join(parts)


def _sources(
    outputs: Sequence[LayerOutput], raws: Mapping[str, RawLayer], table: Mapping[str, Credit]
) -> dict[str, dict[str, Any]]:
    """Per dataset: its credit and licence, the features whose first source it is, and
    the features that name it in any source entry, per layer."""
    found: dict[str, dict[str, Any]] = {}
    for out in outputs:
        raw = raws[out.name]
        kept = out.geometry.source_index
        first = Counter(str(d) for d in raw.first_dataset()[kept])
        mask = np.zeros(raw.rows, dtype=bool)
        mask[kept] = True
        if out.source_rows is not None:
            mask[out.source_rows] = True
        entries = mask[raw.source_rows] if len(raw.source_rows) else np.zeros(0, dtype=bool)
        named: Counter[str] = Counter()
        pairs = set(
            zip(
                raw.source_rows[entries].tolist(),
                raw.source_datasets[entries].tolist(),
                strict=True,
            )
        )
        for _row, dataset in pairs:
            named[str(dataset)] += 1
        for dataset in sorted(set(first) | set(named)):
            entry = found.setdefault(dataset, {"first_source": {}, "named": {}})
            entry["first_source"][out.name] = first.get(dataset, 0)
            entry["named"][out.name] = named.get(dataset, 0)
    unknown = sorted(d for d in found if d not in table)
    if unknown:
        raise CitybakeError(
            f"dataset {', '.join(repr(d) for d in unknown)} is not in the attribution table; "
            "add its credit as Overture's attribution page words it"
        )
    order = {name: index for index, name in enumerate(table)}
    result: dict[str, dict[str, Any]] = {}
    for dataset in sorted(found, key=lambda d: order[d]):
        credit = table[dataset]
        result[dataset] = {
            "credit": credit.credit,
            "licence": credit.licence,
            "url": credit.url,
            **found[dataset],
        }
    return result


def bake(
    data: BakeInput,
    settings: BakeSettings,
    table: Mapping[str, Credit],
    overture_credit: str,
    tool: Mapping[str, str],
    layers: Sequence[str] | None = None,
    timer: StepTimer | None = None,
) -> BakeResult:
    """Bake the given raw layers of one area."""
    timer = timer or StepTimer()
    wanted = list(LAYERS) if layers is None else list(layers)
    unknown = [name for name in wanted if name not in LAYERS]
    if unknown:
        raise CitybakeError(f"no layer named {', '.join(unknown)}; layers: {', '.join(LAYERS)}")
    projection = LocalProjection.for_box(*data.box)
    block_units = round(settings.block_m / settings.unit_m)
    blocks_x = blocks_across(projection.width_m / settings.unit_m, block_units)
    outputs: list[LayerOutput] = []
    arrays: list[LayerArrays] = []
    ids: dict[str, list[str]] = {}
    accounting: dict[str, dict[str, Any]] = {}
    figures: dict[str, dict[str, Any]] = {}
    for name in LAYERS:
        if name not in wanted:
            continue
        module = LAYERS[name]
        if not is_enabled(module, settings):
            continue
        if name not in data.layers:
            raise CitybakeError(f"no raw data given for layer {name}")
        raw = data.layers[name]
        out: LayerOutput = module.bake(raw, projection, settings, timer)
        keys = raw.column("id")[out.geometry.source_index].astype(str)
        with timer.step("assign"):
            index, bx, by, cx, cy = assign_blocks(out.geometry, block_units, blocks_x)
        with timer.step("sort"):
            order = sort_order(index, bx, by, cx, cy, block_units, keys)
            geometry = take_features(out.geometry, order)
            block = index[order]
        out.geometry = geometry
        out.kind = out.kind[order]
        out.columns = {k: v[order] for k, v in out.columns.items()}
        out.lists = {k: v.take(order) for k, v in out.lists.items()}
        outputs.append(out)
        ids[name] = keys[order].tolist()
        arrays.append(
            LayerArrays(
                code=out.code,
                block=block,
                kind=out.kind,
                part_offsets=geometry.part_offsets,
                vertex_offsets=geometry.vertex_offsets,
                x=geometry.x,
                y=geometry.y,
                roles=geometry.roles,
                columns=out.columns,
                lists=out.lists,
            )
        )
        written = geometry.feature_count
        accounted = written if out.accounted is None else out.accounted
        accounting[name] = {
            "read": out.read,
            "written": written,
            "dropped": out.dropped,
            "adds_up": accounted + sum(out.dropped.values()) == out.read,
        }
        if out.accounted is not None:
            accounting[name]["into_written"] = out.accounted
        figures[name] = out.figures
    sources = _sources(outputs, data.layers, table)
    credits = [table[d] for d in sources]
    header: dict[str, Any] = {
        "unit_m": settings.unit_m,
        "block_m": settings.block_m,
        "origin": [projection.west, projection.south],
        "m_per_degree": [projection.m_x, projection.m_y],
        "box": [float(v) for v in data.box],
        "blocks_x": blocks_x,
        "release": data.release,
        "license": "ODbL-1.0",
        "attribution": attribution_line(data.release, overture_credit, credits),
        "tool": dict(tool),
        "settings": settings.as_dict(),
        "area": {"key": data.area, "name": data.name},
        # the grid of the template trees readers place in forest, in units
        "tree_spacing": round(settings.green.tree_spacing_m / settings.unit_m),
    }
    if not math.isfinite(projection.m_x):
        raise CitybakeError("map box gives no finite scale")
    return BakeResult(header, arrays, ids, accounting, figures, sources, timer)
