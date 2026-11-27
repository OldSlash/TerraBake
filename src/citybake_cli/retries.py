"""Retries of `citybake fetch`: their settings from `fetch.toml`, checked, and the rule that
tells a network drop from any other error.

A drop of the connection to the bucket reaches us as an `OSError` whose text holds the AWS
error name (pyarrow gives no error code), or as a socket timeout or reset. Only those are
retried; any other error stops the fetch at once.
"""

from __future__ import annotations

import math
import time
import tomllib
import urllib.error
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from citybake.settings import SettingInfo, SettingRule
from citybake_cli.errors import CliError

# AWS error names of a transient failure, as pyarrow writes them into an OSError's text
TRANSIENT_AWS_ERRORS = (
    "NETWORK_CONNECTION",
    "REQUEST_TIMEOUT",
    "SLOW_DOWN",
    "SERVICE_UNAVAILABLE",
    "THROTTLING",
    "INTERNAL_FAILURE",
)
TRANSIENT_TEXTS = ("timed out", "Connection reset")
TRANSIENT_HTTP_CODES = frozenset({429, 500, 502, 503, 504})

RETRY_KEYS = ("client_attempts", "type_retries", "catalog_retries", "pauses_s")
TIMEOUT_KEYS = ("catalog_s", "s3_connect_s", "s3_request_s")


@dataclass(frozen=True)
class FetchSettings:
    """How hard the fetch tries. A timeout of 0 means no limit of our own: none for the
    catalogue, the S3 client's own for the bucket."""

    client_attempts: int = 10
    type_retries: int = 3
    catalog_retries: int = 3
    pauses_s: tuple[float, ...] = (10.0, 30.0, 90.0)
    catalog_s: float = 60.0
    s3_connect_s: float = 0.0
    s3_request_s: float = 0.0

    def pause(self, retry: int) -> float:
        """The pause before retry `retry`, 1 for the first; the last pause repeats."""
        return self.pauses_s[min(retry, len(self.pauses_s)) - 1]

    def as_dict(self) -> dict[str, Any]:
        return {
            "retries": {
                "client_attempts": self.client_attempts,
                "type_retries": self.type_retries,
                "catalog_retries": self.catalog_retries,
                "pauses_s": list(self.pauses_s),
            },
            "timeouts": {
                "catalog_s": self.catalog_s,
                "s3_connect_s": self.s3_connect_s,
                "s3_request_s": self.s3_request_s,
            },
        }


def _section(data: Mapping[str, Any], name: str, keys: tuple[str, ...]) -> Mapping[str, Any]:
    value = data.get(name, {})
    if not isinstance(value, Mapping):
        raise CliError(f"fetch settings: [{name}] must be a table")
    unknown = sorted(set(value) - set(keys))
    if unknown:
        raise CliError(f"fetch settings: unknown key {', '.join(f'{name}.{k}' for k in unknown)}")
    return value


def _whole(table: Mapping[str, Any], name: str, key: str, minimum: int, default: int) -> int:
    if key not in table:
        return default
    value = table[key]
    if isinstance(value, bool) or not isinstance(value, int) or value < minimum:
        raise CliError(
            f"fetch settings: {name}.{key} must be a whole number of {minimum} or more, "
            f"not {value!r}"
        )
    return value


def _seconds(value: object, where: str) -> float:
    if (
        isinstance(value, bool)
        or not isinstance(value, int | float)
        or not math.isfinite(value)
        or value < 0
    ):
        raise CliError(f"fetch settings: {where} must be seconds, 0 or more, not {value!r}")
    return float(value)


def fetch_settings_from(data: Mapping[str, Any]) -> FetchSettings:
    """Build from the parsed `fetch.toml`; every key falls back to its default."""
    unknown = sorted(set(data) - {"retries", "timeouts"})
    if unknown:
        raise CliError(f"fetch settings: unknown table or key {', '.join(unknown)}")
    retries = _section(data, "retries", RETRY_KEYS)
    timeouts = _section(data, "timeouts", TIMEOUT_KEYS)
    default = FetchSettings()
    type_retries = _whole(retries, "retries", "type_retries", 0, default.type_retries)
    catalog_retries = _whole(retries, "retries", "catalog_retries", 0, default.catalog_retries)
    pauses = default.pauses_s
    if "pauses_s" in retries:
        raw = retries["pauses_s"]
        if not isinstance(raw, list):
            raise CliError(
                f"fetch settings: retries.pauses_s must be a list of seconds, not {raw!r}"
            )
        pauses = tuple(_seconds(v, "retries.pauses_s") for v in raw)
    if not pauses and (type_retries or catalog_retries):
        raise CliError("fetch settings: retries.pauses_s must hold a pause when there are retries")
    return FetchSettings(
        client_attempts=_whole(retries, "retries", "client_attempts", 1, default.client_attempts),
        type_retries=type_retries,
        catalog_retries=catalog_retries,
        pauses_s=pauses,
        **{
            key: _seconds(timeouts[key], f"timeouts.{key}")
            if key in timeouts
            else getattr(default, key)
            for key in TIMEOUT_KEYS
        },
    )


_DEFAULT = FetchSettings()

# The description of every key of `fetch.toml` (`citybake.settings.SettingInfo`).
FETCH_SETTINGS: tuple[SettingInfo, ...] = (
    SettingInfo(
        "retries.client_attempts",
        "whole",
        "attempts per request to the bucket by the S3 client",
        minimum=1,
        when_left_out=_DEFAULT.client_attempts,
    ),
    SettingInfo(
        "retries.type_retries",
        "whole",
        "reads of one type again after a network error",
        minimum=0,
        when_left_out=_DEFAULT.type_retries,
    ),
    SettingInfo(
        "retries.catalog_retries",
        "whole",
        "reads of the release catalogue again after a network error",
        minimum=0,
        when_left_out=_DEFAULT.catalog_retries,
    ),
    SettingInfo(
        "retries.pauses_s",
        "numbers",
        "seconds before retry 1, 2, 3 and so on; the last pause repeats",
        "s",
        minimum=0.0,
        when_left_out=list(_DEFAULT.pauses_s),
    ),
    SettingInfo(
        "timeouts.catalog_s",
        "number",
        "seconds for the catalogue read; 0 for no limit",
        "s",
        minimum=0.0,
        when_left_out=_DEFAULT.catalog_s,
    ),
    SettingInfo(
        "timeouts.s3_connect_s",
        "number",
        "seconds for the S3 client to connect; 0 for the client's own",
        "s",
        minimum=0.0,
        when_left_out=_DEFAULT.s3_connect_s,
    ),
    SettingInfo(
        "timeouts.s3_request_s",
        "number",
        "seconds for the S3 client to finish a request; 0 for the client's own",
        "s",
        minimum=0.0,
        when_left_out=_DEFAULT.s3_request_s,
    ),
)

FETCH_RULES: tuple[SettingRule, ...] = (
    SettingRule(
        ("retries.pauses_s", "retries.type_retries", "retries.catalog_retries"),
        "there must be at least one pause when there are retries",
    ),
)


def load_fetch_settings(path: Path, *, required: bool) -> FetchSettings:
    """Read and check a settings file. A missing file gives the defaults unless `required`."""
    try:
        text = path.read_text(encoding="utf-8")
    except FileNotFoundError as error:
        if required:
            raise CliError(f"cannot read the fetch settings {path}: no such file") from error
        return FetchSettings()
    except OSError as error:
        raise CliError(f"cannot read the fetch settings {path}: {error}") from error
    try:
        data = tomllib.loads(text)
    except tomllib.TOMLDecodeError as error:
        raise CliError(f"{path} is not valid TOML: {error}") from error
    return fetch_settings_from(data)


def is_network_error(error: BaseException) -> bool:
    """A dropped or timed-out connection, or a service that asked to slow down or was
    unavailable; never a missing file, a refused access or a bad answer."""
    if isinstance(error, urllib.error.HTTPError):
        return error.code in TRANSIENT_HTTP_CODES
    if isinstance(error, urllib.error.URLError | TimeoutError | ConnectionError):
        return True
    if isinstance(error, OSError):
        text = str(error)
        return any(name in text for name in TRANSIENT_AWS_ERRORS + TRANSIENT_TEXTS)
    return False


def with_retries[T](
    action: Callable[[], T],
    what: str,
    retries: int,
    settings: FetchSettings,
    *,
    record: list[dict[str, Any]],
    sleep: Callable[[float], None] | None = None,
    log: Callable[[str], None] = print,
) -> T:
    """Run `action`; after a network error wait and run it again, up to `retries` times.
    Each retry is logged and appended to `record`. Any other error is raised at once."""
    wait = sleep or time.sleep
    attempt = 1
    while True:
        try:
            return action()
        except Exception as error:
            if not is_network_error(error):
                raise
            if attempt > retries:
                if attempt == 1:
                    raise
                raise CliError(f"{error} (gave up after {attempt} attempts)") from error
            pause = settings.pause(attempt)
            log(f"{what}: network error on attempt {attempt}: {error}; trying again in {pause:g} s")
            record.append(
                {"type": what, "attempt": attempt, "error": str(error), "pause_seconds": pause}
            )
            wait(pause)
            attempt += 1
