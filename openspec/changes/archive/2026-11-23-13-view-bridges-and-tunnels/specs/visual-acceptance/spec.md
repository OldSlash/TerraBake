## ADDED Requirements

### Requirement: Bridge and tunnel items per area

With roads and rail drawn, the views SHALL show: in Tokyo, the Edobashi decks as shaded
bodies on piers with the two carriageways side by side, the Inner Circular Route at
Chidorigafuchi going down into a trench and a portal with the ground closed beyond it, and
no indoor footway on the streets around Tokyo Station; in Osaka, the Hanshin decks at
Minatomachi ending in a portal, the Keihan Nakanoshima Line entering its portal, and the
Dotonbori bridges as bodies.

#### Scenario: Portal seen

- **WHEN** the Tokyo `chidorigafuchi-portal` view is judged
- **THEN** a trench with walls and a dark portal is visible where the deck meets the
  tunnel, and nothing of the tunnel shows beyond it

#### Scenario: Carriageways apart

- **WHEN** the Tokyo `shuto-expressway` view is judged
- **THEN** parallel carriageways show as two decks with a gap or a shared edge, not as one
  overlapping band with ragged edges
