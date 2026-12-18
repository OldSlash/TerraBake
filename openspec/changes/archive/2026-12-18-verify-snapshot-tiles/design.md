# Design

## Read the pinned identity

A swap between city files passed the existing payload checks. The manifest already records the grid, release and settings. Keep those bytes at pin time and compare the header of the same selection that will be returned. Reopening the manifest or checking a file in a separate pass would let replacements change the identity during a read.

## Preserve selective reads

The existing reader decodes a header even for an empty mask. Compare it for all masks. The manifest adds tiles, output and extras to the settings in the city header. Strip these envelope fields for comparison. Grid systems use the strip midpoint and the equator. The city payload and job result layout stay unchanged. Full archive authentication and detecting substitution by a file with identical identity are outside this check.
