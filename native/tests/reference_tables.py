"""Check the native class codes against the Python bake and file schema."""

import json
from pathlib import Path

from citybake.layers import buildings, land_use
from citymap import schema


def reference():
    return {
        "building": buildings.GROUP_BY_CLASS,
        "subtype": buildings.GROUP_BY_SUBTYPE,
        "use": land_use.BY_SUBTYPE,
        "developed": land_use.DEVELOPED,
        "land": land_use.LAND,
        "infra": {"/".join(key): code for key, code in schema.INFRASTRUCTURE_CODES.items()},
        "roads": list(schema.ROAD_CLASSES.values()),
        "rail": list(schema.RAIL_CLASSES.values()),
        "subclass": list(schema.SUBCLASSES.values()),
    }


if __name__ == "__main__":
    file = Path(__file__).resolve().parents[1] / "classes.json"
    actual, expected = json.loads(file.read_text(encoding="utf8")), reference()
    assert actual == expected, {
        k for k in actual.keys() | expected.keys() if actual.get(k) != expected.get(k)
    }
    print("Native lookup tables match the Python schema")
