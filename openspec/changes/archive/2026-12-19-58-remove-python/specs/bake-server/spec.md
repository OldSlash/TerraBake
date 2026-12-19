# Spec Delta

## MODIFIED Requirements

### Requirement: Files served as the standard server serves them

Outside `/api/`, the server SHALL answer every request as a static file server at the
repository root: a file's bytes, a folder's listing as an HTML page with one link per entry,
the form the viewer reads, and 404 for a path that does not exist, so that the viewer works
the same under it and under any static file server.

#### Scenario: Folder listing

- **WHEN** `/data/baked/` is asked of the server
- **THEN** its listing links every file and folder in `data/baked/`, and the viewer lists
  the maps among them

#### Scenario: Screenshots unchanged

- **WHEN** every named view is shot with the page served by `citybake serve` and compared
  with the accepted pictures of the last change that drew them
- **THEN** no pixel differs
