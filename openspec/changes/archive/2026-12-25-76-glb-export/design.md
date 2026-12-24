# Design

## Context

See proposal.md for the reason and the sizes. What shapes the approach:

- The rules that turn a map into surfaces (widths, mitres, decks, trenches, piers, the drape on the
  terrain, colours) stand in the viewer, in JavaScript. The city file states what is there, not how
  it looks.
- The viewer draws the ground's layers over one another at one height, without writing depth, in a
  fixed order, and opens trenches with a stencil. A GLB can carry neither.
- A trial took the meshes of the viewer's plain look into a GLB and opened that with three.js 0.187.0
  at 1280 x 800, on terrain, in the overview:

  | Drawn | Boston | Tokyo | Kamikochi |
  |---|---:|---:|---:|
  | with the viewer's own order and materials | 30 | 16 | 572 |
  | as any program would, layers 5 cm apart | 38 634 | 23 002 | 63 239 |

  Pixels of 1 024 000 that differ by more than 16 of 255 from the viewer's own picture. Drawn as any
  program would, the water of Boston showed stripes from shore to shore: the depth buffer cannot tell
  5 cm apart from kilometres away.

## Goals / Non-Goals

**Goals:**

- A file that is right in a program that knows nothing of this project.
- The exporter usable inside a game with nothing but the reader's code.

**Non-Goals:**

- The smallest file. The project's own format is for that.
- Moving the viewer to the new library. It keeps building its meshes itself.

## Decisions

### 1. A crate of its own over the reader

`glb/` builds `terrabake_glb.dll` and the program `terrabake-glb`, with its own lock file as the
reader and the client have. It depends on `terrabake-reader`, which brings the checks of both file
kinds and no DuckDB. Inside the baker's library a game would have to ship DuckDB to write a GLB;
inside the reader every user of the reader would carry the geometry crates. The C interface follows
the reader's: a job is started, polled or signalled, copied and released.

### 2. The rules a second time, in Rust, held to the viewer's by the pictures

The library has to build the meshes without a browser, so the plain look's rules are written again in
Rust. Alternatives: an export button in the viewer would need no second set of rules and could not
run in a game or on the command line; the viewer reading only GLB would lose its other looks and send
12 to 24 times the bytes of a city.

The two sets can drift apart, so they are compared and not trusted: the tables of widths and colours
are read from the viewer's modules by a test and must equal the library's, and the pictures of every
named view are compared (the `viewer` spec). A change of the plain look then fails until the export
follows.

### 3. One surface, cut in whole numbers

The areas of the ground are cut by one another in the order the viewer draws them: what is drawn last
keeps its place, what lies under it loses it. The work is done square by square of 2 000 m, so that the
squares can be worked out apart and meet exactly.

It runs on whole millimetres in code of the crate's own and not, as first planned, with `i_overlay`. That
crate takes one shape from another, so each layer would be cut by all later ones in turn, and a corner of
one piece could come to lie on the edge of its neighbour, where a program shows a hair of nothing between
them. Here all edges of a square, those of every layer and the lines of the terrain's mesh, are cut by one
another at once: every end and crossing is moved to a whole millimetre, every edge that passes that
millimetre is led through it, and a sweep finds which layer drawn last lies on either side of each piece.
Two neighbours are then cut along the very same points. The crate gets by without a new dependency, and
the triangles come out of the same work. The two were not measured against each other.

- Ribbons of roads and rail are made into areas first, as wide as the plain look draws them.
- On terrain the pieces are cut along the ground mesh's squares and diagonals and stand at its height.
  What the trial wrote several times over one another is then written once.
- **Roads and rail on terrain lie level across**, at the heights the plain look gives them, and upright
  faces close the step to the ground beside them. Laid on the ground's mesh they were wrong in the
  picture: 20 of the 52 named views on terrain differed in more than 0.5 % of the pixels, nearly all of
  them for this; now 3 do. It costs bytes: Tokyo on terrain grew from 147.0 to 178.0 MB, Boston from 84.5
  to 106.2, Bangkok from 117.4 to 139.2, Osaka from 155.4 to 169.5, Kamikochi from 11.9 to 15.0.
- Trenches are taken out of the ground, and their walls and floor stand in the opening. Where a trench's
  floor comes up over the ground the ground stays closed under it: the viewer opens it there too and
  paints over the hole, in a file the sky would show.

Raising the layers over one another was tried and fails, as the table shows. Larger steps would show
as steps from near by.

### 4. Nodes, materials and colours

One node per layer, below it one mesh per square of 2 000 m, so that a program can leave out what is
out of sight. A primitive holds at most 65 535 vertices, so that its indices take 16 bits. A colour is
a material where a layer has few of them; the shade of the slope, which the plain look has on terrain, is
a colour per vertex. The ground's surfaces are marked unlit
(`KHR_materials_unlit`, which a program may ignore), since the plain look lights them no other way.
Buildings, decks and walls have no normals: by the glTF specification a program then shades each face
flat, which is what the plain look does, and it saves 12 bytes a vertex.

The mapped trees are one mesh placed many times by nodes that share it. The instancing extension
would be smaller; a program without it would show no tree. The price is a draw call for each tree in a
program that does not put them together: 12 807 in Boston beside 1 256 for all the rest. One mesh per
square would do with 36 but take 420 bytes a tree in place of about 90 (computed).

### 5. The form of the numbers

By default 32-bit positions, relative to the middle of the map, and no required extension. 32 bits
hold a place 10 km from the middle to 1 mm.

With `--small`, 16-bit whole numbers per square (`KHR_mesh_quantization`, a required extension). In the
plane they count in halves of the file's unit, 5 cm: 2 000 m are 40 000 of the 65 535 steps, which leaves
638 m on every side for what reaches out of its square, and no corner of the file is rounded. The corners
that the cut and the ribbons add are, by up to 2.5 cm. Whole units would round those by up to 5 cm; that
showed in the pictures (8 of the 52 views on terrain over 0.5 %, with halves 5). Heights count in steps of
1 cm, or of twice or more of that where the relief of a square needs it, one step for the whole file.

**The default is the 32-bit form.** The small one saves 20 % of the bytes and 8 to 19 % of the gzipped
ones, but a program must know the extension to open it at all, and the file is made for programs that
know nothing of the project. A GLB is not offered packed: gzip takes away 37 to 58 %, but the file would
have to be unpacked before a program opens it.

### 6. The same bytes on every system

Only additions, products, quotients and square roots enter the geometry; IEEE 754 fixes their result
on every system. A step that needs an angle is written with vectors. The longitude and latitude of the
origin come from the bake's own functions (`native/math.rs`), which rest on the same operations. The
squares are worked out in threads and written in one order, and the JSON has its keys in a fixed order.

### 7. The viewer opens a GLB as one more kind of file

The loader of three.js 0.187.0 and the two files it needs go into `viewer/vendor/three/`, taken from
the package the other files came from. `source.js` tells the kind by the file's first four bytes. A
map of ours is recognised by the entry the export writes; its nodes give the layers for the switches,
its system and origin the named views and the camera. The looks' buttons are not offered. Its own
materials are used, but for what stands, where the viewer sets the plain look's material so that both
pictures are lit alike.

From afar the viewer widens and pales ribbons thinner than 1.5 pixels and leaves out small houses. A file
cannot carry that, so the pictures of both files would differ by the drawing and not by what they hold.
`&asis=1` draws everything in its own size and colour however small it is; the comparing tool takes the
pictures with it and without it.

### 8. Licence

A GLB made from a city file holds its data in another form, so it is treated as the city file is: it
goes under the ODbL with its notice. The terrain keeps the licences of its sources. The credits go
into `asset.copyright`, where a 3D program shows them. The notices are named after the whole file name,
`<area>.glb.NOTICE.txt`, since `<area>.NOTICE.txt` beside a baked file is the bake's own.

### 9. The branch stays apart, and the viewer's part can be left out

The work ends as one commit on `change/76-glb-export` and is not merged. The owner then takes both
parts, the library alone, or nothing. For that the viewer's part is one module beside the vendored
loader, fetched only when a GLB is opened: a page that opens none loads no byte more, and taking the
module out leaves the viewer as it was. In `main.js` and `source.js` there is no more than the place
where the kind of the file is told, and `&asis=1`, which works on a city file too.

### 10. Cutting outlines into triangles: two ways, measured

A GLB holds triangles and the city file holds outlines. The bake has no code for it, since it stores
outlines; the viewer uses the Earcut inside three.js.

| | A: the crate `earcut` 0.4.12 | B: no new crate |
|---|---|---|
| What it is | the algorithm the viewer uses, in Rust | the owner's ear clipping from another project, about 290 lines, made ready here |
| For it | made for outlines of many points | no dependency; the code is the owner's |
| Against it | one more crate to follow | looks at the corners one by one, so its time may grow with the square of the points; fills an outline it cannot cut by its hull, which has to be taken out |

Both are put behind one small function and run on the same outlines: all buildings, water, green and
land use of the five test areas as the files give them, and the pieces of the cut ground. Measured
are, per layer: outlines that fail, the largest difference in area, triangles, time in all and of the
slowest outline; then the size of the library, and the share of differing pixels against the viewer.

The rule: a way that fails the requirement on filled outlines where the other does not is out. If
both hold it, B is taken unless it makes the export of an area more than a tenth slower, since a
dependency has to earn its place. The loser's code and, if it is A, the crate are removed.

**B was taken.** Both ways fill every outline that has a whole set of triangles, to 2 parts in 10^12, and fail
at the same 16, in which a hole crosses the outer ring. B is slower by itself (0.35 s for the 761 205
houses of the five areas where A takes 0.26), but an export calls it for the houses alone and is no
slower with it. The numbers are in `acceptance.md`, 2.1 and 2.4.

## Risks / Trade-offs

- [The second set of rules is large] → it covers the plain look alone; the groups of tasks bring in
  one layer after another, each compared by pictures before the next.
- [The cut of a whole city's ground takes long or meets a bad outline] → squares apart from each
  other, at most 0.8 s an area with 24 threads; outlines that cross themselves or their holes are resolved
  by the cut.
- [Cut edges differ from drawn-over ones by a pixel] → as the files are, 101 of 104 pictures of the named
  views stay within the limit of 0.5 %.
- [The viewer paints a road that lies in a cut over the bank in front of it] → no geometry shows that; it is
  what the other three pictures are over the limit for, by at most 0.12 %.
- [A program shows the file differently] → the validator checks the file, and three.js draws it once
  with nothing of ours; every other program is named as not tested.
- [The viewer grows by something nobody uses] → decision 9: its part is one module, loaded only for a
  GLB, and the branch is not merged before the owner has decided.
- [The viewer's geometry is being rewritten at the time of writing] → the rules are taken from the
  viewer as it is when this change begins.

## Open Questions

- Whether the panel and the desktop client should offer the export. It would add a call to the
  library and a button, and change nothing here.
