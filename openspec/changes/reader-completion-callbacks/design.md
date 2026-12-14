## Context

The reader worker publishes immutable result bytes and release joins its thread. MapReader waits with Task.Delay and wm_poll. A sequential test of local tiles showed similar median waits for segments and full reads despite the difference in native decode times.

## Decisions

- Add a separate submission function. The existing C header allows clients to start, poll and release jobs, so changing that signature would break callers. Both paths share input copying, worker limits, decoding and storage.
- Pass a caller token and terminal state to a worker callback after result publication. The registry uses a mutex and release joins the worker. Invoke foreign code outside the registry lock and reject self-release. Consumers must tolerate completion before submission returns and keep the callback valid through release.
- Keep a static C calling convention delegate for Unity AOT and root each pending completion using a managed handle. The callback signals a TaskCompletionSource. Schedule decoding on the default task scheduler because a result may already be ready when submission returns. Avoid a waiting managed thread per native job.
- Cancel cooperatively. A cancellation request can race with submission or result delivery. Release after notification and before freeing managed state. Existing MapTile parsing owns its arrays and can outlive the job.
- Require the matching DLL for the new adapter. An older DLL lacks the completion entry point. Report that mismatch without silently restoring polling.

## Risks and verification

A native callback cannot outlive its managed domain. Document shutdown and keep Unity API access on the caller side. Exercise rapid, rejected, concurrent, damaged and cancelled reads. Compare counts before interpreting timings. Record the host and gaps in verification.
