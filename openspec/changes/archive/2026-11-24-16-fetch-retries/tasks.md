# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/16-fetch-retries` from `main`; verify `git log -1`
  shows the `main` tip and `git status` lists nothing changed besides the OpenSpec changes
  not yet committed.

## 2. Settings

- [x] 2.1 Add `fetch.toml` at the repository root with every key, its default and a comment,
  and a reader with the checks of the design; verify with tests that a missing file and a
  missing key give the defaults, and the scenario "Bad setting" (a negative pause, a count
  that is not an integer, an unknown key, each named in the message).
- [x] 2.2 Add `--settings` to `citybake fetch` (default `fetch.toml`) and read the file
  before any network access; verify with a test that a bad file exits with code 1 without
  reaching the catalogue.

## 3. Retries

- [x] 3.1 Give the S3 filesystem the settings' attempts and timeouts; verify with a test that
  the filesystem the fetch opens for a bucket has them (10 attempts and the client's own
  timeouts by default).
- [x] 3.2 Retry the read of a type on a network error after the settings' pauses, keeping the
  types already done, and stop at once on any other error; verify the scenarios "Drop at
  one type", "Drop that lasts", "Not a network error" and "Retries changed without code"
  with a filesystem that fails a given number of times and a sleep that records pauses.
- [x] 3.3 Retry the catalogue read the same way with its own count and timeout; verify with a
  test that a catalogue read failing once with a timeout still gives the release id.
- [x] 3.4 Log every retry and list the retries and the settings in the manifest; verify the
  scenario "Retries in the manifest", and that a fetch without errors lists none.

## 4. Docs

- [x] 4.1 Describe the retries and `fetch.toml` in the fetch and configuration sections of
  `docs/ARCHITECTURE.md` and add the decisions to its table; update `AGENTS.md` where it
  describes the fetch; verify no tracked file links to an ignored one.

## 5. Verification

- [x] 5.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the results in
  `acceptance.md`.
- [x] 5.2 Fetch one test area again with `--force` from the bucket; verify its data files
  have the same SHA-256 as before and the manifest lists no retries and the default
  settings; record it in `acceptance.md`.
- [x] 5.3 List in `acceptance.md` what was not tested (at least: a real network drop, which
  cannot be made on purpose; Linux; drops longer than the retries cover).

## Workflow follow-up

- When the owner says so: one commit on the branch with the code, the docs and this change
  archived.
