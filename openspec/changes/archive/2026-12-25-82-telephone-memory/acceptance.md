# Acceptance

Measured on this machine: Windows 11, 24 threads, 32 GB, NVIDIA RTX 5090 Laptop and the built-in Intel graphics, Edge
without a window. "Before" is the code this change begins from. The memory, the opening and the frames are those of the
code with the change of the road joints that follows it (`83-joint-edges`) laid over it. "Light" is `&light=1` in a
telephone's window.

## What is worse than before

- **The picture drawn light** is a little softer: at most a million pixels, two samples for four. The kerbs of the model look
  are a little wavy near by, and where a road is cut deeper than 3 m into a slope the grey band above it begins with a step of
  a few pixels.
- **A look chosen 1.5 s after the opening, drawn light**, comes after 1.2 to 1.3 s; before, it came after 0.2 s in two of three
  tries and after 1.2 s in one. At 0, 0.75, 3 and 6 s it comes about as before.
- **The first picture of this change by itself** comes up to some 60 ms later in Bangkok in full (1929 to 1989, middle of six) and 40 ms in
  Tokyo drawn light (2164 to 2207, middle of eight), within the scatter of the rounds. With `83-joint-edges` over it no area that was
  timed opens later than before.

## Memory at the peak, MB

`viewer/tools/memory.mjs`: the page, the graphics process and what the browser's other processes grow by, at one moment, from the
opening over a flight of ten seconds and the three looks with five seconds of flight in each. Built-in graphics, every round.
Before, one map at a time; after, two or three maps side by side in browsers of their own, each counted by itself.

| | light, before | after | full, before | after |
|---|---|---|---|---|
| Tokyo | 1061, 1128, 1080, 1100 | 793, 794, 781 | 1472, 1481 | 1228, 1224 |
| Osaka | 1112, 1119 | 799, 801, 790 | 1483, 1525 | 1166, 1170 |
| Boston | 1221, 1263 | 767, 781, 765 | 1520, 1566 | 1174, 1166 |
| Bangkok | 1240, 1288 | 801, 789, 794 | 1530, 1510 | 1169, 1195 |
| Kamikochi | 1238, 1226 | 769, 773, 784 | 1495, 1519 | 1120, 1106 |

Smaller maps around the middle of Tokyo, light: 3 by 3 km 984, 1012 before and 606, 608, 603 after; 5 by 5 km 1043, 1025 and 660, 657.

## Pictures

The 52 named views in the three looks, compared pixel by pixel, before the change of the joints was laid over it:

| | views | the same to the pixel | over 2 of 255 |
|---|---|---|---|
| full | 156 | 144 | less than 0.001 % of the pixels of any view |
| light, samples and pixels of the canvas left as before | 156 | none | 3 % of the pixels in the mean |

Light, over 16 of 255: at most 1.4 % of the pixels of a view, 0.23 % in the mean. The views that differ most were looked at in
each look. The canvas itself was looked at in Tokyo, Kamikochi, Bangkok and Boston.

## Opening, looks and frames

| Frames a second, one round, before → after | fly over: natural | model | plain | near by: natural | model | plain |
|---|---|---|---|---|---|---|
| Tokyo, light | 72 → 101 | 57 → 71 | 103 → 191 | 182 → 359 | 185 → 362 | 237 → 534 |
| Osaka, light | 65 → 102 | 52 → 101 | 104 → 212 | 164 → 271 | 156 → 269 | 227 → 442 |
| Boston, light | 88 → 127 | 71 → 119 | 135 → 264 | 219 → 384 | 192 → 398 | 317 → 595 |
| Tokyo, full | 79 → 84 | 75 → 75 | 135 → 135 | 117 → 120 | 126 → 129 | 164 → 173 |
| Osaka, full | 71 → 77 | 67 → 67 | 137 → 137 | 98 → 100 | 96 → 94 | 136 → 138 |
| Boston, full | 87 → 94 | 91 → 93 | 145 → 151 | 137 → 144 | 139 → 144 | 194 → 205 |

On the graphics card, Tokyo in full, one round: 464, 455, 541 before and 460, 448, 531 after over the city.
The change of the look at rest takes what it took: Tokyo light 34, 14, 23 ms before and 34, 15, 26 after.


- Every baked map with terrain at hand, 22, opens in the three looks, light and full, on the built-in graphics, with nothing on the
  console.
- A look chosen early, light, Tokyo and Kamikochi: at rest, in a flight, twice, after a switch of the terrain: all come. The first
  run found that a look chosen right after the terrain was switched ended with an error in both; mended, 24 of 24 tries from 0
  to 2.5 s after the opening in Tokyo, Kamikochi and Bangkok come, and a test holds it.
- The driver of the built-in graphics was reset five times on the day of the work, four times with several maps open at once and once by a
  trial that was too large for it; a map was black then. The cause is not found. After the last step of this change no reset came in
  some hundreds of openings, nor with eight maps of the full mode flown over at once.

## Tests

799 of the viewer's tests pass.

## Not tested

- A real telephone; Android, where the canvas keeps the browser's own four samples; a browser with a window; other browsers than Edge.
- The memory on the graphics card.
- The flights that count what blinks, but for one slow way over Tokyo drawn light, where less blinked than before.
