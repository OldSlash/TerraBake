# Spec Delta

## MODIFIED Requirements

### Requirement: Validated native loads
Native loads SHALL check required coordinate and format metadata, schema, size limits and stored group ranges before returning map data. A full load SHALL verify every stored group checksum. A selective city read SHALL verify every selected group before decoding and identify its verification scope. It SHALL NOT claim that omitted payloads passed verification.

#### Scenario: Impostor
- **WHEN** a Parquet file has a map tag but lacks required columns or metadata
- **THEN** the job fails even if it has no groups

#### Scenario: Corruption in one layer
- **WHEN** a buildings payload is damaged but the directory and a requested segment layer are valid
- **THEN** reading only segments succeeds with only selected groups verified, while a buildings read and a full load fail with a group diagnostic

#### Scenario: Invalid unselected range
- **WHEN** an omitted group has an invalid range in the directory
- **THEN** a selective read fails before exposing data

## ADDED Requirements

### Requirement: Selective city access
The reader SHALL accept a local path or supplied bytes and an explicit city layer selection. Its logical reads SHALL be limited to file framing, metadata and selected group ranges, without decoding skipped layers. Results SHALL equal the corresponding full decode in file order. A known absent base layer SHALL yield an empty result. Invalid selectors SHALL fail.

#### Scenario: Read only roads and rail
- **WHEN** the same mixed tile is opened by path and by memory for segments only
- **THEN** both results match the full segment rows and a trace at the byte source contains no requests for building payloads

#### Scenario: Empty city
- **WHEN** a reader requests a known layer in a valid empty tile
- **THEN** it returns the coordinate metadata and an empty typed layer

### Requirement: Reader distribution independent of baking
A game SHALL be able to decode prepared tiles offline using a standalone reader package without the baker, DuckDB, GEOS, C++ writer libraries, Python, web panel or a service. The full toolkit SHALL retain its established commands and managed byte-load behaviour.

#### Scenario: Clean reader installation
- **WHEN** a C# test host receives only the reader distribution and representative tile files
- **THEN** it reads typed layers without finding any baker binaries or starting a network service

#### Scenario: Legacy load
- **WHEN** an existing managed client loads a valid tile using the full toolkit
- **THEN** it still receives the original file bytes after full verification

### Requirement: Typed managed results
The Unity-compatible C# API SHALL return typed metadata, integer coordinates, part offsets and roles, layer attributes and available graph or optional data asynchronously. Applications SHALL need no Parquet parser. Completed results SHALL remain usable after the job is released. Failure and cancellation SHALL release native resources without exposing partial arrays.

#### Scenario: Building with courtyard and road crossing
- **WHEN** the managed test host reads a polygon with a hole and a cut road with spans
- **THEN** its arrays preserve the reference units, vertices, ring boundaries, roles, road identifiers where present and spans even after the job is released

#### Scenario: Cancellation and recovery
- **WHEN** reads repeatedly fail or are cancelled and the same client then reads a valid tile
- **THEN** no partial result escapes, outstanding handles return to their initial count and the valid read succeeds
