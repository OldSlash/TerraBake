# Verification

Windows x64 passed formatting, Clippy, 27 baker tests, 68 local workflow and conformance tests, 453 viewer tests during the reader change, and strict OpenSpec validation. The source scan correctly handled a primary dataset ordered last by the writer and merged per-layer totals. Six valid publications matched 1,312 reference files. The default rejected three inconsistent notices. The opt-out allowed changed counts for one invocation and still rejected a missing notice, wrong release and damaged source table.

For each of two 100-tile Tokyo sets, compare the original checked publisher, streaming checks and the explicit opt-out in all six orders after warm-up. The median paired change for source handling was -17.3% on the base set and -14.4% with graph and extras. Full CLI wall time changed by -5.8% and -3.6% respectively. The opt-out changed overall time relative to streaming verification by +1.9% and -2.4%. File hashes matched the reference for all 42 publications including warm-up. These timings describe local runs with a warm filesystem cache.

The public network test was skipped. No distribution or clean Windows install was tested. The former Python checks are inapplicable after the Python project retirement in this working tree.
