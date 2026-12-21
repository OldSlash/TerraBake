# Proposal

## Why

A copied publication can contain a valid city file from another location. A pinned read must identify the requested tile before returning it.

## What Changes

Bind each pinned read to the original manifest and validate the address, coordinate system, source release, units and effective city settings. Share the check across Rust, C and C#.

## Capabilities

- `map-publication` — Verify tile identity on pinned reads

## Impact

Add a native entry point for pinned reads. Changes to loose reads, dataset formats, rendering, packaging and release versions are out of scope.
