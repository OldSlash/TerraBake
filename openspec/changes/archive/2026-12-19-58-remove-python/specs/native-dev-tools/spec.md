# Spec Delta

## MODIFIED Requirements

### Requirement: Developer program apart from the package

The repository SHALL build a developer program `citybake-dev` beside `citybake`. The
package of the native baker SHALL NOT hold it.

#### Scenario: Staged package

- **WHEN** the native package is staged
- **THEN** it holds no `citybake-dev` file
