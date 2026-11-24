## MODIFIED Requirements

### Requirement: Dependency licences stay within the allowed list

A test SHALL read the licence of every installed package and fail, naming the package and
its licence, when the licence is not one of MIT, MIT-CMU, Apache-2.0, BSD-2-Clause,
BSD-3-Clause, 0BSD, ISC, Zlib, CC0-1.0 or PSF-2.0, or when a package is installed that the
recorded dependency list does not name.

#### Scenario: A copyleft package is caught

- **WHEN** the licence check is given a package whose licence is MPL-2.0
- **THEN** the check fails and names that package and its licence

#### Scenario: An unlisted package is caught

- **WHEN** a package that the recorded dependency list does not name is installed
- **THEN** the check fails and names the package

#### Scenario: The image decoder passes

- **WHEN** the licence check reads Pillow's licence, MIT-CMU
- **THEN** the check passes for Pillow

## ADDED Requirements

### Requirement: Libraries inside the image decoder listed

The recorded list SHALL name every library bundled in the installed Pillow wheel, read
from the licence file the wheel ships, each with its licence and why it is accepted; a
library offered only under a copyleft licence SHALL fail the check.

#### Scenario: Bundled libraries listed

- **WHEN** the recorded list is compared with the libraries named in Pillow's bundled
  licence file
- **THEN** every one of them is in the list with a licence that is allowed or accepted
  with a reason
