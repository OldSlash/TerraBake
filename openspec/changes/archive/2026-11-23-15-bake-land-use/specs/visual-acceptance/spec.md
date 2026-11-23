## ADDED Requirements

### Requirement: Land use items per area

With land use drawn, the views SHALL show: in Tokyo, Aoyama Cemetery in the cemetery colour
with the school grounds and pitches around it in theirs; in Osaka, the baseball ground in
Osaka Castle Park in the sport colour, and the parking and industrial land the data holds
in the `west-waterfront` view in theirs. No template tree SHALL stand on a pitch,
playground, plaza or parking lot, and land use SHALL NOT cover water.

#### Scenario: Cemetery by its colour

- **WHEN** the Tokyo `aoyama` view is judged
- **THEN** the cemetery shows in its own colour, apart from the parks and schools around it

### Requirement: View of land use

Tokyo SHALL have the named view `aoyama`, centred on Aoyama Cemetery, found by its name in
the fetched data as the other views are.

#### Scenario: Cemetery in frame

- **WHEN** the Tokyo `aoyama` view is shot
- **THEN** the cemetery lies in the middle third of the frame
