# Design

## Source of truth

A swap between Tokyo and Boston retained the release text while changing the dataset credits. Use the staged source tables already needed for validation and the same deterministic credit functions as the baker. Reconcile them with the embedded header and the working notice before the atomic rename. Count source rows in tile order with bounded per-tile memory.

## Area and grid scope

A point notice lists counts, whereas a working grid can contain earlier releases and unselected datasets. Verify a grid notice against the cumulative descriptor and emit credits for the staged subset. Keep the optional Places source checks separate because those records have their own attribution.
