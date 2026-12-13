"""Project the requested columns once per raw piece. Join only final emitted IDs."""

import json
from collections import defaultdict
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import pyarrow.parquet as pq
import shapely

from citybake.tiles.grid import TileGrid
from citybake_cli.errors import CliError
from citybake_cli.fetch import sha256_of
from citymap.extras import FIELDS, encode


def text(v: Any) -> str | None:
    return v.strip() or None if isinstance(v, str) else None


class Extras:
    def __init__(self, folder: Path, manifest: Mapping[str, Any], fields: Sequence[str]):
        self.fields = fields
        self.coverage = {k: {"known": 0, "total": 0, "missing": False} for k in fields}
        self.lookup: dict[str, dict[str, Any]] = {}
        self.missing: set[str] = set()
        self.points: list[Any] = []
        self.projected: dict[Any, dict[Any, list[Any]]] = {}
        columns = {
            "segment": ["names", "subtype"] if "street_names" in fields else [],
            "place": ["geometry_wkb", "taxonomy", "basic_category", "names", "sources_json"]
            if "places" in fields
            else [],
            "building": [k for k in FIELDS[2:] if k in fields],
        }
        for kind, wanted in columns.items():
            if not wanted:
                continue
            path = folder / f"{kind}.parquet"
            if sha256_of(path) != manifest["types"][kind]["sha256"]:
                raise CliError(f"invalid raw {kind} checksum")
            file = pq.ParquetFile(path)
            available = set(file.schema_arrow.names)
            if kind == "building":
                self.missing.update(set(wanted) - available)
            if kind == "segment" and "names" not in available:
                self.missing.add("street_names")
            for batch in file.iter_batches(columns=["id", *(k for k in wanted if k in available)]):
                for row in batch.to_pylist():
                    ident = row["id"]
                    if not ident:
                        continue
                    if kind == "place":
                        self.place(row)
                    elif kind == "segment":
                        if row.get("subtype") == "road":
                            name = text((row.get("names") or {}).get("primary"))
                            if name:
                                self.lookup.setdefault("street_names", {})[ident] = name
                    else:
                        for k in wanted:
                            v = row.get(k)
                            if k == "num_floors":
                                v = v if type(v) is int and 0 < v <= 2147483647 else None
                            else:
                                v = text(v)
                            if v is not None:
                                self.lookup.setdefault(k, {})[ident] = v

    def place(self, r: dict[str, Any]):
        p = shapely.from_wkb(r["geometry_wkb"], on_invalid="ignore")
        if p is None or p.geom_type != "Point" or p.is_empty or not p.is_valid:
            return
        category = text((r.get("taxonomy") or {}).get("primary")) or text(r.get("basic_category"))
        name = text((r.get("names") or {}).get("primary"))
        sources = [
            [s["dataset"], s.get("license") or "", s.get("record_id") or ""]
            for s in json.loads(r.get("sources_json") or "[]") or []
            if s.get("dataset")
        ]
        self.points.append((p.x, p.y, [r["id"], category, name, sources]))

    def tile(
        self,
        grid: TileGrid,
        ij: tuple[int, int],
        h: dict[str, Any],
        ids: Mapping[str, Sequence[str]],
        level: int,
    ) -> bytes:
        data = {}
        for key in self.fields:
            if key == "places":
                if grid.strip not in self.projected:
                    buckets = defaultdict(list)
                    if self.points:
                        lon, lat, rows = zip(*self.points, strict=True)
                        xs, ys = grid.units(lon, lat)
                        for x, y, r in zip(xs, ys, rows, strict=True):
                            a, b = int(x), int(y)
                            buckets[grid.tile_of(a, b)].append([r[0], a, b, *r[1:]])
                    self.projected[grid.strip] = buckets
                data[key] = sorted(self.projected[grid.strip].get(ij, []))
                continue
            rows = ids.get("segments" if key == "street_names" else "buildings", [])
            lookup = self.lookup.get(key, {})
            values = [lookup.get(i) for i in rows]
            if key == "street_names":
                names = sorted({v for v in values if v is not None})
                indexes = {v: i for i, v in enumerate(names)}
                values = [names, [indexes.get(v) for v in values]]
            data[key] = values
        for k, v in data.items():
            values = v[1] if k == "street_names" else v
            self.coverage[k]["known"] += sum(x is not None for x in values)
            self.coverage[k]["total"] += len(values)
            self.coverage[k]["missing"] = k in self.missing
        return encode(h, data, self.missing, level)
