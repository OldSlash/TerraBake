# Spec Delta

## ADDED Requirements

### Requirement: Fields the reference baker does not bake

The reference baker SHALL read a settings file holding any `[extras]` key the native baker
knows. With a key on that it cannot bake (building names, speed limits, prohibited
transitions, operating status) it SHALL stop before reading data, naming the key and the
native baker; with every such key off it SHALL bake as it did before the keys existed.

#### Scenario: Shipped settings

- **WHEN** the reference baker bakes Kamikōchi with the shipped `bake.toml`
- **THEN** the bake finishes, and its tiles, side files, set descriptor and notice have
  the bytes of the native bake's

#### Scenario: Native-only field on

- **WHEN** `building_names = true` is set and the reference baker is run
- **THEN** it exits with code 1 naming `extras.building_names` and the native baker, and
  writes nothing

#### Scenario: Settings shown in the panel

- **WHEN** the reference server describes the bake settings
- **THEN** it lists the nine `[extras]` keys, as the native panel does
