"""`citybake inspect`: measure the fetched raw data of an area.

Counting is SQL (`sql/inspect.sql`) over the area's Parquet files. Geometry figures (vertex
counts, holes, areas, overlaps) and the range-measure check use Shapely and geographiclib.
Areas are computed on a local plane with the WGS84 radii at the centre of the area's box,
clipped to the box.
"""

from __future__ import annotations

import json
import math
import re
import statistics
from collections import Counter
from collections.abc import Sequence
from importlib.resources import files
from pathlib import Path
from typing import Any

import duckdb
import numpy as np
import shapely
from geographiclib.geodesic import Geodesic

from citybake_cli import __version__
from citybake_cli.errors import CliError
from citybake_cli.overture import TYPES

RANGE_SAMPLE = 2000
VERTEX_MATCH_DEG = 1e-7  # about 1 cm: a connector this close to a vertex sits on it

_A = 6_378_137.0
_F = 1 / 298.257223563
_E2 = _F * (2 - _F)

GEOMETRY_NAMES = {
    0: "Point",
    1: "LineString",
    3: "Polygon",
    4: "MultiPoint",
    5: "MultiLineString",
    6: "MultiPolygon",
    7: "GeometryCollection",
}


def load_queries() -> dict[str, str]:
    text = files("citybake_cli").joinpath("sql", "inspect.sql").read_text("utf-8")
    parts = re.split(r"^-- name: (\w+)\s*$", text, flags=re.MULTILINE)
    return {parts[i]: parts[i + 1].strip() for i in range(1, len(parts), 2)}


def plain(value: Any) -> Any:
    """A JSON-friendly copy of a DuckDB value."""
    if isinstance(value, float):
        return round(value, 6)
    if isinstance(value, int | str) or value is None:
        return value
    if hasattr(value, "item"):
        return plain(value.item())
    return str(value)


class LocalPlane:
    """Metres on a plane with the WGS84 radii at the box centre, origin at the south-west."""

    def __init__(self, box: Sequence[float]) -> None:
        west, south, east, north = box
        phi = math.radians((south + north) / 2)
        s2 = math.sin(phi) ** 2
        self.m_y = math.radians(1) * _A * (1 - _E2) / (1 - _E2 * s2) ** 1.5
        self.m_x = math.radians(1) * _A / math.sqrt(1 - _E2 * s2) * math.cos(phi)
        self.west = west
        self.south = south
        self.box = shapely.box(west, south, east, north)

    def project(self, geometry: Any) -> Any:
        def to_metres(coords: np.ndarray) -> np.ndarray:
            out = np.empty_like(coords)
            out[:, 0] = (coords[:, 0] - self.west) * self.m_x
            out[:, 1] = (coords[:, 1] - self.south) * self.m_y
            return out

        return shapely.transform(geometry, to_metres)

    def clipped_area_km2(self, geometries: Sequence[Any]) -> tuple[float, Any]:
        """Area of the union of `geometries` inside the box, and that union in metres."""
        if len(geometries) == 0:
            return 0.0, shapely.Polygon()
        valid = shapely.make_valid(np.asarray(geometries, dtype=object))
        clipped = shapely.intersection(valid, self.box)
        union = shapely.union_all(self.project(clipped))
        polygons = shapely.get_parts(union)
        area = float(sum(shapely.area(p) for p in polygons if shapely.get_type_id(p) in (3, 6)))
        return area / 1e6, union


def percentile(values: Sequence[float] | np.ndarray, q: float) -> float:
    return float(np.percentile(np.asarray(values, dtype=float), q)) if len(values) else 0.0


def vertex_stats(geometries: np.ndarray) -> dict[str, float]:
    counts = shapely.get_num_coordinates(geometries).astype(float)
    if len(counts) == 0:
        return {"median": 0.0, "mean": 0.0, "p95": 0.0, "max": 0.0}
    return {
        "median": float(np.median(counts)),
        "mean": round(float(counts.mean()), 3),
        "p95": percentile(counts, 95),
        "max": float(counts.max()),
    }


def has_holes(geometry: Any) -> bool:
    return any(shapely.get_num_interior_rings(p) > 0 for p in shapely.get_parts(geometry))


def geometry_types(geometries: np.ndarray) -> dict[str, int]:
    ids = shapely.get_type_id(geometries)
    return {GEOMETRY_NAMES.get(int(k), str(k)): int(v) for k, v in Counter(ids.tolist()).items()}


def geodesic_lengths(coords: np.ndarray) -> list[float]:
    geod = Geodesic.WGS84
    return [
        geod.Inverse(float(a[1]), float(a[0]), float(b[1]), float(b[0]))["s12"]
        for a, b in zip(coords[:-1], coords[1:], strict=True)
    ]


def fraction_at(lengths: Sequence[float], index: int, t: float) -> float:
    """Fraction of the total length up to edge `index`, `t` of the way along it."""
    total = sum(lengths)
    if total <= 0:
        return 0.0
    return (sum(lengths[:index]) + t * lengths[index]) / total


def locate(coords: np.ndarray, point: tuple[float, float]) -> tuple[int, float, float]:
    """Edge index, position along that edge (0..1) and distance in degrees of the nearest
    point of the line to `point`, measured in longitude and latitude."""
    best = (0, 0.0, math.inf)
    px, py = point
    for i in range(len(coords) - 1):
        ax, ay = coords[i]
        bx, by = coords[i + 1]
        dx, dy = bx - ax, by - ay
        length2 = dx * dx + dy * dy
        t = 0.0 if length2 == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / length2))
        distance = math.hypot(ax + t * dx - px, ay + t * dy - py)
        if distance < best[2]:
            best = (i, t, distance)
    return best


def range_measure(con: duckdb.DuckDBPyConnection, plane: LocalPlane) -> dict[str, Any]:
    """Compare connector positions `at` with geodesic, planar and local-plane fractions."""
    rows = con.execute(
        f"""
        SELECT s.id, s.geometry_wkb, c.at, k.geometry_wkb
        FROM (
            SELECT id, geometry_wkb, connectors FROM segment
            WHERE len(list_filter(connectors, lambda c: c.at > 0 AND c.at < 1)) > 0
            ORDER BY md5(id)
            LIMIT {RANGE_SAMPLE}
        ) AS s, unnest(s.connectors) AS u(c)
        JOIN connector AS k ON k.id = c.connector_id
        WHERE c.at > 0 AND c.at < 1
        ORDER BY s.id, c.at
        """
    ).fetchall()
    differences: dict[str, list[float]] = {"geodesic": [], "planar": [], "local_plane": []}
    metres: list[float] = []
    local_metres: list[float] = []
    on_vertex = 0
    segments: set[str] = set()
    for segment_id, line_wkb, at, point_wkb in rows:
        line = shapely.from_wkb(line_wkb)
        point = shapely.from_wkb(point_wkb)
        coords = np.asarray(line.coords)[:, :2]
        index, t, distance = locate(coords, (point.x, point.y))
        if distance > 1e-5:  # the connector is not on this line at all
            continue
        on_vertex += int(distance <= VERTEX_MATCH_DEG and t in (0.0, 1.0))
        segments.add(segment_id)
        geodesic = geodesic_lengths(coords)
        planar = [float(v) for v in np.hypot(*np.diff(coords, axis=0).T)]
        projected_coords = np.asarray(plane.project(line).coords)
        local = [float(v) for v in np.hypot(*np.diff(projected_coords, axis=0).T)]
        g = fraction_at(geodesic, index, t)
        differences["geodesic"].append(abs(at - g))
        differences["planar"].append(abs(at - fraction_at(planar, index, t)))
        differences["local_plane"].append(abs(at - fraction_at(local, index, t)))
        metres.append(abs(at - g) * sum(geodesic))
        local_metres.append(abs(at - fraction_at(local, index, t)) * sum(geodesic))
    summary: dict[str, Any] = {
        "segments": len(segments),
        "connectors_compared": len(differences["geodesic"]),
        "connectors_on_a_vertex": on_vertex,
    }
    for name, values in differences.items():
        summary[name] = {
            "median": statistics.median(values) if values else None,
            "max": max(values) if values else None,
        }
    summary["geodesic_difference_m"] = {
        "median": statistics.median(metres) if metres else None,
        "max": max(metres) if metres else None,
    }
    summary["local_plane_difference_m"] = {
        "median": statistics.median(local_metres) if local_metres else None,
        "max": max(local_metres) if local_metres else None,
    }
    return summary


def read_geometries(con: duckdb.DuckDBPyConnection, sql: str) -> tuple[list[Any], np.ndarray]:
    rows = con.execute(sql).fetchall()
    keys = [row[:-1] for row in rows]
    return keys, shapely.from_wkb([row[-1] for row in rows])


def geometry_figures(con: duckdb.DuckDBPyConnection, plane: LocalPlane) -> dict[str, Any]:
    out: dict[str, Any] = {}

    _, buildings = read_geometries(con, "SELECT id, geometry_wkb FROM building")
    out["building_geometry_types"] = geometry_types(buildings)
    out["building_vertices"] = vertex_stats(buildings)
    out["building_vertices_note"] = "stored coordinates per building, closing vertices included"
    out["buildings_with_holes"] = int(sum(has_holes(g) for g in buildings))

    keys, water = read_geometries(con, "SELECT subtype, geometry_wkb FROM water")
    by_kind: Counter[tuple[str, str]] = Counter()
    for (subtype,), geometry in zip(keys, water, strict=True):
        by_kind[(subtype or "(null)", GEOMETRY_NAMES[int(shapely.get_type_id(geometry))])] += 1
    out["water_subtype_geometry"] = [[s, g, n] for (s, g), n in sorted(by_kind.items())]
    polygonal = np.isin(shapely.get_type_id(water), [3, 6])
    physical = np.array([k[0] == "physical" for k in keys], dtype=bool)
    _, physical_union = plane.clipped_area_km2(list(water[polygonal & physical]))
    other_area, other_union = plane.clipped_area_km2(list(water[polygonal & ~physical]))
    out["water_polygon_area_km2_without_physical"] = round(other_area, 4)
    out["physical_water_area_km2"] = round(float(shapely.area(physical_union)) / 1e6, 4)
    overlap = shapely.intersection(physical_union, other_union)
    out["physical_overlapping_other_water_km2"] = round(float(shapely.area(overlap)) / 1e6, 4)
    ocean = [k for k in keys if k[0] == "ocean"]
    out["ocean_features"] = len(ocean)

    keys, land = read_geometries(con, "SELECT subtype, class, geometry_wkb FROM land")
    land_subtype = np.array([k[0] or "" for k in keys])
    land_types = shapely.get_type_id(land) if len(land) else np.array([], dtype=int)
    land_polygonal = np.isin(land_types, [3, 6])
    forest_land_area, forest_land = plane.clipped_area_km2(
        list(land[(land_subtype == "forest") & land_polygonal])
    )
    trees = land[land_subtype == "tree"]
    out["single_trees"] = geometry_types(trees)
    out["forest_land_km2"] = round(forest_land_area, 4)

    keys, cover = read_geometries(
        con,
        "SELECT subtype, cartography.min_zoom, cartography.max_zoom, geometry_wkb FROM land_cover",
    )
    levels = sorted({(k[1], k[2]) for k in keys if k[0] == "forest"}, key=lambda z: (z[1], z[0]))
    out["land_cover_forest_levels"] = [list(level) for level in levels]
    per_level: list[list[Any]] = []
    for level in levels:
        chosen = [
            g for k, g in zip(keys, cover, strict=True) if k[0] == "forest" and k[1:] == level
        ]
        area, _ = plane.clipped_area_km2(chosen)
        per_level.append([level[0], level[1], len(chosen), round(area, 4)])
    out["land_cover_forest_area_per_level_km2"] = per_level
    finest = levels[-1] if levels else None
    out["land_cover_finest_level"] = list(finest) if finest else None
    finest_forest = [
        g
        for k, g in zip(keys, cover, strict=True)
        if k[0] == "forest" and finest and k[1:] == finest
    ]
    forest_cover_area, forest_cover = plane.clipped_area_km2(finest_forest)
    out["forest_land_cover_finest_km2"] = round(forest_cover_area, 4)
    out["forest_overlap_km2"] = round(
        float(shapely.area(shapely.intersection(forest_land, forest_cover))) / 1e6, 4
    )
    out["box_area_km2"] = round(float(shapely.area(plane.project(plane.box))) / 1e6, 4)

    keys, use = read_geometries(con, "SELECT subtype, class, geometry_wkb FROM land_use")
    use_polygonal = (
        np.isin(shapely.get_type_id(use), [3, 6]) if len(use) else np.array([], dtype=bool)
    )
    park = [g for k, g, p in zip(keys, use, use_polygonal, strict=True) if k[0] == "park" and p]
    grass_use = [
        g for k, g, p in zip(keys, use, use_polygonal, strict=True) if k[0] == "grass" and p
    ]
    grass_land = list(land[(land_subtype == "grass") & land_polygonal])
    park_area, park_union = plane.clipped_area_km2(park)
    grass_area, grass_union = plane.clipped_area_km2([*grass_use, *grass_land])
    green_union = shapely.union(park_union, grass_union)
    out["park_km2"] = round(park_area, 4)
    out["grass_km2"] = round(grass_area, 4)
    out["park_and_grass_km2"] = round(float(shapely.area(green_union)) / 1e6, 4)
    out["park_and_grass_overlapping_forest_land_km2"] = round(
        float(shapely.area(shapely.intersection(green_union, forest_land))) / 1e6, 4
    )
    out["park_and_grass_overlapping_forest_land_cover_km2"] = round(
        float(shapely.area(shapely.intersection(green_union, forest_cover))) / 1e6, 4
    )
    return out


def inspect_folder(folder: Path) -> dict[str, Any]:
    """Run every inspection over one fetched release folder."""
    manifest_path = folder / "manifest.json"
    if not manifest_path.is_file():
        raise CliError(f"{folder} holds no manifest; fetch the area first")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    con = duckdb.connect()
    for kind in TYPES:
        path = (folder / f"{kind.name}.parquet").as_posix().replace("'", "''")
        con.execute(f"CREATE VIEW {kind.name} AS SELECT * FROM read_parquet('{path}')")
    result: dict[str, Any] = {
        "area": manifest["area"],
        "release": manifest["release"],
        "box": manifest["box"],
        "tool": {"name": "citybake", "version": __version__},
        "rows_per_type": {name: entry["rows"] for name, entry in manifest["types"].items()},
        "fetch": {
            "seconds": manifest["run"]["seconds"],
            "bytes_read": manifest["run"]["bytes_read"],
            "areas_in_run": manifest["run"]["areas"],
            "file_bytes": sum(e["file_bytes"] for e in manifest["types"].values()),
            "per_type": {
                name: {"run_seconds": e["run_seconds"], "run_bytes_read": e["run_bytes_read"]}
                for name, e in manifest["types"].items()
            },
        },
        "queries": {},
    }
    for name, sql in load_queries().items():
        rows = con.execute(sql).fetchall()
        result["queries"][name] = [[plain(v) for v in row] for row in rows]
    plane = LocalPlane(manifest["box"])
    result["geometry"] = geometry_figures(con, plane)
    result["range_measure"] = range_measure(con, plane)
    con.close()
    return result


def write_inspection(folder: Path) -> Path:
    result = inspect_folder(folder)
    target = folder / "inspection.json"
    target.write_text(
        json.dumps(result, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n"
    )
    return target
