"""Compare hidden WebView2 interactions. Arguments: clean desktop directory, scratch, city file."""

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

source, scratch, tile = (Path(arg).resolve() for arg in sys.argv[1:4])
if scratch.exists() or scratch.is_relative_to(source):
    raise ValueError("Choose a fresh test folder outside the application")


def exclude_library(folder, names):
    if Path(folder) == source / "runtime/data":
        return set(names) - {"basemap"}
    return set()


shutil.copytree(source, scratch, ignore=exclude_library)
runtime = scratch / "runtime"
baked = runtime / "data/baked"
baked.mkdir(exist_ok=True)
shutil.copyfile(tile, baked / "__worldmaps_check.city.parquet")
viewer = runtime / "viewer"
shutil.copyfile("viewer/tools/profile-map.js", viewer / "profile-map.js")
index = viewer / "index.html"
script = '<script src="./profile-map.js"></script>'
if "--fallback" in sys.argv:
    script = "<script>window.Worker = undefined</script>" + script
index.write_text(index.read_text(encoding="utf8").replace("</head>", script + "</head>"), "utf8")
env = os.environ.copy()
env["PATH"] = os.environ["SystemRoot"] + r"\System32"
result = subprocess.run(
    [scratch / "WorldMaps.exe", "--self-test"],
    cwd=scratch.parent,
    creationflags=subprocess.CREATE_NO_WINDOW,
    env=env,
    timeout=85,
    text=True,
    capture_output=True,
)
if result.returncode:
    raise RuntimeError(result.stderr)
stats = json.loads(result.stdout.split("tested: ")[1])
assert stats["selected"] > 0 and stats["triangles"] > 0
print(json.dumps(stats))
(scratch / "profile.json").write_text(json.dumps(stats, indent=2), encoding="utf8")
