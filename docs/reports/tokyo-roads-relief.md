# Tokyo after optimising indices and relief

Comparison of OpenSpec `optimize-road-and-relief-rendering` with the previous viewer. Both versions were measured anew on the same data with the same views. The earlier changes are described in the [geometry culling report](viewer-visibility.md).

On the fly-through over Tokyo with relief and shadows, the median of the mean frame time fell by 29%, from 16.65 to 11.75 ms. The time of slow frames by p95 fell from 21.20 to 15.05 ms. The main gain shows already with plain heights, without the extra slope colouring.

## Fly-through results

Each cell gives the values before and after the change. "Heights" means the map with heights and detailed water. "Colouring" adds the Relief effect. Shadows use a map of 4096 × 4096 built beforehand. Trees are on in all four scenes.

| Mode | Mean frame, ms | p95, ms | Culling and copying on the CPU, ms | Triangles per frame | Calls |
|---|---:|---:|---:|---:|---:|
| Flat map | 11.62 → 8.78 | 15.60 → 12.70 | 1.75 → 1.45 | 543 523 → 272 428 | 15 → 15 |
| Heights | 17.02 → 8.64 | 25.90 → 11.35 | 4.66 → 1.56 | 962 696 → 415 491 | 15 → 15 |
| Heights and colouring | 18.41 → 12.29 | 26.85 → 18.50 | 4.67 → 2.06 | 962 698 → 415 493 | 16 → 16 |
| Heights, colouring and shadows | 16.65 → 11.75 | 21.20 → 15.05 | 3.58 → 1.75 | 1 013 222 → 453 464 | 17 → 17 |

Compare the versions within one row. The time depends on the load and the order of runs. For the scene with colouring and no shadows, the single means of the new version lay between 10.81 and 14.51 ms, with shadows between 10.80 and 13.80 ms. The difference between these modes is smaller than the spread. This table does not show that shadows speed a frame up.

### Rebuilding the shadows

On a normal fly-through the shadow map was never rebuilt over all the measured frames. A separate test forced it to reset before every frame. It made two series per version with five warm-up and 30 measured frames. 35 updates were checked in each series.

| Measure | Before | After |
|---|---:|---:|
| Mean frame time, ms | 26.80 / 25.39 | 22.64 / 20.68 |
| p95, ms | 39.60 / 37.50 | 34.80 / 26.50 |
| Calls in the last frame | 22 | 22 |

An update takes into account the objects in the light's view, even when the camera itself does not see them. The mean over the two series fell from 26.10 to 21.66 ms. This mode shows the price of updating the shadow map often.

## Road indices

Before, culling checked short groups of triangles in the order they were written. Because of parts far apart in one group, too much geometry passed. Now the viewer checks the bounds of spatial cells and marks the index ranges that belong to them in a bit mask. It reads them in the original order, merges neighbouring ranges and updates the buffer from the first change. Roads keep the priorities of classes and levels at crossings. The same method applies to the large relief and building layers.

A separate instrumented run on relief without shadows covers 180 frames, warm-up included. The update volume is counted from the `BufferAttribute` ranges requested for transfer to WebGL. Internal copies of the driver were not measured.

| Measure | Before | After |
|---|---:|---:|
| Bounds checked for the ground road bands | 13 922 | 1 009 |
| Helper tables of this layer, KiB | 979 | 515 |
| Road index updates, KiB/frame | 2 798 | 562 |
| Frames with road index updates, of 180 | 180 | 168 |
| Index and matrix updates of all layers, MiB/frame | 9.48 | 2.66 |
| Culling the ground road bands on the CPU, ms/frame | 1.48 | 0.47 |

When a road class is turned off, the filter first counts the triangles to leave out, then fills an array of the needed size. If the layer has no classes to hide, the original array is kept. The median of ten calls hiding `residential`, with a return between the calls, after two warm-up cycles, was 50.8 → 15.6 ms. The synchronous work of the layer's handler up to the next draw was measured. Native tests ran at the same time in this extra run, so the times here are approximate.

A lower update volume does not mean the same cut in lasting memory. The viewer keeps the full original index and the output buffer. Further range lists are built on load. On a far overview frame with shadows almost the whole map is visible, so the number of triangles changed much less, from 6 234 588 to 6 060 218.

## Relief

When the top vertex of a single layer is not above 160 m, even the largest colouring variation of 210.6 m does not reach the first threshold of 380 m. This shader variant skips the height colouring, keeping slopes, rock, vegetation, lighting and noise. The top point of the ground in the Tokyo window is at 43.2 m. Mountains keep the full variant.

To separate the shader's share, after the switches were fixed an extra test ran on one loaded map with the new index culling. In the measuring copy the full or the lowland variant was forced for the same surfaces. The four combinations of shader and shadows alternated in a rotating order. Each had eight series of 10 warm-up and 50 measured frames. The medians of the means are shown. Native tests ran in the background.

| Shader variant | Without shadows, ms | With cached shadows, ms |
|---|---:|---:|
| Full | 11.87 | 12.86 |
| For low heights | 11.60 | 12.45 |

Simplifying the shader gives a small difference, about 0.27–0.41 ms, with a notable spread between the series. In this comparison on one window, turning on cached shadows at low heights added about 0.85 ms.

## Method and checks

- The local Tokyo set of 100 tiles, headless Chrome, WebGL through ANGLE D3D11 on Intel Iris Xe, 1920 × 1080, scale 1. The original copy matches the working tree before the viewer edits. The measuring copies expose the camera and frame control.
- The camera is set by `cam=139.7638,35.6811,1150,315,55&window=10000&still=1`. For heights `terrain=1&water=1` are on, for colouring `relief=1`, for shadows `shadows=1`. The target is fixed. For a fraction t of the path the radius is 1450 × 0.66ᵗ m, the polar angle 46° + 11° × t, the azimuth 0.56 + 0.82 × t radians from +Z towards −X.
- The order of runs: the original version, the new, the new, the original. Each load holds three series of 10 warm-up and 50 measured frames. The main table gives medians of six means and six p95 values. Time runs from moving the camera through `requestAnimationFrame` to reading one central pixel through `gl.readPixels`. It includes waiting for the GPU. CPU time was measured only inside the geometry culling before rendering.
- Without the forced pixel read, in two loads the browser's frame submission rate with shadows changed from 119.5 / 113.2 to 130.0 / 128.5 frames/s. 100 intervals after 20 warm-up frames were measured. The rate of a real display and other GPUs were not checked.
- Until the Tokyo page with shadows was ready, 8.24 / 9.04 s passed before the change and 9.06 / 8.98 s after. Two runs are not enough for a conclusion about start-up time.
- Two repeats of 12 control shots of Tokyo and two shots of Kamikōchi with shadows were equal pixel for pixel. A separate check of switching the relief found a lost binding of the normal texture when the shader was reused in the previous version. In a window of 36 tiles, 498 073 pixels differed after the effect came back. The fix keeps the texture parameters when the program is reused. After the fix there is no difference from a direct load. It concerns turning the effect on again; the main series were measured with the switches unchanged.
