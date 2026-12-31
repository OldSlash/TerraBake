# A baked map as a GLB

`terrabake_glb.dll` makes a GLB, the one-file form of glTF 2.0, from the bytes of a city file and, if wanted, of the terrain file beside it. The program `terrabake-glb.exe` does the same from the command line. Both run on Windows x64 and need nothing else: no baker, no DuckDB, no network, no other DLL.

## The program

```powershell
.\terrabake-glb.exe tokyo.city.parquet
.\terrabake-glb.exe tokyo.city.parquet --editable -o tokyo-editable.glb
.\terrabake-glb.exe tokyo.city.parquet --flat --small -o tokyo-flat.glb
```

The first line takes `tokyo.terrain.parquet` when it lies beside the city file and writes `tokyo.glb`, with the notices `tokyo.glb.NOTICE.txt` and `tokyo.glb.terrain.NOTICE.txt` beside it. `--help` lists the options. The report, what was drawn and what was left out by layer, goes to the standard output as JSON.

`--style natural` or `--style model` gives the map the windows, road markings, roofs and trees of that look of the viewer, in textures inside the file. It goes together with every other option.

With `--editable`, select a house such as `buildings_42` or a road or rail segment such as `segments_19` by name. The number is its zero-based row in the input layer. Each visible feature has its own mesh. Shared junctions and piers are separate objects. Materials can be shared. Moving a road leaves its cut in the ground. For a large map, open one tile at a time. Use `--shapes-only` to omit the embedded inputs if the editor only needs the scene.

## From C#

`MapGlb.cs` is the wrapper. In Unity on Windows x64, copy `terrabake_glb.dll` into `Assets/Plugins/x86_64` and `MapGlb.cs` into a runtime scripts folder.

```csharp
using TerraBake;

// Inside an async method, with a CancellationToken named token
byte[] city = File.ReadAllBytes(cityPath), terrain = File.ReadAllBytes(terrainPath);
MapGlb map = await GlbExporter.ExportAsync(city, terrain, new GlbOptions(), token);
File.WriteAllBytes(outPath, map.Bytes);
foreach (GlbNotice notice in map.Notices)
    File.WriteAllText(outPath + "." + notice.Name, notice.Text);
```

- `null` for the terrain gives a flat map. `GlbOptions` holds `Small`, `TemplateTrees`,
  `Editable`, `ShapesOnly` and `Threads`.
- `InvalidDataException` carries the library's message when there can be no GLB; a cancel gives `OperationCanceledException`.
- The work runs on the library's threads. The two arrays may be changed as soon as the call has returned its task.
- A .NET array holds 2 GiB. The wrapper refuses a larger GLB; the C interface gives it in pieces.
- When its application domain is unloaded (a script reload, leaving play mode), the wrapper cancels its exports and waits for their end.

## From C

`terrabake_glb.h` gives the functions. Pass `TBG_EDITABLE` to get separate objects, and `TBG_NATURAL` or `TBG_MODEL` for a look. `tbg_start` copies both files and starts a job, `tbg_poll` gives its status or the notification signals its end, `tbg_size` and `tbg_copy` give its parts (the GLB, the report, the message, the notices) and `tbg_release` frees it. At most 4 jobs run and 32 are held at a time. Cancellation is cooperative: wait for the job's end. Release every job before the library is unloaded.

## Notices

A GLB holds the data of the map in another form and goes under the same licence: the city file's data under ODbL 1.0, the terrain under the licences of its sources. The credit lines stand in the file (`asset.copyright`). Hand the notices on with it; `DATA-LICENSE.md` says what else is due.
