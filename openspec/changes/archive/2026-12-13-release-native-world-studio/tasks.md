# Tasks

## 1. Client and release

- [x] 1.1 Replace browser spawning with a separate Rust webview client, document it and verify a hidden cold start, reopen and shutdown from the packaged release.
- [x] 1.2 Build the dedicated release, verify its files, licences, paths and size and confirm the windowless service still works.

## 2. Selection and execution

- [x] 2.1 Update the default and build the offline land selection. Verify included and excluded coordinates and document the rule.
- [x] 2.2 Connect compact area selections and tile size to native execution. Test planning, output separation, cancellation, resume and regional publication and document the API.
- [x] 2.3 Deliver overview brush, eraser, fill, navigation, fine tile overrides and adjustable size. Verify with Node tests and packaged UI checks and document the controls.

## 3. Verification

- [x] 3.1 Inspect Rust release, test, formatting and Clippy results, Ruff formatting and lint, Pyright, pytest, Node and strict OpenSpec checks from AGENTS.md.
- [x] 3.2 Record decisions, limitations and what was not tested in a review Markdown file and compare it with release evidence.

## Workflow follow-up

- Synchronize specs and archive, commit once and integrate locally into feature/python-to-rust. Check that main is unchanged.
