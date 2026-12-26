# Design

## Context

The fog is clear up to half of its distance. With twice the distance to the target as the least, it set in at the
target itself; all behind the middle of the picture lay in it.

## Goals / Non-Goals

**Goals:** what is looked at and what is around it is clear.

**Non-Goals:** drawing less from afar.

## Decisions

**Four times the distance, five times the height.** The fog then begins twice as far off as the target. Five
scenes of Tokyo, Osaka and Kamikochi from 620 m to 1 950 m, 50 to 57° from straight down, were compared in the
natural and the model look with the fog of before the slider, the present one and none: with the new numbers nothing
in them lies in fog. Looking on at a slant, there is still fog in the distance.

**Percent, by which the distance is divided.** Metres count only near the ground: from 1 250 m the nearest is 5 km.
A share of the nearest counts alike from every height, and one number serves the slider and the address. Metres
behind the target were tried and dropped: near the ground 500 m of them are far too little.

**The slider tells the distance, not the percent.** It is what one sees, and it changes while the camera moves.

## Risks / Trade-offs

- Less is left out from 750 m and more; the numbers are in `acceptance.md`. Near the ground, where the fog leaves
  out most, nothing changes.
- Where no fog is in the picture, as in a steep view, the slider changes only the number told.
