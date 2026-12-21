## 1. Native reader

- [x] 1.1 Add callback submission and document its C contract while preserving polling.
- [x] 1.2 Verify terminal notification, invalid input, cancellation, reentrancy and original C calls.

## 2. Unity adapter

- [x] 2.1 Bind the DLL through P/Invoke and complete typed tasks without polling. Check early completion, lifetime, failure and cancellation.
- [x] 2.2 Exercise repeated, concurrent and optional reads with the packaged adapter. Verify Unity loading and document integration and shutdown.

## 3. Verification

- [x] 3.1 Compare sequential managed reads before and after using the same tiles and validate results.
- [x] 3.2 Run applicable AGENTS.md checks including viewer tests and strict OpenSpec validation, and current native formatting, lint, build, Rust and workflow checks.
- [x] 3.3 Record the results and list what was not tested.
