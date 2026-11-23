# 3DMap

The code is under the MIT licence ([LICENSE](LICENSE)).
Every city file it bakes from Overture Maps data is a database under ODbL 1.0 ([DATA-LICENSE.md](DATA-LICENSE.md)).

Each baked file carries a credit line built from the sources of its own data, in this form:

```text
© Overture Maps Foundation (release <release>); <credit of each source dataset in the file,
as Overture's attribution page words it, for example "© OpenStreetMap contributors">.
Data: ODbL 1.0
```

## What this is

3DMap (a working name) bakes open map data into one small binary file per city and draws
it as a navigable 3D map: extruded building footprints, roads, rail, bridges and water. The
data is [Overture Maps](https://overturemaps.org/). The work is a proof of concept: the
format and the bake are libraries; the command `citybake` is a thin layer over them.

- `src/citymap/`: the city file format (types, writer, reader).
- `src/citybake/`: the bake rules, as a library with no file or network access.
- `src/citybake_cli/`: the command `citybake`.

How the parts fit is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). The specs are in
`openspec/specs/`.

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
```

Third-party licences are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
