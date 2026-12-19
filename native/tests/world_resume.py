"""A world run skips a piece that has its marker, and `--recheck` checks it again: both bakers
on one synthetic plan of six 1 km tiles in two pieces, from a synthetic release in a local
folder. The two leave the same grid files and the same markers after each step.

Run after building the release CLI, from the repository root, with the native libraries on
the path: `.venv/Scripts/python.exe native/tests/world_resume.py
target/release/citybake-rs.exe <folder>`, where `<folder>` must not exist."""

import json
import os
import subprocess
import sys
from pathlib import Path

from byte_parity import compare_files

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tests"))
from citybake.tiles.grid import TileGrid  # noqa: E402
from citybake_cli.world import tile_centres  # noqa: E402
from overture_fixture import write_release  # noqa: E402
from tile_bake_fixture import RELEASE, Place, rich_rows, settings_file  # noqa: E402
from world_fixture import world_file  # noqa: E402

ANCHOR = (135.3, 35.0)


def tiles() -> list[tuple[int, int, int]]:
    """Three tiles in a row on each side of 35° N: two pieces of three tiles."""
    grid = TileGrid.grid(135, 1000.0, 0.1)
    x, y = grid.units([ANCHOR[0]], [ANCHOR[1]])
    i0, j0 = (int(v[0]) for v in grid.tile_of(x, y))
    lat = tile_centres([(135, i0, j0)], 1000.0, 0.1)[0, 1]
    rows = (j0, j0 + 1) if lat < 35.0 else (j0 - 1, j0)
    return sorted((135, i, j) for i in range(i0 - 1, i0 + 2) for j in rows)


def main(exe: Path, out: Path) -> None:
    out.mkdir(parents=True)
    bucket = out / "bucket"
    write_release(bucket, RELEASE, rich_rows(Place(ANCHOR)))
    bake = settings_file(out / "bake.toml", tiles={"chunk": 1})
    world = world_file(
        out / "world.toml",
        tiles={"size_m": 1000.0},
        pieces={"download_gb": 100.0, "block_deg": 1, "smallest_deg": 1},
        run={"chunks_per_step": 1, "keep_free_gb": 0.0},
    )
    chosen = out / "tiles.txt"
    chosen.write_text("".join(f"{s} {i} {j}\n" for s, i, j in tiles()), encoding="utf-8")
    env = {**os.environ, "PYTHONUTF8": "1"}
    commands = {"py": [sys.executable, "-m", "citybake_cli"], "rs": [str(exe)]}

    def run(code: str, *args: str) -> dict:
        data = out / code
        argv = [*commands[code], "world", *args, "--data-dir", str(data)]
        p = subprocess.run(argv, cwd=ROOT, env=env, capture_output=True)
        assert p.returncode == 0, (code, args, p.stderr.decode(errors="replace"))
        return json.loads(p.stdout) if code == "rs" and args[0] == "run" else {}

    def markers(code: str) -> dict[str, bytes]:
        done = out / code / "world/plans/w/done"
        return {p.name: p.read_bytes() for p in sorted(done.iterdir())}

    def tiles_of(code: str) -> Path:
        return out / code / "world/baked/grid"

    def same(step: str) -> None:
        # The bakes' reports are named per step by one baker and per piece by the other.
        for code in commands:
            for report in tiles_of(code).glob("*.report.json"):
                report.replace(out / code / report.name)
        files = compare_files(tiles_of("py"), tiles_of("rs"))
        assert markers("py") == markers("rs"), (step, markers("py"), markers("rs"))
        print(f"{step}: files equal {files}, markers {sorted(markers('rs'))}", flush=True)

    for code in commands:
        run(code, "plan", "w", "--tiles", str(chosen), "--source", str(bucket),
            "--release", RELEASE, "--world", str(world), "--settings", str(bake))  # fmt: skip
    for code in commands:
        run(code, "run", "w")
    same("first run")
    # a tile of the first piece deleted: left alone without --recheck
    first = sorted(tiles_of("rs").rglob("*.city.parquet"))[0].relative_to(tiles_of("rs"))
    for code in commands:
        (tiles_of(code) / first).unlink()
        got = run(code, "run", "w")
        assert not (tiles_of(code) / first).exists(), code
        if code == "rs":
            assert got["baked"] == 0 and got["pieces_skipped"] == 2 and got["done"] == 6, got
    print(f"deleted {first}: skipped by both, native {got}", flush=True)
    # with --recheck the tile is baked again and the piece marked again
    for code in commands:
        got = run(code, "run", "w", "--recheck")
        assert (tiles_of(code) / first).exists(), code
        if code == "rs":
            assert got["baked"] == 1 and got["pieces_skipped"] == 0, got
    same(f"--recheck after deleting {first}")
    # a finished plan run with --recheck bakes nothing and keeps its markers
    stamps = {
        code: [p.stat().st_mtime_ns for p in sorted((out / code / "world/plans/w/done").iterdir())]
        for code in commands
    }
    for code in commands:
        got = run(code, "run", "w", "--recheck")
        if code == "rs":
            assert got["baked"] == 0 and got["pieces_skipped"] == 0, got
        now = [p.stat().st_mtime_ns for p in sorted((out / code / "world/plans/w/done").iterdir())]
        assert now == stamps[code], code
    same("--recheck of the finished plan")


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
