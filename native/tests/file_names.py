"""The names of the files a native bake writes equal the reference's: Kamikochi from its
fetch in data/raw, in point mode and in grid mode, by both bakers.

Run after building the release CLI, from the repository root:
`.venv/Scripts/python.exe native/tests/file_names.py target/release/citybake-rs.exe <folder>`,
where the bakes are written into `<folder>`, which must not exist."""

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
AREA = "kamikochi"


def names(folder: Path) -> list[str]:
    return sorted(p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file())


def main(exe: Path, out: Path) -> None:
    out.mkdir(parents=True)
    shipped = (ROOT / "bake.toml").read_text(encoding="utf-8")
    grid = out / "bake-grid.toml"
    grid.write_text(shipped.replace('mode = "point"', 'mode = "grid"', 1), encoding="utf-8")
    for mode, settings in (("point", ROOT / "bake.toml"), ("grid", grid)):
        found = {}
        for baker, command in (
            ("reference", [sys.executable, "-m", "citybake_cli"]),
            ("native", [str(exe)]),
        ):
            folder = out / f"{baker}-{mode}"
            args = ["bake", AREA, "--ids", "--settings", str(settings), "--baked-dir", str(folder)]
            subprocess.run([*command, *args], check=True, cwd=ROOT, capture_output=True)
            found[baker] = names(folder)
        print(f"{mode}: {len(found['reference'])} reference files, {len(found['native'])} native")
        extra = sorted(set(found["native"]) - set(found["reference"]))
        missing = sorted(set(found["reference"]) - set(found["native"]))
        assert found["native"] == found["reference"], f"{mode}: extra {extra}, missing {missing}"


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
