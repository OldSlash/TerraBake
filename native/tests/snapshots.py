"""Compare native world publication with the reference and reject damaged staged data."""

import json
import os
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace

from byte_parity import compare_files

from citybake_cli.world import _RUN_LOCKS
from citymap import city_bytes, read_city

sys.path.insert(0, str(Path("tests").resolve()))
sys.path.insert(0, str(Path.cwd()))
from tools.publish import publish  # noqa: E402

import test_world_run as case  # noqa: E402


def main(exe: Path, tmp: Path) -> None:
    env = dict(os.environ, PATH=os.path.join(os.environ["SystemRoot"], "System32"))
    source = case.source.__wrapped__(SimpleNamespace(mktemp=lambda _: tmp))
    # The reference fixture intentionally holds its own world lock for the process lifetime.
    _RUN_LOCKS.pop(source["reference"].resolve()).close()
    world = case.make_world(tmp / "data", source)
    settings = world / "plans/w/bake.toml"
    baked = world / "baked"
    root = tmp / "native"
    plan = ["--plan", "w", "--data-dir", world.parent]

    def run(*args, error=None):
        p = subprocess.run([exe, *args], env=env, capture_output=True)
        if error is not None:
            assert p.returncode and error in p.stderr.decode(), p.stderr
            # A refused publication leaves neither its `.<id>.partial` nor its `.<id>.lock`.
            assert not list(root.glob(".*")), list(root.glob(".*"))
            return None
        assert p.returncode == 0, p.stderr
        return json.loads(p.stdout)

    def check(name):
        before = case.grid_files(baked)
        reference = publish(tmp / "reference", name, world=world, plan="w")
        manifest = run("publish", root, name, *plan)
        assert manifest == json.loads((reference / "manifest.json").read_bytes())
        assert manifest["tiles"] == 6
        print(name, compare_files(reference, root / name), flush=True)
        assert case.grid_files(baked) == before

    def reject(reason):
        run("publish", root, "bad", *plan, error=reason)
        assert not (root / "bad").exists()

    case.settings_file(settings, tiles={"chunk": 1}, extras={"street_names": True})
    assert run("world", "run", "w", "--data-dir", world.parent)["baked"] == 6
    check("first")
    run("publish", root, "first", *plan, error="already exists")
    run("publish", root, "../unsafe", *plan, error="invalid dataset ID")
    run("publish", baked / "grid/sub", "bad", *plan, error="inside working set")
    assert not (baked / "grid/sub").exists()
    for suffix in ["extras", "sources", "city"]:
        file = next((baked / "grid/135").glob(f"*.{suffix}.parquet"))
        original = file.read_bytes()
        file.unlink()
        reject("missing tile component")
        file.write_bytes(original[:-10])
        reject("tile 135/")
        file.write_bytes(original)

    # Keep the Parquet framing and footer intact while corrupting a building group.
    path, group = next(
        (path, group)
        for path in (baked / "grid/135").glob("*.city.parquet")
        for group in read_city(path).header["row_groups"]
        if group["layer"] == 1
    )
    original = path.read_bytes()
    damaged = bytearray(original)
    damaged[group["start"]] ^= 1
    path.write_bytes(damaged)
    reject("checksum mismatch in layer 1")
    path.write_bytes(original)

    notice = baked / "grid/NOTICE.txt"
    original = notice.read_bytes()
    notice.write_bytes(b"")
    # The native publisher checks the credit wording before the release.
    reject("inconsistent NOTICE.txt: missing credit reference")
    notice.write_bytes(original)
    case.settings_file(settings, tiles={"chunk": 1}, extras={"places": True})
    reject("incompatible extras")
    case.settings_file(settings, tiles={"chunk": 1})
    check("base")
    assert not list((root / "base").rglob("*.extras.parquet"))
    grid = case.TileGrid.grid(135, case.TILE_M, case.UNIT_M)
    x, y = grid.units(*([v] for v in case.Place(case.ANCHOR).at(600, 0)))
    column = int(grid.tile_of(x, y)[0][0])
    south = min(t for t in case.TILES if t[1] == column)
    bridge = case.city_path(baked, south)
    city = read_city(bridge)
    layers = list(city.layers.values())
    bridge.write_bytes(city_bytes(dict(city.header, release=case.NEWER), layers))
    reject("incompatible release")
    bridge.write_bytes(city_bytes(dict(city.header, settings={}), layers))
    reject("incompatible settings")
    segments = city.layers["segments"]
    border = (south[2] + 1) * grid.edge
    assert (segments.y == border).any()
    segments.x = segments.x.copy()
    segments.x[segments.y == border] += 9
    bridge.write_bytes(city_bytes(city.header, layers))
    reject("invalid internal seam")
    compare_files(tmp / "reference/first", root / "first")
    assert {p.name for p in root.iterdir()} == {"first", "base"}
    print("Verified plan snapshots, staging cleanup, immutable IDs and internal seams")


if __name__ == "__main__":
    with TemporaryDirectory() as directory:
        main(Path(sys.argv[1]).resolve(), Path(directory))
