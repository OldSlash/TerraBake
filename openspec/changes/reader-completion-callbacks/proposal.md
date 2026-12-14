## Why

The standalone reader already runs on native workers. MapReader currently waits for each operation by scheduling timer delays and polling the DLL. Short reads can spend most of their elapsed time waiting for the next poll. Unity callers need an awaitable result and native callers need a stable C interface.

## What Changes

- Add an opt-in completion callback to the reader DLL while preserving the existing polling API and result layout.
- Connect the Unity C# adapter to native completion using direct P/Invoke and TaskCompletionSource. Keep typed path, memory, extras and pinned snapshot reads.
- Test callback lifetime, cancellation, error handling and reader packaging. Compare sequential reads on identical inputs.

## Capabilities

### Modified Capabilities

- `native-map-jobs` adds completion notification and managed task requirements for the independent reader.

## Impact

Changes affect the reader worker, C header, MapReader adapter, tests and reader documentation. The new adapter ships with the corresponding DLL. Existing native callers retain the original entry points.

## Out of scope

Baker jobs, format changes, direct views into native buffers, game rendering, network delivery and additional platform builds are outside this change.
