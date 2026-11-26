"""No library function in the bake path: every transcendental result that reaches a baked
file comes from `citybake.ieeemath`, so that files are the same on every system. The modules
of `citybake` and the area, bake and terrain commands are read with `ast`; a call of a
trigonometric, hyperbolic, exponential or logarithmic function of Python's `math` or of
NumPy, of `hypot`, `dist`, `pow`, `np.power`, `np.dot`, `np.polyval`, `np.einsum`, or a
`**` whose exponent is not an integer literal fails the test, naming the module and line."""

from __future__ import annotations

import ast
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]
SRC = REPO / "src"

BAKE_PATH = [
    *sorted((SRC / "citybake").rglob("*.py")),
    SRC / "citybake_cli" / "areas.py",
    SRC / "citybake_cli" / "bake.py",
    SRC / "citybake_cli" / "join.py",
    SRC / "citybake_cli" / "raw_read.py",
    SRC / "citybake_cli" / "tile_bake.py",
    SRC / "citybake_cli" / "tile_set.py",
    SRC / "citybake_cli" / "terrain_bake.py",
    SRC / "citybake_cli" / "terrain_fetch.py",
]

FORBIDDEN_MATH = frozenset(
    "sin cos tan asin acos atan atan2 sinh cosh tanh asinh acosh atanh exp exp2 expm1 log "
    "log1p log2 log10 pow hypot dist radians degrees erf erfc gamma lgamma cbrt".split()
)
FORBIDDEN_NUMPY = frozenset(
    "sin cos tan arcsin arccos arctan arctan2 sinh cosh tanh arcsinh arccosh arctanh exp exp2 "
    "expm1 log log1p log2 log10 power float_power hypot dot vdot inner matmul polyval einsum "
    "radians deg2rad degrees rad2deg cbrt logaddexp logaddexp2 sinc".split()
)
NUMPY_NAMES = frozenset({"np", "numpy"})


def _integer_literal(node: ast.expr) -> bool:
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub | ast.UAdd):
        node = node.operand
    return (
        isinstance(node, ast.Constant)
        and isinstance(node.value, int)
        and not isinstance(node.value, bool)
    )


def forbidden(path: Path) -> list[str]:
    """Every forbidden call or power in one module, as `<module>:<line>: <what>`."""
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    name = path.relative_to(REPO).as_posix() if path.is_relative_to(REPO) else path.name
    found: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and node.module in ("math", "numpy"):
            banned = FORBIDDEN_MATH if node.module == "math" else FORBIDDEN_NUMPY
            for alias in node.names:
                if alias.name in banned:
                    found.append(f"{name}:{node.lineno}: from {node.module} import {alias.name}")
        elif isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name):
            owner, attr = node.value.id, node.attr
            if owner == "math" and attr in FORBIDDEN_MATH:
                found.append(f"{name}:{node.lineno}: math.{attr}")
            elif owner in NUMPY_NAMES and attr in FORBIDDEN_NUMPY:
                found.append(f"{name}:{node.lineno}: {owner}.{attr}")
        elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
            if node.func.id == "pow":
                found.append(f"{name}:{node.lineno}: pow")
        elif isinstance(node, ast.BinOp) and isinstance(node.op, ast.Pow):
            if not _integer_literal(node.right):
                found.append(f"{name}:{node.lineno}: ** with exponent {ast.unparse(node.right)}")
        elif isinstance(node, ast.AugAssign) and isinstance(node.op, ast.Pow):
            if not _integer_literal(node.value):
                found.append(f"{name}:{node.lineno}: **= with exponent {ast.unparse(node.value)}")
    return found


def test_no_library_function_in_the_bake_path() -> None:
    assert all(p.is_file() for p in BAKE_PATH)
    problems = [problem for path in BAKE_PATH for problem in forbidden(path)]
    assert problems == []


@pytest.mark.parametrize(
    ("code", "what"),
    [
        ("import math\nx = math.sin(1.0)\n", "math.sin"),
        ("import numpy as np\ny = 2\nx = np.hypot(1.0, y)\n", "np.hypot"),
        ("from math import atan2\n", "from math import atan2"),
        ("x = 2.0 ** 0.5\n", "** with exponent 0.5"),
        ("x = pow(2.0, 3)\n", "pow"),
        ("import numpy\nx = numpy.dot([1], [2])\n", "numpy.dot"),
    ],
)
def test_a_planted_call_is_found_with_its_module_and_line(
    tmp_path: Path, code: str, what: str
) -> None:
    path = tmp_path / "planted.py"
    path.write_text(code, encoding="utf-8")
    problems = forbidden(path)
    line = code.count("\n", 0, code.index(what.split()[-1].split(".")[-1])) + 1
    assert problems == [f"planted.py:{line}: {what}"]


def test_integer_powers_and_exact_functions_are_allowed(tmp_path: Path) -> None:
    path = tmp_path / "fine.py"
    path.write_text(
        "import math\nimport numpy as np\nx = 2.0 ** 3\ny = x ** -2\n"
        "z = math.floor(x) + math.isfinite(y) + math.fsum([1.0])\nw = np.sqrt(np.floor(x))\n",
        encoding="utf-8",
    )
    assert forbidden(path) == []
