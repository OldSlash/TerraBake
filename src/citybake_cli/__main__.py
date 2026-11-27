"""`python -m citybake_cli`: the command line, as the console script `citybake` runs it."""

from __future__ import annotations

import sys

from citybake_cli.main import main

if __name__ == "__main__":
    sys.exit(main())
