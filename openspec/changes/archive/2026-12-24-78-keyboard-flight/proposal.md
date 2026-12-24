# Proposal

## Why

With W, A, S and D the camera is fast on one map and slow on another. Over the mountains of Ala-Kol in
Kyrgyzstan it races, over Bangkok it crawls: crossing the city takes minutes.

The cause is in the code: the speed is the height of the camera over the **sea**, at least 20 m/s
(`keyboardFlight` of `viewer/main.js`). The ground of Bangkok lies 2 to 15 m over the sea, that of
Ala-Kol more than 2 500 m. From 100 m over the ground the camera therefore goes some 110 m/s in
Bangkok and more than 2 600 m/s over Ala-Kol (worked out from the code). The motion also starts and
stops in one frame, which looks like a jerk, while the wheel already glides.

## What Changes

- The speed follows how far the camera is from what it looks at, not the sea: the same feeling on
  every map. It has a floor, so that nobody crawls over the streets.
- The motion gathers speed when a key is pressed and runs out when it is let go, and the speed
  itself changes smoothly over hills and houses.
- The same way in a second at 30, 60 and 120 frames a second.

Out of scope: other keys, a key for more speed, a setting; the mouse and touch; "Fly over"; keeping the
camera off the ground.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer`: how fast and how smoothly the camera moves with the keyboard.

## Impact

- `viewer/main.js` (`keyboardFlight`) and `viewer/smooth.js`, with its test.
- `docs/viewer.md`, where it describes moving around.
