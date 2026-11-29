"""The answer of `GET /api/settings` for the shipped settings files, kept in
`testdata/viewer/settings.json` for the viewer's tests of its form model under Node.
`tests/test_viewer_fixture.py` checks that the file still equals the answer; write it again
with `.venv/Scripts/python.exe tests/viewer_fixture.py`."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from citybake_cli.options import STEPS, description
from citybake_cli.setting_paths import ShippedFiles, all_rules, values

REPO = Path(__file__).resolve().parents[1]
FIXTURE = REPO / "testdata" / "viewer" / "settings.json"


def settings_answer() -> dict[str, Any]:
    """What the server answers for the shipped files (`citybake_cli.serve.Api.settings`)."""
    return {
        "files": values(ShippedFiles.at(REPO).read()),
        "rules": [r.as_dict() for r in all_rules()],
        "options": description(),
        "steps": list(STEPS),
    }


def text() -> str:
    return json.dumps(settings_answer(), indent=1, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    FIXTURE.parent.mkdir(parents=True, exist_ok=True)
    FIXTURE.write_text(text(), encoding="utf-8", newline="\n")
    print(f"wrote {FIXTURE}")
