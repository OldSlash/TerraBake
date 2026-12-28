# Design

## Context

The placement rules use different height references for measured and assumed heights. A stepped footprint can have exposed ground contact at several levels.

## Goals / Non-Goals

Keep the base legible and the sections joined while preserving the existing height reference, roof clearance and footprint. Work from local data, project code, synthetic tests and licensed photographs. Keep rules independent of other implementations and individual locations.

## Decisions

### Visible depth and occupied height

The hill rules require the roof to clear the high side and the base to reach the low side. Distinguish the depth added for ground contact from the wall carrying floors. Photographs of hillside houses show a blank base less than a storey high; where the slope leaves room for more, the low side has a storey more, with windows. So the added depth is filled with whole storeys from the roof down, and only the rest is the base. A wholly blank depth was tried first and made walls of 5 to 9 m where the photographs have windows. Preserve existing decisions about when to step a building. Inspect each step across the original outline, including interior rings. Independent adjustments to the sections can leave gaps or duplicate walls.

### Independent visual acceptance

The existing comparison tool embeds photographs, captions and verdicts in one HTML file. Capture the baseline from the starting state of this change. Keep camera, data selection, image size, lighting, look and layers fixed within each pair. Include a downhill facade, a stepped building, an uphill frontage and a level-ground control. Use the page to judge ground contact, occupied floors, roof steps and continuity around courtyards against the real places.

Apply the existing photographic review method. List three to six distinct visible facts per place in advance. Reserve at least six places for the final review, counting each location once across all views. Rate each fact before and after as "yes", "partly" or "no". A place is "like" if no fact is "no" and at most one is "partly". Explain each "partly like" verdict. Reject "not like", missing evidence or a regression. Retain a rule only if a photographed example visibly improves.

## Risks / Trade-offs

A convincing downhill view can hide a buried frontage uphill. Inspect both sides, a narrow stepped building and a control on flat ground. Use a comparable photograph when an angle or a changed layout obscures the evidence.

## Migration Plan

No file migration is required. Test each rule separately. Narrow or withdraw a failed rule and repeat the affected checks. Keep images outside git and deliver this change's own offline before/after curtain at `data/98-buildings-on-slopes/before-after.html`.
