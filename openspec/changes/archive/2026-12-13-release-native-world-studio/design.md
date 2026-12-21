# Design

## Context

The desktop entry point spawns Edge after starting HTTP. A successful spawn says nothing about the page becoming usable. In the panel, a distant grid returns a zoom flag, and a local job serializes each address into its own step. The existing world workflow already supports incremental steps and checks for usable output and storage.

## Goals / Non-Goals

Verify the path from a cold launch to a usable map without opening a visible test window. Scale the selection independently from the strip grid. Keep point mode and the existing viewer. Do not change the city data format or implement a new renderer.

## Decisions

- Use a Rust host with the Windows webview, reusing panel logic. The old launch path and the reported first-launch failure show why a separate browser process is unsuitable. The installed webview keeps the runtime out of the archive. Keep build products in a dedicated release path and isolate desktop dependencies from the CLI.
- Use the planner's geographic cell model at overview scale. Sending individual projected addresses for the whole world would exceed the existing local request bound. Represent geographic selection compactly and apply exact tile overrides at detail scale. Reserve zoom for navigation. Let size changes select distinct output grids so that the existing set consistency check remains effective.
- Use the real Natural Earth outlines identified by the world settings for the initial coverage. The previous exclusion list names Iraq. Update the preset to exclude Iran and keep border cells with included land.
- Route large selections through bounded native work in the existing serial queue. The planner already verifies output before resuming and estimates piece downloads. Keep compact history, guard disk space, show progress and require an explicit decision before a costly job.

## Risks / Trade-offs

- Coastline and border coverage depends on geographic cell resolution. Show that resolution and retain fine tile edits.
- Very large jobs may need substantial disk and traffic. Separate planning from acquisition and preserve completed work on cancellation.
- A system WebView2 runtime is required. Surface initialization failures and test the packaged application with an isolated profile.

## Migration Plan

Extract the new client into its own directory. Leave older data intact, retain the local service for automation and support opening compatible outputs with the existing reader.
