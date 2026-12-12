"""Prepare local PNG and WebP fetches and Python reference tiles for paired tests."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tests"))
import test_terrain_bake as fixture  # noqa: E402


def main(folder):
    folder.mkdir(parents=True, exist_ok=False)
    server = fixture.TileServer()
    try:
        fixture.serve_japan(server, dem1a_east_of=139.751)
        fixture.serve_boston(server, {"us1zz": 1.0, "glo30": 30.0})
        areas = (fixture.JAPAN, fixture.BOSTON)
        fixture.fetch(server, folder, *areas)
        for area in areas:
            fixture.bake(server, folder, area)
        fixture.write_areas(folder, *areas)
        (folder / "terrain.toml").write_text(fixture.settings_text(server.base), encoding="utf-8")
    finally:
        server.close()


if __name__ == "__main__":
    main(Path(sys.argv[1]))
