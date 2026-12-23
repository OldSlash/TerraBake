#pragma once
#include <stdint.h>
#include <stddef.h>
#ifdef __cplusplus
extern "C" {
#endif
uint32_t tbr_abi_version(void);
/* One city file in memory. Returns 1 for valid framing, directory and group CRCs.
 * Does not decode features or verify a tile's location in a dataset. */
int32_t tbr_verify_city(const uint8_t* data, size_t length);
/* Returns the supported optional fields, or -1 for an incompatible snapshot. */
int32_t tbr_snapshot(const uint8_t* manifest, size_t length, const uint8_t* id, size_t id_length);
/* All inputs copied before return. path selects UTF-8 paths (1) or buffers (0).
 * Layer code k uses bit k-1. Zero reads metadata. A zero handle means failure.
 * TBR_HEADER_FACTS in the mask (here, in tbr_start_notify, tbr_snapshot_read and
 * tbr_start_snapshot) appends the header facts after the result: cut anchors,
 * rows without a ground anchor and the header JSON. Without it the result is
 * unchanged. A reader older than the flag fails such a read.
 * Poll states: -1 unknown, 0 running, 1 ready, 2 error, 3 cancelled.
 * Release only terminal handles. Result layout is described in README.md. */
#define TBR_HEADER_FACTS 0x80000000u
uint64_t tbr_start(const uint8_t* input, size_t length, int32_t path, uint32_t mask,
                   const uint8_t* extras, size_t extra_length, uint32_t fields);
/* Same inputs and handle as tbr_start. notify is required. A zero return
 * schedules no callback. Otherwise the worker calls notify exactly once
 * after publishing status 1, 2 or 3, possibly before submission returns.
 * Keep notify and context valid until tbr_release returns. Signal and return
 * normally. Release on another thread, which joins the worker. A release
 * attempted on the callback's own worker returns 0 and retains the handle. */
typedef void (*tbr_completion)(uintptr_t context, int32_t status);
/* Open once per snapshot. The UTF-8 folder ends in the ID. Inputs are borrowed
 * until return. Pass flags=0 for verified reads. For trusted local data only,
 * TBR_SKIP_TILE_IDENTITY skips comparison with the pinned city header settings.
 * Zero means failure. On success available receives the optional field mask. */
#define TBR_SKIP_TILE_IDENTITY 1u
uint64_t tbr_snapshot_open(const uint8_t* folder, size_t length,
                           const uint8_t* manifest, size_t manifest_length,
                           uint32_t flags, uint32_t* available);
/* Returns a normal job handle. The worker keeps the snapshot alive independently.
 * grid=0 for point sets, grid=1 with a strip number. NULL notify enables polling. */
uint64_t tbr_snapshot_read(uint64_t snapshot, int32_t grid, int32_t strip,
                           int32_t i, int32_t j, uint32_t layers, uint32_t fields,
                           tbr_completion notify, uintptr_t context);
/* Returns 1 on close, -1 for an unknown or closed handle. Release jobs separately. */
int32_t tbr_snapshot_release(uint64_t snapshot);
/* UTF-8 folder ends in the dataset ID. Pass the original manifest bytes.
 * grid=0 for a point set, grid=1 for a strip. NULL notify enables polling. */
uint64_t tbr_start_snapshot(const uint8_t* folder, size_t length,
                            const uint8_t* manifest, size_t manifest_length,
                            int32_t grid, int32_t strip, int32_t i, int32_t j,
                            uint32_t layers, uint32_t fields, tbr_completion notify, uintptr_t context);
uint64_t tbr_start_notify(const uint8_t* input, size_t length, int32_t path, uint32_t mask,
                          const uint8_t* extras, size_t extra_length, uint32_t fields,
                          tbr_completion notify, uintptr_t context);
int32_t tbr_poll(uint64_t id);
int32_t tbr_cancel(uint64_t id);
uint64_t tbr_size(uint64_t id);
size_t tbr_copy(uint64_t id, uint64_t offset, uint8_t* dst, size_t capacity);
int32_t tbr_release(uint64_t id);
#ifdef __cplusplus
}
#endif
