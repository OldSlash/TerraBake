"""Where Overture data lives: the release catalogue, the bucket, and the ten types fetched."""

from __future__ import annotations

import json
import urllib.request
from dataclasses import dataclass
from pathlib import Path

from citybake_cli.errors import CliError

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


def read_catalog(location: str) -> dict[str, object]:
    """Read the STAC catalogue from a URL or a local file."""
    try:
        if location.startswith(("http://", "https://")):
            with urllib.request.urlopen(location, timeout=60) as response:
                data = json.load(response)
        else:
            data = json.loads(Path(location).read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise CliError(f"cannot read the Overture catalogue {location}: {error}") from error
    if not isinstance(data, dict):
        raise CliError(f"the Overture catalogue {location} is not a JSON object")
    return data


def latest_release(location: str = CATALOG_URL) -> str:
    """The id of the current release: the `latest` field of the catalogue."""
    latest = read_catalog(location).get("latest")
    if not isinstance(latest, str) or not latest:
        raise CliError(f"the Overture catalogue {location} has no 'latest' release id")
    return latest


def type_files(source: str, release: str, kind: OvertureType) -> str:
    """The glob of one type's files in one release, under a bucket or a local folder."""
    return f"{source.rstrip('/')}/{release}/theme={kind.theme}/type={kind.name}/*"
