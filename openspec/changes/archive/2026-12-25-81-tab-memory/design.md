# Design

How it is built is in `docs/viewer-drawing.md` ("Memory"). Here is what decided it, found by switching
things off one at a time, on Tokyo.

## Where the memory was

| | MB |
|---|---|
| heaps of the eight threads, 512 of it room for new objects that a heap does not give back while it works | 830 |
| results of the threads, waiting on the page until the last was there | 235 |
| fourteen pictures of the map from above held at once to make three | 276 |
| the city's 190 MB of buffers, kept two to eight times by the browser's layer over Direct3D | 640 |
| a second set of shadow maps, and more while a look is tried out | 80 to 160 |
| pictures and geometry of the model look, made anew at every change | 107 |

What the browser holds for a map is not what the page asks for: a buffer or a picture counts one to
eight times, by how it is sent, and what is let go of comes back seconds later. So what is made in a
moment matters as much as what stays.

## Decisions

- **Nothing large is made at a change of the look.** What the looks need lies on the graphics card once,
  is worked out ahead while nothing moves, and is drawn in small pieces. A change makes under 1 MB.
- **Typed arrays in the threads, and four threads.** Rows, pieces and points as objects cost far more
  than their numbers, in every thread. Four open a map as soon as eight did, once the steps are given
  out ahead, so that none waits for the page.
- **No garbage collected by force.** A browser gives back what ended threads held at once when it runs out of
  address space. Provoking that by reserving all of it was tried and dropped: a buffer asked for in that
  moment, in the page or in a thread, is refused, and the page dies.
- **What is awaited is not let go of.** A look pressed within seconds of the opening could wait for ever, since
  the work ahead beside it let go of results that a step still had to read. Letting go leaves these now.
- **The canvas keeps its four samples and the shadow maps their 24 bits.** Shadow maps of 16 bits changed
  up to 22 000 pixels of a view.

## What counts as the memory of a map

The private memory of the page's process and of the graphics process, and what the browser's other
processes grow by, at one moment. A graphics card with memory of its own has what lies there charged to
the graphics process too, so there the part in the machine's own memory is counted. The map is flown over
while it is measured: the graphics process grows by about 100 MB once frames are drawn.
