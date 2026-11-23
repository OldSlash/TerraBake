# Spec Delta

## ADDED Requirements

### Requirement: Roads and rail as ribbons

The viewer SHALL draw each segment as a flat ribbon along its line, as wide as its width
span where it has one and as its class's width in the viewer's table elsewhere, with
joins at vertices and no gap where a span starts or ends.

#### Scenario: Width changes along a road

- **WHEN** a road has a width span over part of its length
- **THEN** the ribbon changes width at the span's vertices without a gap

### Requirement: Bridges raised, tunnels hidden

The viewer SHALL raise a stretch with a bridge span by a fixed step per order level, at
least one step, and tint it; it SHALL leave stretches with a tunnel span out.

#### Scenario: Stacked expressways

- **WHEN** two bridge stretches with orders 1 and 2 cross
- **THEN** the order-2 stretch is drawn above the order-1 stretch

#### Scenario: Rail tunnel

- **WHEN** a rail segment has a tunnel span
- **THEN** that stretch is not drawn and the rest of the segment is

### Requirement: Classes can be hidden

The viewer SHALL let the user hide road and rail classes, and SHALL take the hidden
classes from `?hide=` as well.

#### Scenario: Footpaths hidden

- **WHEN** `?hide=footway,path` is given
- **THEN** no footway or path is drawn

### Requirement: Ribbons in the drawing order

Ribbons at ground level SHALL be drawn after ground, green areas and water, without
writing depth; raised bridge stretches SHALL use the depth buffer.

#### Scenario: Road over ground

- **WHEN** a road lies on the ground plane
- **THEN** it is drawn over the ground without flicker
