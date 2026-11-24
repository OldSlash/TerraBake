"""Where Overture data lives: the release catalogue, the bucket, and the ten types fetched."""

from __future__ import annotations

import json
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from citybake_cli.errors import CliError
from citybake_cli.retries import FetchSettings, with_retries

CATALOG_URL = "https://stac.overturemaps.org/catalog.json"
BUCKET = "s3://overturemaps-us-west-2/release"
BUCKET_REGION = "us-west-2"


@dataclass(frozen=True)
class OvertureType:
    theme: str
    name: str
    json_columns: tuple[str, ...]  # nested columns the bake reads, copied as JSON text


TYPES: tuple[OvertureType, ...] = (
    OvertureType("buildings", "building", ("sources",)),
    OvertureType("buildings", "building_part", ("sources",)),
    OvertureType(
        "transportation",
        "segment",
        (
            "road_flags",
            "rail_flags",
            "level_rules",
            "subclass_rules",
            "width_rules",
            "connectors",
            "access_restrictions",
            "sources",
        ),
    ),
    OvertureType("transportation", "connector", ("sources",)),
    OvertureType("base", "water", ("sources",)),
    OvertureType("places", "place", ("sources",)),
    OvertureType("base", "land", ("sources",)),
    OvertureType("base", "land_cover", ("sources",)),
    OvertureType("base", "land_use", ("source_tags", "sources")),
    OvertureType("base", "infrastructure", ("sources",)),
)


def _download(location: str, timeout_s: float) -> object:
    with urllib.request.urlopen(location, timeout=timeout_s or None) as response:
        return json.load(response)


def read_catalog(
    location: str,
    settings: FetchSettings | None = None,
    *,
    record: list[dict[str, Any]] | None = None,
    sleep: Callable[[float], None] | None = None,
    log: Callable[[str], None] = print,
) -> dict[str, object]:
    """Read the STAC catalogue from a URL, retried after a network error as the settings
    say, or from a local file. Retries are appended to `record`."""
    settings = settings or FetchSettings()
    try:
        if location.startswith(("http://", "https://")):
            data = with_retries(
                lambda: _download(location, settings.catalog_s),
                "catalog",
                settings.catalog_retries,
                settings,
                record=record if record is not None else [],
                sleep=sleep,
                log=log,
            )
        else:
            data = json.loads(Path(location).read_text(encoding="utf-8"))
    except (OSError, ValueError, CliError) as error:
        raise CliError(f"cannot read the Overture catalogue {location}: {error}") from error
    if not isinstance(data, dict):
        raise CliError(f"the Overture catalogue {location} is not a JSON object")
    return data


def latest_release(
    location: str = CATALOG_URL,
    settings: FetchSettings | None = None,
    *,
    record: list[dict[str, Any]] | None = None,
    sleep: Callable[[float], None] | None = None,
    log: Callable[[str], None] = print,
) -> str:
    """The id of the current release: the `latest` field of the catalogue."""
    latest = read_catalog(location, settings, record=record, sleep=sleep, log=log).get("latest")
    if not isinstance(latest, str) or not latest:
        raise CliError(f"the Overture catalogue {location} has no 'latest' release id")
    return latest


def type_files(source: str, release: str, kind: OvertureType) -> str:
    """The glob of one type's files in one release, under a bucket or a local folder."""
    return f"{source.rstrip('/')}/{release}/theme={kind.theme}/type={kind.name}/*"
