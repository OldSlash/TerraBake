# Design

## Road points

`levelLine` looks at the terrain file's surface and the drawn ground every 5 m along an edge and
splits it where either leaves the straight line the most, until none leaves it by more than 0.1 m.
The pull of a point covers the ground's rise at all the places looked at up to the next points, so
fewer points hide no road. Tokyo: 2 605 374 triangles before, 1 253 700 after.

## Memory

A buffer or a texture is freed on the page once it is uploaded; only the places of what has
switchable classes and the indices stay. The results of a look are released when every look is
ready, on a light map at once; the packed layers stay, and a result wanted again is worked out
again. A lost graphics context loads the page again at the same camera.

## Light

Chosen by `(hover: none) and (pointer: coarse)`, overridden by `?light=`. Ground step 40 m where the
file's spacing and the tiles allow it, road points within 0.3 m, fields of the natural look at 8 m,
shadow maps of 2048, a picture of up to twice the screen's units and 1.8 million pixels. Houses up
to 10 m in size are a mesh of their own, hidden where 10 m are under 1.5 pixels.

## Loading

- A result many steps read goes to the threads as a Blob, of which the page passes on the handle;
  integers are packed. The page's own time for sending fell from 804 to 204 ms.
- Eight threads and five parts to a long step: in smaller parts the threads spent more time warming
  up than they saved.
- The shaders are built with a map of one triangle a layer (`rehearse`), held until the real one is
  drawn.
- `index.html` asks for all modules at once; `preload.test.mjs` keeps the list true.
- A card pressed changes the address with `history.pushState`; back loads the page of maps. A map
  begun for a card nobody opens is dropped after 15 s. The browser's own prerendering was tried: it
  began over a second late and put the threads off until the press.
