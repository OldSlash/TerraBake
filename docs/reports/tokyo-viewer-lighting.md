# Tokyo in Three.js

Comparison for OpenSpec `style-city-viewer`. The same local Tokyo set from Overture 2026-11-18.0, 100 tiles of 1 km, all default layers, no heights, 97.7 MiB of geometry. From the starting point 2 384 132 triangles are visible in 30 calls. The first draw with shadows includes an extra pass and comes to 4 669 125 triangles in 53 calls.

Headless Chrome, hardware WebGL through ANGLE D3D11 on Intel Iris Xe, 1920 × 1080, scale 1. Run through a local server and CDP. For before the changes a copy of the working tree right before the viewer edits was used. Both copies gave the measuring tool the same access to the camera, the target and the frame request. The render program is the default one.

## Camera movement

The starting link holds `?file=/data/baked/tokyo/set.json&cam=139.7638,35.6811,1150,315,55&window=10000&still=1`. Three series with a cyclic change of order. For each load 20 warm-up frames, then 100 intervals between requestAnimationFrame calls after drawing. The target is fixed. For t from 0 to 1 the radius is 1450 × 0.66ᵗ m, the tilt from 46° to 57°, the azimuth of the camera offset from the target from 0.56 to 1.38 radians from +Z towards −X. The shots were taken outside the measurement. The table gives medians of three runs; the rate is the number of intervals divided by the total time. This is the browser's frame submission rate without a window.

| Mode | Mean frame, ms | p95, ms | Frames/s | Frames/s in three series |
|---|---:|---:|---:|---|
| Before the change | 6.57 | 7.3 | 152.3 | 140.9 / 152.3 / 152.5 |
| New light and palette | 6.73 | 7.9 | 148.5 | 138.2 / 148.5 / 152.1 |
| Plus shadows 4096 × 4096 | 7.50 | 8.3 | 133.3 | 132.0 / 134.4 / 133.3 |

The difference of 2.5% in rate without shadows is small next to the spread. Shadows lower the rate by about 10% against the new graphics without them. During this fly-through the shadow map is built once. The time from the start of navigation to ready was 4.27–6.56 s over all nine loads. The spread does not allow the difference in start-up time to be put down to the lighting.

## Waiting for the GPU and a forced update

In addition, one pixel was read through WebGL readPixels after each frame. This synchronises the CPU with the GPU and adds overhead. Three series each, every one of 10 warm-up and 50 measured frames. The medians of the mean time were 8.72 ms before the edit, 8.01 ms with the new palette and 9.02 ms with cached shadows. In a stress test the camera and the target moved by 670 m along X in turn; the change of view forced the projection to update every frame. The result was 19.73 ms, p95 22.8 ms. The content of the frame changes with the shift as well.

## Controls

Checked were switching on and off again without moving the camera, the change of 36 tiles when the window shifts, the change of visibility of a road class, relief, a frame with no objects to cast shadows, stopping with Escape, and the end of the fly-through and of the build. In this test the renderer's number of textures went from 0 to 2 and back. At the build stage of 100 tiles 1174 draw calls were measured, and 29 in the new view after it ended. Temporary meshes are released. At rest no new frames are requested.

These are local measurements. The rate on a monitor, on other GPUs and on phones may differ.
