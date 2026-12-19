"""Real CLI parity on Unicode roads, sparse buildings and owner-tile points."""

import hashlib
import json
import subprocess
import sys
import tomllib
from collections import Counter
from pathlib import Path

from citybake.settings import BakeSettings
from citymap.extras import FIELDS, read_extras
from citymap.writer import file_header

sys.path.insert(0, str(Path("tests").resolve()))
import tile_bake_fixture as f  # noqa: E402

exe, root = Path(sys.argv[1]), Path(sys.argv[2])
root.mkdir(parents=True, exist_ok=False)
p = f.Place()
rows = f.rich_rows(p)
road = "晴海通り / Harumi-dōri"
for r in rows["segment"][:2]:
    r["names"] = {"primary": road}
rows["building"][0].update(roof_shape="gable", num_floors=3)
rows["building"][1].update(roof_shape=" ", num_floors=-1)
rows["place"] = [
    dict(
        id="edge",
        geometry=p.point(0, 110),
        names={"primary": "Kamikōchi"},
        taxonomy={"primary": "cafe"},
        sources=f.source("meta", "p1"),
    ),
    dict(id="inside", geometry=p.point(110, 110), sources=f.source("meta", "p2")),
]
rows["segment"].append(f.road("unnamed", p.line((10, 140), (400, 140))))
rows["segment"].append(f.road("across", p.line((-200, 120), (300, 120)), names={"primary": road}))
area = f.area("demo", f.TOKYO, 2000)
areas = f.write_area(root / "areas", "demo", f"anchor = {list(f.TOKYO)}\nsize_m=[2000,2000]\n")
facade = "--facade" in sys.argv
if facade:
    from overture_fixture import COLUMNS

    COLUMNS["building"].append(("facade_material", "VARCHAR"))
    rows["building"][0]["facade_material"] = "brick"
data = f.fetched(root, [area], rows)
totals = Counter()
for case, fields in [("base", ()), ("all", FIELDS), *((k, (k,)) for k in FIELDS)]:
    cfg = f.settings_file(root / (case + ".toml"), extras=dict.fromkeys(fields, True))
    s = BakeSettings.from_mapping(tomllib.loads(cfg.read_text(encoding="utf8")))
    py = root / case / "py"
    rs = root / case / "rs"
    f.bake_into(data, "demo", area, py, s)
    subprocess.run(
        [
            exe,
            "bake",
            "demo",
            "--settings",
            cfg,
            "--areas-dir",
            areas,
            "--data-dir",
            data,
            "--baked-dir",
            rs,
        ],
        check=True,
        stdout=subprocess.DEVNULL,
    )
    files = sorted((py / "demo/tiles").glob("*.city.parquet"))
    assert files and not list(py.rglob("*.ids.tsv"))
    if fields:
        reports = [json.loads((d / "demo/report.json").read_bytes())["extras"] for d in (py, rs)]
        assert reports[0] == reports[1]
    digest = hashlib.sha256()
    size = 0
    for path in files:
        key = path.relative_to(py)
        h = file_header(path.read_bytes())[0]
        assert path.read_bytes() == (rs / key).read_bytes(), key
        if case == "base":
            assert not list(py.rglob("*.extras.parquet")) and not list(rs.rglob("*.extras.parquet"))
            continue
        assert path.read_bytes() == (root / "base/py" / key).read_bytes()
        more = path.with_name(path.name.replace(".city.", ".extras."))
        other = rs / more.relative_to(py)
        assert more.read_bytes() == other.read_bytes(), (more, other)
        digest.update(more.read_bytes())
        size += more.stat().st_size
        result = read_extras(h, more)
        assert result["available"] == list(fields)
        for k in fields:
            assert read_extras(h, more, [k])["values"] == {k: result["values"][k]}
        if case == "all":
            v = result["values"]
            for g in result["groups"]:
                totals[g["field"]] += g["known"]
                totals[g["field"] + "_total"] += g["total"]
            if v["places"]:
                assert "meta (ODbL-1.0)" in result["notices"]
            for place in v["places"]:
                assert place[5][0][0] == "meta"
                if place[0] == "edge":
                    assert place[1] == 0 and place[3:5] == ["cafe", "Kamikōchi"]
            names, refs = v["street_names"]
            assert names in ([], [road])
            assert set(v["num_floors"]) <= {None, 3}
            assert set(v["facade_material"]) <= {None, "brick"}
            assert result["groups"][3]["missing"] != facade
        if "--readers" in sys.argv:
            for cmd in (["node", "native/tests/extras_dump.mjs"], [sys.argv[-1]]):
                output = subprocess.check_output([*cmd, path, more])
                assert json.loads(output) == result["values"], (path, cmd)
    print(case, len(files), size, digest.hexdigest()[:16], flush=True)
print(totals)
assert totals["facade_material"] == int(facade)
assert totals["places"] == 2 and totals["street_names"] >= 4
assert totals["street_names_total"] > totals["street_names"]
assert totals["roof_shape"] >= 1 and totals["num_floors"] >= 1
