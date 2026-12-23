#ifndef TERRABAKE_NATIVE_H
#define TERRABAKE_NATIVE_H
#include <stdint.h>
#include <stddef.h>
#ifdef __cplusplus
extern "C" {
#endif
enum tb_state { TB_INVALID=-1, TB_RUNNING=0, TB_READY=1, TB_FAILED=2, TB_CANCELLED=3 };
uint32_t tb_abi_version(void);
/* UTF-8 argv without program name, NUL separated, final NUL optional.
   Copied before return. Zero means invalid input length or unavailable worker.
   At most 32 live handles, 4 running jobs and 1 active writer per DLL. A writer
   is any command but load, dump, stats, inspect and serve, which run beside it. */
uint64_t tb_start(const uint8_t *args, size_t len);
int32_t tb_poll(uint64_t job);
/* Cooperative. A bake that has reached publication can still succeed. */
int32_t tb_cancel(uint64_t job);
/* All CLI commands are available. Results are Parquet for load, UTF-8 text
   for dump, JSON for reports or UTF-8 diagnostics on error. Copy returns the
   bytes written. Stop a long-running serve request with tb_cancel. */
uint64_t tb_size(uint64_t job);
size_t tb_copy(uint64_t job, uint64_t offset, uint8_t *dst, size_t capacity);
/* TB_RUNNING retains ownership. Release every terminal job before unloading. */
int32_t tb_release(uint64_t job);
#ifdef __cplusplus
}
#endif
#endif
