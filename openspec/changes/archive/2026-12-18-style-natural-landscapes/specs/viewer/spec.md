# Viewer changes

## ADDED Requirements

### Requirement: Optional landscape styling
The viewer SHALL allow independent control of terrain shading, water detail, and tree instances through the interactive view and its URL. The additional terrain and water shading SHALL default to off. The viewer SHALL preserve the geometry, layers, camera and on-demand rendering when styles change.

#### Scenario: Mountain relief
- **WHEN** relief detail is selected on terrain with green polygons
- **THEN** rock, vegetation and high-altitude colours follow the surface consistently across ground and vegetation meshes

#### Scenario: River shading
- **WHEN** water detail is enabled without shadows
- **THEN** visible water areas and lines have view-dependent highlights with no continuous drawing at rest

#### Scenario: Reduced rendering cost
- **WHEN** tree instances and new shading are disabled
- **THEN** the map uses the ordinary flat materials and skips instance construction on load and window changes

#### Scenario: Replacing a window
- **WHEN** navigation loads new map tiles
- **THEN** the chosen styles and tree visibility apply to the replacement meshes
