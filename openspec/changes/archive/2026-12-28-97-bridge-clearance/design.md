# Design

## Context

The bridge rules distinguish connected branches, parallel decks and unrelated crossings. Approach heights depend on the ground at fixed anchors.

## Goals / Non-Goals

Keep each passage clear through a crossing while preserving genuine gaps, recorded profiles and outer barriers. Work from local data, project code, synthetic tests and licensed photographs. Keep rules independent of other implementations and individual locations.

## Decisions

### Connected edges and independent spans

The viewer draws elevated forks from their deck lines. Preserve that arrangement and correct connected edges where they share a height and a mapped connection. Filling the entire fork could span a real gap. Check the space beneath the deck across both edges of the lower route, including walks. The placement rules fix the deck profile, so correct a false bump on the approach and verify the anchor remains fixed.

A parapet and the pale side of a deck are left out of sight only within the width of a line that meets the same point nearby at about the same height, so two spans that merely run side by side keep theirs. Ramps and trenches keep piers off like roads do. Where one runs along beneath a deck and no pier has room twice in a row, a frame of one or two columns and a beam stands across it; tried under every deck, frames filled streets whose photographs show single columns, so they serve ramps and underpasses alone. A deck that hangs bare for hundreds of metres is worse to the eye than a pier in a lane whose stated width is doubtful, so beyond 60 m between two supports that width gives way.

A hump or pit counts as false when both its sides are steeper than any street and lie within a short way of one another, near the end of a deck or beneath one. The decks take their anchors from the ground before that correction, so they stay to the byte.

### Independent visual acceptance

The existing comparison tool embeds photographs, captions and verdicts in one HTML file. Capture the baseline from the starting state of this change. Keep camera, data selection, image size, lighting, look and layers fixed within each pair. Include a connected ramp, parallel spans and an oblique crossing viewed from above and below. Use the page to judge connected deck edges, genuine gaps, lower passages and the approach profile against the real places.

Apply the existing photographic review method. List three to six distinct visible facts per place in advance. Reserve at least six places for the final review, counting each location once across all views. Rate each fact before and after as "yes", "partly" or "no". A place is "like" if no fact is "no" and at most one is "partly". Explain each "partly like" verdict. Reject "not like", missing evidence or a regression. Retain a rule only if a photographed example visibly improves.

## Risks / Trade-offs

A clear centre line can hide a blocked pavement edge. Inspect oblique crossings from above and below and follow the approach along the road. Use a comparable photograph when an angle or a changed layout obscures the evidence.

## Migration Plan

No file migration is required. Test each rule separately. Narrow or withdraw a failed rule and repeat the affected checks. Keep images outside git and deliver this change's own offline before/after curtain at `data/97-bridge-clearance/before-after.html`.
