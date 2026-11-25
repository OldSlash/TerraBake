"""The input step of the measurement: the buildings, and the roads and rail, of one fetched
area, read with pyarrow and run through the bake's geometry steps (`citybake.geometry`).

No building rule of the bake (heights, minimum areas) is applied yet; those come with the
building layer. Roads and rail are measured without spans.
"""

from __future__ import annotations

import json
import tomllib
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

from citybake.blocks import BlockGrid, block_order, box_extents, morton
from citybake.geometry import FlatGeometry, bake_lines, bake_polygons, take_features
from citybake.projection import AreaProjection
from citybake.settings import BakeSettings
from layers import LayerArrays

# Code tables for the measurement only; the format's tables come with its spec.
ROAD_CLASSES = (
    "motorway",
    "trunk",
    "primary",
    "secondary",
    "tertiary",
    "residential",
    "living_street",
    "unclassified",
    "service",
    "pedestrian",
    "footway",
    "sidewalk",
    "crosswalk",
    "steps",
    "path",
    "track",
    "cycleway",
    "bridleway",
)
RAIL_CLASSES = (
    "standard_gauge",
    "narrow_gauge",
    "subway",
    "light_rail",
    "tram",
    "monorail",
    "funicular",
)


def codes(values: pa.Array, table: tuple[str, ...]) -> np.ndarray:
    lookup = {name: i + 1 for i, name in enumerate(table)}
    return np.array([lookup.get(v, 0) for v in values.to_pylist()], dtype=np.int64)


@dataclass
class LayerInput:
    name: str
    release: str
    projection: AreaProjection
    geometry: FlatGeometry  # kept features, in input order
    attributes: dict[str, np.ndarray]  # per kept feature, >= 0
    ids: np.ndarray  # Overture id per kept feature: the tie-breaker of the order
    features_in: int
    raw_table: pa.Table  # the kept features' rows as fetched, release columns only
    _order: np.ndarray | None = None

    def ordered(self, block_units: int) -> tuple[FlatGeometry, np.ndarray, np.ndarray]:
        """Features in file order with each one's block column and row. The measurement
        keeps every feature in a grid block (no whole-map block); block_units 0 means one
        block for the whole map."""
        # one block over every coordinate a file can hold (32-bit), counted from -2^31
        order, _ = block_order(self.geometry, BlockGrid(1 << 31, (-1, -1), 1, 1), self.ids)
        if block_units > 0:
            units = block_units
            cx, cy, _, _ = box_extents(self.geometry)
            bx = cx // units
            by = cy // units
            order = np.lexsort(
                (
                    self.ids,
                    morton(cx - bx * units, cy - by * units),
                    morton(bx - bx.min(), by - by.min()),
                )
            )
            bx, by = bx[order], by[order]
        else:
            bx = by = np.zeros(len(order), dtype=np.int64)
        self._order = order
        return take_features(self.geometry, order), bx, by

    def arrays_of(self, geometry: FlatGeometry, start: int, end: int) -> LayerArrays:
        assert self._order is not None
        picked = take_features(geometry, np.arange(start, end))
        return LayerArrays(
            picked.part_offsets,
            picked.vertex_offsets,
            picked.x,
            picked.y,
            picked.roles,
            {k: v[self._order[start:end]] for k, v in self.attributes.items()},
        )

    def summary(self) -> dict[str, Any]:
        g = self.geometry
        return {
            "layer": self.name,
            "features_in": self.features_in,
            "features_out": g.feature_count,
            "dropped": dict(sorted(g.dropped.items())),
            "fallbacks": g.fallbacks,
            "parts": g.part_count,
            "vertices": g.vertex_count,
        }


def release_folder(repo: Path, area: str) -> Path:
    folder = repo / "data" / "raw" / area
    manifests = sorted(folder.glob("*/manifest.json"))
    if not manifests:
        raise SystemExit(f"area {area} is not fetched; run `citybake fetch {area}`")
    return manifests[-1].parent


def original_columns(table: pa.Table) -> pa.Table:
    keep = [n for n in table.column_names if n != "geometry_wkb" and not n.endswith("_json")]
    return table.select(keep)


def load_layers(repo: Path, area: str, unit: float) -> list[LayerInput]:
    folder = release_folder(repo, area)
    manifest = json.loads((folder / "manifest.json").read_text("utf-8"))
    projection = AreaProjection.for_box(manifest["box"])
    settings = BakeSettings.from_mapping(tomllib.loads((repo / "bake.toml").read_text("utf-8")))

    buildings = pq.read_table(folder / "building.parquet")
    geometry = bake_polygons(
        buildings.column("geometry_wkb").to_numpy(zero_copy_only=False),
        projection,
        unit,
        settings.tolerance("buildings"),
        whole=True,
    )
    kept = buildings.take(pa.array(geometry.source_index))
    height = kept.column("height").to_numpy(zero_copy_only=False)
    floors = kept.column("num_floors").to_numpy(zero_copy_only=False)
    height_dm = np.where(
        ~np.isnan(height.astype(float)),
        np.round(np.nan_to_num(height.astype(float)) * 10),
        np.where(~np.isnan(floors.astype(float)), np.nan_to_num(floors.astype(float)) * 30, 0),
    ).astype(np.int64)
    layers = [
        LayerInput(
            "buildings",
            manifest["release"],
            projection,
            geometry,
            {"height_dm": np.maximum(height_dm, 0)},
            kept.column("id").to_numpy(zero_copy_only=False),
            buildings.num_rows,
            original_columns(kept),
        )
    ]

    segments = pq.read_table(folder / "segment.parquet")
    subtype = segments.column("subtype").to_numpy(zero_copy_only=False)
    segments = segments.filter(pa.array(np.isin(subtype, ["road", "rail"])))
    lines = bake_lines(
        segments.column("geometry_wkb").to_numpy(zero_copy_only=False),
        projection,
        unit,
        settings.tolerance("segments"),
    )
    kept = segments.take(pa.array(lines.source_index))
    rail = np.array([s == "rail" for s in kept.column("subtype").to_pylist()])
    road_code = codes(kept.column("class"), ROAD_CLASSES)
    rail_code = codes(kept.column("class"), RAIL_CLASSES)
    layers.append(
        LayerInput(
            "roads_rail",
            manifest["release"],
            projection,
            lines,
            {"kind": rail.astype(np.int64), "class": np.where(rail, rail_code, road_code)},
            kept.column("id").to_numpy(zero_copy_only=False),
            segments.num_rows,
            original_columns(kept),
        )
    )
    return layers
