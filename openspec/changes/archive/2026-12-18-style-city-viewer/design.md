# Design

The recording used a warm directional light, cool hemisphere, distance-relative fog and multipliers applied to the map materials. Use those values in the actual viewer. The map builder recreates meshes on a window change, so apply colours during construction and update the fog from the current target each frame. Preserve diagnostic colours and depth order.

The recording used a static 4096-square PCF shadow map and a fixed flat receiver. In an interactive map the target moves, the terrain can be sloped and geometry can change. Reuse the ground geometry for receivers. Bound the texture by device capabilities, update the shadow volume on meaningful target or zoom changes and invalidate on map, class and context changes. Free shadow resources when switched off. Default off to avoid allocating this render target on every device.

The viewer only submits changed frames. Run a finite camera move on request, with input cancellation. Use the existing tile decoder and mesh builder for a temporary exploded view of a loaded flat set. Prepare on demand, dispose temporary meshes and restore the normal merged map. Do not move the camera automatically when opening a file or taking a still.

Measure the same Tokyo tile selection at the same viewport on a hardware renderer. Rotate the order of the variants, distinguish initial load from warm camera motion, and check idle rendering, toggling, tile changes and screenshots.
