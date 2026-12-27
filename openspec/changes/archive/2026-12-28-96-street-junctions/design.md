# Design

## Context

A street has several visible boundaries. Road junctions, optional markings and the paint in the surface material can disagree about where an opening begins.

## Goals / Non-Goals

Give the road, its paint and its walks consistent openings. Keep existing connections and true changes of level. Work from local data, project code, synthetic tests and licensed photographs. Keep rules independent of other implementations and individual locations.

## Decisions

### Street openings on sloping ground

The drawing rules preserve through lines at shallow forks and keep crossings at different heights separate. Use the visible paved area at the street's own level for both sources of paint. Check a change of width at the outer edges and preserve the inside of a hairpin. At a sloping entrance check the full mouth against the receiving road. A match at the centre can leave a step at either end.

### Independent visual acceptance

The existing comparison tool embeds photographs, captions and verdicts in one HTML file. Capture the baseline from the starting state of this change. Keep camera, data selection, image size, lighting, look and layers fixed within each pair. Include a sloping street entrance, a bend and a junction with a genuine island. Use the page to judge street mouths, kerbs, paint and boundaries of real islands against the real places.

Apply the existing photographic review method. List three to six distinct visible facts per place in advance. Reserve at least six places for the final review, counting each location once across all views. Rate each fact before and after as "yes", "partly" or "no". A place is "like" if no fact is "no" and at most one is "partly". Explain each "partly like" verdict. Reject "not like", missing evidence or a regression. Retain a rule only if a photographed example visibly improves.

## Risks / Trade-offs

Rounding an awkward corner may cover an actual planted island. Compare its outline with the photograph and inspect the same crossing with markings on and off. Use a comparable photograph when an angle or a changed layout obscures the evidence.

## Migration Plan

No file migration is required. Test each rule separately. Narrow or withdraw a failed rule and repeat the affected checks. Keep images outside git and deliver this change's own offline before/after curtain at `data/96-street-junctions/before-after.html`.
