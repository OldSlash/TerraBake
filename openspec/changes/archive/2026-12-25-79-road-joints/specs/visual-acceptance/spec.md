# Spec Delta

## ADDED Requirements

### Requirement: Joints judged near by

Where roads and rail are drawn, joints SHALL be judged from near by in each test area: end to end at
an angle, side street into street, fork, change of width, deck into deck, deck into ramp, walk into
road, walk into deck, rail into its bridge, and a joint on a slope.

#### Scenario: Kind of joint missing in an area

- **WHEN** an area has no joint of one kind
- **THEN** the record says so in place of a verdict

### Requirement: Before and after under a curtain

A change that alters the picture SHALL give the owner one page in HTML that shows, view by view, the
picture before and the picture after in the same place, with a curtain that is drawn across by mouse,
finger and keyboard. The page SHALL open from the disk without a server and without the network, and
SHALL stay out of git.

#### Scenario: Owner compares a joint

- **WHEN** the owner opens the page and draws the curtain over a view
- **THEN** the left of the curtain shows the picture before, the right the picture after, both of the
  same camera and size, with the name of the view

#### Scenario: Only the page stays

- **WHEN** the page is made
- **THEN** the pictures are inside it, and all others made on the way are deleted
