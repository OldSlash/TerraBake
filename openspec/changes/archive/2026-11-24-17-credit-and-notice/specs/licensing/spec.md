# Spec Delta

## MODIFIED Requirements

### Requirement: Data licence statement

`DATA-LICENSE.md` SHALL state that the code is under the code licence, that every file
the tool bakes from Overture Maps data is a database under ODbL 1.0 carrying the credits
of its sources, and that the repository holds no map data. It SHALL also state that a
city file is never encrypted or locked and is handed on with its notice next to it, the
file itself being the copy that ODbL's share-alike asks to be offered, and where a map
drawn from a baked file is credited when shown to other people.

#### Scenario: Statement complete

- **WHEN** `DATA-LICENSE.md` is read
- **THEN** it names ODbL 1.0 with its link, says that the credit line of each baked file
  is built from the data's own sources, and says that no map data is in the repository

#### Scenario: Open files and where credit goes

- **WHEN** `DATA-LICENSE.md` is read
- **THEN** it says that city files are never encrypted or locked, that whoever hands one
  on hands it on open with its notice, that the file itself is then the copy share-alike
  asks to be offered, that a shown map is credited where its viewers look for credits (a
  corner of the map, a start or credits screen, a menu), and that a map shown without the
  file (a video, a stream, a page drawn on a server) comes with an offer of the file
