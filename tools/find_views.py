"""Write viewer/views.json: the named views of every area, each centred on a landmark found
by its name in the fetched data.

    .venv\\Scripts\\python.exe tools\\find_views.py

For each view: candidates of (type, name) are tried in order; a name matches the
feature's primary name or its English name exactly (case-insensitive). Of the matches the
one nearest to the view's reference point (from the check of the area boxes on
openstreetmap.org) is taken. The view records the landmark's name, type and Overture id,
the camera target on the feature (see `target_of`), distance, heading and tilt, and, when
the first candidate was not found, which candidate replaced it.
"""

from __future__ import annotations

import json
import math
import sys
import tomllib
from pathlib import Path
from typing import Any

import duckdb
import numpy as np
import shapely
from shapely.geometry import Point
from shapely.geometry.base import BaseGeometry
from shapely.ops import nearest_points

from citybake.geometry import project
from citybake.projection import AreaProjection
from citybake_cli.areas import load_area

REPO = Path(__file__).resolve().parents[1]

# view: (reference lon, lat), [(type, name), ...], (distance m, heading deg, tilt deg)
VIEWS: dict[
    str, dict[str, tuple[tuple[float, float], list[tuple[str, str]], tuple[float, float, float]]]
] = {
    "bangkok": {
        "river-bridges": ((100.49758, 13.73928), [("segment", "Memorial Bridge")], (900, 20, 55)),
        "rama8-bridge": ((100.49675, 13.76918), [("segment", "Rama VIII Bridge")], (1100, 60, 55)),
        "elevated-rail": (
            (100.56025, 13.73713),
            [("segment", "BTS Sukhumvit Line")],
            (700, 300, 60),
        ),
        "markings": (
            (100.56025, 13.73713),
            [("segment", "BTS Sukhumvit Line")],
            (250, 300, 50),
        ),
        "expressway": (
            (100.55168, 13.73185),
            [("segment", "Chaloem Mahanakhon Expressway"), ("segment", "Sirat Expressway")],
            (900, 330, 55),
        ),
        "canals": ((100.54100, 13.75100), [("water", "Khlong Saen Saep")], (900, 90, 55)),
        # a viaduct leaving the area off the ground: the Sukhumvit line at the east border
        "viaduct-edge": (
            (100.5655, 13.7330),
            [("segment", "รถไฟฟ้าบีทีเอส สายสุขุมวิท"), ("segment", "BTS Sukhumvit Line")],
            (600, 90, 60),
        ),
        "old-town": (
            (100.49274, 13.74635),
            [
                ("land_use", "Sanam Luang"),
                ("land_use", "สนามหลวง"),
                ("building", "วัดพระเชตุพนวิมลมังคลาราม"),
            ],
            (1400, 20, 55),
        ),
    },
    "tokyo": {
        "palace-moats": ((139.75069, 35.68385), [("land_use", "Imperial Palace")], (2600, 0, 45)),
        "tokyo-station": (
            (139.76479, 35.68081),
            [("building", "Tokyo Station Marunouchu Building"), ("building", "東京駅丸の内駅舎")],
            (900, 300, 55),
        ),
        "shuto-expressway": (
            (139.77739, 35.68230),
            [("segment", "Shuto Expressway Inner Circular Route")],
            (800, 330, 55),
        ),
        "marunouchi-towers": (
            (139.76386, 35.68119),
            [("building", "Marunouchi Building")],
            (1200, 330, 55),
        ),
        "chidorigafuchi-portal": (
            (139.74570, 35.68875),
            [("segment", "首都高速都心環状線")],
            (420, 215, 65),
        ),
        "hama-rikyu-expressway": (
            (139.76247, 35.66296),
            [("segment", "首都高速都心環状線")],
            (520, 215, 62),
        ),
        "palace-walls": (
            (139.7575, 35.6868),
            [
                ("land_use", "The East Gardens of the Imperial Palace"),
                ("land_use", "皇居東御苑"),
            ],
            (650, 20, 58),
        ),
        "aoyama": (
            (139.7213, 35.6680),
            [("land_use", "Aoyama Cemetery"), ("land_use", "青山霊園")],
            (1300, 0, 50),
        ),
        "dense-houses": (
            (139.78226, 35.66323),
            [("segment", "月島駅"), ("segment", "Ueno-Tsukishima Line")],
            (450, 0, 50),
        ),
        # road markings, close: 250 m from the landmark
        "markings": ((139.7631, 35.6729), [("segment", "晴海通り")], (250, 315, 50)),
        # a viaduct leaving the area off the ground: the Nippori-Toneri Liner at the north
        # border
        "viaduct-edge": (
            (139.77145, 35.73006),
            [("segment", "日暮里・舎人ライナー"), ("segment", "Nippori-Toneri Liner")],
            (600, 0, 60),
        ),
    },
    "osaka": {
        "nakanoshima": ((135.49737, 34.68987), [("land", "Nakanoshima")], (2200, 0, 50)),
        "castle-moats": ((135.52540, 34.68718), [("land_use", "Osaka Castle Park")], (1600, 0, 45)),
        "dotonbori": (
            (135.50157, 34.66903),
            [("water", "Dotonbori River"), ("water", "道頓堀川")],
            (900, 0, 55),
        ),
        "castle-walls": (
            (135.5259, 34.6873),
            [("land_use", "Osaka Castle Park")],
            (750, 0, 58),
        ),
        "minatomachi": ((135.4955, 34.6683), [("segment", "湊町出口")], (520, 0, 62)),
        "yodogawa-portal": (
            (135.4642, 34.6945),
            [("segment", "阪神高速2号淀川左岸線")],
            (520, 0, 62),
        ),
        "nakanoshima-line": (
            (135.5076, 34.6926),
            [("segment", "京阪電気鉄道中之島線")],
            (420, 90, 62),
        ),
        "west-waterfront": (
            (135.46213, 34.66863),
            [("water", "Ajigawa River"), ("water", "安治川"), ("water", "Shirinashi River")],
            (1800, 270, 50),
        ),
        "markings": (
            (135.50157, 34.66903),
            [("water", "Dotonbori River"), ("water", "道頓堀川")],
            (250, 0, 50),
        ),
        # a viaduct leaving the area off the ground: the Sanyo Shinkansen at the north border
        "viaduct-edge": (
            (135.45377, 34.73106),
            [("segment", "山陽新幹線"), ("segment", "Sanyo Shinkansen")],
            (600, 0, 60),
        ),
    },
    "kamikochi": {
        "kappa-bridge": ((137.63784, 36.24884), [("segment", "Kappa Bridge")], (600, 30, 55)),
        "taisho-pond": ((137.61865, 36.22873), [("water", "Taisho Pond")], (1100, 330, 55)),
        "forest-trails": (
            (137.6450, 36.2520),
            [("segment", "自然研究路"), ("segment", "林間ルート")],
            (900, 60, 55),
        ),
        "streams": ((137.6533, 36.2516), [("water", "六百沢"), ("water", "善六沢")], (1200, 0, 55)),
        # a road on a slope, close: where it climbs the side of the gorge north of the
        # Kama tunnel
        "slope-road": ((137.6136, 36.2234), [("segment", "上高地公園線")], (300, 90, 60)),
    },
    "boston": {
        "financial-district": (
            (-71.05639, 42.35241),
            [("building", "One Financial Center")],
            (1200, 300, 55),
        ),
        "boston-common": ((-71.06607, 42.35504), [("land_use", "Boston Common")], (1500, 330, 50)),
        "charles-river": (
            (-71.07460, 42.36146),
            [("segment", "Longfellow Bridge")],
            (1400, 300, 55),
        ),
        "back-bay": ((-71.0810, 42.3505), [("segment", "Commonwealth Avenue")], (900, 300, 55)),
        "markings": ((-71.0810, 42.3505), [("segment", "Commonwealth Avenue")], (250, 300, 50)),
    },
}


# Views on corners of the 1 000 m tiles where a landmark crosses a tile border: view:
# (reference lon, lat), [(type, name), ...]. Every feature of the first name found is taken;
# the crossings of their geometry (a polygon's outline) with the grid lines within 1.5 km
# of the reference are counted, the one with the most other crossings within 250 m is
# taken (ties: nearest the reference), and the view aims at the tile corner nearest to it
# that four of the area's tiles share, from 600 m at a tilt of 55 degrees, heading 30.
CORNER_VIEWS: dict[str, dict[str, tuple[tuple[float, float], list[tuple[str, str]]]]] = {
    "tokyo": {
        "seam-expressway": (
            (139.77739, 35.68230),
            [
                ("segment", "首都高速都心環状線"),
                ("segment", "Shuto Expressway Inner Circular Route"),
            ],
        ),
    },
    "boston": {
        "seam-river": ((-71.07460, 42.36146), [("water", "Charles River Basin")]),
        "seam-harbour": ((-71.0507, 42.3505), [("water", "Fort Point Channel")]),
    },
    "bangkok": {
        "seam-river": (
            (100.49758, 13.73928),
            [("water", "แม่น้ำเจ้าพระยา"), ("water", "Chao Phraya River")],
        ),
    },
    "osaka": {
        "seam-river": ((135.49737, 34.68987), [("water", "堂島川"), ("water", "Dojima River")]),
    },
    "kamikochi": {
        "seam-switchback": (
            (137.6330, 36.2650),
            [("segment", "重太郎新道"), ("segment", "Dakesawa Trail")],
        ),
    },
}
# Views with terrain on corners of the 1 000 m tiles: view: the named view whose target it
# starts from; the view aims at the corner shared by four tiles nearest that target, from
# TERRAIN_CORNER_CAMERA, so that four terrain tiles meet in the middle of the frame.
TERRAIN_CORNER_VIEWS: dict[str, dict[str, str]] = {
    "kamikochi": {"slope-corner": "slope-road"},
    "boston": {"hill-corner": "boston-common"},
}
TERRAIN_CORNER_CAMERA = (500, 30, 55)  # distance m, heading deg, tilt deg
CORNER_TILE_M = 1000.0
CORNER_SEARCH_M = 1500.0
CORNER_NEIGHBOURS_M = 250.0
CORNER_CAMERA = (600, 30, 55)  # distance m, heading deg, tilt deg


def area_box(area: str) -> list[float]:
    return tomllib.loads((REPO / "areas" / f"{area}.toml").read_text(encoding="utf-8"))["box"]


def release_folder(area: str) -> Path:
    manifests = sorted((REPO / "data" / "raw" / area).glob("*/manifest.json"))
    if not manifests:
        sys.exit(f"area {area} is not fetched")
    return manifests[-1].parent


def target_of(
    geometry: BaseGeometry, reference: tuple[float, float], projection: AreaProjection
) -> tuple[float, float, str, float]:
    """The camera target on a landmark and its distance from the reference point in metres,
    both measured in the area's projection, the bake's own.

    A polygon that holds the centre of its bounding box is aimed at that centre. Anything
    else (a line, which can run for kilometres, or a curved polygon) is aimed at its point
    nearest to the reference point, so the view shows the stretch it was chosen for.
    """
    local = project(np.array([geometry], dtype=object), projection)[0]
    rx, ry = projection.forward(np.array([reference[0]]), np.array([reference[1]]))
    point = Point(float(rx[0]), float(ry[0]))
    distance = local.distance(point)
    xmin, ymin, xmax, ymax = local.bounds
    centre = Point((xmin + xmax) / 2, (ymin + ymax) / 2)
    if local.geom_type in ("Polygon", "MultiPolygon") and local.contains(centre):
        target, rule = centre, "box centre"
    else:
        target, rule = nearest_points(local, point)[0], "nearest point"
    lon, lat = projection.inverse(np.array([target.x]), np.array([target.y]))
    return float(lon[0]), float(lat[0]), rule, distance


def find(
    con: duckdb.DuckDBPyConnection,
    folder: Path,
    kind: str,
    name: str,
    reference: tuple[float, float],
    box: list[float],
    projection: AreaProjection,
) -> dict[str, Any] | None:
    path = (folder / f"{kind}.parquet").as_posix()
    rows = con.execute(
        f"""
        SELECT id, names.primary, names.common['en'], ST_AsWKB(geometry)
        FROM read_parquet('{path}')
        WHERE lower(names.primary) = lower(?) OR lower(names.common['en']) = lower(?)
        """,
        [name, name],
    ).fetchall()
    west, south, east, north = box
    found = []
    for feature_id, primary, english, wkb in rows:
        lon, lat, rule, distance = target_of(shapely.from_wkb(bytes(wkb)), reference, projection)
        if west <= lon <= east and south <= lat <= north:
            found.append((distance, feature_id, primary, english, lon, lat, rule))
    if not found:
        return None
    distance, feature_id, primary, english, lon, lat, rule = min(found)
    return {
        "id": feature_id,
        "name": primary,
        "name_en": english,
        "lon": lon,
        "lat": lat,
        "target": rule,
        "metres_from_reference": round(distance),
    }


def grid_crossings(local: BaseGeometry, centre: tuple[float, float], reach: float) -> list[Point]:
    """The points where a geometry (metres in the area's projection; a polygon by its
    outline) crosses the lines x = k * 1 000 m or y = k * 1 000 m within `reach` of
    `centre`."""
    line = local.boundary if local.geom_type in ("Polygon", "MultiPolygon") else local
    cx, cy = centre
    out: list[Point] = []
    lo_x, hi_x = math.ceil((cx - reach) / CORNER_TILE_M), math.floor((cx + reach) / CORNER_TILE_M)
    lo_y, hi_y = math.ceil((cy - reach) / CORNER_TILE_M), math.floor((cy + reach) / CORNER_TILE_M)
    for k in range(lo_x, hi_x + 1):
        x = k * CORNER_TILE_M
        border = shapely.LineString([(x, cy - reach), (x, cy + reach)])
        out += [Point(p) for p in shapely.get_coordinates(line.intersection(border))]
    for k in range(lo_y, hi_y + 1):
        y = k * CORNER_TILE_M
        border = shapely.LineString([(cx - reach, y), (cx + reach, y)])
        out += [Point(p) for p in shapely.get_coordinates(line.intersection(border))]
    return [p for p in out if p.distance(Point(centre)) <= reach]


def inner_corners(place: Any) -> set[tuple[int, int]]:
    """The corners (k, l), in tiles of 1 000 m from the anchor, that four of the area's
    tiles share."""
    from citybake.settings import TileSettings
    from citybake_cli.areas import area_tiles

    ((_, tiles),) = area_tiles(place, TileSettings(mode="point", size_m=CORNER_TILE_M), 0.1)
    held = set(tiles)
    return {(i, j) for i, j in held if {(i - 1, j - 1), (i, j - 1), (i - 1, j)} <= held}


def find_corner(
    con: duckdb.DuckDBPyConnection,
    folder: Path,
    kind: str,
    name: str,
    reference: tuple[float, float],
    box: list[float],
    projection: AreaProjection,
    corners: set[tuple[int, int]],
) -> dict[str, Any] | None:
    """A corner view of a landmark by the rule of CORNER_VIEWS, or None."""
    path = (folder / f"{kind}.parquet").as_posix()
    rows = con.execute(
        f"""
        SELECT id, names.primary, names.common['en'], ST_AsWKB(geometry)
        FROM read_parquet('{path}')
        WHERE lower(names.primary) = lower(?) OR lower(names.common['en']) = lower(?)
        """,
        [name, name],
    ).fetchall()
    if not rows:
        return None
    rx, ry = projection.forward(np.array([reference[0]]), np.array([reference[1]]))
    centre = (float(rx[0]), float(ry[0]))
    features = []
    crossings: list[tuple[Point, int]] = []
    for n, (feature_id, primary, english, wkb) in enumerate(rows):
        local = project(np.array([shapely.from_wkb(bytes(wkb))], dtype=object), projection)[0]
        features.append((feature_id, primary, english, local))
        crossings += [(p, n) for p in grid_crossings(local, centre, CORNER_SEARCH_M)]
    if not crossings:
        return None
    reference_point = Point(centre)

    def score(item: tuple[Point, int]) -> tuple[int, float]:
        point = item[0]
        others = sum(
            1 for q, _ in crossings if q is not point and q.distance(point) <= CORNER_NEIGHBOURS_M
        )
        return (-others, point.distance(reference_point))

    point, feature = min(crossings, key=score)
    k, m = min(
        corners,
        key=lambda c: (Point(c[0] * CORNER_TILE_M, c[1] * CORNER_TILE_M).distance(point), c),
    )
    lon, lat = projection.inverse(np.array([k * CORNER_TILE_M]), np.array([m * CORNER_TILE_M]))
    feature_id, primary, english, local = features[feature]
    west, south, east, north = box
    if not (west <= float(lon[0]) <= east and south <= float(lat[0]) <= north):
        return None
    return {
        "id": feature_id,
        "name": primary,
        "name_en": english,
        "lon": float(lon[0]),
        "lat": float(lat[0]),
        "target": "tile corner",
        "corner_m": [k * CORNER_TILE_M, m * CORNER_TILE_M],
        "metres_from_reference": round(point.distance(reference_point)),
    }


def main() -> int:
    con = duckdb.connect()
    out: dict[str, Any] = {}
    missing = 0
    for area, views in VIEWS.items():
        box = area_box(area)
        folder = release_folder(area)
        place = load_area(REPO / "areas", area)
        projection = AreaProjection.for_area(place.anchor, place.size_m)
        width, height = place.size_m
        entry: dict[str, Any] = {
            "file": f"/data/baked/{area}.city.parquet",
            "set": f"/data/baked/{area}/index.json",
            "box": box,
            "views": {
                "overview": {
                    "landmark": None,
                    "cam": {
                        "lon": place.anchor[0],
                        "lat": place.anchor[1],
                        "distance": round(1.25 * math.hypot(width, height)),
                        "heading": 315,
                        "tilt": 45,
                    },
                }
            },
        }
        for view, (reference, candidates, (distance, heading, tilt)) in views.items():
            found = None
            used = None
            for kind, name in candidates:
                found = find(con, folder, kind, name, reference, box, projection)
                if found:
                    used = (kind, name)
                    break
            if not found or used is None:
                print(f"{area} {view}: no landmark found among {candidates}")
                missing += 1
                continue
            record: dict[str, Any] = {
                "landmark": {"type": used[0], "searched": used[1], **found},
                "cam": {
                    "lon": round(found["lon"], 6),
                    "lat": round(found["lat"], 6),
                    "distance": distance,
                    "heading": heading,
                    "tilt": tilt,
                },
            }
            if used != candidates[0]:
                record["replaces"] = f"{candidates[0][0]} {candidates[0][1]!r} (not found)"
            entry["views"][view] = record
            print(f"{area} {view}: {used[0]} {found['name']} ({found['name_en']}) {found['id']}")
        corners = inner_corners(place)
        for view, (reference, candidates) in CORNER_VIEWS.get(area, {}).items():
            found = None
            used = None
            for kind, name in candidates:
                found = find_corner(con, folder, kind, name, reference, box, projection, corners)
                if found:
                    used = (kind, name)
                    break
            if not found or used is None:
                print(f"{area} {view}: no landmark crossing a tile border among {candidates}")
                missing += 1
                continue
            distance, heading, tilt = CORNER_CAMERA
            record = {
                "landmark": {"type": used[0], "searched": used[1], **found},
                "cam": {
                    # nine decimals: the target lies within 0.1 m of the corner
                    "lon": round(found["lon"], 9),
                    "lat": round(found["lat"], 9),
                    "distance": distance,
                    "heading": heading,
                    "tilt": tilt,
                },
            }
            if used != candidates[0]:
                record["replaces"] = f"{candidates[0][0]} {candidates[0][1]!r} (not found)"
            entry["views"][view] = record
            print(f"{area} {view}: {used[0]} {found['name']} at corner {found['corner_m']}")
        for view, start in TERRAIN_CORNER_VIEWS.get(area, {}).items():
            cam = entry["views"][start]["cam"]
            x, y = projection.forward(np.array([cam["lon"]]), np.array([cam["lat"]]))
            here = Point(float(x[0]), float(y[0]))
            k, m = min(
                corners,
                key=lambda c: (Point(c[0] * CORNER_TILE_M, c[1] * CORNER_TILE_M).distance(here), c),
            )
            lon, lat = projection.inverse(
                np.array([k * CORNER_TILE_M]), np.array([m * CORNER_TILE_M])
            )
            distance, heading, tilt = TERRAIN_CORNER_CAMERA
            entry["views"][view] = {
                "landmark": None,
                "starts_from": start,
                "corner_m": [k * CORNER_TILE_M, m * CORNER_TILE_M],
                "cam": {
                    "lon": round(float(lon[0]), 9),
                    "lat": round(float(lat[0]), 9),
                    "distance": distance,
                    "heading": heading,
                    "tilt": tilt,
                },
            }
            print(f"{area} {view}: corner {[k * CORNER_TILE_M, m * CORNER_TILE_M]} nearest {start}")
        out[area] = entry
    target = REPO / "viewer" / "views.json"
    target.write_text(
        json.dumps(out, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n"
    )
    print(f"wrote {target}")
    return 1 if missing else 0


if __name__ == "__main__":
    raise SystemExit(main())
