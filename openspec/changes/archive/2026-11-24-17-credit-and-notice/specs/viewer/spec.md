# Spec Delta

## MODIFIED Requirements

### Requirement: Credit and file identity on screen

The viewer SHALL keep the credit line from the file's header, "Data: ODbL" with a link to
the licence, and the SHA-256 of the loaded file one click away: a button in the
bottom-right corner shows and hides them, and they cover no part of the map until it is
pressed. In screenshot mode (`?still=1`) the viewer SHALL show them in a strip at the
bottom of the page without a click, and SHALL not show the button.

#### Scenario: Credit behind the button

- **WHEN** any file is shown without `?still=1`
- **THEN** no credit strip covers the map, the button is visible in the bottom-right
  corner, and pressing it shows the attribution line, the licence link and the file's
  SHA-256; pressing it again hides them

#### Scenario: Credit visible

- **WHEN** any file is shown with `?still=1`
- **THEN** its attribution line and the licence link are visible at the bottom of the
  page, the file's SHA-256 is shown beside them, and the button is not shown
