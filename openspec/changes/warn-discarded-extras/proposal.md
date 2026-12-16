# Proposal

## Why

A point bake with automatic joining and tile removal can finish successfully while losing every requested optional field.

## What Changes

Warn before a destructive combination of bake options. Show a confirmation in the panel, keep CLI JSON usable and include the warning in the returned bake report.

## Capabilities

- `tile-bake` — Warn before discarding enabled tile fields

## Impact

The file format, defaults, independent join command, tile retention rules and distribution builds are out of scope.
