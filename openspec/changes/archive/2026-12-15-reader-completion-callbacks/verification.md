# Reader callback verification

Windows x64, 14 December 2026. The game API takes a local path or bytes. Only the standalone reader changed its managed completion mechanism.

## Sequential reads

Both x64 .NET Framework hosts used the same release DLL. The first compiled MapReader from commit `eda0aa4`, the second compiled the callback adapter. Each pinned the same local Tokyo snapshot from release 2026-11-18.0, sorted 100 one-kilometre tile filenames ordinally and awaited one read at a time. Each pass sums Stopwatch intervals from ReadAsync through the managed result. Each layer selection ran once for warm-up and three more times without flushing the OS cache. Times below are medians of those last three totals. The timer excluded snapshot opening, directory enumeration and rendering.

| Selection | Features per pass | Polling (ms) | Callback (ms) |
| --- | ---: | ---: | ---: |
| All | 339,755 | 1,687.27 | 819.53 |
| Segments | 78,678 | 1,555.55 | 349.71 |

Each pass matched the feature counts from the independent viewer reader. These measurements describe this host and workload. Unity frame times and parallel throughput were not measured.

## Correctness

- A Windows C executable compared the original path and polling API against a callback read from memory. One Tokyo tile yielded 1,644 features and identical 214,424-byte buffers.
- Rust tests covered rejected submissions, publication before notification, worker self-release, single delivery and deterministic cancellation. A test DLL also delivered 80 callbacks before submission returned, interleaved with 80 rejected starts.
- The packaged C# adapter passed the managed workflow, snapshot, extras, graph, cancellation, corruption and recovery checks. The concurrent test exercised repeated reads under garbage collection.
- A temporary Unity 6000.3.28f1 Windows Editor project loaded the shipped DLL and C# file via direct P/Invoke. Ten paired reads by path and memory completed with the expected selected features, including forced garbage collection and return to the Unity main thread. Corruption and pre-cancellation checks passed.
- Release formatting, Clippy, builds and 28 Rust test executions passed. The shared job test runs in both the baker and the reader. The viewer passed 451 tests and the workflow suite passed 68 tests including independent comparisons for 500 local maps. Strict OpenSpec validation passed for 43 items. All 147 files in the packaged archive matched their staged hashes.

## Limits

No standalone Unity player, IL2CPP build, live scripting domain reload with pending requests or non-Windows target was tested. The offline suite skipped the optional Overture network test. The current working tree has retired the Python implementation, so the old Python project checks in AGENTS.md did not apply. The tests used the working tree with its pending migration. That migration is separate from this change.
