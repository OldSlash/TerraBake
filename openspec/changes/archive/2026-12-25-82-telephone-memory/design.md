# Design

How it is built is in `docs/viewer-drawing.md` ("Memory"). Here is what decided it.

## Where the memory was

Tokyo drawn light, at rest, the graphics process: an empty tab 195 MB, buffers 92, pictures 110 to 124, the
canvas 66, shaders 10, the context 11, and 170 to 290 that stayed when everything of the map was gone. The last
part belongs to the driver. The page added 300 to 390 while the map opened.

## Decisions

- **Tables of the houses as wide as high.** The built-in graphics' driver keeps small pictures in blocks that grow
  by 3, 6 and 10 MB and then by 128 at once, and a picture lies there in tiles 32 rows high. A table of 4096 by 1
  took 2 MB for 64 KB; some 32 of them brought the block of 128 MB.
- **A canvas without samples of its own, drawn light.** The map is drawn beside it with two samples a pixel and laid
  into it. With fewer pixels as well, less blinks than before; two samples with all pixels would blink more, so
  the two go together. On Android the browser's own smoothing stays.
- **Shadow maps of 16 bits only drawn light.** In full they changed too many pixels.
- **Kerbs in cells of 5 m drawn light, the shore not**: at 5 m narrow streams break into dashes.
- **Roads drawn light** have places on a grid of 1.6 cm and fewer faces between their edge and the ground.
- **What the page hands the threads** goes as one copy, not as a blob; the thread that makes the roads' layer ends with
  it, and the largest layers are pressed after the first picture. Two maps may hold the same layers for a moment, when the
  terrain is switched, so nothing is given back that another map of the page still holds.
- **Nothing forced.** No garbage collected by force, no memory reserved.

## Dropped

- A canvas without a stencil: the depth buffer takes as much with it, and the trenches need it.
- The natural look's picture from above in cells of 12 m: some 5 MB, but paving turns to grass.
- Fewer frames waiting for the card: 15 MB for two, and for one a third of the frames.
- The other looks' shaders built two at a time: the peak is the same, and a look chosen three seconds after the opening
  came 0.5 s later.
- A pixel read into a buffer in the place of a flush, after which the driver gives memory back sooner: it brought nothing at
  the peak, and it ran each time when the built-in graphics' driver was reset during the work. That it was the cause is not
  shown.
- Walls and roofs without an index: the same memory, and slower near by.
- Shadow maps with depths as floats in full: 34 MB, but not the same picture.
