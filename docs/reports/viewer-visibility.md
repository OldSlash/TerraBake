# How much geometry Three.js draws

A check of OpenSpec `cull-viewer-geometry` on the local Tokyo and Kamikōchi sets. Trees are on in all measurements. The data, the tree density and the crown shape are the same.

## What took the time

Instancing already merged the trees into one call. In Kamikōchi with 36 tiles loaded this call sent all 84 712 instances of 34 triangles, 2 880 208 triangles in all. Even checking the forest's overall bounds would not help when flying inside it.

Now the viewer checks groups of trees and pylons in cells of 128 m. A bound takes in the whole crown or the rotated pylon. In the starting view of Kamikōchi 9 190 instances and 312 460 tree triangles remained, in the same one call. Zooming out to the overview brought all 84 712 trees back.

In the starting frame of Tokyo with relief, after the shadows were built, there were 100 calls. Of them 35 went to the ground and 35 to the shadow layer over it. Now each of these layers has one call. Buildings are merged too. Inside the large layers, the runs of triangles that may fall into the frame are selected. On frames that update the shadows, the objects in the light's view are kept as well. The first frame of Tokyo with the shadow build fell from 122 calls to 22, the next from 100 to 17.

## Camera movement

Each cell gives the results before and after. The time includes waiting until the frame is ready. On the fly-throughs the shadow map was already built and was not updated.

| Scene | Calls per frame | Triangles | Tree instances | Frame, ms | p95, ms |
|---|---:|---:|---:|---:|---:|
| Tokyo, flat map | 26 → 15 | 2 055 363 → 543 523 | 7 906 → 470 | 11.05 → 8.63 | 12.50 → 10.40 |
| Tokyo, relief, water and shadows | 78 → 17 | 4 227 854 → 1 013 222 | 7 906 → 468 | 18.91 → 18.27 | 20.45 → 21.85 |
| Kamikōchi, relief and water | 27 → 12 | 3 678 097 → 476 956 | 84 712 → 9 402 | 24.83 → 11.00 | 26.05 → 12.20 |
| Kamikōchi, relief, water and shadows | 41 → 13 | 3 748 697 → 511 537 | 84 712 → 9 402 | 21.57 → 10.80 | 23.45 → 12.85 |

In the forest the frame time about halved. In Tokyo with relief the gain in mean time is small next to the spread, and p95 rose by 1.40 ms. The means of the series were 16.95–25.01 ms before the change and 15.76–24.05 ms after. Values across scenes also depend on the order of runs. For example, this table does not show that turning on shadows speeds up the forest.

With plain frame submission, without forced waiting for the GPU, the same two loads gave the following rates. This is the rate of the headless browser's calls. Physical output to a monitor was not measured.

| Scene | Frames/s before | Frames/s after |
|---|---:|---:|
| Tokyo, flat map | 150 / 151 | 165 / 165 |
| Tokyo, relief, water and shadows | 79 / 78 | 134 / 135 |
| Kamikōchi, relief and water | 50 / 50 | 165 / 151 |
| Kamikōchi, relief, water and shadows | 49 / 49 | 153 / 164 |

The overview frame over Kamikōchi with shadows gave 91 → 15 calls at the same 3 971 361 triangles. The overview frame of Tokyo with relief gave 235 → 17 calls and 6 448 590 → 6 234 588 triangles. When the whole map is visible, culling saves little. The gain from merging objects stays.

## Cost on the processor

The viewer keeps the original indices and matrices, so that objects come back into the frame without being built again. The table gives the total size of the working arrays of indices and matrices with changing content. Bounds and offsets of 72 bytes per range are kept separately. This is an estimate of the buffer volume, without the whole memory of the process, temporary copies and the driver's overhead.

| Scene | Culling and copying, ms/frame | Working arrays, MiB | Until the page is ready, s before → after |
|---|---:|---:|---:|
| Tokyo, flat map | 1.59 | 39.4 | 5.91 / 5.60 → 6.24 / 5.85 |
| Tokyo, relief, water and shadows | 4.36 | 67.1 | 6.62 / 6.67 → 7.02 / 6.92 |
| Kamikōchi, relief and water | 0.72 | 15.5 | 1.41 / 1.41 → 1.44 / 1.45 |
| Kamikōchi, relief, water and shadows | 0.78 | 15.5 | 1.36 / 1.37 → 1.30 / 1.34 |

The culling column measures the stretch from the start of the visibility pass to the render call, without the transfer of data to the driver. If the selection did not change, the buffer stays in place. If it changed, the update starts from the first range that differs. Fewer calls alone do not remove the cost of updating indices and filling pixels. In a dense city with relief the next candidate to measure is culling and copying the road indices.

## Building tiles

With `WEBGL_multi_draw` support, one Three.js call can hold many separate ranges. Each tile keeps its own movement. Without the extension, separate groups are still used. The counter shows API calls; it does not split the driver's internal work per range.

| Scene | Calls per frame | Frame, ms | p95, ms | Preparation and first frame, ms |
|---|---:|---:|---:|---:|
| Boston, 24 tiles | 294 → 13 | 6.58 → 5.06 | 8.0 → 6.0 | 378 → 510 |
| Tokyo, 100 tiles with markings | 1 330 → 15 | 19.53 → 11.96 | 21.0 → 14.5 | 2 176 → 2 426 |

Flat maps with water. In Tokyo shadows were also on. For each version one control run was made at fixed moments of the animation. The preparation ran until the first frame appeared without pauses between portions of work, so the live wait in the interface may differ. After five warm-up frames, 50 frames were measured from 1 050 ms at a step of 65 ms, with a pixel read after each. At the end of the Tokyo animation the number of textures went back from 28 to 2.

## Conditions and checks

- Headless Chrome, hardware WebGL through ANGLE D3D11 on Intel Iris Xe, 1920 × 1080, scale 1. A copy of the working tree before the edits was compared with the updated viewer. Access to the camera and the counters was added to the measuring copies only.
- In Tokyo 100 tiles, `cam=139.7638,35.6811,1150,315,55&window=10000`. In Kamikōchi 36 tiles, `cam=137.638,36.249,1040,32,55&window=6000`. The fly-throughs used `still=1`. For relief `terrain=1&relief=1&water=1` were added, for shadows `shadows=1`.
- The order of loads: the new, the original, the original, the new. Each load had three series of 10 warm-up and 50 measured frames. The table gives medians of six means and six p95 values. Counters are rounded to whole numbers. Time was measured from changing the camera position through `requestAnimationFrame` to the end of `gl.readPixels` of one central pixel. This measurement includes CPU and GPU synchronisation. For the rate without a pixel read, 100 intervals after 20 warm-up frames were measured.
- The target is fixed. For a fraction t of the fly-through the radius is 1450 × 0.66ᵗ m, the polar angle 46° + 11° × t, the azimuth 0.56 + 0.82 × t radians from +Z towards −X. The overview used a camera offset of (−4200, 9200, 4200) m from the target.
- The starting, repeated and overview frames of four scenes were compared. In both series nine of twelve PNGs were equal pixel for pixel; in the others 1, 1 and 4 pixels of 2 073 600 differed. In four frames of moving tiles up to 0.273% of pixels differed. A difference of more than 8 units in at least one channel was in no more than 0.102% of pixels.
- In Chrome the following were checked: turning off and back on a road class, trees and shadows, a change of a window of 36 tiles, drawing stopping when idle, the fly-through and cancelling the build with the extension and with the fallback forced. Other GPUs, mobile browsers and a lost WebGL context were not checked in this comparison.
