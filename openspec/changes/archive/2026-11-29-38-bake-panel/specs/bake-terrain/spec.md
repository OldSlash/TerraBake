# Spec Delta

## ADDED Requirements

### Requirement: Unknown elevation source credited from the provider's listing

When a used source is missing from the table, the terrain bake SHALL NOT stop: it SHALL
credit the source from the provider's own listing of it (for Mapterhorn its coverage
index's name, producer, licence and resolution), its kind taken as bare earth and its datum
as not stated, list it after the table's sources, and say in the notice that the table of
credits has no entry for it. The source's points SHALL stay as the fetch gives them.

#### Scenario: New source in Mapterhorn

- **WHEN** the manifest names a Mapterhorn source that the table does not hold, and points
  of the box come from it
- **THEN** the bake writes the tiles, each listing that source after the table's sources
  with the name, producer and licence of Mapterhorn's listing, its credit in the
  attribution, and the notice says the table has no entry for it

## MODIFIED Requirements

### Requirement: Source kind and credit from a table

Each source used SHALL be looked up in the tool's table of elevation sources, which
gives its credit worded as its producer asks or, where the producer states no wording, as
its licence asks, its licence, its kind (bare earth or surface) and its vertical datum. The
file's `attribution` SHALL be built from the credits of the sources used, in the table's
order, a source the table lacks after them. No credit SHALL be written by hand elsewhere.

#### Scenario: Bangkok's surface model marked

- **WHEN** Bangkok's terrain comes from Mapterhorn's Copernicus GLO-30 source
- **THEN** that source's kind in the file is `surface` and the attribution carries the
  Copernicus credit as the table words it

#### Scenario: Portugal's source credited as its licence asks

- **WHEN** an area in Lisbon takes points from Mapterhorn's source `pt` (Direção-Geral do
  Território, CC BY 4.0)
- **THEN** the attribution names the producer, the licence with its link and that the
  heights were changed, as CC BY 4.0 asks

## REMOVED Requirements

### Requirement: Unknown elevation source stops the terrain bake

**Reason**: A missing entry of the table of credits never stops a bake; the source is
credited from the provider's listing instead.
**Migration**: None; a bake that stopped on such a source now writes its files.
