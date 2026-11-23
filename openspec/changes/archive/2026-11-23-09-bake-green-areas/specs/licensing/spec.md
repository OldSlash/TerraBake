# Spec Delta

## ADDED Requirements

### Requirement: Land cover credit

When a city file holds features from Overture's land cover data, its attribution SHALL
include that dataset's own credit as the attribution table words it: ESA WorldCover under
CC BY 4.0, naming the Copernicus Sentinel data it was made from.

#### Scenario: Forest from land cover

- **WHEN** an area's forest comes from `land_cover`
- **THEN** the file's attribution line and its notice file both carry the ESA WorldCover
  credit
