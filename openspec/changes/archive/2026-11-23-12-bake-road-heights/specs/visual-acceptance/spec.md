## ADDED Requirements

### Requirement: Height items per area

With roads and rail drawn, the views SHALL show: in Tokyo, the Inner Circular Route coming
off its deck into the Chiyoda tunnel at Chidorigafuchi with no deck end in the air, the
three levels of the Edobashi junction stacked apart, and the route along Hama-rikyu Gardens
moving between tunnel, ground and deck without a step; in Osaka, the Hanshin decks at
Minatomachi coming down into their tunnel, the Yodogawa-Sagan Line at its portal, and the
Keihan Nakanoshima Line descending into its tunnel.

#### Scenario: No step at a ramp

- **WHEN** a view of a deck and its approach is judged
- **THEN** the approach rises over a visible length, with no wall-like step at the deck's
  end, or the ramp is one the report lists as made steeper

### Requirement: Views of decks and tunnels

Tokyo SHALL have the named views `chidorigafuchi-portal` and `hama-rikyu-expressway`, and
Osaka the views `minatomachi`, `yodogawa-portal` and `nakanoshima-line`, each found by a
landmark name in the fetched data as the other views are, aimed where the deck meets the
tunnel.

#### Scenario: Portal in frame

- **WHEN** the Tokyo `chidorigafuchi-portal` view is shot
- **THEN** the place where the Inner Circular Route's deck meets its tunnel lies in the
  middle third of the frame
