# Tasks

## 1. Branch

- [x] 1.1 Create `change/109-far-parts` from `main`; verify that `git log -1` shows the tip of `main` and
  `git status` lists nothing but uncommitted OpenSpec changes and documents that were there before.

## 2. The bake

- [x] 2.1 Leave out the parts beyond the projection. Verify with a test of a polygon with one part near and
  one about 90° away, one half way round the globe, and one across the 180th meridian.
- [x] 2.2 Project a point exactly 90° away. Verify with a test.
- [x] 2.3 Look at lines. Verify on the fetched files.

## 3. The browser build

- [x] 3.1 `environ_sizes_get` and `environ_get` on a helper, in the document and the tests' host. Verify with a
  test that fails without them.

## 4. Documents

- [x] 4.1 `docs/geometry.md`, `docs/browser-bake.md`, `docs/testing.md`.

## 5. Checks

- [x] 5.1 Hong Kong in the native program and in both browser modules, with the same files.
- [x] 5.2 Point sets and grid strips against the bytes from before the change.
- [x] 5.3 The project's checks that cover the native program and the browser build; all exit 0.
