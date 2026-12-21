#ifndef CITYBAKE_NATIVE_H
#define CITYBAKE_NATIVE_H
#include <stdint.h>
#include <stddef.h>
#ifdef __cplusplus
extern "C" {
#endif
enum cb_state { CB_INVALID=-1, CB_RUNNING=0, CB_READY=1, CB_FAILED=2, CB_CANCELLED=3 };
uint32_t cb_abi_version(void);
/* UTF-8 argv without program name, NUL separated, final NUL optional.
   Copied before return. Zero means invalid input length or unavailable worker.
   At most 32 live handles, 4 running jobs and 1 active writer per DLL. A writer
   is any command but load, dump, stats, inspect and serve, which run beside it. */
uint64_t cb_start(const uint8_t *args, size_t len);
int32_t cb_poll(uint64_t job);
/* Cooperative. A bake that has reached publication can still succeed. */
int32_t cb_cancel(uint64_t job);
/* All CLI commands are available. Results are Parquet for load, UTF-8 text
   for dump, JSON for reports or UTF-8 diagnostics on error. Copy returns the
   bytes written. Stop a long-running serve request with cb_cancel. */
uint64_t cb_size(uint64_t job);
size_t cb_copy(uint64_t job, uint64_t offset, uint8_t *dst, size_t capacity);
/* CB_RUNNING retains ownership. Release every terminal job before unloading. */
int32_t cb_release(uint64_t job);
#ifdef __cplusplus
}
#endif
#endif
