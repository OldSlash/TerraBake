# Spec Delta

## MODIFIED Requirements

### Requirement: Panel only with the bake server

The viewer SHALL offer the panel only when `GET /api/info` of its own server answers as
`citybake serve` does. Under any other server the page SHALL work as before and offer no
panel, and `?bake=1` SHALL show a message that baking needs `citybake serve`.

#### Scenario: Served by the standard server

- **WHEN** the repository is served by a static file server without `/api/` and the viewer
  is opened
- **THEN** the folder list shows no bake button, and `?bake=1` shows the message naming
  `citybake serve`

#### Scenario: Served by the bake server

- **WHEN** the repository is served by `citybake serve` and the viewer is opened
- **THEN** the folder list shows the bake button
