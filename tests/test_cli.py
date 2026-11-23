"""The command line: version, help, usage errors and the error rule."""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

import pytest

from citybake import CitybakeError
from citybake_cli import __version__
from citybake_cli.main import Command, main
from citymap import CitymapError


def failing_command(error: Exception) -> Command:
    def run(args: argparse.Namespace) -> int:
        raise error

    return Command(name="fail", help="raise an error", configure=lambda p: None, run=run)


def test_version_exits_0(capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["--version"]) == 0
    assert capsys.readouterr().out.strip() == f"citybake {__version__}"


def test_help_exits_0_and_lists_commands(capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["--help"], commands=[failing_command(CitybakeError("x"))]) == 0
    out = capsys.readouterr().out
    assert out.startswith("usage: citybake")
    assert "fail" in out


def test_unknown_subcommand_exits_2_with_usage(capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["nosuchcommand"]) == 2
    err = capsys.readouterr().err
    assert err.startswith("usage: citybake")
    assert "nosuchcommand" in err


def test_missing_subcommand_exits_2(capsys: pytest.CaptureFixture[str]) -> None:
    assert main([]) == 2
    assert capsys.readouterr().err.startswith("usage: citybake")


@pytest.mark.parametrize("error", [CitymapError("bad block 3"), CitybakeError("bad area box")])
def test_library_error_is_one_line_and_exit_1(
    error: Exception, capsys: pytest.CaptureFixture[str]
) -> None:
    assert main(["fail"], commands=[failing_command(error)]) == 1
    err = capsys.readouterr().err
    assert err == f"citybake: error: {error}\n"


@pytest.mark.parametrize("error", [CitymapError("bad block 3"), CitybakeError("bad area box")])
def test_library_error_with_debug_prints_traceback(
    error: Exception, capsys: pytest.CaptureFixture[str]
) -> None:
    assert main(["--debug", "fail"], commands=[failing_command(error)]) == 1
    err = capsys.readouterr().err
    assert "Traceback (most recent call last)" in err
    assert err.endswith(f"citybake: error: {error}\n")


def test_other_errors_keep_their_traceback() -> None:
    with pytest.raises(ZeroDivisionError):
        main(["fail"], commands=[failing_command(ZeroDivisionError("bug"))])


def test_installed_command_runs() -> None:
    script = Path(sys.executable).parent / "citybake"
    result = subprocess.run([str(script), "--version"], capture_output=True, text=True, check=False)
    assert result.returncode == 0
    assert result.stdout.strip() == f"citybake {__version__}"
