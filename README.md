# 3DMap

The code is under the MIT licence ([LICENSE](LICENSE)).
Every city file or tile it bakes from Overture Maps data is a database under ODbL 1.0 ([DATA-LICENSE.md](DATA-LICENSE.md)).
An optional terrain file beside it carries the licences and credits of its elevation sources.

Each baked file carries a credit line built from the sources of its own data, in this form:

```text
© Overture Maps Foundation (release <release>); <credit of each source dataset in the file,
as Overture's attribution page words it, for example "© OpenStreetMap contributors">.
Data: ODbL 1.0
```

## What this is

3DMap (a working name) bakes open map data into tiles of small binary files, any area as a
set of tiles, or one file per area joined from them, and draws them as a navigable 3D map:
extruded building footprints, roads, rail, bridges and water. The data is [Overture Maps](https://overturemaps.org/). The work is a proof of concept: the
format and the bake are libraries; the command `citybake` is a thin layer over them.

- `src/citymap/`: the city file format (types, writer, reader).
- `src/citybake/`: the bake rules, as a library with no file or network access.
- `src/citybake_cli/`: the command `citybake`.

- `viewer/`: a minimal browser viewer, static files with no build step, that reads a
  city file with its own reader and draws it; `viewer/tools/shoot.mjs` takes the
  screenshots by which changes are judged.

How the parts fit is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). The specs are in
`openspec/specs/`.

## Status

The proof of concept is complete: five areas (Bangkok, Tokyo, Osaka, Kamikōchi, Boston)
bake into city files with buildings, roads and rail with bridges and tunnels, water,
parks, grass and forest; two readers agree on every file; the viewer draws them with
template trees in forest. The result, with its numbers and the open decisions,
is in [docs/reports/POC-result.md](docs/reports/POC-result.md).

## Install and check

Windows is the supported platform for now; the code uses nothing Windows-only. Python 3.14
and Node 24 are needed.

```powershell
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-lock.txt
.\.venv\Scripts\python.exe -m pip install --no-deps -e .
npm install --prefix .tools/pyright pyright@1.1.414
```

```powershell
.\.venv\Scripts\ruff.exe format --check
.\.venv\Scripts\ruff.exe check
.\.tools\pyright\node_modules\.bin\pyright.cmd
.\.venv\Scripts\python.exe -m pytest
node --test "viewer/**/*.test.mjs"
```

Third-party licences are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
