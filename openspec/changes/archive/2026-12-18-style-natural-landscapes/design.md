# Design

The ground and draped polygons already have their final positions in metres and share triangles. Reuse these buffers and the built-in material fog, depth and colour-space handling. Derive slope and light from the visible surface, use altitude for illustrative rock and snow, and anchor variation in map coordinates. The colouring is an artistic depiction, with no claim to measured snow, water depths or current conditions.

The existing river polygons and ribbons also support a view-dependent water highlight. Use a stationary world pattern so no clock runs at rest. Compile the extra shading only when selected. Keep temporary presentation meshes and replacement windows in the same style. The Tokyo comparison found shadow refreshes significantly more expensive than cached views. Keep each effect separate and avoid shadow invalidation for colour changes.

Tree placement tests water, roads and buildings and can create many instances on forested maps. Skip this work when trees are disabled. Release instance buffers on disable and reuse the current tile data for re-enabling them. Retain existing tree visibility by default.

Check the result at multiple camera scales and sample warm frame times. The demonstration uses actual baked tiles, scripted camera positions, the normal rendering code and small English captions. Include source acknowledgements.
