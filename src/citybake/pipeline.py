"""The bake: raw layers in, city file layers, header and report data out.

Every feature passes the steps in one fixed order: decode, project, place span
boundaries (layers with spans), clip, filter by metric rules, merge (water polygons),
simplify, round, clean, validate, wind, assign to a block, sort; the command line
encodes. The library reads no
file: the command line passes the raw arrays, the settings and the attribution table.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

import numpy as np
import shapely

from citybake.blocks import BlockGrid, assign_blocks, sort_order
from citybake.errors import CitybakeError
from citybake.geometry import round_half_away, take_features
from citybake.layers import LAYERS
from citybake.layers.base import LayerOutput, RawLayer
from citybake.projection import AreaProjection
from citybake.settings import BakeSettings
from citybake.timing import StepTimer
from citymap import LayerArrays

STEP_ORDER = (
    "decode",
    "densify",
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
    """The raw layers of one area: its key and name, the box its data was fetched for
    (degrees), its anchor (longitude, latitude) and size (width, height in metres), and the
    release."""

    area: str
    name: str
    box: Sequence[float]
    release: str
    layers: dict[str, RawLayer]
    anchor: Sequence[float] = ()
    size_m: Sequence[float] = ()

    def projection(self) -> AreaProjection:
        """The area's projection; without an anchor and size, those the box gives."""
        if self.anchor and self.size_m:
            return AreaProjection.for_area(self.anchor, self.size_m)
        return AreaProjection.for_box(self.box)


REACH_STEP_M = 10.0  # points of the area's outline at most this far apart


def reach_past_box(projection: AreaProjection, box: Sequence[float]) -> float:
    """The largest distance in metres by which the area's outline reaches past the box
    its data was fetched for, in the area's projection: the outline sampled at most
    REACH_STEP_M apart, against the box's outline projected through 1 000 points per edge.
    0 when the outline lies inside the box."""
    west, south, east, north = projection.extent
    nx = max(1, int(np.ceil((east - west) / REACH_STEP_M)))
    ny = max(1, int(np.ceil((north - south) / REACH_STEP_M)))
    tx = np.arange(nx + 1) / nx
    ty = np.arange(ny + 1) / ny
    xs = np.concatenate([west + (east - west) * tx, np.full(ny + 1, east)])
    ys = np.concatenate([np.full(nx + 1, south), south + (north - south) * ty])
    xs = np.concatenate([xs, east - (east - west) * tx, np.full(ny + 1, west)])
    ys = np.concatenate([ys, np.full(nx + 1, north), north - (north - south) * ty])
    b_west, b_south, b_east, b_north = (float(v) for v in box)
    t = np.arange(1000) / 1000
    lon = np.concatenate(
        [b_west + (b_east - b_west) * t, np.full(1000, b_east)]
        + [b_east - (b_east - b_west) * t, np.full(1000, b_west)]
    )
    lat = np.concatenate(
        [np.full(1000, b_south), b_south + (b_north - b_south) * t]
        + [np.full(1000, b_north), b_north - (b_north - b_south) * t]
    )
    bx, by = projection.forward(lon, lat)
    outline = shapely.polygons(np.column_stack([bx, by]))
    points = np.asarray(shapely.points(np.column_stack([xs, ys])), dtype=object)
    outside = ~np.asarray(shapely.covers(outline, points), dtype=bool)
    if not outside.any():
        return 0.0
    distances = np.asarray(shapely.distance(points[outside], outline), dtype=np.float64)
    return round(float(distances.max()), 2)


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
    projection = data.projection()
    block_units = round(settings.block_m / settings.unit_m)
    west, south, east, north = (
        int(v) for v in round_half_away(np.array(projection.extent), settings.unit_m)
    )
    grid = BlockGrid.over((west, south, east, north), block_units)
    outputs: list[LayerOutput] = []
    arrays: list[LayerArrays] = []
    ids: dict[str, list[str]] = {}
    accounting: dict[str, dict[str, Any]] = {}
    figures: dict[str, dict[str, Any]] = {}
    for name in LAYERS:
        if name not in wanted:
            continue
        module = LAYERS[name]
        if name not in data.layers:
            raise CitybakeError(f"no raw data given for layer {name}")
        raw = data.layers[name]
        out: LayerOutput = module.bake(raw, projection, settings, timer)
        keys = raw.column("id")[out.geometry.source_index].astype(str)
        with timer.step("assign"):
            index, bx, by, cx, cy = assign_blocks(out.geometry, grid)
        with timer.step("sort"):
            order = sort_order(index, bx, by, cx, cy, grid, keys)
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
        "system": projection.system(),
        "extent_m": [float(v) for v in projection.extent],
        "box": [float(v) for v in data.box],
        **grid.header(),
        "release": data.release,
        "license": "ODbL-1.0",
        "attribution": attribution_line(data.release, overture_credit, credits),
        "tool": dict(tool),
        "settings": settings.as_dict(),
        "area": {"key": data.area, "name": data.name},
    }
    figures["area"] = {
        "anchor": [float(v) for v in projection.anchor],
        "size_m": [float(v) for v in projection.size_m],
        "extent_m": [float(v) for v in projection.extent],
        "block_min": [grid.first[0], grid.first[1]],
        "blocks_x": grid.columns,
        "blocks_y": grid.rows,
        "box": [float(v) for v in data.box],
        "reach_past_box_m": reach_past_box(projection, data.box),
    }
    return BakeResult(header, arrays, ids, accounting, figures, sources, timer)
