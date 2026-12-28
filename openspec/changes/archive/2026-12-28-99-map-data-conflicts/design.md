# Design

## Context

The bake labels building heights by source. Inferred widths, generated supports and mapped buildings may overlap in plan while occupying different levels.

## Goals / Non-Goals

Identify demonstrably wrong assumptions without replacing measured values, removing mapped features or changing the stored height chain. Work from local data, project code, synthetic tests and licensed photographs. Keep rules independent of other implementations and individual locations.

## Decisions

### Evidence for a correction

The building rules give recorded height and floor count precedence over defaults. Hide known heights in a sample, compare nearby estimates and the fallback against the withheld values, then check photographs. Use the result as a diagnostic only. For a collision, compare the fetched feature, baked values and visible levels. Correct a proven conversion fault in the Rust bake. If the source and bake agree, test the inferred width or support first. Keep a plausible passage or uncertain outline intact.

### Independent visual acceptance

The existing comparison tool embeds photographs, captions and verdicts in one HTML file. Capture the baseline from the starting state of this change. Keep camera, data selection, image size, lighting, look and layers fixed within each pair. Include a suspected height outlier, a real covered passage and a building close to a bridge. Use the page to judge relative heights, building outlines and open passages at each level against the real places.

Apply the existing photographic review method. List three to six distinct visible facts per place in advance. Reserve at least six places for the final review, counting each location once across all views. Rate each fact before and after as "yes", "partly" or "no". A place is "like" if no fact is "no" and at most one is "partly". Explain each "partly like" verdict. Reject "not like", missing evidence or a regression. Retain a rule only if a photographed example visibly improves.

## Risks / Trade-offs

Similar footprints can have different heights. Record failures of the estimate. A photograph from another period may show a different building, so verify landmarks and leave incompatible evidence unverified. Use a comparable photograph when an angle or a changed layout obscures the evidence.

## Migration Plan

No file migration is required. Test each rule separately. Narrow or withdraw a failed rule and repeat the affected checks. Keep images outside git and deliver this change's own offline before/after curtain at `data/99-map-data-conflicts/before-after.html`.
