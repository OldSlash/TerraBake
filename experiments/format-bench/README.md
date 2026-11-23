# format-bench

The measurement the city file format is chosen from. It is an experiment, not part of the
product: nothing in `src/` imports it, and the form not chosen is deleted once the owner
has chosen.

It takes the buildings, and the roads and rail, of each fetched test area through the
bake's geometric steps (`citybake.geometry`), then writes the same arrays in every
candidate form over a grid of settings, reads each back, checks that the read-back is
exact, and records sizes, times and memory.

| File | What it is |
|---|---|
| `inputs.py` | Reads an area's raw files with pyarrow and runs them through the geometry |
| `layers.py` | The arrays every candidate writes and reads back, and a block of them |
| `varint.py` | Unsigned LEB128 varints and zigzag, on whole arrays |
| `candidate_a.py` | A: a container of our own (header, block table, zstd blocks of length-prefixed columns), in four variants |
| `candidate_b.py` | B: one Parquet file with our schema, one row group per block, in two variants |
| `references.py` | The raw extract of the same features (size only) and the same arrays as flat buffers aligned to 8 bytes |
| `bench.py` | Runs the grid and writes `docs/reports/M1-format-results.json` |

```powershell
.\.venv\Scripts\python.exe experiments\format-bench\bench.py --all
.\.venv\Scripts\python.exe experiments\format-bench\bench.py tokyo --quick
```

The grid: coordinate unit 0.1, 0.2 and 0.25 m; block edge 512 m, 1 km, 2 km and the whole
map; zstd level 3 and 19. Times are the best of five runs; memory is the peak of
`tracemalloc` and of a proxy Arrow pool during one run; the Python share is from
`cProfile`, an upper bound. Candidate files are written under `data/bench/` and removed.
