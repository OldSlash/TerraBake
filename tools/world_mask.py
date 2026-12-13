"""Build the offline quarter-degree land mask from the world's Natural Earth outlines."""

import hashlib
import sys
from pathlib import Path

import numpy as np

from citybake_cli.world import load_world_settings, meeting_cells, read_outline

SHA256 = {
    "ne_10m_land.geojson": ("1ac90796408bc6ad6911d69448485d3c4dbf2190370080368a09976e1c9f7416"),
    "ne_10m_minor_islands.geojson": (
        "8c933ca7a4760256bdc46408355706e39764b0fa01c160c28888b90b4faec29f"
    ),
    "ne_10m_admin_0_countries.geojson": (
        "239eec57ac17f100a11e2536cffc56752c318b50ae765b0918ff7aab4ce8f255"
    ),
}


def generate(folder: Path) -> bytes:
    settings = load_world_settings(Path("world.toml"))
    assert settings.cell_deg == 0.25
    for file, digest in SHA256.items():
        if hashlib.sha256((folder / file).read_bytes()).hexdigest() != digest:
            raise ValueError(f"Expected Natural Earth 5.1.2 for {file}")
    outline = read_outline(folder, settings)
    size, margin = settings.cell_deg, settings.coast_margin_deg
    cells = [(i, j) for j in range(-360, 360) for i in range(-720, 720)]
    land = meeting_cells(cells, outline.land, size, margin)
    excluded = np.concatenate([outline.country(c) for c in settings.exclude])
    near = meeting_cells(land, excluded, size, margin)
    # Keep shared border cells using the same country outlines on both sides.
    others = np.concatenate([g for k, g in outline.countries.items() if k not in settings.exclude])
    shared = meeting_cells(near, others, size, margin)
    mask = np.zeros((720, 1440), dtype=np.uint8)
    for i, j in set(land).difference(near).union(shared):
        mask[j + 360, i + 720] = 1
    print("selected cells", mask.sum(), "excluded", settings.exclude)
    return np.packbits(mask, bitorder="little").tobytes()


if __name__ == "__main__":
    Path("viewer/world-land.bin").write_bytes(generate(Path(sys.argv[1])))
