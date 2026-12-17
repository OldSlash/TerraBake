# Design

A warm frame on the 36-tile Kamikochi view submitted 2,880,208 tree triangles in one call. The template used a non-indexed cone and cylinder, and the instance mesh disabled frustum culling. Reuse indexed template vertices and test bounds for small groups of instances. Compact retained matrices into one draw. No tree is resampled or replaced by a billboard.

The Tokyo control shows many ground, shadow receiver and building draws. Build each original terrain tile and building square in the same order, concatenate typed buffers with rebased indices, and share the ground geometry with the shadow overlay. This preserves missing tiles and positions at edges. Keep flat materials and stencil phases separate because their drawing order determines coverage.

A single bounding sphere on a merged layer would admit the whole city. Subdivide its ordered index stream for conservative bounds tests. Retain the order of selected ranges and upload only when selection changes. The existing viewer supports class changes by replacing ribbon indices and rebuilding pier matrices, so invalidate those selections independently of camera changes. Keep off-screen casters needed by the shadow camera on shadow updates. Temporary moving assembly parts use their own transforms and the ordinary renderer.

Expanding the selected volume to reuse buffers for several frames increased overdraw and made updates more expensive. On the Tokyo approach its per-run p95 reached 26.9 ms, so use the exact camera frustum. The trial with shorter index runs on road layers reduced the Tokyo terrain submission from 1.19 to 1.01 million triangles on average. Use that layout and stream only changed selections.

Even with fewer submissions, the first implementation increased the mean synchronized time on the Tokyo terrain path from 17.81 to 19.18 ms. Store bounds and selection bits contiguously, skip uploads for unchanged selections and only upload the active suffix from the first changed range. A shorter draw with the same prefix only changes the draw count.

The separate tile assembly exceeded a thousand calls per frame on Tokyo. Use Three.js BatchedMesh for compatible surfaces when the renderer supports WEBGL_multi_draw, and combine instances by template. Keep independent tile transforms. The drawing order in viewer/order.js and viewer/main.js coincides for infrastructure and water lines, so include material type, tint and landscape effect in the grouping key. Without the extension retain the individual groups to avoid introducing an emulated multi-draw path.

Compare the old and new viewers on identical files, viewport, trajectories and renderer. Include screenshots, overview, movement, switches and shadow refresh checks. Track CPU cost and additional storage as well as GPU work.
