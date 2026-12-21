# Spec Delta

## MODIFIED Requirements

### Requirement: Our own functions on the way to a file

Every sine, cosine, tangent, arctangent, arcsine, exponent, logarithm, hyperbolic function
or inverse hyperbolic function whose result reaches a baked file SHALL be the project's
own, computed with IEEE 754 addition, subtraction, multiplication, division and square
root only, with fixed argument reduction and a fixed order of operations. Norms SHALL be
the square root of the sum of squares. Constants of the area SHALL be computed the same
way.

#### Scenario: Pinned bits

- **WHEN** the tests evaluate each of these functions and the forward and inverse
  projection on their fixed set of seeded inputs
- **THEN** the bit patterns of the results equal those recorded in the tests, on Windows
  and on Linux

#### Scenario: No library function in the bake path

- **WHEN** a Rust module of the native baker that writes or computes what a baked file
  holds calls a trigonometric, hyperbolic, exponential or logarithmic method of `f64`,
  `hypot` or `powf`
- **THEN** the test that reads those modules fails, naming the module and the line

#### Scenario: Close to the system's own

- **WHEN** each of our functions is compared with the Rust standard library's `f64`
  function on seeded inputs over the range the bake uses it in
- **THEN** no result differs by more than 4 units in the last place
