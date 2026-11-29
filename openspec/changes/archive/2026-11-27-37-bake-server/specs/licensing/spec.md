# Spec Delta

## ADDED Requirements

### Requirement: Commercial use in the data licence statement

`DATA-LICENSE.md` SHALL state what commercial use the baked files allow: that the tool ships
every licence and credit with the data and the product that shows the data shows the
credits where its users look for them; what ODbL allows for city files and tiles; what
each elevation licence checked allows; and what is not yet settled, naming it.

#### Scenario: Statement on commercial use

- **WHEN** `DATA-LICENSE.md` is read
- **THEN** it says that city files may go into a commercial product under ODbL's duties,
  that England's terrain may under the Open Government Licence v3.0 with its credit, and
  that Mapterhorn states no licence of its own for its tiles

### Requirement: Date of reading per elevation entry

An entry of the table of elevation credits SHALL be able to give the date its wording was
read, when it was read after the date of the table; a terrain notice SHALL give that date
beside the entry's page. A notice of sources without such a date SHALL not change.

#### Scenario: London's terrain notice

- **WHEN** the terrain of central London is baked, whose points come from `ukengland`
- **THEN** its notice gives the Environment Agency's credit and licence, the duties of the
  Open Government Licence, and the page of the wording with the date it was read

#### Scenario: Boston's terrain notice

- **WHEN** the terrain of Boston is baked again
- **THEN** its notice is the same text as before this change
