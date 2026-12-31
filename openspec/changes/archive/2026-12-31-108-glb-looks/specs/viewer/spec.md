## MODIFIED Requirements

### Requirement: Shapes of a GLB

With `&shapes=1`, and for a GLB without the files it was made from, the viewer SHALL draw the shapes in it as other
programs see them, with the camera, the named views of its area and the switches of its layers. A layer of the ground
that is switched off SHALL be painted as bare ground, since nothing lies under it. A GLB of another origin SHALL be
drawn as it is, without the views and switches it cannot give.

#### Scenario: Exported map

- **WHEN** the GLB of a test area is opened with `&shapes=1` and `&view=` naming one of the area's views
- **THEN** the page reaches the ready mark, shows that view, and its layer switches hide and show the
  layers

## ADDED Requirements

### Requirement: Look of the shapes of a GLB

The shapes of a GLB that was exported in a look SHALL be drawn with the materials and textures of the file, those of a GLB that names no look in the plain look.

#### Scenario: Exported map with a look

- **WHEN** the GLB of a test area in the natural look is opened with `&shapes=1`
- **THEN** its houses show the windows and its roads the lane lines that the file holds
