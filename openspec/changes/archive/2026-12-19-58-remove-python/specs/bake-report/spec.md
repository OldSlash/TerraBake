# Spec Delta

## REMOVED Requirements

### Requirement: Python allocations traced on request

**Reason**: Python's allocation tracer leaves with the Python packages.
**Migration**: `--trace-memory` of the native baker adds the process's working-set peak
under `memory` in the report.
