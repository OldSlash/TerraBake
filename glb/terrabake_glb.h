/* terrabake_glb.dll: a GLB (the one-file form of glTF 2.0) made from the bytes of a city file
 * and, if wanted, of the terrain file beside it. It needs no other library, file or network. */
#pragma once
#include <stdint.h>
#include <stddef.h>
#ifdef __cplusplus
extern "C" {
#endif
uint32_t tbg_abi_version(void);

/* The flags of tbg_start. A flag the library does not know ends the job with a message. */
#define TBG_SMALL 1u          /* places in 16 bits; a program needs KHR_mesh_quantization */
#define TBG_TEMPLATE_TREES 2u /* the template trees of forests, which no file stores */
#define TBG_SHAPES_ONLY 4u    /* without the city file and the terrain file inside */
#define TBG_EDITABLE 8u       /* a separate named mesh per visible feature */
/* One of the viewer's looks in the file's own materials, for the plain one; both at once end the job. */
#define TBG_NATURAL 16u       /* daylight: windows, lane lines, rock, foliage */
#define TBG_MODEL 32u         /* an architectural model of card and wood */

/* What a job gives, by tbg_size and tbg_copy. A part a job does not have has no bytes: the
 * message is there only after a failure or a cancel, all others only after status 1. All texts
 * are UTF-8 without an end mark. Notice k (from 0) is there while its name has bytes. */
#define TBG_GLB 0u
#define TBG_REPORT 1u  /* JSON: what was drawn and left out, by layer */
#define TBG_MESSAGE 2u /* why there is no GLB */
#define TBG_NOTICE_NAME(k) (16u + 2u * (k)) /* "NOTICE.txt", "terrain.NOTICE.txt" */
#define TBG_NOTICE_TEXT(k) (17u + 2u * (k))

/* The worker calls it exactly once for a started job, after its status 1, 2 or 3 can be read,
 * possibly before tbg_start returns. Signal and return; release the job on another thread. */
typedef void (*tbg_completion)(uintptr_t context, int32_t status);

/* Starts an export and returns its handle, or 0 (no city file, or 4 jobs running, or 32 not
 * released), and then notify is never called. Both files are copied before the return. terrain
 * may be NULL with a length of 0. threads is how many the export uses, 0 for one per processor;
 * the GLB does not depend on it. notify may be NULL: then poll. Keep notify and context valid
 * until tbg_release has returned 1. */
uint64_t tbg_start(const uint8_t* city, size_t city_length,
                   const uint8_t* terrain, size_t terrain_length,
                   uint32_t flags, uint32_t threads,
                   tbg_completion notify, uintptr_t context);
/* The status: -1 unknown handle, 0 running, 1 ready, 2 failed, 3 cancelled. */
int32_t tbg_poll(uint64_t id);
/* Asks the job to end, which takes it a moment. Returns the status at the call. */
int32_t tbg_cancel(uint64_t id);
/* The bytes of a part; 0 while the job runs. */
uint64_t tbg_size(uint64_t id, uint32_t part);
/* Copies at most capacity bytes of a part from offset on, returns how many. */
size_t tbg_copy(uint64_t id, uint32_t part, uint64_t offset, uint8_t* dst, size_t capacity);
/* Frees an ended job and returns 1; 0 while it runs or from within notify; -1 unknown handle.
 * Release every job before the library is unloaded. */
int32_t tbg_release(uint64_t id);
#ifdef __cplusplus
}
#endif
