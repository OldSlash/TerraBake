"""Check set accounting and compare whole-road diagnostics on a paired graph bake."""

import json
import sys
from pathlib import Path

reference, candidate = map(Path, sys.argv[1:])
reports = []
for folder in (reference, candidate):
    path = folder / "kamikochi" / "report.json"
    reports.append(json.loads(path.read_bytes()))
py, rs = reports
tiles = list((candidate / "kamikochi/tiles").glob("*.city.parquet"))
sizes = rs["sizes"]
assert len(tiles) == sizes["tiles"]["count"] == 100
assert sizes["file_bytes"] == sum(p.stat().st_size for p in tiles)
stored = sum(layer["stored"] for layer in sizes["layers"].values())
assert sizes["file_bytes"] == stored + sizes["header_bytes"]
peaks = [c["memory"]["process_peak_resident"] for c in rs["chunks"]]
assert len(peaks) == rs["estimate"]["chunks"] and peaks == sorted(peaks)
assert peaks[-1] <= rs["memory"]["process_peak_resident"]
for key, counts in rs["layers"].items():
    assert counts["written"] + sum(counts["dropped"].values()) == counts["read"]
    for field in ("written", "read", "rows_in_tiles"):
        assert counts[field] == py["layers"][key][field], (key, field)
for key in ("vertices_before_simplification", "vertices_after_simplification"):
    assert py["figures"]["buildings"][key] == rs["figures"]["buildings"][key]
a, b = [r["figures"]["segments"] for r in reports]
for key in (
    "by_kind_and_class",
    "spans",
    "boundaries",
    "segments_with_spans",
    "vertices_per_segment",
):
    assert a[key] == b[key], (key, a[key], b[key])
for key in ("nodes", "node_references", "edges", "nodes_on_grid_lines"):
    assert a["in_tiles"]["graph"][key] == b["in_tiles"]["graph"][key], key
for key in ("grades_by_class", "ramps_steeper_than_allowed", "segments_with_heights", "one_way"):
    assert a["heights"][key] == b["heights"][key], key


def steep(road):
    return sorted((r["id"], r["grade"]) for r in road["heights"]["steeper_ramps"])


assert steep(a) == steep(b)
print("Set sizes, layer counts, building vertices, graph, spans and grades agree")
