# Acceptance

This machine, headless Chrome and the packaged Windows program; another program used six cores
during the timings.

| Check | Result |
|---|---|
| Two views (Tokyo `palace-moats`, Kamikochi `kappa-bridge`) in each look against the version before | only pixels along roads differ: over 16 levels at most 0.09 % of a picture; enlarged at the worst place, no difference to the eye |
| Every switch by the mouse, natural on Kamikochi and model on Tokyo | the picture changes and comes back the same, but for switches of what is not in the view |
| Memory of the page, Tokyo, three looks ready | 1418 → 449 MB |
| Memory of the page, Tokyo, drawn light | about 750 → 91 to 123 MB |
| Tokyo by its address, median of 5, in turns | 3.03 → 2.43 s |
| Kamikochi by its address, median of 4, in turns | 1.40 → 1.40 s |
| Tokyo from its card: at once, after 0.6 s, after 2.5 s on the card | 2.1 to 2.3, 1.8, 0.5 s |
| Light, built-in graphics, 780 × 1688 | 27 ms a frame on Tokyo's overview, 11 ms at `kappa-bridge` |
| A telephone's screen and touch: open, change looks and terrain, lose the graphics context, go back | works; a look changes in 1.9 to 2.7 s |
| Packaged program: three maps opened, looks changed | no errors; a look changes in 6 to 84 ms |

Not taken: the other views of the acceptance list; a real telephone; other browsers; Linux.
