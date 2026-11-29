"""The viewer's fixture of the settings description equals the server's answer for the
shipped files, so that the form model's Node tests run on the real description."""

from __future__ import annotations

from pathlib import Path

from citybake_cli.runs import Runner
from citybake_cli.serve import Api
from citybake_cli.setting_paths import ShippedFiles
from viewer_fixture import FIXTURE, REPO, settings_answer, text


def test_fixture_is_the_servers_answer(tmp_path: Path) -> None:
    assert FIXTURE.read_text(encoding="utf-8") == text(), (
        "testdata/viewer/settings.json is out of date: "
        "run .venv/Scripts/python.exe tests/viewer_fixture.py"
    )
    shipped = ShippedFiles.at(REPO)
    runner = Runner(tmp_path, Path("data"), [Path("areas")], shipped, log=lambda _: None)
    try:
        answer = Api(REPO, Path("data"), [Path("areas")], shipped, runner).settings()
    finally:
        runner.close()
    fixture = settings_answer()
    assert answer == {k: v for k, v in fixture.items() if k != "steps"}
