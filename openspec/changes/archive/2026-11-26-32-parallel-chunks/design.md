# Design: 32 parallel chunks

## Context

Read at `161615b`: `SetBake._chunk` reads a chunk (`read_chunk`), bakes it (`bake_chunk`),
writes its tiles (`write_tile`, which also checks grid tiles against existing ones) and
adds each `ChunkLayer` to the totals. A `ChunkLayer` holds arrays and one function,
`summarise(owned)`, a closure over the layer's outputs that gives the figures of any
subset of its features; the subset (`owned`) is known only in the main process, from the
keys of whole features earlier chunks wrote (after change 30: those that a later chunk can
still read). Closures cannot be sent between processes with `pickle`.

## Goals / Non-Goals

**Goals:**

- Measure first; apply only past the gate of the proposal.
- The same bytes for any number of workers.

**Non-Goals:**

- Sharing memory between workers; threads.

## Decisions

### 1. Measure with a prototype, outside the product

`experiments/parallel-bench/bench.py` reuses the product's functions: the main process
lists the chunks; a `multiprocessing` pool with the `spawn` start method on every system
(the default on Windows; set explicitly on Linux so that both behave alike) runs, per
chunk, the read, the bake and the tile writes into the bench's own folder, and returns the
chunk's figures as plain arrays; the main process feeds them to the accumulators in baking
order. It records per run the time, the main process's memory and every worker's peak
(`process_memory` of change 29 in each worker), and compares the files with
`tools/compare_bakes.py`. The prototype does not build the report: `summarise` stays in
the worker, and the bench compares tiles, side files and times only; the report's figures
are checked by the product's tests if the change is applied.

### 2. If applied: figures as data, not as a function

Each layer's `summarise` becomes data: the per-feature figure arrays it reads (counts,
values, labels per feature) travel with the `ChunkLayer`, and a function in
`src/citybake/figures.py` builds the figure tree of a subset from them in the main process.
The trees are built from the same arrays in the same order, so the report does not change.

### 3. If applied: results in baking order

`--workers N` starts a pool of N `spawn` processes; chunks are handed out in baking order;
the main process waits for the result of chunk c before it accounts chunk c + 1 (results
that arrive early wait), so the accumulators see the same sequence as in one process.
Grid tiles that exist already are compared in the worker that writes them, as `write_tile`
does today. The tiles go into the bake's partial folder as today; on any failure the pool
is terminated and the partial folder removed.

Alternative: threads. Rejected: the bake's time is in Python code holding the interpreter
lock (heap searches, per-line loops, per-row parsing); threads would not run it at once.

### 4. Memory

N workers hold N chunks: about N times one chunk's peak (Tokyo's whole bake peaked at
1.29 GB working set on 2026-11-26 without the tracer; per chunk less). The default stays
1; the report gives the peak of every worker, so the cost of N is visible.

## Risks / Trade-offs

- [Spawn costs a second or two per worker to import the packages.] → Paid once per
  bake, per worker; the measurement includes it.
- [Disk contention from N writers.] → Tiles are small; measured.
- [The gate is a threshold set before measuring.] → The proposal names it; the owner may
  change it before task 2.
