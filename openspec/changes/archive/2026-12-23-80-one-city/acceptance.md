# Acceptance

Measured on this machine: Windows 11, NVIDIA RTX 5090 Laptop and the built-in graphics, 24 threads.

## Pictures before and after

The same view with the code before and after, compared pixel by pixel and looked at. "Over 8" is the
share of pixels that differ by more than 8 of 255.

| Looks | Views | Over 8 |
|---|---|---|
| model | Tokyo towers, moats, overview; Kamikochi overview, pond; Boston river | at most 0.001 % |
| natural, model, plain | houses: Tokyo towers, dense houses, overview; Kamikochi bridge; Boston centre | at most 0.014 % |
| natural | the map from above drawn by the graphics card: eight views | at most 0.153 %, dense houses 0.75 % |
| natural, model | bridges: Tokyo expressway, station; Osaka without terrain | at most 0.11 % |

What differs in the natural look is the tone of the ground halfway between two houses, where either of
them may give it. A look reached by a change is the look opened at once in Tokyo: nothing over 8.
Every tree of the natural and the model look stands where it stood in Tokyo, Kamikochi and Boston,
compared one by one.

## A change of the look, in the desktop program, ms

The pointer rests a quarter of a second on the button; two runs.

| | before | after |
|---|---|---|
| Tokyo, natural | 1000 to 1400 | 59 to 69 |
| Tokyo, model | 1000 to 1400 | 165 to 439 |
| Tokyo, plain | 1000 to 1400 | 42 to 155 |
| Kamikochi, all | 400 to 750 | 44 to 385 |

Drawn as on a telephone, on the built-in graphics: model 0.9 s (2.0 before), natural 0.5 (1.7).

## Memory, page and graphics, Tokyo, MB

| | before | after |
|---|---|---|
| after opening | 2161 | 2315 |
| after 12 changes of the look | 2850 | 1976 |
| as on a telephone, after opening | 1126 | 1190 |

The time to open Tokyo is the same, 1.9 to 2.1 s, and so are the frames a second of "Fly over" on the
built-in graphics: 98 in the natural and 104 in the model look.

## Not tested

- A real telephone; other browsers than Chrome and the program's own; Linux.
- The times of Bangkok, Osaka and Boston.
- The model look's colours house by house: only by the pictures.
