# Spec Delta

## ADDED Requirements

### Requirement: Road and rail items per area

With roads and rail drawn, the views SHALL show: in Bangkok, the river bridges and Rama
VIII Bridge raised as continuous decks, the elevated rail above Sukhumvit Road, stacked
expressway lanes; in Tokyo, the rail hub with underground lines not drawn and the
expressway raised and stacked; in Osaka, the bridges of Nakanoshima and Dotonbori raised;
in Kamikōchi, trails as thin ribbons and Kappa Bridge raised; in Boston, the Charles
River bridges raised.

#### Scenario: Bridge deck continuous

- **WHEN** the Bangkok `rama8-bridge` view is judged
- **THEN** the bridge is one raised deck from bank to bank with no gap or step at its
  span ends

#### Scenario: Tunnel hidden

- **WHEN** the Tokyo `tokyo-station` view is judged
- **THEN** lines known to run underground there are not drawn

### Requirement: Roads between buildings

With buildings and roads drawn, ribbons SHALL run between buildings, not through them,
except where a bridge, tunnel or passage explains it.

#### Scenario: Road through a block

- **WHEN** a ground-level road runs through the middle of buildings with no bridge,
  tunnel or passage
- **THEN** the view fails "layers lining up"
