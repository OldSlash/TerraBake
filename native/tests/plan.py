"""Prepare a paired benchmark plan in its run folder; `--run <plan.json>` runs it step by step."""

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path


def main(tag):
    if not re.fullmatch(r"[a-zA-Z0-9_-]+", tag):
        raise ValueError("use a new run name containing letters, digits, hyphens or underscores")
    output = Path("data/native-bench") / tag
    output.mkdir(parents=True)
    graph = output / "graph.toml"
    grid = output / "grid.toml"
    text = Path("bake.toml").read_text(encoding="utf8")
    head, rest = text.split("# [infrastructure]", 1)
    types, tail = rest.split("[tool]", 1)
    graph.write_text(
        head.replace("join = false", "join = true")
        .replace("keep_tiles = false", "keep_tiles = true")
        .replace("# graph = false", "graph = true")
        + "[infrastructure]"
        + re.sub(r"^# ", "", types, flags=re.MULTILINE)
        + "[tool]"
        + tail,
        encoding="utf8",
    )
    grid.write_text(
        text.replace('mode = "point"', 'mode = "grid"')
        .replace("margin_m = 3000.0", "margin_m = 1500.0")
        .replace("reach_m = 1400.0", "reach_m = 700.0"),
        encoding="utf8",
    )
    steps = []
    python = str(Path(".venv/Scripts/python.exe"))
    native = os.getenv("CITYBAKE_EXE", "target/release/citybake-rs.exe")
    data = os.getenv("CITYBAKE_DATA", "data")

    def step(name, run, check):
        steps.append(
            {
                "name": name,
                "run": list(map(str, run)),
                "check": [python, "-c", "from pathlib import Path;import json;" + check],
            }
        )

    def pair(case, args, expected):
        for key, exe in (("py", [sys._base_executable]), ("rs", [native])):
            report = output / f"{key}-{case}.json"
            folder = output / case.removesuffix("-join") / key
            step(
                f"{key} {case}",
                [
                    "pwsh.exe",
                    "-NoProfile",
                    "-File",
                    "tools/measure-native.ps1",
                    *exe,
                    report,
                    *(["-m", "citybake_cli"] if key == "py" else []),
                    *args,
                    *([] if "--data-dir" in args else ["--data-dir", data]),
                    "--baked-dir",
                    folder,
                ],
                f"assert Path({str(folder / expected)!r}).is_file();"
                f"assert json.loads(Path({str(report)!r}).read_text())['seconds']>0",
            )

    def compare(case):
        root = output / case
        report = root / "comparison.json"
        step(
            f"compare {case}",
            [python, "native/tests/compare.py", root / "py", root / "rs", report],
            f"v=json.loads(Path({str(report)!r}).read_text());"
            "assert v['tiles']==v['sha256_matches']['city.parquet'];"
            "assert not v['header_differences'] and not v['sidecar_differences'];"
            "assert all(not s.get('python_only') and not s.get('rust_only') "
            "for s in v['layers'].values())",
        )

    for area in ("kamikochi", "bangkok", "boston", "osaka", "tokyo"):
        pair(area, ["bake", area], f"{area}/set.json")
        if area == "tokyo":
            # Dense roads with equal Morton keys expose incorrect row tie breaks.
            pair("tokyo-join", ["join", area], f"{area}.city.parquet")
        compare(area)
    for case, options in (
        ("graph", ["--settings", graph, "--ids"]),
        ("grid", ["--settings", grid]),
        ("parallel", ["--workers", "4"]),
        ("roads", ["--layers", "segments", "--ids"]),
    ):
        folder = "grid" if case == "grid" else "kamikochi"
        pair(case, ["bake", "kamikochi", *options], f"{folder}/set.json")
        if case == "grid":
            pair("grid-join", ["join", "kamikochi", "--settings", grid], "kamikochi.city.parquet")
        if case == "roads":
            pair("roads-join", ["join", "kamikochi"], "kamikochi.city.parquet")
        compare(case)

    terrain = output / "terrain-input"
    step(
        "terrain fixtures",
        [python, "native/tests/terrain_fixture_native.py", terrain],
        f"assert len(list(Path({str(terrain)!r}).glob('baked/*/tiles/*.terrain.parquet')))==8",
    )
    step(
        "prepare terrain city tiles",
        [python, __file__, "--stage", output],
        f"assert len(list(Path({str(output)!r}).glob('terrain/*/*/tiles/*.city.parquet')))==16",
    )
    common = ["tiny-tokyo", "tiny-boston", "--data-dir", terrain, "--areas-dir", terrain / "areas"]
    pair(
        "terrain",
        [
            "bake-terrain",
            *common,
            "--settings",
            terrain / "terrain.toml",
            "--bake-settings",
            terrain / "bake.toml",
        ],
        "tiny-tokyo/terrain.report.json",
    )
    pair(
        "terrain-join",
        [
            "join",
            *common,
            "--settings",
            terrain / "bake.toml",
            "--terrain-settings",
            terrain / "terrain.toml",
        ],
        "tiny-boston.terrain.parquet",
    )
    step(
        "check terrain",
        [python, __file__, "--terrain", output],
        f"assert len(list(Path({str(output)!r}).glob('terrain/rs/**/*.terrain.parquet')))==10",
    )
    plan = output / "plan.json"
    with plan.open("x", encoding="utf8") as f:
        json.dump(steps, f, indent=2)
    print(plan)


def run(plan):
    """Runs each step of a plan, then its check; stops at the first that fails."""
    for s in json.loads(plan.read_text(encoding="utf8")):
        for key in ("run", "check"):
            code = subprocess.run(s[key]).returncode
            if code:
                sys.exit(f"{s['name']}: {key} exited {code}")
        print(f"{s['name']}: done", flush=True)


def stage(output):
    source = output / "terrain-input/baked"
    for p in source.glob("*/tiles/*.city.parquet"):
        for engine in ("py", "rs"):
            target = output / "terrain" / engine / p.relative_to(source)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(p, target)


def check_terrain(output):
    import numpy as np
    from byte_parity import compare_files

    from citymap import read_terrain

    a, b = output / "terrain/py", output / "terrain/rs"
    assert compare_files(a, b)["terrain.parquet"] == 10
    files = list(a.rglob("*.terrain.parquet"))
    assert len(files) == 10
    for f in files:
        x, y = read_terrain(f), read_terrain(b / f.relative_to(a))
        assert np.array_equal(x.heights, y.heights) and np.array_equal(x.sources, y.sources), f
        assert x.header == y.header, f


if __name__ == "__main__":
    if sys.argv[1] == "--stage":
        stage(Path(sys.argv[2]))
    elif sys.argv[1] == "--terrain":
        check_terrain(Path(sys.argv[2]))
    elif sys.argv[1] == "--run":
        run(Path(sys.argv[2]))
    else:
        main(sys.argv[1])
