# Design

The managed adapter passes the manifest to every call to `wm_start_snapshot`. A local Tokyo measurement found that copying and parsing a cached manifest cost more than the comparison. Retain a parsed snapshot and give each accepted request an owned reference, following the job registry lifetime. Closing the handle prevents further submissions without joining running workers. Use a managed safe handle for native ownership.

The selective reader already materializes the directory before loading row groups. Check identity at that point on the same file handle. A per-snapshot policy confines the exception to trusted callers. Directory, selector, checksum, type and companion validation remain in force.
