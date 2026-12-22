# Design

## Context

Read in the code:

- `raw::run` picks a raw file's row groups by their `bbox` statistics, decodes every wanted
  column in batches of 4 096 rows and then tests each row's box.
- `network::parse` calls `span_rules`, `rule_counts` and `has_link` (up to twice), and each
  parses the text of the same columns into `serde_json::Value` again.
- `network::bake` sets the heights on all segments of the chunk and its margin, on one thread.
  The report holds, for every chunk, figures of that network: its segments, crossings checked,
  decks raised, ramps that did not fit.

## Goals / Non-Goals

**Goals:**

- Less time for the segments of an ordinary bake with four workers.

**Non-Goals:**

- Less time at the price of another byte or figure.

## Decisions

### The box first

The reader gets a row filter on the four `bbox` fields with the comparisons the loop makes now,
so the other columns are decoded for the rows that pass only. The report's `rows`,
`row_groups_read` and `rows_in_groups_read` keep their meaning: the last comes from the file's
metadata, not from what was decoded. The order of the rows does not change.

A smaller row group is no substitute: `docs/fetch.md` records that groups of 8 192 and 4 096
rows did not make the reads of a large area faster.

### Each JSON column parsed once

`parse` turns the flags, levels, widths, access restrictions and connectors into values once and
hands them to the functions that read them. The counts of malformed rules keep their two
readings of a text that is not a list (one malformed entry for the count, no rule for the
spans); tests cover them before the code is touched.

### Shared reading of a batch, kept only if it pays

Chunks in work at the same time could take their segments from one reading of the batch's
region, each segment going to every chunk whose widened box it meets. Each chunk then solves
its own network as now, so bytes and figures stay. The cost is that the parsed segments of a
whole batch are held at once.

It is built after the first two parts are measured, and kept only if, on Tokyo and Osaka with
four workers, the median of five bakes falls by 10 % or more against the bake without it and
the peak grows by no more than 20 %. Otherwise it is taken out again and the figures are
written down.

### No shared solution of the heights

One network for all chunks of a batch would do the least work: Tokyo's segments transform in
2.41 s as one chunk against 5.34 s as four, on one thread. But the four chunks run side by side
with four workers, and Tokyo's whole transform, all layers, then takes 2.78 s (measured with
eight workers, four chunks). One shared network would run on one thread for nearly that long
before the other work of the segments, hold the network of a whole batch in memory, and change
the network figures the report gives for each chunk. It is not done.

## Risks / Trade-offs

- [The filter reads the box columns twice] → they are small; the measurement of the first part
  shows the balance, and a type for which it costs time keeps the old reading.
- [A row's number in an error message counts filtered rows] → the message names the feature's id
  instead.
- [Timing noise] → medians of five bakes on an otherwise idle machine; bytes decide first.
