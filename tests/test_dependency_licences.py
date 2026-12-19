"""Every installed package carries an allowed licence and is named in licences.toml."""

from __future__ import annotations

import re
import tomllib
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from importlib.metadata import Distribution, distributions
from pathlib import Path
from typing import Any

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]


@dataclass(frozen=True)
class Installed:
    """One installed distribution and its licence as its metadata states it."""

    name: str
    version: str
    licence: str


def canonical(name: str) -> str:
    """The normalized form of a distribution name (PEP 503)."""
    return re.sub(r"[-_.]+", "-", name).lower()


def stated_licence(dist: Distribution) -> str:
    """The licence as the metadata states it: expression first, then classifiers, then field."""
    meta = dist.metadata
    expression = meta.get("License-Expression")
    if expression:
        return f"expression: {expression.strip()}"
    classifiers = [c for c in (meta.get_all("Classifier") or []) if c.startswith("License ::")]
    if classifiers:
        return "classifier: " + "; ".join(classifiers)
    field = meta.get("License")
    if field:
        return f"field: {' '.join(field.split())}"
    return "none"


def installed_environment() -> list[Installed]:
    found: dict[str, Installed] = {}
    for dist in distributions():
        name = canonical(dist.metadata["Name"])
        found.setdefault(name, Installed(name, dist.version, stated_licence(dist)))
    return sorted(found.values(), key=lambda item: item.name)


def spdx_allowed(expression: str, allowed: set[str]) -> bool:
    """Whether an SPDX expression is satisfied by allowed licences only.

    `A AND B` needs both, `A OR B` needs one, `A WITH exception` counts as A.
    """
    tokens = re.findall(r"\(|\)|[^\s()]+", expression)
    position = 0

    def peek() -> str | None:
        return tokens[position] if position < len(tokens) else None

    def take() -> str:
        nonlocal position
        if position >= len(tokens):
            raise ValueError(f"incomplete SPDX expression: {expression!r}")
        position += 1
        return tokens[position - 1]

    def factor() -> bool:
        token = take()
        if token == "(":
            value = either()
            if take() != ")":
                raise ValueError(f"unbalanced SPDX expression: {expression!r}")
        else:
            value = token in allowed
        if peek() == "WITH":
            take()
            take()
        return value

    def both() -> bool:
        value = factor()
        while peek() == "AND":
            take()
            value = factor() and value
        return value

    def either() -> bool:
        value = both()
        while peek() == "OR":
            take()
            value = both() or value
        return value

    result = either()
    if peek() is not None:
        raise ValueError(f"unexpected {peek()!r} in SPDX expression: {expression!r}")
    return result


def check(installed: Iterable[Installed], recorded: Mapping[str, Any]) -> list[str]:
    """Every problem with the installed licences, one line each naming the package."""
    allowed = set(recorded["allowed"])
    packages = {canonical(name): entry for name, entry in recorded.get("packages", {}).items()}
    excluded = {canonical(name) for name in recorded.get("excluded", {})}
    problems: list[str] = []
    for item in installed:
        if item.name in excluded:
            continue
        entry = packages.get(item.name)
        if entry is None:
            problems.append(
                f"{item.name} {item.version}: not named in licences.toml "
                f"(its licence: {item.licence})"
            )
            continue
        if item.licence != entry["metadata"]:
            problems.append(
                f"{item.name} {item.version}: licence metadata is now {item.licence!r}, "
                f"licences.toml records {entry['metadata']!r}"
            )
        if not spdx_allowed(entry["spdx"], allowed):
            problems.append(f"{item.name} {item.version}: licence {entry['spdx']} is not allowed")
        if item.licence.startswith("expression: "):
            expression = item.licence.removeprefix("expression: ")
            if not spdx_allowed(expression, allowed):
                problems.append(f"{item.name} {item.version}: licence {expression} is not allowed")
    return problems


def load_recorded() -> dict[str, Any]:
    return tomllib.loads((REPO_ROOT / "licences.toml").read_text(encoding="utf-8"))


def test_installed_licences_are_allowed_and_recorded() -> None:
    assert check(installed_environment(), load_recorded()) == []


def test_every_frozen_package_is_recorded() -> None:
    recorded = load_recorded()
    named = {canonical(n) for n in recorded["packages"]} | {
        canonical(n) for n in recorded["excluded"]
    }
    lock = (REPO_ROOT / "requirements-lock.txt").read_text(encoding="utf-8-sig").splitlines()
    frozen = {canonical(line.split("==")[0]) for line in lock if "==" in line}
    assert sorted(frozen - named) == []


def test_bundled_components_are_listed() -> None:
    bundled = load_recorded()["bundled"]
    geos = [b for b in bundled if b["package"] == "shapely" and b["component"].startswith("GEOS")]
    assert len(geos) == 1
    assert geos[0]["licence"] == "LGPL-2.1-only"
    assert "replace" in geos[0]["duties"]
    # the native baker's use of the same library file, with the same duties
    native = [
        b
        for b in bundled
        if b["package"] == "citybake-native" and b["component"].startswith("GEOS")
    ]
    assert len(native) == 1
    assert native[0]["licence"] == "LGPL-2.1-only"
    assert "replace" in native[0]["duties"] and "LGPL-2.1 text" in native[0]["duties"]
    assert "reader" in native[0]["reason"]
    for entry in bundled:
        assert entry["licence"] and entry["reason"]


def test_the_image_decoder_passes() -> None:
    recorded = load_recorded()
    assert "MIT-CMU" in recorded["allowed"]
    assert check([Installed("pillow", "13.0.0", "expression: MIT-CMU")], recorded) == []


def licence_sections(text: str) -> list[str]:
    """The libraries a wheel's licence file names in its `===== name-version =====` heads."""
    return re.findall(r"^===== (\S+) =====$", text, flags=re.MULTILINE)


def bundled_problems(
    sections: Iterable[str], entries: Iterable[Mapping[str, Any]], allowed: set[str]
) -> list[str]:
    """Every section without an entry, and every entry whose licence would not pass."""
    problems: list[str] = []
    entries = list(entries)
    for section in sections:
        name, _, version = section.rpartition("-")
        wanted = f"{name} {version}"
        found = [e for e in entries if e["component"].split(" (")[0] == wanted]
        if not found:
            problems.append(f"{wanted}: not listed in licences.toml")
            continue
        entry = found[0]
        accepted = set(entry.get("accepted", []))
        if any("GPL" in licence for licence in accepted):
            problems.append(f"{wanted}: a copyleft licence cannot be accepted")
        if not spdx_allowed(entry["spdx"], allowed | {a for a in accepted if "GPL" not in a}):
            problems.append(f"{wanted}: licence {entry['spdx']} is not allowed")
    return problems


def test_bundled_libraries_listed() -> None:
    recorded = load_recorded()
    entries = [b for b in recorded["bundled"] if b["package"] == "pillow"]
    licence = next(
        (
            Path(str(dist.locate_file(f)))
            for dist in distributions()
            if canonical(dist.metadata["Name"]) == "pillow"
            for f in dist.files or []
            if f.name == "LICENSE" and "licenses" in f.parts
        ),
        None,
    )
    assert licence is not None, "Pillow's licence file is not installed"
    sections = licence_sections(licence.read_text(encoding="utf-8"))
    assert len(sections) == len(entries) == 12
    assert bundled_problems(sections, entries, set(recorded["allowed"])) == []


def test_a_copyleft_only_library_fails() -> None:
    entries = [
        {"component": "good 1.0", "spdx": "MIT"},
        {"component": "bad 2.0", "spdx": "GPL-2.0-only", "accepted": ["GPL-2.0-only"]},
    ]
    problems = bundled_problems(["good-1.0", "bad-2.0", "lost-3.0"], entries, {"MIT"})
    assert problems == [
        "bad 2.0: a copyleft licence cannot be accepted",
        "bad 2.0: licence GPL-2.0-only is not allowed",
        "lost 3.0: not listed in licences.toml",
    ]


def test_a_dual_licence_passes_with_the_permissive_choice() -> None:
    entries = [
        {"component": "freetype 2.14.3", "spdx": "FTL OR GPL-2.0-or-later", "accepted": ["FTL"]}
    ]
    assert bundled_problems(["freetype-2.14.3"], entries, {"MIT"}) == []


RECORDED = {
    "allowed": ["MIT", "BSD-3-Clause"],
    "packages": {"good": {"metadata": "expression: MIT", "spdx": "MIT"}},
    "excluded": {},
}


def test_an_mpl_package_fails_and_is_named() -> None:
    recorded = {
        **RECORDED,
        "packages": {
            **RECORDED["packages"],
            "bad": {"metadata": "expression: MPL-2.0", "spdx": "MPL-2.0"},
        },
    }
    problems = check([Installed("bad", "1.0", "expression: MPL-2.0")], recorded)
    assert problems
    assert all("bad 1.0" in p and "MPL-2.0" in p for p in problems)


def test_an_unlisted_package_fails_and_is_named() -> None:
    problems = check([Installed("stranger", "2.0", "expression: MPL-2.0")], RECORDED)
    assert problems == [
        "stranger 2.0: not named in licences.toml (its licence: expression: MPL-2.0)"
    ]


def test_changed_licence_text_fails() -> None:
    problems = check([Installed("good", "1.0", "classifier: License :: Other")], RECORDED)
    assert problems == [
        "good 1.0: licence metadata is now 'classifier: License :: Other', "
        "licences.toml records 'expression: MIT'"
    ]


@pytest.mark.parametrize(
    ("expression", "expected"),
    [
        ("MIT", True),
        ("MPL-2.0", False),
        ("MIT AND BSD-3-Clause", True),
        ("MIT AND MPL-2.0", False),
        ("MIT OR MPL-2.0", True),
        ("(MPL-2.0 OR GPL-3.0) AND MIT", False),
        ("MIT WITH Some-exception", True),
    ],
)
def test_spdx_expressions(expression: str, expected: bool) -> None:
    assert spdx_allowed(expression, {"MIT", "BSD-3-Clause"}) is expected
