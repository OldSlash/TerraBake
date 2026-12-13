## ADDED Requirements

### Requirement: World overview editing
The panel SHALL start world mode with the default land selection. It SHALL allow filling the whole Earth, clearing, restoring the preset, painting or erasing continuous regions with a resizable brush, and editing individual tiles at detail scale. Selection operations SHALL preserve the camera. The user SHALL be able to set the tile edge independently of the brush width.

#### Scenario: Overview stroke
- **WHEN** the operator clears and paints a broad area with the world in view
- **THEN** the stroke visibly selects that area at the same zoom and centre and is retained on zooming in

#### Scenario: Subtract a region
- **WHEN** the operator fills the whole Earth and uses the eraser
- **THEN** the erased region is visibly omitted and the rest stays selected

#### Scenario: Change physical size
- **WHEN** the operator changes tile size
- **THEN** the indicated grid and bake request use the selected physical edge and the overview selection is retained
