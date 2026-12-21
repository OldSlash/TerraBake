# Design

## Context

Read in `native/world.rs` on the tree of `feature/python-to-rust`:

- `meeting` takes a cell when the land's `Cells` meet its box widened by the coast margin
  (0.05°), and leaves it out when the excluded countries' `Cells` meet it and either cover it
  (`covers`: its centre inside by parity, no edge entering the open box) or `bare` finds that
  the land in the box less the excluded countries has no area.
- `bare` cuts the land rings and the mask rings to the box, takes their difference with
  `planar::float_overlay` (`i_overlay` on floating coordinates, under its own scale) and
  compares the summed area with `0.` exactly.
- A cell box is widened by the margin on every side, so the boxes of the two rows at the pole
  reach below −90° and their open box takes the excluded polygon's edge along −90°; `covers`
  is then false for them and `bare` decides. A coastal cell's open box takes the coast, so
  `bare` decides there too.
- Natural Earth's land and its countries follow the same coast lines.

Hypothesis, not confirmed: where the land and an excluded country follow the same line, the
floating overlay leaves slivers of area that is not exactly zero, so `bare` is false and the
cell is kept; GEOS left none. The cells to probe are the ones the release check listed in
`data/64/cmp-plans-world.txt`: (−0.25, −90.00) and (−10.00, −71.00) among those that appeared,
the 19 on Syria's coast, and the 8 that vanished at the prime meridian.

## Goals / Non-Goals

**Goals:**

- The default plan leaves out every cell whose land lies in the excluded countries alone.
- Every cell that still differs from the plan made with GEOS is explained, cell by cell.

**Non-Goals:**

- The same cells as GEOS where GEOS broke the rule.
- A faster planner.

## Decisions

### Cause first, on the listed cells

The flags of `Cells` and the area `bare` finds are read for the listed cells before anything is
changed (a probe kept outside git, or a test), and written down. The fix follows the cause the
probe shows; if it is the hypothesis, one of two ways, chosen by what the probe measures:

- the difference taken on the integer grid of `i_overlay` (as the bake's overlays are), where
  edges two outlines share cancel exactly;
- an area below a bound derived from the overlay's precision counted as none, the bound named
  with how it was measured.

Alternative rejected: changing the coast margin or the cell rows at the pole, which would hide
the fault and change which cells the rule takes elsewhere.

### A synthetic case that fails before and passes after

A world case of the test suite gets a synthetic outline: land, an excluded polygon that reaches
−90° and ±180° and shares a stretch of coast with the land, and a second country beside it. Its
recorded outputs come from the fixed build; the case is shown to fail on the base build.

### Compared with the plans made with GEOS

The default plan and the plans the release check remade (Japan, Svalbard, the dateline, the
Boston boxes) are made again with the fixed build from the settings the release check used
(`data/64/world-recorded.toml`, the exclusions those plans recorded) and compared with the kept
plans cell by cell and tile by tile. A cell that differs is explained by which side follows
the rule.

## Risks / Trade-offs

- [The fix moves cells along every coast an excluded country shares] → the comparison lists
  each one; box and country plans must stay equal.
- [The cause is elsewhere, in `Cells` or in the outlines] → the probe decides; a cause outside
  the world planner stops the change for the owner.
- [The default plan takes minutes] → it reads the footers the release check cached; its time is
  recorded.
