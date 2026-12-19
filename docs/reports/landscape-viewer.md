# Terrain, water, tree and shadow measurements in Three.js

OpenSpec change `style-natural-landscapes`. Tokyo, 100 tiles, and the Azusa valley in Kamikōchi, a window of 36 tiles. Local files fetched from Overture 2026-11-18.0. Heights from GSI DEM10B at a 10 m step, drawn at a 20 m step. The renderer ran in headless Chrome with hardware WebGL, ANGLE D3D11 on Intel Iris Xe, 1920 × 1080, scale 1.

## How to read the results

Values in milliseconds include waiting for the frame through a WebGL readPixels of one pixel at the centre of the frame. This is a check with CPU and GPU synchronisation. The frame submission rate without it was measured separately in the [first comparison on Tokyo](tokyo-viewer-lighting.md). Data loading, shader compilation, switching settings and creating the trees ran before the measurement. On every measured stretch the camera moves around a fixed target. Shadows use a ready map.

Viewpoints in degrees for Tokyo and Kamikōchi respectively: (139.7638, 35.6811) and (137.638, 36.249). On frame i of N, t = i / N. The radius is 1450 × 0.66ᵗ m. The tilt is 46 + 11t degrees. The azimuth of the camera offset from +Z towards −X is 0.56 + 0.82t radians. Before that the same formula was applied to the negative numbers of the warm-up frames. For each pass the mean and the nearest-rank p95 were computed; the tables give the medians over the passes.

## Five passes with a rotating order

The five configurations were shifted one position at a time. Each took every place once. 12 warm-up frames and 40 measured frames each, one load per location. Both maps with heights. The default mode includes trees and none of the new effects.

| Mode | Tokyo, mean | Tokyo, p95 | Kamikōchi, mean | Kamikōchi, p95 |
|---|---:|---:|---:|---:|
| Default | 13.38 | 15.6 | 19.70 | 21.3 |
| Relief and Water detail | 15.35 | 18.0 | 21.09 | 22.7 |
| Relief, Water detail and Shadows | 16.69 | 18.9 | 22.60 | 25.1 |
| Relief and Water detail without trees | 12.76 | 14.5 | 8.04 | 9.6 |
| Without trees and new effects | 11.91 | 13.4 | 6.14 | 7.5 |

On Tokyo the full styling added 3.31 ms to the default mode with heights. In the forested valley the number of trees matters most. Turning off 84 712 instances with slope colouring and water on cut the mean frame by about 62%. Tokyo had 7 906 trees. The medians depend on the load and the temperature of the device. For example, for the default Tokyo the means of single passes lay between 12.25 and 14.71 ms.

## Single switches

An extra series of three passes of 10 warm-up frames and 50 measured frames. The order straight, then shifted by two positions, then reversed. The table gives medians of the mean time. For the flat map the Relief switch is hidden.

| Mode | Tokyo without heights | Tokyo with heights | Kamikōchi with heights |
|---|---:|---:|---:|
| Default | 7.99 | 11.66 | 22.26 |
| Water detail only | 8.39 | 13.15 | 22.35 |
| Relief only | — | 14.82 | 24.47 |
| Shadows only | 8.79 | — | — |
| Water detail and Shadows | 8.75 | — | — |
| Trees off | 6.54 | 12.17 | 6.07 |

Differences of fractions of a millisecond and single inversions lie within the spread of the repeats. In particular, an extra effect should not be taken for a speed-up because of one lower median. The times of single switches cannot be added up to estimate the full mode.

## Checks on real data

In Kamikōchi the following were checked: repeated switching on, a change of window, settings kept in the link, the end of a fly-through, the target's height above the mesh and no drawing at rest. After turning off the effects and the trees the PNG checksum equalled the original, and the texture counter went back from four to zero. The layout was checked in a window 395 pixels wide. Physical phones, other GPU families and recovery after a lost WebGL context were not checked.

For a video, the mountain areas of Fuji, Aso, Mashū, Kurobe and Kamikōchi were also baked. 736 pairs of city tiles and height tiles in all. The relief follows the GSI data; snow and the pattern of the water surface are stylised. Camera paths and animation timing were set for the recording. The map image is made by the same viewer code.
