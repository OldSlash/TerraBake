# Design

The change affects native snapshot publication and the Rust reader entry points for open files.

The prototype measured 291 ms with handle reuse and 171 ms with four workers for the base Tokyo CRC run. A copy-only worker pool left the reopening cost intact. Use a local Rayon pool with four workers for publish by default and respect the existing --workers option. A batch contains at most one tile per configured worker to bound live results. Other commands keep their prior defaults.

The current reader validates ranges, groups and identity by file. Pass owned files explicitly to these checks, flush and rewind the new independent copy, and drop it after validation. Use fresh destination permissions inherited from the staging directory. The publication contract covers file bytes and attribution. Filesystem metadata replication, hard links and global handle caches are outside scope.

The seam checker advances by grid row, while credits and manifests must remain stable. Fold validated batches in sorted order, check release consistency across batches and retain the immutable directory rename. Source structure checks apply even for trusted credit mode. A failed or cancelled stage must leave its ID reusable.
