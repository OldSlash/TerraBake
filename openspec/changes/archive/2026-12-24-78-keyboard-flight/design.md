# Design

## Context

`keyboardFlight` moves the camera and its target by `max(20, camera.position.y)` metres a second for as
long as a key is down. On terrain `camera.position.y` is a height over the sea. A step takes at most
0.1 s of the clock, so below 10 frames a second the camera falls behind. The wheel has a motion of its
own that glides (`Glide` of `smooth.js`: after 85 ms a third of the way is left).

## Goals / Non-Goals

**Goals:** a speed that feels the same on every map and at every height; a start and a stop that match
the wheel.

**Non-Goals:** a game's camera with inertia that runs on; settings.

## Decisions

**Speed from the distance to the target, not from the height over the ground.** The distance decides
how large things look, so a second of flight then always moves the picture by the same share of the
screen, also when the camera looks far ahead at a slant. The height over the ground would do so only
for a camera that looks straight down. Starting value: 0.9 of the distance a second, at least
80 m/s; at that a map of 10 km seen from 1 km is crossed in about 11 s, and from 100 m over a street
in 2 minutes at the most. The owner judges the two numbers by hand, and what is chosen is written
into the spec's bounds.

**The target is taken at the ground.** Up and down with E and Q moves the camera and leaves the target;
after some of that the distance to the target says little. So the distance is measured along the view
to the drawn ground (`heightAt`), and to the target where the view meets no ground.

**One smooth speed vector.** The keys give a wanted speed; the camera's own goes toward it with a time
constant of about 0.1 s, in x, y and z together, so that a change of direction bends instead of
breaking. The distance the speed is taken from is smoothed with about 0.3 s, which carries it over
ridges and roofs. Both by the elapsed time, so that the frame rate does not matter; a long frame is
cut into short steps instead of being shortened.

- The time constant is the wheel's own, 85 ms. The last fortieth of a change is dropped, so that a
  start and a stop end after 0.31 s and not at some time; what a start loses a stop gives back, so a
  key held for a second goes a second's way.
- Behind a ridge the distance grows ten times from one frame to the next, and 0.3 s alone would then
  change the way by more than a tenth. It is smoothed as a logarithm, and the speed changes by no more
  than e^2.5 a second: 8.7 % a frame at 30 frames a second.
- A key goes down or up between two frames. Its time is kept, and the frame that comes after it counts
  from there; the camera of a frame stands where it is at the time of that frame.

**In `smooth.js`, tested under Node**, beside the wheel's motion: a class that is told the keys, the
distance and the milliseconds and gives a step. `main.js` only reads the keyboard and moves.

## Risks / Trade-offs

- [Too fast near the ground] → the floor of 80 m/s is the number to try first at 30 to 100 m.
- [The camera runs into a mountain faster than before] → no worse than now, where it goes through; out
  of scope.
- [The run-out draws frames after a key is let go] → it ends within 0.4 s, after which nothing is drawn.
