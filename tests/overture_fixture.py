"""Small synthetic Overture releases on disk, in the layout of the real bucket.

`write_release(root, release, rows)` writes `<root>/<release>/theme=<t>/type=<n>/part-0.parquet`
for each of the ten types, with the column types of the real schema for the columns the
tool reads. Rows are dicts; `geometry` is a Shapely geometry and `bbox` is derived from it.
No real map data is in here.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import duckdb
import numpy as np
import pyarrow as pa
import shapely

SOURCES = (
    "STRUCT(property VARCHAR, dataset VARCHAR, license VARCHAR, record_id VARCHAR, "
    'update_time VARCHAR, confidence DOUBLE, "between" DOUBLE[], provider VARCHAR, '
    '"resource" VARCHAR, "version" VARCHAR)[]'
)
NAMES = 'STRUCT("primary" VARCHAR)'
RANGE_TEXT = 'STRUCT("value" VARCHAR, "between" DOUBLE[])[]'
FLAGS = 'STRUCT("values" VARCHAR[], "between" DOUBLE[])[]'
ACCESS = (
    'STRUCT(access_type VARCHAR, "when" STRUCT(during VARCHAR, heading VARCHAR, '
    '"using" VARCHAR[], recognized VARCHAR[], "mode" VARCHAR[], vehicle STRUCT('
    'dimension VARCHAR, comparison VARCHAR, "value" DOUBLE, unit VARCHAR)[]), '
    '"between" DOUBLE[])[]'
)
TAGS = "MAP(VARCHAR, VARCHAR)"

COMMON = [("id", "VARCHAR"), ("sources", SOURCES), ("version", "INTEGER")]

COLUMNS: dict[str, list[tuple[str, str]]] = {
    "building": COMMON
    + [
        ("names", NAMES),
        ("subtype", "VARCHAR"),
        ("class", "VARCHAR"),
        ("height", "DOUBLE"),
        ("min_height", "DOUBLE"),
        ("num_floors", "INTEGER"),
        ("is_underground", "BOOLEAN"),
        ("roof_shape", "VARCHAR"),
        ("has_parts", "BOOLEAN"),
    ],
    "building_part": COMMON
    + [("building_id", "VARCHAR"), ("height", "DOUBLE"), ("num_floors", "INTEGER")],
    "segment": COMMON
    + [
        ("names", NAMES),
        ("subtype", "VARCHAR"),
        ("class", "VARCHAR"),
        ("subclass", "VARCHAR"),
        ("subclass_rules", RANGE_TEXT),
        ("connectors", 'STRUCT(connector_id VARCHAR, "at" DOUBLE)[]'),
        ("road_flags", FLAGS),
        ("rail_flags", FLAGS),
        ("width_rules", 'STRUCT("value" DOUBLE, "between" DOUBLE[])[]'),
        ("level_rules", 'STRUCT("value" INTEGER, "between" DOUBLE[])[]'),
        ("access_restrictions", ACCESS),
    ],
    "connector": list(COMMON),
    "water": COMMON
    + [("names", NAMES), ("subtype", "VARCHAR"), ("class", "VARCHAR"), ("is_salt", "BOOLEAN")],
    "place": COMMON
    + [
        ("names", NAMES),
        ("basic_category", "VARCHAR"),
        ("taxonomy", 'STRUCT("primary" VARCHAR, hierarchy VARCHAR[], alternates VARCHAR[])'),
    ],
    "land": COMMON
    + [("names", NAMES), ("subtype", "VARCHAR"), ("class", "VARCHAR"), ("elevation", "INTEGER")],
    "land_cover": COMMON
    + [
        ("subtype", "VARCHAR"),
        (
            "cartography",
            "STRUCT(prominence INTEGER, min_zoom INTEGER, max_zoom INTEGER, sort_key INTEGER)",
        ),
    ],
    "land_use": COMMON
    + [("names", NAMES), ("subtype", "VARCHAR"), ("class", "VARCHAR"), ("source_tags", TAGS)],
    "infrastructure": COMMON
    + [
        ("names", NAMES),
        ("subtype", "VARCHAR"),
        ("class", "VARCHAR"),
        ("height", "DOUBLE"),
        ("level", "INTEGER"),
        ("source_tags", TAGS),
    ],
}

THEMES = {
    "building": "buildings",
    "building_part": "buildings",
    "segment": "transportation",
    "connector": "transportation",
    "water": "base",
    "place": "places",
    "land": "base",
    "land_cover": "base",
    "land_use": "base",
    "infrastructure": "base",
}


def osm_source(record: str = "w1@1") -> list[dict[str, Any]]:
    return [
        {
            "property": "",
            "dataset": "OpenStreetMap",
            "license": "ODbL-1.0",
            "record_id": record,
            "update_time": None,
            "confidence": None,
            "between": None,
            "provider": None,
            "resource": None,
            "version": None,
        }
    ]


def write_type(
    path: Path,
    type_name: str,
    rows: Sequence[Mapping[str, Any]],
    row_group_size: int | None = None,
) -> None:
    """Write one type's file, ordered by id, in row groups of `row_group_size` rows (DuckDB's
    default when None). Rows that hold only an id and a geometry are inserted in one
    statement, so that a release of many thousand rows is written quickly."""
    columns = COLUMNS[type_name]
    con = duckdb.connect()
    con.execute(
        "CREATE TABLE t ("
        + ", ".join(f'"{name}" {sql}' for name, sql in columns)
        + ", wkb BLOB, bbox STRUCT(xmin DOUBLE, xmax DOUBLE, ymin DOUBLE, ymax DOUBLE))"
    )
    plain = [row for row in rows if set(row) <= {"id", "geometry"}]
    if plain:
        geometries = np.array([row["geometry"] for row in plain], dtype=object)
        bounds = shapely.bounds(geometries)
        table = pa.table(
            {
                "id": [str(row["id"]) for row in plain],
                "wkb": pa.array(list(shapely.to_wkb(geometries)), type=pa.binary()),
                "xmin": bounds[:, 0],
                "xmax": bounds[:, 2],
                "ymin": bounds[:, 1],
                "ymax": bounds[:, 3],
            }
        )
        con.register("plain_rows", table)
        con.execute(
            "INSERT INTO t (id, wkb, bbox) SELECT id, wkb, "
            "{'xmin': xmin, 'xmax': xmax, 'ymin': ymin, 'ymax': ymax} FROM plain_rows"
        )
    for row in rows:
        if set(row) <= {"id", "geometry"}:
            continue
        geometry = row["geometry"]
        xmin, ymin, xmax, ymax = shapely.bounds(geometry).tolist()
        values = [row.get(name) for name, _ in columns]
        values.append(shapely.to_wkb(geometry))
        values.append({"xmin": xmin, "xmax": xmax, "ymin": ymin, "ymax": ymax})
        con.execute(f"INSERT INTO t VALUES ({', '.join('?' * len(values))})", values)
    names = ", ".join(f'"{name}"' for name, _ in columns)
    path.parent.mkdir(parents=True, exist_ok=True)
    groups = f", ROW_GROUP_SIZE {row_group_size}" if row_group_size else ""
    con.execute(
        f"COPY (SELECT {names}, ST_GeomFromWKB(wkb) AS geometry, bbox FROM t ORDER BY id) "
        f"TO '{path.as_posix()}' (FORMAT parquet{groups})"
    )
    con.close()


def write_release(
    root: Path,
    release: str,
    rows: Mapping[str, Sequence[Mapping[str, Any]]],
    row_group_size: int | None = None,
) -> Path:
    """Write all ten types.

    Every file also gets one feature far from any test box, at 0° 0°: DuckDB writes the
    GeoParquet metadata only for a file with rows, and the far feature tests the filter.
    """
    for type_name, theme in THEMES.items():
        path = root / release / f"theme={theme}" / f"type={type_name}" / "part-0.parquet"
        far = {"id": f"{type_name}-far", "geometry": shapely.box(0.0, 0.0, 0.001, 0.001)}
        write_type(path, type_name, [*rows.get(type_name, []), far], row_group_size)
    return root
