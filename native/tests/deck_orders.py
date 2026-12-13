"""Run the six-tile elevated world fixture jointly and across process boundaries."""

import json
import subprocess
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path("tests").resolve()))
import test_world_run as case  # noqa: E402
from test_check_seams import check_tool  # noqa: E402


def tiles(world):
    return {p.name: p.read_bytes() for p in (world / "baked/grid").rglob("*.city.parquet")}


with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as t:
    root = Path(t)
    src = case.source.__wrapped__(SimpleNamespace(mktemp=lambda _: root))
    reference = tiles(src["reference"])
    assert len(reference) == 6
    checker = check_tool()
    for engine in ["py", "rs"]:
        for mode in ["joint", "forward", "reverse"]:
            world = case.make_world(root / engine / mode, src)
            folder = world / "plans/w"
            path = folder / "plan.json"
            plan = json.loads(path.read_bytes())
            first, second = [folder / "areas" / f"w-{n:04}.toml" for n in [1, 2]]
            if mode == "reverse":
                a, b = first.read_bytes(), second.read_bytes()
                first.write_bytes(b)
                second.write_bytes(a)
            if mode == "joint":
                plan["pieces"] = plan["pieces"][:1]
                plan["pieces"][0]["tiles"] = 6
                first.write_text('name = "w-0001"\ntiles = ' + json.dumps(case.TILES) + "\n")
                path.write_text(json.dumps(plan))

            def run(limit=None, engine=engine, world=world):
                if engine == "py":
                    case.run_plan("w", world_dir=world, pieces=limit, log=case.quiet)
                else:
                    subprocess.run(
                        [
                            sys.argv[1],
                            "world",
                            "run",
                            "w",
                            "--data-dir",
                            world.parent,
                            *(["--pieces", "1"] if limit else []),
                        ],
                        check=True,
                        stdout=subprocess.DEVNULL,
                    )

            if mode != "joint":
                run(1)
                assert len(tiles(world)) == 3
            run()
            counts = checker.check_grid(world / "baked/grid").total
            assert counts.failures == 0 and counts.anchors_compared > 0
            import pyarrow as pa
            import pyarrow.parquet as pq

            from citymap.schema import HEADER_KEY

            def signature(b):
                f = pq.ParquetFile(pa.BufferReader(b))
                h = json.loads(f.metadata.metadata[HEADER_KEY])
                return [h.get(k) for k in ("tile", "row_groups", "cut_anchors", "anchorless_rows")]

            for filename, b in tiles(world).items():
                assert signature(b) == signature(reference[filename]), (
                    engine,
                    mode,
                    filename,
                    signature(b),
                    signature(reference[filename]),
                )
            assert tiles(world) == reference, (engine, mode)
            print(engine, mode, counts, flush=True)

            if engine == "rs" and mode == "forward":

                def resume(world=world):
                    out = subprocess.check_output(
                        [sys.argv[1], "world", "run", "w", "--keep-raw", "--data-dir", world.parent]
                    )
                    return json.loads(out)["baked"]

                settings = folder / "bake.toml"
                assert resume() == 0
                case.settings_file(settings, tiles={"chunk": 1}, extras={"street_names": True})
                assert resume() == 6
                companions = sorted((world / "baked/grid/135").glob("*.extras.parquet"))
                assert len(companions) == 6
                damaged = companions[0]
                original = damaged.read_bytes()
                damaged.write_bytes(original[:-20])
                assert resume() == 1 and damaged.read_bytes() == original
                case.settings_file(
                    settings,
                    tiles={"chunk": 1},
                    extras={"street_names": True, "facade_material": True},
                )
                assert resume() == 6 and resume() == 0
                assert tiles(world) == reference
                print("Native marked piece, repair and settings checks passed", flush=True)
