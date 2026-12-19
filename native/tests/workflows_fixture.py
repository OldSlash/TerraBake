"""The fixture `native/tests/verification.test.mjs` and `observations.test.mjs` read, written
into the folder given: `areas/demo.toml` (Tokyo's anchor, 2000 m) and the synthetic release
`point/2099-01-01.0` of the tile bake fixture's rich rows, as `workflows.py` builds its
release, with the named roads, building fields and two places of `extras_parity.py`, so that
every optional field has values. No real map data.

    python native/tests/workflows_fixture.py <folder>
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tests"))
import tile_bake_fixture as fixture  # noqa: E402
from overture_fixture import write_release  # noqa: E402

if __name__ == "__main__":
    out = Path(sys.argv[1]).resolve()
    p = fixture.Place()
    rows = fixture.rich_rows(p)
    road = "晴海通り / Harumi-dōri"
    for r in rows["segment"][:2]:
        r["names"] = {"primary": road}
    rows["building"][0].update(roof_shape="gable", num_floors=3)
    rows["place"] = [
        dict(
            id="edge",
            geometry=p.point(0, 110),
            names={"primary": "Kamikōchi"},
            taxonomy={"primary": "cafe"},
            sources=fixture.source("meta", "p1"),
        ),
        dict(id="inside", geometry=p.point(110, 110), sources=fixture.source("meta", "p2")),
    ]
    write_release(out / "point", fixture.RELEASE, rows)
    fixture.write_area(
        out / "areas", "demo", f"anchor = {list(fixture.TOKYO)}\nsize_m=[2000,2000]\n"
    )
