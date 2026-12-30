# Acceptance

Compared with the state before the change (the viewer with even deck widths, the same baked files). Drawn light means `&light=1` in a window of 390 by 844 units at two pixels to a unit, on the
built-in graphics of one machine under Windows; no telephone was tried. What counted as good was said before: a phase counts as better or worse where the medians differ by more than
the rounds of one state among themselves, some 15 to 50 MB.

- 1.1 All work was done on one branch, `experiment/105-106` from `main` at `34c82ae`.
- 1.2 `viewer/tools/memory.mjs --set <folder>` opens a set, with terrain where it has any, and moves on by half a window and to one that shares no tile. The line of a joined map is what it was (its tests).

## 1. What held the memory

First round before the change, Bangkok:

| | Peak, MB | Graphics | Page |
|---|---|---|---|
| Set of 100 km, opening | 847 | 470 | 378 |
| the same, at rest with all looks | 795 | 606 | 189 |
| the same, moving on by half a window | 1 158 | 603 | 555 |
| Set of 10 km, opening | 929 | 602 | 327 |
| Joined map of 10 km, opening | 818 | 585 | 232 |

- **Two maps at once.** In a move the page grows by 365 MB, nearly all of the peak above the rest: the heaps of three threads that work out the next map while the one before is still drawn. The page itself holds
  14 MB of results at rest, 8 of them with the browser, so nothing is to be had there.
- **As many tiles as on a computer.** Everything grows with the 100 tiles of a window of 10 km.
- **Roads not packed.** A set drawn light kept 28 bytes a vertex (by the code) of its roads where a joined map has 16, for the animation that puts the tiles together reads them.
- **The bytes of the files** are 8.6 MB for the 100 tiles of Bangkok with their terrain, one part in a hundred.
- Unexplained: the graphics process holds 60 to 80 MB more or less from one run to the next.

## 2. The repairs

- 2.1 Bytes let go of and read again: kept, for it is right and costs nothing, though it saves only 9 MB. Tried in the page: terrain off and on, the three looks, an assembly that was stopped and begun again, a move given up for
  another look, a tile replaced on the disk (the set was opened anew, the camera where it was, the tiles there). A lost graphics context takes the same way as the replaced tile and was not tried by itself.
- 2.2 Moving on: two threads in place of three, the map before leaves the card before the next is put together, tiles that stay in the window are not read again (16 of 36 read for half a window). The picture was there in every
  look at it during a move.
- 2.3 The window, medians of two rounds, Bangkok 100 km:

| Window | Tiles | Opening, MB | Opening, s | Greatest move, MB | Moves on 10 km of flight |
|---|---|---|---|---|---|
| 10 km | 100 | 859 | 4.5 | 1 146 | 4 |
| 8 km | 64 | 775 | 3.8 | 978 | 5 |
| 6 km | 36 | 668 | 2.8 | 858 | 6 to 7 |
| 4 km | 16 | 597 | 2.2 | 766 | 10 |

  Chosen: 6 km. From 200 m and 1 km above the ground the picture is the same with all four; from 3 km a far corner is seen with 6 km and half of the view is sky with 4 km. It holds for sets that were loaded whole as well, for the
  saving is far beyond the spread; `?window=10000` gives the whole again.
- 2.4 The packed roads were a cost of every set drawn light, not of the enhanced data. What the enhanced data themselves cost is in section 3.
- Found beside these and repaired: beyond the last tiles of a set the viewer asked for tiles in every frame and kept its threads; a set opened anew showed the middle while the camera stood elsewhere; the tiles were counted from where
  the camera was at the end of a move and not from where they were chosen; a look chosen in a move could leave the map blurred; snow and fog moved in a move were lost.

## 3. After

Drawn light, natural look, MB, median of three rounds with the least and the greatest. The state measured holds the landscape of `106-natural-landscape` as well, for both are worked at on one branch; "before" is the
state with even deck widths and nothing else.

| Map | Greatest, before | after | Opening, before | after | At rest, before | after | Opening, s, before | after |
|---|---|---|---|---|---|---|---|---|
| Set of 100 km, enhanced | 1 143 (1136–1157) | 875 (852–932) | 849 (845–881) | 698 (691–709) | 810 (801–827) | 658 (640–663) | 4.4 | 3.2 |
| Set of 100 km, as baked | 1 132 (1126–1141) | 839 (828–871) | 838 (824–854) | 684 (683–716) | 795 (723–802) | 649 (645–653) | 4.7 | 2.9 |
| Set of 10 km, enhanced | 962 (927–971) | 909 (892–981) | 944 (924–947) | 733 (713–736) | 905 (873–914) | 689 (614–703) | 5.9 | 3.8 |
| Set of 10 km, as baked | 936 (925–958) | 874 (839–956) | 936 (917–949) | 721 (706–775) | 869 (862–896) | 689 (672–693) | 5.3 | 3.7 |
| Joined, Bangkok | 848 (833–852) | 848 (828–857) | 848 (810–852) | 829 (821–846) | 758 (758–769) | 779 (778–782) | 5.3 | 6.0 |
| Joined, Kamikochi | 789 (771–789) | 784 (768–791) | 671 (670–704) | 693 (686–739) | 637 (629–643) | 635 (621–637) | 3.3 | 3.2 |
| Joined, Tokyo | 925 (916–963) | 947 (927–947) | 925 (916–963) | 947 (927–947) | 822 (815–825) | 827 (804–841) | 6.5 | 6.1 |
| Joined, Osaka | 958 (917–986) | 972 (958–974) | 958 (917–986) | 972 (958–974) | 862 (835–871) | 867 (856–882) | 6.5 | 6.4 |
| Joined, Boston | 831 (807–854) | 809 (797–817) | 831 (807–845) | 795 (795–817) | 783 (756–803) | 766 (763–767) | 5.3 | 5.4 |

- **Sets:** the greatest use falls by 23 and 26 % on the map of 100 km, the opening by 18 to 23 %, the rest by 18 to 24 %, all beyond the spread. The set of 10 km did not move on before, for it was loaded whole; it does
  now, so its greatest use, 909 and 874 MB, falls by 6 and 7 % only, which is within the spread.
- **What the enhanced data cost** in a set drawn light: 14 MB at the opening and 36 at the greatest on the map of 100 km now, 11 and 11 before.
- **A move by half a window** takes 1.0 and 0.8 s for 1.5 and 1.3 before.
- **Joined maps:** in three rounds Bangkok at rest had 21 MB more and Boston after the looks 40, without the ranges meeting, so both were measured four times more. Of all seven: Bangkok at rest 778 (758–816) before and 781 (778–822),
  Boston after the looks 759 (739–778) before and 779 (768–807). The ranges meet; nothing on the joined maps is beyond the spread.
- **A frame** takes 8.3 ms on every map before and after, the pace of the screen; the slowest of a hundred on a set 9 ms for 10.
- From the second round on another program kept half of the processor busy, so times are the mean of the runs on an idle machine alone, one or two of each state; memory is from all rounds.
- 3.4 The project's checks ran once on the final state: format and lints clean, the workspace, reader and GLB tests pass, 1 094 viewer tests and the two Node tests of the native program pass.

## 4. Pictures

- 3.2 The 52 named views in full in the natural look before and after this change alone: no picture has over 25 pixels that differ clearly, as many as when the same page is shot twice. The plain and the model look the same. A set gives the picture of
  the joined file as far as it did before; what differs are the cut sides under the edge of the map, which a set has not.
- 3.3 The 23 named views of the sets of Tokyo (13) and Bangkok (10) drawn light, in the natural look, before and after, opened one by one: 21 pass, with nothing missing in them. The two overviews show less of the map, 6 by 6 km in place of
  10 by 10, and the harbour of Tokyo is outside: that is the price of the window, and `?window=10000` shows the whole. Not taken drawn light: the same views in the plain and the model look, and those of the sets of Osaka, Boston and Kamikochi.

## 5. Not checked, and limits

- No telephone, no slow network: a move by half a window reads 16 tiles, by their mean size 0.5 MB in the set of 100 km and 1.4 MB in the centre of Bangkok.
- A move compares a new tile by its header. A tool that was changed without another version, as while it is being worked at, is not noticed then, but at the next switch of the terrain.
- A strip of the grid may hold tiles of several bakes; there a move refuses none.
