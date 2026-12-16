# Proposal

## Why

The managed reader copies and parses the original manifest for every pinned tile. Identity mismatches are discovered after decoding the requested city groups.

## What Changes

- Pin one parsed snapshot in the native reader and expose it to C and C#.
- Check identity immediately after decoding the city directory. Keep verification on by default and expose an explicit per-snapshot opt-out for trusted local datasets.
- Keep the existing one-shot C entry points and loose reads.

## Capabilities

- `map-publication` — Reuse a pinned snapshot for selective reads

## Impact

Affects the standalone reader, public C header and managed adapter. Changes to tile bytes, release packaging, the viewer and publication are outside this change.
