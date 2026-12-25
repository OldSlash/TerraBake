# Spec Delta

## MODIFIED Requirements

### Requirement: Map drawn light

On a device used by touch alone, or with `?light=1`, the viewer SHALL draw a map with less memory and
fewer triangles: fewer pixels and samples of the canvas, a coarser ground, coarser shadow maps and pictures from
above, lighter roads, small houses left out where they would be hardly a pixel, and one look held at a time.
`?light=0` SHALL switch this off, and what is left out or made coarser for a map drawn light SHALL change no
picture of a map drawn in full.

#### Scenario: Telephone

- **WHEN** a map is opened on a telephone
- **THEN** it is drawn light, and a change of the look frees the look before

#### Scenario: Drawn in full

- **WHEN** the same view is drawn with `?light=0` before and after a change to what is drawn light
- **THEN** the two pictures are the same
