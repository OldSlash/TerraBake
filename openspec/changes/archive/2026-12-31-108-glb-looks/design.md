# Design

## Context

The export draws the triangles of the plain look: a colour a material, a shade a vertex on slopes, what lies on the ground unlit, no normals, no texture coordinates, no textures. The two other looks are shaders of the viewer over the same shapes:

- **Natural** (`natural.js`, `natural-materials.js`, `natural-textures.js`, `natural-trees.js`): the kind and the colours of a house come from a hash of its place, its height and its size (`naturalHouses`); windows, floors and shop fronts are worked out for every pixel (`buildingVertex`, `buildingFragment`), as are roofs, lane lines, rails, treads, slabs and bays (`marks`), and grass, rock and loose rock on the ground (`groundFragment`).
- **Model** (`model.js`, `model-paint.js`, `model-buildings.js`, `model-trees.js`): a small palette of card and wood, ten cuts of openings in the walls (`CUTS`), a parapet along every roof, thin tracks on the beds of the railways, round crowns.

The integer rules (hashes, palettes, cuts, places of trees) can be carried over exactly. The patterns of a pixel have to become textures.

## Goals / Non-Goals

**Goals:** In a program that knows only glTF 2.0 a house has the colour, the kind of front and the number of storeys the viewer gives it, a road has its lane lines, a railway its rails, and the ground, the water and the trees are recognisably those of the look. Every object can still be edited.

**Non-Goals:** The same pixels as in the viewer. Light, shadows, sky and haze are the other program's.

## Decisions

- **`--style`, with the viewer's names.** `natural`, `model`, `plain`; the viewer's address has the same word. In C two more flags, `TBG_NATURAL` 16 and `TBG_MODEL` 32; both together are refused. An older library refuses a flag it does not know, so the version of the interface stays.
- **The shapes stay those of the plain look.** Heights, cuts of the ground, decks and joints are not made anew. A look adds only what it draws besides: a light edge along the roofs, its trees, and on a map of mountains the gravel beside the waters. The gravel is a band of its own in the ground, since at the points of the ground's mesh, 20 m apart, it came out as a row of spikes. Rails and tracks are a texture along the bed and need no shape.
- **Tiled textures with texture coordinates, not one picture of the map.** A picture of 10 x 10 km sharp enough for lane lines would take thousands of megapixels. A tile of a front is one or a few bays wide and storeys high; the coordinates count bays and storeys, rounded to whole ones as in the viewer, so a window is never cut at a corner. One picture holds the walls of one storey, of two and so on over one another and repeats along the wall alone, so that a wall is one rectangle with its ground floor; quads for the ground floor and the top of their own would have more than doubled what the houses take. A tower is a few such pieces over one another, and a base on a slope is a quad on a white spot of the same picture.
- **Colours: texture times vertex colour.** glTF multiplies both, and the textures are light and nearly grey, so one tile serves all colours of a palette and the houses of a square still share few materials. In an editable file each object keeps its own vertices, so its colour can be changed alone. A program that ignores vertex colours would show grey houses; the importers of the three common engines are checked by their documentation, and the result is written into `docs/glb.md`.
- **Textures are files of the crate, made by a tool from the viewer's rules.** `viewer/tools/glb-textures.mjs` writes them as PNG to `glb/textures/` from the functions of the viewer; the crate takes them in with `include_bytes!`. So both have one source, the export needs no image library, and the bytes are the same on every system, since nothing is computed with sines in Rust. A test of the viewer makes them again and compares the pixels. A GLB holds only the textures it uses.
- **Lit materials and normals.** In these looks what lies on the ground is lit like what stands on it; an unlit road beside lit houses would show a wrong brightness under any other light. Smooth normals are written for the terrain, for water and for crowns; flat faces have none, for which glTF asks for flat shading. Glass façades and water are smooth, all else is rough. Nothing is metallic, for metal is black in a program that has no environment to mirror. What lies on the ground says so in the `extras` of its material, by which the viewer switches layers.
- **Ground of the natural look: vertex colours and one detail texture.** Grass, rock, loose rock and snow go by height, slope and curvature, as in the shader, at the vertices the terrain has. Where the pictures show that the vertices are too coarse for it, the triangles are sorted into a few materials by the same rule. A picture of the ground for each square is measured only if both fail.
- **Road markings by texture along the ribbon.** The ribbon has an along and an across; lane lines and dashes lie in a texture strip for each number of lanes and direction. The openings at junctions (`lanes.js`) end them where they end in the viewer. Where a ribbon was cut by the ground cutter the coordinates are worked out at the new vertices.
- **Trees.** The template trees keep the 20 m grid of the plain export. The viewer sets one every 7.6 m in the natural look, which in Kamikōchi would be some seven times the 218,005 nodes of now (an estimate from the two grids); their kind, size and tone follow the look. Natural: conifer and broadleaf of `natural-trees.js` with their foliage cut out by the texture (alpha mask). Model: the crowns of `model-trees.js` with the fewest faces that still look round. Both share a mesh a kind and stand many times as nodes, as mapped trees do today; forests stay a surface without `--trees`. Places, sizes and kinds follow the rule of the look.
- **The model look comes first.** Its palette and cuts are simpler and prove texture coordinates, normals and materials end to end before the natural look is built on them.

## Risks / Trade-offs

- Texture coordinates and colours make the files larger, by how much is not known. Measured for each look on the five areas, in the grouped and the editable form, before the documentation recommends anything. Vertices are shared where all their values agree.
- Rules written in GLSL, reckoned there in 32-bit floats, may choose another colour at a limit. The Rust rules use the same integers and 32-bit floats. The golden files hold only a few houses, so the test takes 1,024 by lot, drawn by the viewer's own shaders on a graphics card and recorded (`viewer/tools/house-looks.mjs`); a test of the viewer fails when the shaders change after that.
- Patterns that repeat show from afar. A program makes mip maps of the textures by itself; the tiles are drawn so that their mean is the calm tone the viewer fades to.
- The look moves on in the viewer and the export does not follow by itself. The textures and the tables of colours are compared by tests, the rest is named in `docs/glb.md` as what has to be changed in both.
