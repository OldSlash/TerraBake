# Tokyo preview measurements

Windows x64 release builds, local Overture extract 2026-11-18.0, point selection of 100 one-kilometre tiles. Runs use the named Tokyo area. Decimal MB are bytes divided by 1,000,000. These observations describe one machine and one input. Network download, terrain, joined files and external ZIP extraction are excluded.

## Verification

| Timed operation | full | fast | crc |
| --- | ---: | ---: | ---: |
| Base bake output validation, seconds | 0.632 | 0.272 | 0.107 |
| Base bake total in report, seconds | 7.155 | 6.694 | 6.487 |
| Publish base, seconds | 2.800 | 2.399 | 2.182 |
| Publish with graph and all nine fields, seconds | 4.710 | 3.773 | 3.473 |

The base bake used eight workers and one run per setting, in table order. The two bake rows come from `seconds.validate_output` and `seconds.total`. Do not infer a precise end-to-end speedup from those single runs. Publication figures are median wall times for six runs per mode, after one warm-up per mode. The order rotated between runs. Timings include process startup, copying files into new local snapshot directories and credit checks. The last publication in each mode had identical component bytes and notices within a configuration. The snapshot IDs differ.

The base snapshot occupies 9,854,112 bytes, including 8,740,546 bytes of city Parquet. The all-fields snapshot with road graph occupies 23,398,849 bytes. This comparison includes the graph and the original five fields.

The packaged C ABI verified the 100 preloaded city buffers in **15.29 ms** (median of 31 passes after one warm-up, 14.29–17.48 ms range, one call per file, including the wrapper copy). This excludes disk reads, source files, optional companions, manifest validation and feature decoding. It measures city integrity checks. Normal selective reads already verify their selected payloads.

## Additional fields

| Field | Distinct source IDs with data | Populated tile rows | Compressed group bytes in combined bake | All companion bytes if selected alone |
| --- | ---: | ---: | ---: | ---: |
| Building names | 15,656 | 15,656 | 235,252 | 444,697 |
| Speed limits | 8,831 | 9,669 | 262,952 | 438,914 |
| Prohibited transitions | 442 | 464 | 295,696 | 699,818 |
| Operating status | 1,835 | 1,835 | 185,292 | 466,240 |

The group column sums stored lengths from each companion directory. The final column sums actual `*.extras.parquet` file lengths in independent single-field bakes, including headers, Parquet metadata and row directories. Those files share metadata when fields are combined. The individual file sizes cannot be added to estimate a combined bake. All field bakes in this table enabled the road graph. The four extra groups together occupy **979,192 bytes** before counting shared metadata.

The audit matched final rows to raw IDs using bake ID tables and compared nested source values across 221,782 building rows, 78,676 segment rows and 177,680 places. Split segments explain the difference between distinct IDs and populated rows. Place statuses comprise 1,828 open, six temporarily closed and one permanently closed. The remaining 175,845 are unknown. Encoding an unknown as null reduced the combined bake's status group from 5,248,894 bytes to 185,292. The packaged CLI independently baked and published each new field. Decoded binary JSON payloads matched the combined bake byte for byte in all 400 comparisons.
