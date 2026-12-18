## ADDED Requirements

### Requirement: Standalone reader completion notification
The reader DLL SHALL support optional callback submission in the C interface and preserve the original polling functions, status values and result layout. Each accepted callback job SHALL issue exactly one notification, counted from submission through release, with the caller token and the published terminal status. Rejected submissions SHALL produce no notification.

#### Scenario: Early completion
- **WHEN** a reader job finishes before its submission returns
- **THEN** the caller can observe its notification and retrieve its complete result using the returned handle

#### Scenario: Error and cancellation
- **WHEN** a worker fails or observes cancellation
- **THEN** the notification carries the corresponding terminal state and release waits for the callback to finish

#### Scenario: Existing native caller
- **WHEN** a native application submits a job through wm_start
- **THEN** it can poll, copy the result and release the job as before

### Requirement: Unity task completion
The C# adapter SHALL call the standalone reader DLL directly and provide typed asynchronous reads without periodic polling, spinning or blocking the Unity thread on worker completion. It SHALL retain callback state through completion, prevent inline user continuations on the native callback and release jobs on success, error and cancellation.

#### Scenario: Unity consumes a tile
- **WHEN** a caller awaits a selected read from a path, supplied bytes or a pinned snapshot
- **THEN** the resulting managed tile retains its selected geometry and requested optional fields after native release

#### Scenario: Cancellation and recovery
- **WHEN** the caller cancels a pending read or a read fails
- **THEN** the task reports cancellation or failure without a partial tile and subsequent reads can use the released capacity
