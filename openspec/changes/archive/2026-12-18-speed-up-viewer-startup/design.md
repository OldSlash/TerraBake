# Design

The measured local listing took roughly 0.46 seconds for 400 files and the coordinate prototype took a few milliseconds. A separate tile-index.json in each city folder keeps set.json constant in size and supports static hosts. The index contains only signed integer coordinate pairs sorted by row then column. A point bake replaces the full selection. A grid bake retains unrelated city tiles in the touched strip by including prior city files alongside newly staged ones. A terrain-only operation does not change city coverage. Stage the index with the files and install the metadata last. Discard the point index when discarding the city tiles.

The viewer derives canonical names from integer pairs and rejects duplicates and invalid coordinates. An unavailable or malformed index falls back to directory discovery. Use fresh responses and keep validation of chosen files, including failures for missing or inconsistent tiles. A manually edited folder must have the index regenerated or removed because discovering external changes would require another listing.

The local comparison found that one request for all needed columns per row group avoids repeatedly planning reads and transposing individual columns. The vendored reader waits for all selected columns before completing. Keep the checks on metadata, checksums, rows and optional fields. Test damaged data and pending rejections. Reading optional extras is independent.

The previous merge constructed coordinate arrays twice and flattened entire features for sorting. The measured prototype reduced the merge to roughly half its original time. Preserve the comparator's full tie break and part ordering, including cut codes and anchors. Use one translated copy and a fast first-point comparison.

Hidden tunnel projection alone cost about 150 ms in Tokyo. Keep lightweight source descriptions while building segments. Materialise the tunnel strips, terrain cuts, class-filtered index and mesh on first use, retain them for later toggles and release them with their map. A URL requesting tunnels must render them in its first frame.

Compare identical local Tokyo inputs in new browser profiles and repeated navigations. Check the initial view, class changes, on-demand tunnels, old sets and valid and malformed indexes. Include the cost shifted to first use.
