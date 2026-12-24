# Design

See proposal.md for what was seen and measured.

## Context

- The viewer draws on demand; a picture that stands still is stable. Everything here shows only
  between two frames.
- All houses are drawn from tables on the graphics card (`blocks.js`): the vertex shader knows the
  number of every house.
- The near plane is a thousandth of the distance to the camera's target, at least 1 m, the far plane
  at least 50 km (`main.js`). By the arithmetic of a 24-bit depth buffer (an estimate, not measured)
  two surfaces 10 km away are then told apart only when they lie some 6 m from one another, at 5 km
  some 1.5 m. A flat road over flat ground is less.
- The simpler level of the ground is drawn by blocks, with skirts where levels differ by more than
  they should (`detail.js`, `prepare.js`).
- Far houses under a pixel and a half are left out already; roads, decks and walks are not.

## Goals / Non-Goals

**Goals:** the cause of each kind of blinking found and put right for all maps, not for the places
of the trial; a tool that finds the next one.

**Non-Goals:** anti-aliasing over time, which would draw while nothing moves and smear what does; a
picture that is prettier.

## Decisions

**The recorder marks, a person judges.** The trial showed that a pixel which leaves its colour for
one frame and comes back is a good mark when the camera moves less than a pixel per frame, and a poor
one in a fast flight, where 20 % of the pixels were marked because everything moves. So every flight
is recorded twice: with small steps, for the marks, and at the page's own speed, to be looked at, for
what only happens there (blocks that change their level, houses and trees that come and go, shadow
maps drawn anew). Compared with a video file: the frames are read from the page as they are drawn,
without a codec that would blur a blink of one frame, and nothing has to be installed.

**Holes are found by the sky's colour.** With the sky in a colour the map has not, a hole is a pixel of
that colour under the horizon. The sweep goes over each area in squares, low and at a slant, in all
four directions, at both levels of detail.

**Causes in this order**, since one may hide another; each is confirmed on its strip before it is
touched, and a cause that turns out to be another one is written down as such:

1. *Depth too coarse far away.* First the near plane goes as far out as the nearest thing drawn
   allows. If that is not enough, a reversed depth buffer where the browser offers it. Read before
   choosing: what three.js as it lies in the repository does with polygon offsets then.
2. *Two surfaces in one plane.* The house with the higher number is moved toward the camera by a hair
   in the vertex shader, so that the winner is the same everywhere. Chosen over finding and dropping
   shared walls while a map is prepared: walls overlap in part and at different heights, and the
   loading would take longer. Roofs and decks the same way.
3. *Crowns in one another.* A crown is a flat picture that turns to the camera; two of them cut each
   other and the cut wanders. One depth for a whole crown, that of its trunk, keeps their order. To be
   checked: what it does where a crown meets a house or a slope.
4. *Narrower than a pixel.* The width in pixels is known in the vertex shader of roads and bridges:
   below a pixel and a half the colour goes toward the ground's, as wide as a pixel, so that the mean
   stays the same.
5. *What comes and goes.* Levels of the ground, small houses, trees and shadow maps change at a
   distance; the flight at the page's own speed shows whether a jump is seen, and where it is, the
   change is spread over some frames.
6. *Patterns.* Windows, bays, stripes and noise fade by their size in pixels already in part; the
   strips say which do not.

**Every look, every fix.** A cause is put right where the looks share it, and the three are recorded
each.

## Risks / Trade-offs

- [A hair toward the camera lets a wall shine through a corner] → the strips of corners are looked at
  near by and from afar; the hair is measured in the depth's own steps.
- [Fading thin roads takes the streets out of the view from afar] → the overview of each area is
  compared before and after, and the owner sees both.
- [More work per vertex] → frames a second of the "Fly over" on this machine's built-in graphics,
  before and after, in the record.
- [Recording takes long] → about 10 s a flight in the trial; the areas run one after another in the
  background.
