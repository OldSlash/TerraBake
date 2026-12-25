# Acceptance

Measured on this machine: Windows 11, NVIDIA RTX 5090 Laptop and the built-in Intel graphics, Edge without a window.
"Old" is the drawing before any joints, "before" the code with the joints this change begins from.

## What is still worse than the old drawing

- **Road and deck where the ground shows**: 73 m2 in the five areas, 72 spots, the largest 4.8 m2 (Bangkok, Boston).
- **A line over itself**: 235 m2 for 202.
- **Deck edges without a parapet**: 31 m by the numbers. The 7 places of a metre and more were looked at, none is worse than
  the old drawing; the 45 smaller ones, 16 m together, were not.

What it gives back of what the joints had won: 1356 of 5472 m of parapets across a way, 105 of 334 m2 of notches of decks.

## By the picture

The viewer from straight above, natural look, roads and decks against ground, 0.25 m a pixel: road or deck in the old viewer, ground
now, m2. A gap narrower than about half a metre is missed.

| | before | after |
|---|---|---|
| Tokyo | 172 | 21 |
| Osaka | 329 | 13 |
| Bangkok | 201 | 16 |
| Boston | 411 | 24 |
| Kamikochi | 0 | 0 |
| together | 1113, 292 spots | 73, 72 spots |

Square ends that stood out beyond the way they meet and are cut off on purpose are not in it: 495 before, 108 after.

## By the pieces the threads give out, five areas, natural look

| | old | before | after |
|---|---|---|---|
| deck edge without a parapet, m | 0 | 531 | 31 |
| road gone, m2 | 0 | 667 | 105 |
| deck gone, m2 | 0 | 367 | 28 |
| a line over itself, m2 | 202 | 661 | 235 |
| steps, m2 | 5028 | 5193 | 4773 |
| notches on the ground, m2 | 11126 | 4204 | 4279 |
| notches of decks, m2 | 1555 | 1221 | 1326 |
| parapet across a way, m | 16434 | 10962 | 12318 |

The plain look in Boston: 22 m of deck edge for 28 before, 103 m2 of road for 428, a line over itself 55 for 42 (old 27). The two places
that make up most of the first two were looked at beside the old drawing: neither is worse, one is a ledge taken away on purpose.
The model and the plain look in Bangkok are better than before in every row.

## The places

The 89 places of the record of the joints in the three looks, 267 pictures, compared with the old and with the last ones. Most differ
from the last ones by single pixels. 14 places, those that differ most among them, were looked at side by side: better than the old drawing or as
it, none worse. The stub of a parapet at the tram bridge in Amsterdam is gone. In 8 pictures of 4 places the old drawing is back.

## The first picture, ms

Built-in graphics, a new browser each time, by turns with the code before this change and `82-telephone-memory`, middle of six or seven:

| | light, before | after | full, before | after |
|---|---|---|---|---|
| Tokyo | 2189 | 2068 | 2131 | 2075 |
| Osaka | 1971 | 1969 | 2075 | 2042 |
| Boston | 1967 | 1839 | 1986 | 1956 |
| Bangkok | 1912 | 1893 | 2025 | 1896 |

The judging alone made it 60 to 150 ms later. The page stands still some 400 ms for the shaders of the first look, and the threads
waited for their next steps then; now a thread goes on by itself with the step that follows its own. Osaka in full was timed with 1500
for `STILL_MS`, not with the 1000 it has now. The memory with this change is what `82-telephone-memory` records.

## Tests

819 of the viewer's tests pass, 20 of them new.

## Not tested

- The model look by the numbers in Tokyo, Osaka and Boston, the plain look in Osaka; the count by the picture in both.
- The places in motion.
- The first picture in Kamikochi.
- A tile set beside its joined file on this code: Boston's and Amsterdam's sets open in the three looks, light and full, no more.
