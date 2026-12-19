# Acceptance of 57-rust-test-suite

Measured on this machine (Windows 11, the release build of the workspace).

## 1. Branch and crate

| Check | Result |
|---|---|
| 1.1 branch | `change/57-rust-test-suite` from `feature/python-to-rust` at `31288b5`; `git status`: only the untracked changes 57 to 60 |
| `Cargo.lock` | +1 entry, `citybake-devkit`; no other line changes; every devkit dependency at its locked version |
| `cargo build --workspace --locked --release` | both programs built, `citybake-rs.exe` and `citybake-dev.exe` (log `data/57/logs/7.2-build.txt`) |
| `tools/package-native.ps1` | exit 0; the staged folder holds no `citybake-dev` file (it copies named files only) |

## 2. Generator

### 2.1 Synthetic releases

The rich release of the tile bake cases (Tokyo's anchor), written by the Python generator
(`tests/overture_fixture.py`) and by `citybake-dev release rich`, compared once by
`data/57/compare_release.py` (log `data/57/logs/2.1-compare-1.txt`):

| Check | Result |
|---|---|
| release tables, row by row (geometry WKB included) | 10 of 10 equal |
| fetched by the native baker (`fetch --source`), tables row by row | 10 of 10 equal |
| manifests, field by field | equal but `fetched_at`, the source folder, `run.bytes_read` and the per-type run seconds and bytes read (the two Parquet writers' file sizes) |
| baked in point mode by the native baker, map files by SHA-256 | 50 of 50 equal |
| Rust release written twice, SHA-256 | equal |
| world outline (`citybake-dev outline`) against `tests/world_fixture.py` | 4 of 4 files byte-equal |

### 2.2 Elevation tiles

The tiles of the tiny areas of Tokyo (GSI dem5a, dem and dem1a east of 139.751°) and Boston
(Mapterhorn zoom 15 and its coverage index), as `native/tests/terrain_fixture_native.py`
serves them, compared once by `data/57/compare_elevation.py` (log
`data/57/logs/2.2-compare-3.txt`):

| Check | Result |
|---|---|
| PNG and WebP tiles, decoded pixels | 13 of 13 equal |
| coverage index: gunzipped directory and tile data | equal (the gzip bytes differ: another deflate encoder) |
| each set served locally, fetched and baked by the native baker, terrain files | 20 of 20 equal (reports aside) |
| Rust set written twice, SHA-256 | equal |

### 2.3 Committed fixtures

`citybake-dev fixtures <folder>` writes 62 files; the test `committed_fixtures_are_the_generators_output`
(`devkit/tests/fixtures.rs`) writes them into a temporary folder and compares each with
`testdata/`.

| Folder | Files | Equal to the committed bytes |
|---|---|---|
| `golden/` (city 18, terrain 7) | 25 | 25 |
| `damaged/` | 33 | 33 |
| `reader/` | 3 | 3 |
| `viewer/settings.json` | 1 | 1 |
| generated twice | 62 | 62 equal |

`viewer/settings.json` is the native panel's description of the shipped settings files
(`native/panel_schema.json` with the values of `bake.toml`, `terrain.toml` and `fetch.toml`
in their documents' order, and the run steps); the committed fixture keeps three option help
texts of the former reference panel (`bake.workers`, `bake.trace_memory`,
`join.trace_memory`), which the generator writes as they are so that the bytes stay unchanged.

The handmade files (`handmade`, `tile_handmade`, `tile_west`, `empty_group` and the
`tile_handmade` variants) are assembled with the `thrift` crate's compact protocol and zstd
level 19; the other files go through the baker's Arrow writer. The dumps beside the golden
files and `testdata/anchors/lines.json` are written by hand and are not generated.

### 2.4 Fixture of the Node tests

`citybake-dev fixture-demo <folder>` writes `areas/demo.toml` and the release
`point/2099-01-01.0` of the demo rows (the rich rows with named roads, building fields and two
places); `verification.test.mjs` and `observations.test.mjs` call it (`CITYBAKE_DEV`, default
`target/release/citybake-dev.exe`). Run with PATH = System32 and Node only, no Python on it,
`CITYBAKE_EXE=dist/citybake/citybake-rs.exe` after `tools/package-native.ps1` and a copy of
`citybake-dev.exe` beside the package's DLLs: 2 of 2 passed in 3.3 s (log
`data/57/logs/7.2-node.txt`).

### 2.5 Situations of the layer modules

Per layer module of the former Python suite, each test (its name, or its docstring's first
sentence) beside the generated row that holds its situation: a row of the release of the case
`situations` (`devkit/src/situations.rs`, its rows named `<spot>-<role>`), a row of another
case, a committed fixture, or the behaviour test that checks it (4.2). A `none` names what no
input can give: a failure forced from outside, a stop of the reference baker alone, the run's
own figures. Checked by `data/57/situations_table.py` (log `data/57/logs/2.5-table-2.txt`):
493 tests, none left without a row, every row named present in the generated releases.

#### `test_anchor_system.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_vertex_at_the_anchor` | vertex at the anchor | point-1000: `t-1` and every row (the area's anchor system) |
| `test_vertex_south_west_of_the_anchor` | vertex south west of the anchor | point-1000: `t-1` and every row (the area's anchor system) |
| `test_point_on_the_central_meridian` | point on the central meridian | point-1000: `t-1` and every row (the area's anchor system) |
| `test_conversion_to_degrees` | conversion to degrees | point-1000: `t-1` and every row (the area's anchor system) |
| `test_same_system_twice` | same system twice | point-1000: `t-1` and every row (the area's anchor system) |
| `test_files_of_one_area_and_of_two` | files of one area and of two | point-1000: `t-1` and every row (the area's anchor system) |

#### `test_bake.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_bake_writes_the_set_and_ids` | bake writes the set and ids | point-1000: the rich rows (files and reports) |
| `test_no_fetch_exits_1` | no fetch exits 1 | stop: 4.2 `bake_without_a_fetch` |
| `test_wrong_hash_stops_before_writing` | wrong hash stops before writing | stop: 4.2 `wrong_hash` |
| `test_missing_column_stops_naming_release_file_and_column` | missing column stops naming release file and column | stop: 4.2 `large_text` |
| `test_unknown_dataset_credited_by_its_name` | Scenario: New source in a release | situations: `bk-dataset` |
| `test_header_without_tree_spacing_and_only_green_keys` | header without tree spacing and only green keys | situations: `bt-tree`, `bt-forest` |
| `test_old_settings_file_stops_the_bake` | old settings file stops the bake | stop: 4.2 `settings` |
| `test_native_only_field_stops_the_bake_before_reading_data` | native only field stops the bake before reading data | none: a reference-only stop |
| `test_library_bake_stops_on_a_native_only_field_first` | `bake_area` stops before it opens the fetch's manifest: here there is none. | none: a reference-only stop |
| `test_trees_accounted_for` | trees accounted for | situations: `bt-tree`, `bt-forest` |
| `test_bake_twice_gives_the_same_files` | bake twice gives the same files | point-1000: the rich rows (files and reports) |
| `test_keep_and_drop_rules_with_reasons` | keep and drop rules with reasons | situations: `bk-underground`, `bk-tiny`, `gw-out` |
| `test_small_hole_closed_and_courtyard_kept` | small hole closed and courtyard kept | situations: `bk-small-hole`, `bk-courtyard` |
| `test_multipolygon_is_one_feature_with_two_outer_rings` | multipolygon is one feature with two outer rings | situations: `bk-two-rings` |
| `test_height_chain_and_sources` | height chain and sources | situations: `bk-height`, `bk-floors`, `bk-class`, `bk-fallback`, `bp-main` |
| `test_group_codes` | group codes | situations: `bs-*`, `bc-*` |
| `test_group_by_subtype` | group by subtype | situations: `bs-*` |
| `test_group_by_class` | group by class | situations: `bc-*` |
| `test_unmapped_class_is_unknown` | unmapped class is unknown | situations: `bk-fallback`, `bk-no-class` |
| `test_class_heights_come_from_bake_toml` | class heights come from bake toml | situations: `bk-class` |
| `test_steps_run_in_the_fixed_order` | steps run in the fixed order | point-1000: the rich rows (files and reports) |
| `test_equal_morton_codes_are_ordered_by_id` | equal morton codes are ordered by id | situations: `bk-same-b1`, `bk-same-b2` |
| `test_blocks_of_a_10_km_area` | blocks of a 10 km area | point-1000: the rich rows (files and reports) |
| `test_row_groups_follow_the_morton_curve_from_the_first_block` | row groups follow the morton curve from the first block | situations: `bs-*`, `bc-*` |
| `test_area_figures` | area figures | point-1000: the rich rows (files and reports) |
| `test_report_counts_and_sizes_add_up` | report counts and sizes add up | point-1000: the rich rows (files and reports) |
| `test_stats_of_every_tile_agree_with_the_file` | stats of every tile agree with the file | point-1000: the rich rows (files and reports) |
| `test_notice_holds_every_item_and_counts_add_up` | notice holds every item and counts add up | point-1000: the rich rows (files and reports) |
| `test_attribution_line_credits_each_dataset` | attribution line credits each dataset | point-1000: the rich rows (files and reports) |
| `test_baked_area_report_adds_up` | baked area report adds up | point-1000: the rich rows (files and reports) |
| `test_shapes_are_squares` | shapes are squares | point-1000: the rich rows (files and reports) |

#### `test_cut_anchors.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_ground_anchors_of_the_fixture` | Scenarios: Bridge between two roads on the ground; Line ending inside a tunnel; a part without any anchor (the | `testdata/anchors/lines.json`, read by the viewer's tests |
| `test_fixture_holds_the_scenarios` | fixture holds the scenarios | `testdata/anchors/lines.json` |
| `test_deck_crossing_a_border` | Scenario: Deck crossing a border. | situations: `tc-deck-across`; point-1000: `s-viaduct` |
| `test_line_running_into_a_tunnel_to_its_end` | Scenario: Line running into a tunnel to its end. | situations: `tc-tunnel-all`, `tc-tunnel-across` |
| `test_two_pieces_off_the_ground` | Scenario: Two pieces off the ground. | situations: `tc-deck-across`; point-1000: `s-viaduct` |
| `test_deck_across_three_tiles` | Scenario: Deck across three tiles. | situations: `tc-deck-three` |
| `test_ramp_leaving_the_area` | Scenario: Ramp leaving the area (the tiles beyond not baked). | situations: `tc-ramp-out` |
| `test_cut_ends_on_the_ground_only` | Scenario: Cut ends on the ground only (no field, no byte of it). | point-1000: `s-road` |
| `test_a_line_end_off_the_ground_outside_a_tunnel_is_an_anchor` | a line end off the ground outside a tunnel is an anchor | situations: `tc-tunnel-all`, `tc-tunnel-across` |
| `test_tunnel_all_the_way` | Scenarios: Tunnel all the way; Tunnel piece with its own end; Middle piece of a tunnel. | situations: `tc-tunnel-all`, `tc-tunnel-across` |
| `test_deck_across_a_chunk_border` | Scenario: Deck across a chunk border: the pieces of one chunk give the anchors of the lines through its own ti | point-500: `s-viaduct` (chunks of 2 x 2 tiles) |
| `test_line_leaving_the_ground_at_a_border` | Scenarios: Deck across a border (55 dm); Line leaving the ground at a border (an interpolated height of 0.24 d | situations: `tc-deck-across`; point-1000: `s-viaduct` |
| `test_golden_tile_with_anchors_reads_as_written` | Scenario: Golden tile with anchors reads as written (the Python reader; both readers in test_conformance). | golden fixture `tile_anchors` (2.3, 4.6) |
| `test_golden_tile_holds_what_the_spec_asks` | golden tile holds what the spec asks | golden fixture `tile_anchors` (2.3, 4.6) |
| `test_cut_anchor_variants_rejected` | Scenarios: Cut anchor variants rejected (the Python reader); One cut end too few; Field without a cut end; Lis | damaged fixtures `tile_anchors-*` (4.6) |
| `test_every_refusal_of_the_reader` | every refusal of the reader | damaged fixtures `tile_anchors-*` (4.6) |
| `test_the_writer_refuses_what_the_reader_refuses` | the writer refuses what the reader refuses | damaged fixtures `tile_anchors-*` (4.6) |
| `test_a_header_written_again_gives_the_bytes_of_the_whole_file` | a header written again gives the bytes of the whole file | golden fixture `tile_anchors` (2.3) |
| `test_a_file_without_the_field_reads_as_before` | a file without the field reads as before | golden fixture `tile_point` (4.6) |
| `test_anchors_in_the_dump` | Scenario: Anchors in the dump. | golden fixture `tile_anchors` (4.6) |
| `test_a_layer_read_alone_skips_the_count` | a layer read alone skips the count | golden fixture `tile_anchors` (4.6) |

#### `test_geometry.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_edge_of_2_5_km_is_projected_as_three_pieces` | edge of 2 5 km is projected as three pieces | point-1000: `s-road` (5 km) |
| `test_short_edges_are_untouched` | short edges are untouched | situations: `bk-*` |
| `test_densified_before_projecting` | densified before projecting | point-1000: `s-road`, `w-river` |
| `test_densify_coords_keeps_lines_apart` | densify coords keeps lines apart | point-1000: `s-road`, `w-river` |
| `test_halves_away_from_zero` | halves away from zero | every row (coordinates rounded to units) |
| `test_building_on_the_edge_is_kept_whole` | building on the edge is kept whole | situations: `gw-in`, `gw-out` |
| `test_extent_past_the_fetched_box_keeps_a_straddling_building` | extent past the fetched box keeps a straddling building | situations: `gw-in` |
| `test_area_layer_is_intersected_with_the_box` | area layer is intersected with the box | situations: `wo-past` |
| `test_line_leaving_the_box_ends_at_the_edge` | line leaving the box ends at the edge | situations: `tc-ramp-out` |
| `test_line_leaving_and_coming_back_is_one_feature_with_two_parts` | line leaving and coming back is one feature with two parts | join-equal-distance: `s-fold` |
| `test_protected_vertex_on_a_straight_run_survives` | protected vertex on a straight run survives | situations: `sg-road` (a node on a straight run) |
| `test_repeated_and_collinear_vertices_are_removed` | repeated and collinear vertices are removed | situations: `gs-repeated` |
| `test_line_keeps_ends_and_turns` | line keeps ends and turns | situations: `tc-zigzag` |
| `test_simplification_that_breaks_a_ring_falls_back` | simplification that breaks a ring falls back | situations: `gs-thin` |
| `test_simplified_ring_that_crosses_itself_falls_back` | simplified ring that crosses itself falls back | situations: `gs-crossing-after`, `gs-bowtie` |
| `test_nothing_valid_remains_is_counted` | nothing valid remains is counted | situations: `gs-sliver` |
| `test_courtyard_winding_and_roles` | courtyard winding and roles | situations: `gs-clockwise` |
| `test_multipolygon_stays_one_feature` | multipolygon stays one feature | situations: `bk-two-rings` |
| `test_bake_toml_is_read_and_negative_tolerance_refused` | bake toml is read and negative tolerance refused | stop: 4.2 `settings` |
| `test_morton_interleaves_bits` | morton interleaves bits | situations: `bk-same-b1`, `bk-same-b2` |

#### `test_graph.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_numbers_by_first_appearance` | Scenario: First appearance. | graph-infrastructure; situations: `gj-*`, `gv-*`, `gn-*`, `go-one-way` |
| `test_connectors_on_one_vertex_take_the_smallest_key` | connectors on one vertex take the smallest key | graph-infrastructure; situations: `gj-*`, `gv-*`, `gn-*`, `go-one-way` |
| `test_two_ids_with_one_key_are_refused` | two ids with one key are refused | golden fixture `graph` variants (4.6) |
| `test_border_points_counted_once` | border points counted once | graph-infrastructure; situations: `gj-*`, `gv-*`, `gn-*`, `go-one-way` |
| `test_columns_and_header` | Scenario: On. | graph-infrastructure; situations: `gj-*`, `gv-*`, `gn-*`, `go-one-way` |
| `test_off_has_no_graph` | off has no graph | point-1000 (no graph) |
| `test_junction_on_a_border` | Scenario: Junction on a border. | situations: `gj-west`, `gj-east`, `gj-north-east` |
| `test_node_on_a_border_vertex` | Scenario: Node on a border vertex. | situations: `gv-across` |
| `test_border_inside_an_edge` | Scenario: Border inside an edge. | situations: `gn-north` |
| `test_same_tiles_whatever_the_chunks` | same tiles whatever the chunks | graph-infrastructure; situations: `gj-*`, `gv-*`, `gn-*`, `go-one-way` |
| `test_figures` | Scenario: Nodes on a border counted once (one chunk, and a chunk per tile). | graph-infrastructure; situations: `gj-*`, `gv-*`, `gn-*`, `go-one-way` |
| `test_two_nodes_in_one_place_on_a_border` | Scenario: Two nodes in one place on a border. | join refusal of `offline.py` `two_nodes` (4.2) |
| `test_same_graph_from_the_tiles_and_the_joined_file` | same graph from the tiles and the joined file | graph-infrastructure; situations: `gj-*`, `gv-*`, `gn-*`, `go-one-way` |
| `test_road_across_tiles_with_a_junction_on_a_border` | Scenario: Road across three tiles with a junction on a border. | situations: `gj-west`, `gj-east`, `gj-north-east` |
| `test_node_at_two_heights_on_a_border` | Scenario: Footway beside a ramp on a border: a footbridge and a footway on the ground share a connector on the | situations: `gf-footbridge`, `gf-footway` |
| `test_set_without_a_graph_joins_without_one` | Scenario: Set without a graph. | point-1000 (no graph), joined |
| `test_baked_sets_have_the_graph_of_their_joined_file` | baked sets have the graph of their joined file | graph-infrastructure; situations: `gj-*`, `gv-*`, `gn-*`, `go-one-way` |

#### `test_green.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_sources_by_kind_with_land_cover_forest` | sources by kind with land cover forest | situations: `gr-*` |
| `test_forest_source_switched_to_land` | forest source switched to land | situations: `gr-forest`, `gr-forest-z8` |
| `test_both_forest_sources_merge_as_one_kind` | both forest sources merge as one kind | situations: `gr-forest`, `gr-forest-z8` |
| `test_park_containing_forest_keeps_both` | park containing forest keeps both | situations: `go-park`, `go-forest-in-park` |
| `test_failed_merge_keeps_the_polygons` | failed merge keeps the polygons | situations: `go-touch-a`, `go-touch-b` (the failure itself is forced, no row can cause it) |
| `test_mapped_trees_baked` | mapped trees baked | situations: `bt-tree`, `go-tree-west` |
| `test_layer_left_out_leaves_green_counts_alone` | layer left out leaves green counts alone | situations: `gr-*` |
| `test_tree_outside_the_box_is_given_for_its_tile` | tree outside the box is given for its tile | situations: `go-tree-west` |
| `test_area_without_mapped_trees` | area without mapped trees | situations: `bt-tree`, `go-tree-west` |
| `test_old_settings_file_is_refused` | old settings file is refused | stop: 4.2 `settings` |
| `test_settings_in_the_header_hold_only_the_green_keys` | settings in the header hold only the green keys | situations: `gr-*` |
| `test_unknown_forest_source_is_refused` | unknown forest source is refused | stop: 4.2 `settings` |
| `test_land_cover_forest_carries_its_credit` | land cover forest carries its credit | situations: `gr-forest-z8` |
| `test_green_settings_leave_the_format_settings_alone` | green settings leave the format settings alone | situations: `gr-*` |
| `test_tile_figure_of_a_forest_with_two_outer_rings` | tile figure of a forest with two outer rings | situations: `go-touch-a`, `go-touch-b` |

#### `test_heights.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_road_on_the_ground` | road on the ground | situations: `h01-ground` |
| `test_level_2_deck` | level 2 deck | situations: `h02-deck2` |
| `test_bridge_without_a_level` | bridge without a level | situations: `h03-low` |
| `test_indoor_below_level_0_is_a_tunnel` | indoor below level 0 is a tunnel | situations: `h04-indoor` |
| `test_road_over_rail` | road over rail | situations: `h05-deck`, `h05-rail` |
| `test_three_levels_stacked` | three levels stacked | situations: `h06-*` |
| `test_long_viaduct_over_one_railway` | Scenario: Long viaduct over one railway: a hump, not the whole deck. | situations: `h07-viaduct`, `h07-rail` |
| `test_hump_on_a_footbridge` | Scenario: Hump on a footbridge: a footway deck holds its height, the hump included. | situations: `h08-foot`, `h08-rail` |
| `test_network_beyond_the_reach` | Scenario: Network beyond the reach: lines farther than twice the reach from every vertex of a ramp do not chan | situations: `h09-*` |
| `test_margin_below_twice_the_reach` | Scenario: Margin below twice the reach. | stop: 4.2 `settings` |
| `test_ramp_on_the_approach` | ramp on the approach | situations: `h10-*` |
| `test_long_ramp` | long ramp | situations: `h11-*` |
| `test_ramp_over_two_segments` | ramp over two segments | situations: `h12-*` |
| `test_junction_stops_a_ramp_and_the_deck_comes_down` | junction stops a ramp and the deck comes down | situations: `h13-*` |
| `test_deck_into_a_tunnel` | deck into a tunnel | situations: `h14-deck-tunnel` |
| `test_underpass` | underpass | situations: `h15-*` |
| `test_deck_ending_at_a_street_junction_comes_down_to_it` | deck ending at a street junction comes down to it | situations: `h16-*` |
| `test_a_footway_deck_holds_its_height_and_a_footway_end_slopes_in_one_edge` | a footway deck holds its height and a footway end slopes in one edge | situations: `h17-*` |
| `test_footbridge_with_stairs` | footbridge with stairs | situations: `h18-*` |
| `test_footbridge_ending_inside_a_sidewalk` | footbridge ending inside a sidewalk | situations: `h19-*` |
| `test_footbridge_over_a_shared_vertex` | footbridge over a shared vertex | situations: `h20-*`, `h21-*` |
| `test_sidewalks_stay_on_the_ground` | sidewalks stay on the ground | situations: `h01-ground` |
| `test_passage_through_a_gate` | passage through a gate | situations: `h23-*` |
| `test_a_tunnel_below_level_0_still_has_its_portal` | a tunnel below level 0 still has its portal | situations: `h24-portal` |
| `test_a_ramp_joining_a_viaduct_does_not_pull_it_down` | a ramp joining a viaduct does not pull it down | situations: `h25-*` |
| `test_ramp_end_is_inserted_on_a_long_edge` | ramp end is inserted on a long edge | situations: `h26-*` |
| `test_no_ramp_on_a_free_line_is_steeper_than_its_grade` | no ramp on a free line is steeper than its grade | situations: `h29-free` |
| `test_cumulative_many_has_the_bits_of_cumulative` | cumulative many has the bits of cumulative | unit: 4.5 (bits of the native arithmetic); every segment row |
| `test_positions_many_has_the_bits_of_each_line` | positions many has the bits of each line | unit: every segment row with an inserted vertex |
| `test_positions_many_refuses_a_line_that_starts_with_an_inserted_vertex` | positions many refuses a line that starts with an inserted vertex | unit: every segment row with an inserted vertex |
| `test_height_per_level_changed` | height per level changed | stop and setting: 4.2 `settings` |
| `test_bad_height_settings_are_refused` | bad height settings are refused | stop: 4.2 `settings` |
| `test_one_way_needs_an_unconditional_backward_restriction` | one way needs an unconditional backward restriction | situations: `sf-one-way`, `sf-bike-way`, `sf-tram-way` |
| `test_connectors_on_the_vertices_the_graph_joined` | connectors on the vertices the graph joined | situations: `h28-*` |
| `test_connector_kept_through_a_hump` | connector kept through a hump | situations: `h07-viaduct` |
| `test_connector_kept_through_an_inserted_ramp_end` | connector kept through an inserted ramp end | situations: `h27-*` |

#### `test_infrastructure.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_registered_with_code_11_and_baked_only_with_types` | registered with code 11 and baked only with types | graph-infrastructure (all 18 types) |
| `test_only_the_chosen_types_are_taken_and_other_types_are_not_counted` | only the chosen types are taken and other types are not counted | infra (types tower, power) |
| `test_what_other_layers_take_is_left_to_them` | what other layers take is left to them | situations: `in-bridge-line` |
| `test_bridge_chosen_takes_outline_and_support_not_the_bridge_line` | bridge chosen takes outline and support not the bridge line | situations: `in-bridge-area`, `in-support`, `in-bridge-line` |
| `test_a_point_is_one_part_of_one_vertex_of_role_point` | a point is one part of one vertex of role point | situations: `in-tower` |
| `test_a_line_is_parts_of_role_line_and_a_multiline_one_feature` | a line is parts of role line and a multiline one feature | situations: `in-power-line` |
| `test_an_area_is_rings_with_roles_wound_as_the_format_says` | an area is rings with roles wound as the format says | situations: `in-bridge-area` |
| `test_a_multipolygon_is_one_feature_with_several_outer_rings` | a multipolygon is one feature with several outer rings | situations: `in-quay` |
| `test_a_multipoint_is_dropped_and_counted` | a multipoint is dropped and counted | situations: `in-poles`, `in-pole` |
| `test_mixed_geometries_keep_the_order_of_the_rows` | mixed geometries keep the order of the rows | situations: `in-*` |
| `test_lines_are_simplified_with_the_tolerance_and_kept_when_it_is_zero` | lines are simplified with the tolerance and kept when it is zero | situations: `in-zigzag` |
| `test_kind_from_the_class_table_and_the_other_code_for_a_class_it_lacks` | kind from the class table and the other code for a class it lacks | situations: `in-mystery`, `in-pagoda` |
| `test_height_in_decimetres_where_stated` | height in decimetres where stated | situations: `in-lamp`, `in-tower` |
| `test_figures_per_type_and_geometry` | figures per type and geometry | graph-infrastructure; infra |
| `test_a_line_across_three_tiles_is_stored_once_whole_in_the_tile_of_its_box_centre` | a line across three tiles is stored once whole in the tile of its box centre | situations: `in-long` |
| `test_a_point_on_a_tile_corner_lies_in_one_tile` | a point on a tile corner lies in one tile | situations: `in-on-corner` |
| `test_the_join_copies_the_features_into_their_block_or_the_whole_map_block` | the join copies the features into their block or the whole map block | graph-infrastructure; infra |
| `test_baked_with_types_the_layer_is_in_the_tiles_and_the_report` | baked with types the layer is in the tiles and the report | graph-infrastructure; infra |
| `test_with_no_type_chosen_the_files_are_the_same_as_without_the_setting` | with no type chosen the files are the same as without the setting | point-1000 (no type) |
| `test_joined_set_holds_every_feature_once` | joined set holds every feature once | graph-infrastructure; infra |
| `test_the_layer_is_a_whole_feature_layer` | the layer is a whole feature layer | graph-infrastructure; infra |

#### `test_land_use.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_the_layer_is_registered_with_code_8` | the layer is registered with code 8 | situations: `lu-*`, `ll-*`, `lx-*` |
| `test_pitch_in_a_school` | pitch in a school | situations: `lu-education-school`, `lu-recreation-pitch` |
| `test_kind_table` | kind table | situations: `lu-*` |
| `test_unknown_subtype` | unknown subtype | situations: `lu-protected-nature_reserve` |
| `test_park_skipped` | park skipped | situations: `gr-park`, `gr-grass` |
| `test_parking_lot` | parking lot | situations: `lx-parking`, `lx-bike-parking`, `lx-parking-point` |
| `test_open_land_from_land` | open land from land | situations: `ll-*` |
| `test_rock_scree_and_glacier_by_class` | rock scree and glacier by class | situations: `ll-rock-*`, `ll-glacier-glacier` |
| `test_terrain_points_and_lines_are_not_drops_of_land_use` | terrain points and lines are not drops of land use | situations: `lx-peak`, `lx-ice-line` |
| `test_a_track_given_as_a_line_is_dropped_and_counted` | a track given as a line is dropped and counted | situations: `lx-track` |
| `test_two_touching_schools` | two touching schools | situations: `lx-school-a`, `lx-school-b` |
| `test_kinds_are_not_merged_with_each_other` | kinds are not merged with each other | situations: `lx-school-b`, `lx-hospital` |
| `test_merge_fails` | merge fails | situations: `lx-school-a`, `lx-school-b` (the failure itself is forced) |
| `test_land_use_accounted_for` | land use accounted for | situations: `lu-*`, `ll-*`, `lx-*` |
| `test_land_use_tolerance_from_the_settings` | land use tolerance from the settings | situations: `lx-tagged` |

#### `test_road_points.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_registered` | registered | point-1000: `i-crossing`; markings |
| `test_stop_point_kept` | stop point kept | situations: `rp-stop` |
| `test_point_outside_the_box_is_given_for_its_tile` | point outside the box is given for its tile | situations: `rp-west` |
| `test_not_a_point` | not a point | situations: `rp-crossing-line` |
| `test_other_rows_are_skipped_and_not_counted` | other rows are skipped and not counted | situations: `rp-bus-stop`, `rp-give-way` |
| `test_marking_table` | marking table | situations: `rp-crossing0` to `rp-crossing13`; markings |
| `test_markings_of_written_crossings_and_figures` | markings of written crossings and figures | situations: `rp-crossing0` to `rp-crossing13`; markings |
| `test_road_points_baked_by_the_command_from_fetched_files` | The command writes the road point layer, its markings and its report figures. | point-1000: `i-crossing`; markings |

#### `test_segment_lattice.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_vertices_of_crossing_edges_marked` | vertices of crossing edges marked | every segment row of the cases (vertices marked at the lattice of 1 km) |
| `test_no_mark_inside_one_cell_or_between_parts` | no mark inside one cell or between parts | every segment row of the cases (vertices marked at the lattice of 1 km) |
| `test_negative_coordinates_use_floor` | negative coordinates use floor | every segment row of the cases (vertices marked at the lattice of 1 km) |
| `test_kept_vertices_near_a_border_do_not_depend_on_far_ones` | A wavy line 6 km long: a vertex protected 4 km away (a slope change one chunk sees and the other does not) cha | every segment row of the cases (vertices marked at the lattice of 1 km) |

#### `test_segments.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_ferry_dropped_and_rail_bridge_from_rail_flags` | ferry dropped and rail bridge from rail flags | situations: `sf-ferry`, `sf-rail-bridge`, `sf-rail-roadflag` |
| `test_classes_not_baked_are_dropped_and_counted` | classes not baked are dropped and counted | roads-alone |
| `test_overlapping_rules_become_spans_bounded_by_marked_vertices` | overlapping rules become spans bounded by marked vertices | situations: `sf-stretches` |
| `test_whole_segment_width_and_missing_level` | whole segment width and missing level | situations: `sf-width`, `sf-no-rules` |
| `test_tunnel_and_negative_order` | tunnel and negative order | situations: `sf-subway` |
| `test_rules_that_cannot_be_used_are_counted` | rules that cannot be used are counted | situations: `sf-malformed`; stretch |
| `test_boundary_near_a_vertex_takes_it` | boundary near a vertex takes it | situations: `sf-stretches` |
| `test_boundary_between_vertices_is_inserted_in_order` | boundary between vertices is inserted in order | situations: `sf-stretches` |
| `test_boundaries_within_a_unit_of_each_other_share_a_vertex` | boundaries within a unit of each other share a vertex | situations: `sf-*` |
| `test_edge_lengths_match_geodesics` | edge lengths match geodesics | every segment row (lengths of the edges) |
| `test_placement_on_real_segments` | placement on real segments | none: needs fetched data (4.4 real-data note) |
| `test_segment_leaving_and_reentering_the_box_stays_one_whole_line` | segment leaving and reentering the box stays one whole line | join-equal-distance: `s-fold` |
| `test_bridge_cut_at_a_tile_border_ends_at_the_cut_point` | bridge cut at a tile border ends at the cut point | situations: `tc-deck-across` |
| `test_clipped_spans_against_an_independent_computation` | clipped spans against an independent computation | situations: `tc-deck-across`, `tc-tunnel-across` |
| `test_every_class_found_in_the_five_areas_has_a_code` | every class found in the five areas has a code | situations: `sc-road-*`, `sc-rail-*`, `sc-sub-*` |
| `test_link_subclass_from_the_flag_when_the_subclass_is_missing` | link subclass from the flag when the subclass is missing | situations: `sf-link-flag`; links |
| `test_figures_add_up` | figures add up | situations: `sf-*` |
| `test_fetch_and_bake_carry_rail_flags_through_json` | fetch and bake carry rail flags through json | situations: `sf-rail-bridge` |
| `test_indoor_footway_and_covered_rail` | indoor footway and covered rail | situations: `sf-indoor`, `sf-covered` |
| `test_one_way_flag_of_roads` | one way flag of roads | situations: `sf-one-way`, `sf-bike-way`, `sf-tram-way` |
| `test_heights_set_before_clipping` | heights set before clipping | point-1000: `s-r1` to `s-r4` |
| `test_ramp_end_survives_simplification` | ramp end survives simplification | point-1000: `s-app-w` |
| `test_simplified_heights_keep_their_grade` | simplified heights keep their grade | hump |
| `test_steep_ramps_are_listed` | steep ramps are listed | situations: `h30-*` |
| `test_connector_on_a_straight_stretch_with_the_graph` | connector on a straight stretch with the graph | situations: `sg-road`, `sg-side` |
| `test_connector_on_a_straight_stretch_without_the_graph` | connector on a straight stretch without the graph | situations: `sg-road`, `sg-side` |
| `test_connector_at_a_ramp_end` | connector at a ramp end | situations: `h27-*` |
| `test_two_connectors_on_one_vertex_are_one_node` | two connectors on one vertex are one node | situations: `sg-first`, `sg-second`, `sg-third` |

#### `test_terrain_points.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_registered_with_code_10_reading_land` | registered with code 10 reading land | situations: `tp-*` |
| `test_kind_by_class` | kind by class | situations: `tp-peak` to `tp-spring`, `tp-rock-null` |
| `test_unknown_class_kind_0_and_counted` | unknown class kind 0 and counted | situations: `tp-spring`, `tp-spring-2` |
| `test_summit_with_an_elevation` | summit with an elevation | situations: `tp-peak-elevation` |
| `test_summit_without_an_elevation` | summit without an elevation | situations: `tp-peak` |
| `test_elevation_in_decimetres_halves_away_from_zero` | elevation in decimetres halves away from zero | unit: 4.5; `tp-peak-elevation` |
| `test_lines_polygons_and_other_land_not_taken_nor_counted` | lines polygons and other land not taken nor counted | situations: `tp-valley-line`, `tp-scree-area` |
| `test_figures_per_kind_and_elevation` | figures per kind and elevation | situations: `tp-saddle-elevation` |
| `test_a_point_outside_the_extent_is_not_written` | a point outside the extent is not written | situations: `tp-peak-west` |
| `test_a_point_on_a_tile_corner_lies_in_one_tile_at_its_own_coordinates` | a point on a tile corner lies in one tile at its own coordinates | situations: `tp-peak` |
| `test_join_puts_terrain_points_of_several_tiles_into_the_whole_map_block` | join puts terrain points of several tiles into the whole map block | situations: joined `s-points` |
| `test_terrain_points_baked_alone_and_joined` | `citybake bake --layers terrain_points` bakes that layer alone; the join copies the points of several tiles in | situations: `tp-*` |
| `test_command_bakes_the_layer_alone` | command bakes the layer alone | situations: `tp-*` |

#### `test_tiles_clip.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_clip_ring_inside_is_unchanged` | clip ring inside is unchanged | point-1000: `w-lake`, `lu-park`; situations: `ta-*` |
| `test_crossings_come_from_the_rings_own_edges` | An edge crossing two border lines of a tile is cut at the second from its own ends, not from the end the first | point-1000: `w-lake`, `lu-park`; situations: `ta-*` |
| `test_polygon_covering_a_whole_tile` | Scenario: Polygon covering a whole tile. | point-1000: `lu-park`; golden `tile_grid` |
| `test_ring_touching_an_edge_at_one_vertex` | Scenario: Ring touching an edge at one vertex. | situations: `ta-triangle` |
| `test_hole_across_an_edge` | Scenario: Hole across an edge. | situations: `ta-park-holed` |
| `test_polygon_leaving_and_coming_back` | Scenario: Polygon leaving and coming back. | situations: `ta-u-shape` |
| `test_two_lakes_meeting` | Scenario: Two lakes meeting. | situations: `wa-over-a`, `wa-over-b` |
| `test_kinds_are_merged_apart` | kinds are merged apart | situations: `lx-school-b`, `lx-hospital` |
| `test_border_points_kept` | Scenario: Border points kept. | point-1000: `w-lake`, `lu-park`; situations: `ta-*` |
| `test_lake_cut_by_a_border` | Scenario: Lake cut by a border. | point-1000: `w-lake` |
| `test_tile_with_a_piece_of_no_area_holds_nothing` | tile with a piece of no area holds nothing | join-part-without-area |
| `test_a_union_that_moves_the_border_keeps_the_pieces` | GEOS's union at grid 1 snaps the point where these two pieces cross, half a unit from the border, onto it, and | point-1000: `w-lake`, `lu-park`; situations: `ta-*` |
| `test_simplification_never_lays_an_outline_along_the_border` | A dip of two units between two border points would be simplified away at 0.5 m, leaving an edge along the bord | point-1000: `w-lake`, `lu-park`; situations: `ta-*` |
| `test_polygon_seams_on_random_polygons` | Randomized on fixed seeds: along every border two tiles share, the polygons of each kind cover the same stretc | point-1000: `w-lake`, `lu-park`; situations: `ta-*` |

#### `test_tiles_cut.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_halfway_crossing` | Scenario: Halfway crossing. | point-1000: `s-road`, `w-river`; situations: `tc-*` |
| `test_negative_halfway_crossing` | Scenario: Negative halfway crossing. | point-1000: `s-road`, `w-river`; situations: `tc-*` |
| `test_vertex_on_the_border` | Scenario: Vertex on the border. | situations: `tc-vertex-on-border` |
| `test_cutting_every_edge_from_both_ends_gives_the_same_point` | Randomized on fixed seeds: cutting an edge from either end gives one point, the exact crossing rounded with ha | point-1000: `s-road`, `w-river`; situations: `tc-*` |
| `test_coordinates_too_large_are_refused` | coordinates too large are refused | stop: 4.2 `coordinate_range` |
| `test_same_end_on_both_sides` | Scenario: Same end on both sides. | point-1000: `s-road`, `w-river`; situations: `tc-*` |
| `test_line_through_a_tile_corner` | Scenario: Line through a tile corner. | situations: `tc-corner` |
| `test_line_along_an_edge` | Scenario: Line along an edge. | situations: `tc-back` |
| `test_switchback` | Scenario: Switchback. | situations: `tc-zigzag` |
| `test_line_inside_one_tile` | Scenario: Line inside one tile. | situations: `tc-river-in-tile` |
| `test_key_from_the_id` | Scenario: Key from the id. | every cut line (keys from ids) |
| `test_distances_in_order` | Scenario: Distances in order. | point-1000: `s-road`, `w-river`; situations: `tc-*` |
| `test_distances_go_on_across_parts` | distances go on across parts | situations: `tc-two-parts`; pieces |
| `test_distance_of_a_simplified_line` | Scenario: Distance of a simplified line: the distance comes from the positions along the line before simplific | pieces |
| `test_far_end_simplified_otherwise` | Scenario: Far end simplified otherwise: a vertex kept or dropped 18 km before a tile changes no distance there | pieces |
| `test_uncut_line` | Scenario: Uncut line. | point-1000: `s-road`, `w-river`; situations: `tc-*` |
| `test_cut_inside_an_edge` | Scenario: Cut inside an edge. | point-1000: `s-road`, `w-river`; situations: `tc-*` |
| `test_cut_at_a_vertex_on_the_border` | Scenario: Cut at a vertex on the border. | situations: `tc-vertex-on-border` |
| `test_line_ending_on_a_border` | Scenario: Line ending on a border. | point-1000: `s-road`, `w-river`; situations: `tc-*` |
| `test_bridge_span_starting_exactly_on_an_edge` | Scenario: Bridge span starting exactly on an edge. | situations: `tc-deck-across` |
| `test_span_across_a_cut_inside_an_edge` | Scenario: Span across a cut inside an edge. | situations: `tc-deck-across`, `tc-tunnel-across` |
| `test_two_equal_spans_meeting` | Scenario: Two equal spans meeting. | situations: `tc-deck-across`, `tc-tunnel-across` |
| `test_deck_across_a_border` | Scenario: Deck across a border. | situations: `tc-deck-across` |
| `test_ramp_ending_before_a_border` | Scenario: Ramp ending before a border. | situations: `tc-ramp-out` |
| `test_round_trip_on_random_lines` | Scenario: Round trip on random lines (segments with spans and heights, multi-part water lines, closed wall rin | point-1000: `s-road`, `w-river`; situations: `tc-*` |

#### `test_tiles_grid.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_edge_of_1000_m` | Scenario: Edge of 1 000 m. | grid, wide-chunk |
| `test_edge_that_is_not_whole` | Scenario: Edge that is not whole. | grid, wide-chunk |
| `test_anchor_at_a_corner` | Scenario: Anchor at a corner. | grid, wide-chunk |
| `test_a_tiles_square_and_corner` | a tiles square and corner | grid, wide-chunk |
| `test_longitude_on_a_strip_border` | Scenario: Longitude on a strip border. | outline-sliver, outline-line |
| `test_longitude_180` | Scenario: Longitude 180. | none: no test area there (4.5 unit) |
| `test_south_of_the_equator` | Scenario: South of the equator. | golden `tile_grid` (strip 139 south of the equator) |
| `test_strip_system` | strip system | grid, wide-chunk |
| `test_same_tile_from_two_areas` | Scenario: Same tile from two areas. | terrain-city |
| `test_10_km_box_in_1_km_tiles` | Scenario: 10 km box in 1 km tiles. | grid, wide-chunk |
| `test_10_km_box_in_2_km_tiles` | Scenario: 10 km box in 2 km tiles. | grid, wide-chunk |
| `test_contact_along_an_edge_only` | Scenario: Contact along an edge only. | grid, wide-chunk |
| `test_area_across_a_strip_border` | Scenario: Area across a strip border. | outline-sliver, outline-line |

#### `test_tiles_tiling.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_multipolygon_building_with_parts_in_two_tiles` | Scenario: MultiPolygon building with parts in two tiles. | situations: `tt-split-parts` |
| `test_centre_on_a_west_edge` | Scenario: Centre on a west edge. | situations: `tt-centre-on-border` |
| `test_overhang_to_the_east` | Scenario: Overhang to the east. | point-1000: `b-long` |
| `test_building_wider_than_the_tile_is_in_block_0` | building wider than the tile is in block 0 | situations: `tt-wide` |
| `test_crossing_on_an_east_edge` | Scenario: Crossing on an east edge. | point-1000: `i-crossing` |
| `test_tree_on_a_corner` | Scenario: Tree on a corner. | situations: `ta-tree-corner`, `tt-tree-anchor` |
| `test_every_point_once` | Scenario: Every point once. | point-500, point-1000, point-2000 |
| `test_building_across_a_strip_border` | Scenario: Building across a strip border. | outline-line |
| `test_road_across_a_strip_border` | Scenario: Road across a strip border. | outline-line |
| `test_same_tile_twice` | Scenario: Same tile twice. | point-500, point-1000, point-2000 |
| `test_empty_tile` | Scenario: Empty tile. | point-500, point-1000, point-2000 |
| `test_same_header_from_two_areas` | Scenario: Same header from two areas. | terrain-city |
| `test_tile_header_fields` | tile header fields | point-500, point-1000, point-2000 |
| `test_a_tile_written_and_read_back` | a tile written and read back | point-500, point-1000, point-2000 |
| `test_features_in_morton_order_from_the_corner` | features in morton order from the corner | situations: `ta-tree-corner`, `tt-tree-anchor` |
| `test_every_edge_case_at_once` | Scenario: Every edge case at once (point mode and grid mode). | point-500, point-1000, point-2000 |

#### `test_walls.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_the_layer_is_registered_with_code_7_and_reads_infrastructure_and_land` | the layer is registered with code 7 and reads infrastructure and land | situations: `wl-*`; point-1000: `i-wall` |
| `test_cliff_line_kept_with_height_0_and_source_unknown` | cliff line kept with height 0 and source unknown | situations: `wl-cliff` |
| `test_cliff_polygon_as_its_outline` | cliff polygon as its outline | situations: `wl-cliff-area` |
| `test_cliff_point_left_to_the_terrain_points_and_not_counted` | cliff point left to the terrain points and not counted | situations: `wl-cliff-point`, `wl-wall-point` |
| `test_other_land_skipped_and_a_cliff_height_ignored` | other land skipped and a cliff height ignored | situations: `wl-valley` |
| `test_fence_skipped` | fence skipped | situations: `wl-fence` |
| `test_walled_enclosure_as_a_polygon` | walled enclosure as a polygon | situations: `wl-wall-area` |
| `test_a_polygon_with_a_hole_gives_two_parts` | a polygon with a hole gives two parts | situations: `wl-city-wall` |
| `test_garden_wall_with_a_height` | garden wall with a height | situations: `wl-measured` |
| `test_retaining_wall_without_a_height` | retaining wall without a height | situations: `wl-retaining` |
| `test_a_height_of_zero_is_no_height` | a height of zero is no height | situations: `wl-retaining-zero` |
| `test_a_wall_across_a_tile_border_keeps_its_height_whole` | a wall across a tile border keeps its height whole | situations: `wl-city-wall` |
| `test_retaining_wall_height_changed` | retaining wall height changed | point-1000 (walls.wall_m 2) |
| `test_bad_wall_settings_are_refused` | bad wall settings are refused | stop: 4.2 `settings` |
| `test_walls_accounted_for` | walls accounted for | situations: `wl-*`; point-1000: `i-wall` |
| `test_walls_baked_by_the_command_from_fetched_files` | The command writes the wall layer with its heights from fetched files. | situations: `wl-*`; point-1000: `i-wall` |

#### `test_water.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_label_features_and_points_are_dropped` | label features and points are dropped | situations: `wa-bay`, `wa-spring`, `wa-waterfall`; point-1000: `w-label` |
| `test_polygons_are_given_whole_and_unmerged` | polygons are given whole and unmerged | situations: `wa-over-a`, `wa-over-b` |
| `test_tiled_sea_becomes_one_polygon` | tiled sea becomes one polygon | situations: `wo-ocean0` to `wo-ocean2` |
| `test_overlapping_pieces_merge` | overlapping pieces merge | situations: `wa-over-a`, `wa-over-b` |
| `test_moat_keeps_its_island` | moat keeps its island | situations: `wa-moat` |
| `test_moat_drawn_in_two_halves_keeps_its_island` | moat drawn in two halves keeps its island | situations: `wa-u-north`, `wa-u-south` |
| `test_failed_merge_keeps_the_polygons_and_counts` | failed merge keeps the polygons and counts | situations: `wo-ocean*` (the failure itself is forced) |
| `test_invalid_input_is_repaired_before_the_merge` | invalid input is repaired before the merge | situations: `wa-bowtie` |
| `test_polygon_clipped_to_its_tile_not_to_the_box` | polygon clipped to its tile not to the box | situations: `wo-past` |
| `test_merged_polygon_credits_every_input_and_takes_the_first_id` | merged polygon credits every input and takes the first id | situations: `wo-ocean*` |
| `test_river_across_the_map_goes_into_the_whole_map_block` | river across the map goes into the whole map block | golden `joined` (the whole-map block of a join) |
| `test_every_line_class_found_maps_to_a_code` | every line class found maps to a code | situations: `wl-canal` to `wl-null` |
| `test_stream_line_is_whole_and_cut_by_the_tiles_with_its_kind` | stream line is whole and cut by the tiles with its kind | situations: `wl-across` |
| `test_water_report_adds_up` | water report adds up | situations: `wa-*`, `wo-*` |
| `test_multipolygon_input_is_one_feature_and_two_polygons_in_a_tile` | multipolygon input is one feature and two polygons in a tile | situations: `wa-two` |

#### `test_area_tiles.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_two_tiles_baked` | Scenario: Two tiles | wide-chunk, grid-without-terrain |
| `test_tiles_of_two_strips_grouped` | tiles of two strips grouped | outline-line |
| `test_point_mode_refused` | Scenario: Point mode | stop: 4.2 `areas` |
| `test_repeated_tile_refused` | Scenario: Repeated tile, refused before any network access. | stop: 4.2 `areas` |
| `test_bad_tiles_refused` | bad tiles refused | stop: 4.2 `areas` |
| `test_existing_areas_give_the_same_tiles` | The area files of the repository give the tiles their outlines give, in both modes. | wide-chunk, grid-without-terrain |

#### `test_tile_bake.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_chunks_of_a_test_area` | Scenario: Chunks of a test area. | point-500 (chunks of 2 x 2) |
| `test_chunks_of_a_large_area` | Scenario: Chunks of a large area. | situations: `s-long` (12 x 2 km) |
| `test_raw_rows_shuffled` | Scenario: Raw rows shuffled. | point-500, point-1000, point-2000 |
| `test_ramp_from_outside_the_area` | Scenario: Ramp from outside the area. | point-1000: `s-r1` to `s-r4` |
| `test_heights_before_clipping` | Scenario: Heights before clipping. | point-500, point-1000, point-2000 |
| `test_segment_in_two_chunks` | Scenario: Segment in two chunks. | point-500 (chunks of 2 x 2) |
| `test_chunks_of_2_and_8_tiles` | Scenario: Chunks of 2 and 8 tiles. | point-500 (chunks of 2 x 2) |
| `test_test_area_in_1_km_tiles` | Scenario: Test area in 1 km tiles. | point-500, point-1000, point-2000 |
| `test_road_leaving_a_polygon_area` | Scenario: Road leaving a polygon area. | outline-sliver |
| `test_header_settings_of_a_tile` | Scenario: Header settings of a tile. | point-500, point-1000, point-2000 |
| `test_extent_of_a_tile` | Scenario: Extent of a tile. | point-500, point-1000, point-2000 |
| `test_credit_of_one_tile` | Scenario: Credit of one tile. | point-500, point-1000, point-2000 |
| `test_side_file_agrees_with_the_header` | Scenario: Side file agrees with the header. | point-500, point-1000, point-2000 |
| `test_side_file_matches` | Scenario: Side file matches. | point-500, point-1000, point-2000 |
| `test_filter_after_projection` | Scenario: Filter after projection. | point-500, point-1000, point-2000 |
| `test_densified_before_projecting` | Scenario: Densified before projecting. | point-500, point-1000, point-2000 |
| `test_lines_simplified_before_cutting` | Scenario: Lines simplified before cutting. | point-500, point-1000, point-2000 |
| `test_tokyo_baked` | Scenario: Tokyo baked. | point-500, point-1000, point-2000 |
| `test_terrain_tiles_kept` | Scenario: Terrain tiles kept. | terrain-join, terrain-anchors-* |
| `test_terrain_baked_first` | Scenario: Terrain baked first. | terrain-join, terrain-anchors-* |
| `test_another_tile_edge_beside_terrain` | Scenario: Another tile edge beside terrain. | terrain-join, terrain-anchors-* |
| `test_failure_in_a_chunk` | Scenario: Failure in a chunk. | none: a failure forced from outside; 4.3 kills |
| `test_set_json_read` | Scenario: Tokyo's set | point-500, point-1000, point-2000 |
| `test_set_json_of_a_larger_set` | Scenario: A larger set | point-500, point-1000, point-2000 |
| `test_no_index_anywhere` | Scenario: No index | point-500, point-1000, point-2000 |
| `test_largest_overhang` | Scenario: Largest overhang | point-500, point-1000, point-2000 |
| `test_bake_twice` | Scenario: Bake twice. | point-500, point-1000, point-2000 |
| `test_notice_complete` | Scenario: Notice complete. | point-500, point-1000, point-2000 |
| `test_bake_after_fetch` | Scenario: Bake after fetch. | point-500, point-1000, point-2000 |
| `test_no_fetch` | Scenario: No fetch. | stop: 4.2 `bake_without_a_fetch` |
| `test_fetch_smaller_than_the_tiles` | Scenario: Fetch smaller than the tiles. | stop: 4.2 `fetch_smaller_than_the_tiles` |
| `test_counts_add_up` | Scenario: Counts add up. | point-500, point-1000, point-2000 |
| `test_road_in_two_chunks` | Scenario: Road in two chunks. | point-500 (chunks of 2 x 2) |
| `test_ramps_listed_once` | Scenario: Ramps listed once. | point-500, point-1000, point-2000 |
| `test_sizes_add_up` | Scenario: Sizes add up. | point-500, point-1000, point-2000 |
| `test_steps_timed` | Scenario: Steps timed. | none: the run's own figures |
| `test_nothing_waits_at_the_end` | Scenario: Nothing waits at the end. | none: the run's own figures |
| `test_chunks_timed` | Scenario: Chunks timed. | none: the run's own figures |
| `test_memory_of_the_process` | Scenario: Memory of the process. | none: the process's figures are left out of the outputs |
| `test_traced_bake` | Scenario: Traced bake | none: the process's figures are left out of the outputs |
| `test_stats_of_a_tile` | Scenario: Stats of a tile. | point-500, point-1000, point-2000 |
| `test_areas_consistent` | Scenario: Areas consistent. | point-500, point-1000, point-2000 |
| `test_estimate_checked` | Scenario: Estimate checked. | point-500, point-1000, point-2000 |
| `test_each_layer_written_once_per_feature` | The layers' counts add up over the set: buildings, points and trees in one tile each. | point-500, point-1000, point-2000 |

#### `test_tile_bake_grid.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_two_areas_in_one_strip` | Scenario: Two areas in one strip. | terrain-city, terrain-anchors-* |
| `test_no_index_in_grid_mode` | Scenario: No index | grid, wide-chunk |
| `test_notice_of_the_grid` | Scenario: Second area; Notice of a strip | grid, wide-chunk |
| `test_two_areas_in_either_order` | Scenario: Two areas in either order; Either order | terrain-city, terrain-anchors-* |
| `test_newer_release_replaces` | Scenario: Newer release replaces | grid, wide-chunk |
| `test_a_tile_beside_an_older_one` | Scenario: A tile beside an older one | grid, wide-chunk |
| `test_same_inputs_other_bytes_stop` | Scenario: Same tile from two bakes | stop: 4.2 `grid` |
| `test_strips_without_set_json_refused` | Scenario: Strips baked before | stop: 4.2 `grid` |
| `test_another_tile_edge_refused` | Scenario: another tile edge than the grid's is refused naming both, writing nothing. | stop: 4.2 `grid` |
| `test_same_tiles_from_two_areas` | Scenario: Same tiles from two areas. | terrain-city, terrain-anchors-* |
| `test_same_graph_tiles_from_two_areas_and_chunks` | Scenario: Same tile from two bakes (node numbers per tile). | terrain-city, terrain-anchors-* |
| `test_grid_area` | Scenario: Grid area. | grid, wide-chunk |

#### `test_tile_bake_workers.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_same_set_with_four_workers` | Scenario: Same set with four workers. | every case with four workers |
| `test_a_worker_fails` | Scenario: A worker fails | none: a failure forced from outside; 4.3 kills |

#### `test_join.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_road_across_three_tiles` | Scenario: Road across three tiles. | point-500, point-1000, point-2000 (joined) |
| `test_bridge_starting_on_a_border` | Scenario: Bridge starting on a border. | point-500, point-1000, point-2000 (joined) |
| `test_line_leaving_the_set` | Scenario: Line leaving the set. | point-500, point-1000, point-2000 (joined) |
| `test_water_line_of_two_parts` | Scenario: Water line of two parts. | point-500, point-1000, point-2000 (joined) |
| `test_lake_across_four_tiles` | Scenario: Lake across four tiles. | point-500, point-1000, point-2000 (joined) |
| `test_forest_at_the_sets_border` | Scenario: Forest at the set's border. | point-500, point-1000, point-2000 (joined) |
| `test_kinds_are_not_merged` | Pieces of two kinds meeting at a border stay apart. | point-500, point-1000, point-2000 (joined) |
| `test_join_after_a_bake` | Scenario: Join after a bake. | point-500, point-1000, point-2000 (joined) |
| `test_joined_test_area` | Scenario: Joined test area. | point-500, point-1000, point-2000 (joined) |
| `test_buildings_of_a_set` | Scenario: Buildings of a set. | point-500, point-1000, point-2000 (joined) |
| `test_counts_of_a_joined_file` | Scenario: Counts of a joined file. | point-500, point-1000, point-2000 (joined) |
| `test_pieces_accounted_for` | Scenario: Pieces accounted for. | point-500, point-1000, point-2000 (joined) |
| `test_joined_ids` | Scenario: Joined ids. | point-500, point-1000, point-2000 (joined) |
| `test_lines_of_the_set_joined` | The 5 km road across six tiles and two chunks, and the viaduct, come back whole. | point-500, point-1000, point-2000 (joined) |
| `test_stats_agree_with_the_report` | Scenario: Stats agree with the report. | point-500, point-1000, point-2000 (joined) |
| `test_join_twice_gives_the_same_bytes` | Joined files and the files beside them have the same bytes on every run. | point-500, point-1000, point-2000 (joined) |
| `test_no_set` | Scenario: No set. | stop: 4.2 `joins` |
| `test_tile_changed_since_baking` | Scenario: Tile changed since baking: a byte of a tile changed, which the checksum of its row group catches; th | stop: 4.2 `joins` |
| `test_another_tool_version_refused` | A set baked by another tool version is not joined. | stop: 4.2 `joins` |
| `test_move_stopped_halfway` | Scenario: Move stopped halfway: the set's city part taken out of `set.json` as the bake takes it out before it | 4.3 kills |
| `test_joined_in_the_bake_traced` | Scenario: Joined in the bake. | none: the process's figures are left out of the outputs |
| `test_join_traced_on_request` | Python's allocations are traced in a join only with --trace-memory; the joined file, its notice and its id fil | none: the process's figures are left out of the outputs |
| `test_joined_file_with_the_tiles_kept` | Scenario: Joined file with the tiles kept. | point-500, point-1000, point-2000 (joined) |
| `test_tiles_not_kept` | Scenario: Tiles not kept. | point-500, point-1000, point-2000 (joined) |
| `test_terrain_tiles_stay` | Scenario: Terrain tiles stay. | terrain-join |
| `test_area_across_a_strip_border` | Scenario: Area across a strip border. | grid-without-terrain |
| `test_join_of_a_grid_area` | An area in one strip is joined from its tiles there. | point-500, point-1000, point-2000 (joined) |
| `test_grid_tile_missing` | Scenario: Grid tile missing: one tile of the area's outline removed from its strip. | stop: 4.2 `joins` |
| `test_tiles_not_kept_in_a_strip` | In grid mode a bake with `join` and without `keep_tiles` removes no tile: the grid's tiles are shared by every | grid-without-terrain |
| `test_first_source_of_a_merged_polygon` | A merged polygon credits the datasets of all its pieces and is counted under the first source of its piece of  | situations: `wo-ocean*` joined |

#### `test_join_anchors.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_viaduct_leaving_the_set` | Scenario: Viaduct leaving the set: it crosses the inner borders x = 0 and x = 1 000 m and leaves at the east b | point-1000: `s-viaduct` joined |
| `test_tunnel_leaving_the_set` | Scenario: Tunnel leaving the set: a road in a tunnel all the way from x = −500 m to beyond the east border; it | point-1000: `s-r4` joined |
| `test_line_leaving_and_coming_back` | Scenario: Line leaving and coming back. | join-equal-distance |
| `test_set_without_cut_ends_off_the_ground` | Scenario: Set without cut ends off the ground: no field, no byte of it. | roads-alone |
| `test_grid_tile_of_two_areas` | Scenario: Grid tile of two areas: a deck cut off the ground in grid tiles baked for a 6 km square in chunks of | terrain-anchors-* |
| `test_two_areas_in_either_order` | Scenarios: Two areas in either order; Neighbour baked later; Neighbour area completes a seam: a deck from the  | terrain-anchors-* |
| `test_city_bake_brings_the_strips_terrain_up_to_date` | Scenario: Terrain of a neighbour brought up to date: the west area baked with its terrain, then the east area' | terrain-city |
| `test_source_added_by_an_anchor` | Scenario: Source added by an anchor: the west area's terrain of one source, the east area's city and then its  | terrain-anchors-* |
| `test_old_set_joins_without_the_field` | A set whose tiles hold no `cut_anchors` (baked before the field existed) joins as it did then, without the fie | terrain-join |

#### `test_join_disk.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_chosen_layers_and_columns_read_as_in_a_whole_read` | chosen layers and columns read as in a whole read | golden fixtures (4.6) |
| `test_city_written_into_a_file_by_blocks` | The writer over a file, a layer given block by block, gives `city_bytes`' bytes. | point-500, point-1000, point-2000 (joined) |
| `test_a_river_through_many_tiles` | Scenario: A river through many tiles. | point-500: `w-river` joined |
| `test_a_polygon_cut_into_two_parts_in_one_tile` | A U-shaped lake whose legs alone lie in a tile: the tile cut gives each leg a row of its own (a piece of two p | join-part-without-area |
| `test_ties_follow_the_join_position` | Two polygons of one merged group equal in every key of the format's order and in their first input row come in | join-equal-distance |
| `test_the_set_s_join_equals_the_in_memory_join` | A set of every layer (the synthetic Tokyo rows) joins as in memory. | point-500, point-1000, point-2000 (joined) |
| `test_terrain_with_a_missing_tile_joins_as_before` | A set with a tile missing in the middle joins to the bytes, notice and report of the join in memory, with bloc | terrain-join |
| `test_terrain_neighbours_still_checked` | Scenario: Neighbours still checked. | terrain-join |
| `test_terrain_written_block_by_block_as_in_one_piece` | terrain written block by block as in one piece | terrain-join |

#### `test_terrain_bake.py`

| Test | Situation | Generated row |
|---|---|---|
| `test_pixels_decoded_by_the_providers_rule` | pixels decoded by the providers rule | unit: 4.5 (decoded tiles); terrain-png, terrain-webp |
| `test_height_rounded_halves_away_from_zero` | height rounded halves away from zero | unit: 4.5 |
| `test_point_set` | Scenario: Point set (on a synthetic area; Kamikōchi in the record). | terrain-png, terrain-webp, terrain-grid |
| `test_test_area_in_1km_tiles` | Scenario: Test area in 1 km tiles (scaled: a 1 km area in tiles of 100 m). | terrain-png, terrain-webp, terrain-grid |
| `test_every_border_of_a_set` | Scenario: Every border of a set. | terrain-png, terrain-webp, terrain-grid |
| `test_one_point_in_two_tiles` | Scenario: One point in two tiles. | terrain-png, terrain-webp, terrain-grid |
| `test_other_chunk_size` | Scenario: Other chunk size. | terrain-png, terrain-webp, terrain-grid |
| `test_spacing_that_does_not_divide_the_tile` | Scenario: Spacing that does not divide the tile. | terrain-png, terrain-webp, terrain-grid |
| `test_difference_found` | Scenario: Difference found. | none: a border difference forced from outside |
| `test_tile_covered_by_the_finest_level` | Scenario: Tile covered by the finest level. | terrain-png (dem1a east of 139.751) |
| `test_gap_in_the_finest_level` | gap in the finest level | terrain-png (dem1a east of 139.751) |
| `test_counts_add_up_and_the_notice` | Scenarios: Counts add up; Terrain notice complete. | terrain-png, terrain-webp, terrain-grid |
| `test_owned_points_count_each_point_once` | owned points count each point once | terrain-png, terrain-webp, terrain-grid |
| `test_set_json_holds_the_terrain_facts` | Scenarios: Terrain facts of a set; Terrain baked first (the terrain side): `set.json` of a point set holds the | terrain-png, terrain-webp, terrain-grid |
| `test_set_baked_with_another_tile_edge_anchor_or_unit` | Scenario: Another tile edge (and the same for the anchor and the unit): the bake stops naming the field and wr | stop: 4.2 `terrain` |
| `test_two_bakes_give_the_same_bytes` | two bakes give the same bytes | terrain-png, terrain-webp, terrain-grid |
| `test_tile_changed_after_the_fetch` | tile changed after the fetch | stop: 4.2 `terrain` |
| `test_no_terrain_fetched` | no terrain fetched | stop: 4.2 `terrain` |
| `test_area_larger_than_its_fetch` | area larger than its fetch | stop: 4.2 `terrain` |
| `test_two_sources_over_a_tile` | Scenario: Two sources over a tile. | terrain-png, terrain-webp, terrain-grid |
| `test_surface_model_marked` | surface model marked | terrain-png, terrain-webp, terrain-grid |
| `test_new_source_in_mapterhorn` | Scenario: New source in Mapterhorn | terrain-webp, terrain-fetch-edge |
| `test_tile_inside_one_zoom12_tile` | Scenario: Tile inside one zoom-12 tile. | terrain-webp |
| `test_same_grid_tile_from_two_areas` | Scenario: Same grid tile from two areas: a tile both areas hold has the same bytes from the second bake. | terrain-grid, terrain-city |
| `test_terrain_facts_of_the_grid` | Scenarios: Terrain facts of a set (grid); Notice of a grid strip: one `set.json` and one notice in the grid fo | terrain-grid, terrain-city |
| `test_grid_notice_is_the_same_in_either_order` | Scenario: Either order (the terrain notice): two areas baked into empty grid folders in one order and in the o | terrain-grid, terrain-city |
| `test_another_fetch_date` | Scenario: Another fetch date: the grid's terrain part names one date; an area fetched on another stops the bak | terrain-png, terrain-webp, terrain-grid |
| `test_joined_grid_equals_the_tiles` | Scenario: Joined grid equals the tiles (synthetic; Kamikōchi in the record). | terrain-grid, terrain-city |
| `test_point_join_names_the_area_it_is_given` | The joined file's name and box come from the area when the join is given it. | terrain-join, terrain-png |
| `test_point_no_tile_holds` | Scenario: Point no tile holds. | stop: 4.2 `terrain` |
| `test_block_edge_across_tiles` | Scenario: Block edge across tiles. | terrain-png, terrain-webp, terrain-grid |
| `test_tiles_of_two_strips` | Scenario: Tiles of two strips: the outline reaches two strips, and the join, which takes one strip's tiles, st | outline-line |
| `test_grid_join_takes_the_tiles_of_the_outline` | Scenario: Grid join from the outline: the strip holds the terrain tiles of two areas; the join of one covers t | terrain-grid, terrain-city |
| `test_grid_join_stops_at_a_missing_terrain_tile` | Scenario: Missing grid terrain tile: a tile of the area's outline without a terrain file stops the join, namin | stop: 4.2 `terrain` |
| `test_point_set_without_a_terrain_part` | Scenario: Point set without terrain part: terrain tiles beside a `set.json` that has no terrain part (and a se | terrain-png, terrain-webp, terrain-grid |
| `test_join_in_the_bake_without_keeping_the_tiles` | Scenario: keep_tiles false in point mode: the set's terrain tiles, notice, report and terrain part go; the cit | terrain-join, terrain-png |
| `test_join_in_the_grid_bake_keeps_the_shared_tiles` | Scenario: keep_tiles false in grid mode: the grid's terrain tiles are shared by every area and stay, with the  | terrain-grid, terrain-city |
| `test_terrain_tiles_removed_keep_the_city_part` | Scenario: terrain tiles removed after a join: only the terrain part of `set.json` goes; a grid's tiles are not | terrain-png, terrain-webp, terrain-grid |
| `test_anchor_inside_the_area` | Scenarios: Anchor inside the area; Anchor in the neighbouring tile (a bake). | terrain-anchors-tiny-tokyo, terrain-anchors-far-tokyo |
| `test_anchor_in_another_areas_tile` | Scenario: Anchor in another area's tile: the tiny area's edge tile holds a deck whose anchor lies 60 m into th | terrain-anchors-tiny-tokyo, terrain-anchors-far-tokyo |
| `test_neighbour_area_baked_later` | Scenario: Neighbour area baked later: the tiny area's terrain baked while its edge tile has no anchor beyond;  | terrain-anchors-tiny-tokyo |
| `test_anchor_where_no_terrain_is_baked` | Scenarios: Anchor where no terrain is baked; Neighbour's terrain baked later: the tiny area's edge tile holds  | stop: 4.2 `terrain` |
| `test_anchor_from_a_source_this_fetch_lacks` | Scenario: Anchor from a source this fetch lacks: the far area's terrain tile names its sources otherwise than  | terrain-anchors-tiny-tokyo, terrain-anchors-far-tokyo |
| `test_anchor_past_the_fetch_in_a_point_set` | A point set whose city tile holds an anchor past its terrain fetch (3 km past the area): the bake goes on, the | terrain-anchors-tiny-tokyo, terrain-anchors-far-tokyo |
| `test_terrain_baked_before_the_city` | Scenario: Terrain baked before the city. | stop: 4.2 `terrain` |
| `test_city_tiles_removed_by_the_bakes_join` | Scenario: City tiles removed by the bake's join: the terrain tiles hold no anchor, the joined terrain file sam | terrain-join, terrain-png |
| `test_joined_terrain_of_a_viaduct_leaving_the_set` | Scenario: Viaduct leaving the set (the joined terrain file): the anchor of the joined city file's cut end at t | terrain-join, terrain-png |

## 3. Bake cases with expected outputs

### 3.1 Recorded outputs

`devkit/src/expected.rs`; test `devkit/tests/expected.rs` on the case `roads-alone`
(log `data/57/logs/3.1-expected-1.txt`):

| Change to the baked folder | Result |
|---|---|
| one byte of `synthetic/tiles/0_0.city.parquet` | fails: `case roads: synthetic/tiles/0_0.city.parquet differs` |
| a file more (`9_9.city.parquet`) | fails: `... 9_9.city.parquet is written but not expected` |
| a file less (`NOTICE.txt`) | fails: `... NOTICE.txt is expected but not written` |
| recorded again | the list no longer names `NOTICE.txt`; the check passes |

Reports are kept as JSON without `steps_seconds`, `total_seconds`, `memory` and
`placement_error_m`, the case's folder written `@` and a local server's address `@server`.

### 3.2 Cases

46 cases in `devkit/src/cases.rs`, run by `devkit/tests/bake_cases.rs`, each baked (and
joined where it joins) from its generated input, checked against
`testdata/expected/<case>.json`, then run again with `--workers 4` into another folder:

| Group | Cases | Expected files |
|---|---|---|
| point tiles of 500, 1 000, 2 000 m, chunks of 2 x 2, with identifiers, joined, and a bake that joins and keeps no tile | `point-500`, `point-1000`, `point-2000` | 3 |
| grid tiles; a chunk of 8 x 8 grid tiles of 4 km given by tiles | `grid`, `wide-chunk` | 2 |
| road graph with identifiers and every infrastructure type (18), joined | `graph-infrastructure` | 1 |
| roads alone (`--layers segments`) | `roads-alone` | 1 |
| each optional field alone, all five, none | `extras-*` | 7 |
| segment cases of `offline.py` | `along`, `light`, `lowbridge`, `parts`, `stretch`, `links`, `hump`, `loop`, `infra` | 9 |
| layer and tile cases of `offline.py` | `markings`, `firstset`, `pieces`, `bowtie`, `split`, `outline-sliver`, `outline-line` | 7 |
| join cases of `offline.py` | `join-equal-distance`, `join-part-without-area`, `grid-without-terrain` | 3 |
| terrain from GSI PNG tiles and Mapterhorn WebP tiles, point and grid, city and terrain joined with identifiers | `terrain-png`, `terrain-webp`, `terrain-grid` | 3 |
| terrain cases of `terrain_parity.py` | `terrain-fetch-edge`, `terrain-edge`, `terrain-join`, `terrain-city`, `terrain-anchors-tiny-tokyo`, `terrain-anchors-far-tokyo` | 6 |
| the elevated six-tile world of `deck_orders.py`: one piece then the rest, the other order, one piece of six tiles | `world-forward`, `world-reverse`, `world-joint` | 3 |
| the input situations of the layer rules (2.5) | `situations` | 1 |

| Check | Result |
|---|---|
| every case against its recorded outputs (log `data/57/logs/3.2-cases-5.txt`) | 44 of 44 equal; the two anchors cases added after it, recorded and equal (log `3.2-cases-6.txt`) |
| every case with four workers | the same files as with one worker, every case |
| the three world runs | the same six city tiles |
| a terrain fetch's date | set to 2099-01-02 by the case (its folder and manifest), so that the outputs do not change with the day |

The checks of the Python cases beyond their files are kept: the joined city file equal with
and without identifiers, the chunk edge's three objects held, the infrastructure types in the
type table's order, the deck heights 7.5 m and 6.5 m of `along`, the two-part segment dropped,
the hump's top at 7.5 m, the sliver's strip left out, the line's tile counted.

### 3.3 Against the Python baker, once

| Run | Result |
|---|---|
| `native/tests/offline.py target/release/citybake-rs.exe` (log `data/57/logs/3.3-offline.txt`) | exit 0: the point verify at 500, 1 000, 2 000 m (64, 16, 4 tiles equal), the joins refused alike, the wide chunk, every segment, layer, join and tile case equal byte for byte, the outline across three strips listing the same 98 458 tiles |
| `native/tests/terrain_parity.py target/release/citybake-rs.exe data/57/parity` (log `3.3-terrain-parity.txt`) | exit 0, "all equal": fetch, edge, anchors, city, join, and the stops and warnings nocity, finer, spacing, lacking, wildcard, latitude, widened |
| `data/57/compare_cases.py`: the cases the suite adds, each baked by both bakers from the native fetch of its generated input, `tools/compare_bakes.py` (log `3.3-cases-2.txt`) | every map file equal in the 12 cases `point-500`, `point-1000`, `point-2000`, `grid`, `wide-chunk`, `graph-infrastructure`, `roads-alone` and the five `extras-<field>`; reports as below |

Differences, each with its cause (`data/57/report_diff.py`):

| Field | Reports | Cause |
|---|---|---|
| `tool.name` | 20 | the engine's name (`citybake` and `citybake-native`), as documented |
| `tile_set_report` | 3 (`joined/synthetic.report.json` of the point cases) | a bake with `[output] join = true` and `keep_tiles = false`: the reference embeds the removed tile set's report in the joined report, the native baker writes none; a difference of the native baker before this change, which this change does not alter |
| `estimate.seconds` | 1 (`point-500`'s set report) | 98.768 and 98.76800000000001: the size warning's time estimate computed in another order of operations (its last bit) |

The reference's fetch takes no `--release`; both bakers baked the native fetch of the same
release.

## 4. Behaviour tests

### 4.1 Against a local HTTP server

`devkit/src/server.rs` (tiny_http): answers, failures, a broken connection, stalls before the
headers and in a body. `devkit/tests/network.rs`, 5 tests, all passed (logs
`data/57/logs/4.1-network-5.txt` to `-7.txt`):

| Test | What it checks |
|---|---|
| `s3_ranges_footer_cache_and_retry` | a world plan fills the footer cache; six fetches (first, repeat, ETag changed, cache damaged, no ETag, a failed range again): the same tiles each time, footer hits only while cached, the bytes the fetch counts equal those the server sent, a failed range retried once |
| `catalog_drop_damage_and_force` | the catalogue's first answer 503 and the first object read broken: two retries; the same fetch again does nothing; a fetched file missing, truncated or out of the manifest stops the fetch and leaves the manifest; a forced fetch from a missing source keeps the earlier fetch; bake and join |
| `basemap` | ten files; the same answer when fetched again |
| `stalls_cancelled` | a fetch stalled before its headers and in a body, cancelled through `cb_cancel`, ends cancelled; a second writer admitted meanwhile |
| `inspect` | `inspection.json` beside the manifest with its figures |

Two fetches of one release from a local folder write the same ten Parquet files, byte for
byte (measured in `catalog_drop_damage_and_force`): the fetch tests compare by SHA-256.

### 4.2 Stops and refusals

`devkit/tests/stops.rs`, 13 tests, all passed (logs `4.2-stops-1.txt` to `-6.txt`); each checks
the whole message, the case's folder written `@`, and that no map file is written:

| Test | Messages |
|---|---|
| `bake_without_a_fetch` | `synthetic: fetch @/data/raw/synthetic first: ...` |
| `wrong_hash` | `synthetic: release 2099-01-01.0: SHA-256 mismatch for @/.../building.parquet` |
| `fetch_smaller_than_the_tiles` | `synthetic: fetch does not cover tiles and margin, fetch synthetic again with --force` |
| `large_text` | `large: @/.../building.parquet: column class has the type LargeUtf8, which the bake does not read` |
| `coordinate_range` | `far: @/.../building.parquet row 0: coordinates must lie within +-536870912 units to be cut` |
| `point_without_tile` | `area tiny: its outline meets no tile` |
| `settings` | 12 settings: block edge with join, margin below twice the reach, zstd level, grades, clearances, walls, forest source, tolerance, buildings, chunk, infrastructure type, unknown key |
| `areas` | 6 area files: size, anchor outside the box, anchor, polygon with size, repeated grid tile, tiles in point mode |
| `command_line` | workers out of range, `--verify`, `--area`, `--skip-credit-check`, an unsafe name, an unknown command |
| `joins` | a set of another release, settings or tool; a tile of another tool; id files with a broken header, an id missing, extra fields, extra ids, a wrong layer, swapped rows; the joined set unchanged each time |
| `two_nodes` | `fold: @/baked/fold/tiles/-1_0: row group 0 (layer segments, block 0): a feature's node vertices are not in increasing order`; no joined file |
| `terrain` | a terrain bake without city tiles (`area tiny-tokyo: no city tiles and no joined city file in @/baked; ...`) and one without a terrain fetch |
| `grid` | a bake of 500 m tiles into a grid of 1 000 m: `synthetic: @/baked/grid/set.json differs for size_m` |

### 4.3 Runs killed while they write

`devkit/tests/process.rs` (the port of `native/tests/leftovers.py`), runs as processes of
`citybake-dev native`, passed (log `data/57/logs/4.3-process-3.txt`): each run caught while it
writes, a second run stopped naming what is being written, the first killed, the run made
again and its folder equal to an undisturbed run's (reports aside, manifests without their
times):

| Run | Second run stopped with | Files equal |
|---|---|---|
| fetch from a slow bucket | `fetch of demo: another process is writing ...` | 21 |
| forced fetch, killed once the earlier fetch is moved aside (the process suspended) | the same | 21 |
| world run, killed in its first piece's fetch | `another world operation is running` | 24 |
| terrain fetch from a slow tile server | `terrain fetch of tiny-tokyo: another process is writing ...` | 3 |
| base map from a slow server | `another process is writing ...` | 11 |
| bake of Kamikochi from `data/raw/` | `bake of kamikochi: another process is writing ...` | 303 |
| publication | `publication of set1: another process is writing ...` | yes |
| terrain bake (each copy holding the undisturbed bake's city tiles) | `terrain bake of kamikochi: ...` | yes |
| join | `join of kamikochi: ...` | yes |
| bake over an earlier one, killed while it moves its files into place | `bake of kamikochi: ...` | yes |

Without `data/raw/kamikochi` the last five print what they lack and the test passes.

### 4.4 World, panel, runs, publication, ABI

`devkit/tests/runs.rs`, 5 tests, all passed (logs `4.4-runs-1.txt`, `-2.txt`):

| Test | What it checks |
|---|---|
| `abi_jobs` | every golden file loaded four times, four jobs at a time, copied in pieces of 4 096 bytes, equal to the file; 32 failed jobs kept, the 33rd refused; a bake holds the writer's place while `stats` runs beside it, a second bake refused, the bake cancelled |
| `reader_jobs` | the reader's `wm_*` jobs: 72 reads of a tile, a graph tile, an empty and a damaged tile, from bytes and from a path, some cancelled; the input overwritten after the start; released jobs unknown |
| `world_resume` | a tile of a marked piece deleted is left alone; `--recheck` bakes it again; a finished plan rechecked bakes nothing and keeps its markers |
| `publication` | the six-tile world published (6 tiles, the working set unchanged); refused: the dataset there already, an unsafe id, a root inside the working set, a missing and a truncated tile file, a damaged row group, a notice without its credit; nothing left in the root; a second publication of the same files |
| `panel_requests` | `citybake-dev native serve` in a folder of its own: pages, an interrupted run, information, settings, base map, areas and presets with their origin and value checks, a run of fetch, bake and join, a failed run, the world grid and a run of two of its tiles with its refusals and its replacement, a queued and a running run stopped |

The ABI and reader jobs run in this process; loading the DLL files stays with the C#
programs of `native/tests/`.

### 4.5 Numbers

`devkit/tests/numbers.rs`, 12 tests, all passed (logs `4.5-numbers-1.txt` to `-3.txt`): the
anchor at 0, 0 for the six anchors; 1 000 m north on the central meridian by
`geographiclib`; 1 000 pairs per anchor within 1 um per metre of the geodesic; Bangkok's wide
area; round trips within 1e-9° over 10 000 points; the header's system; the baker's sines,
arctangents, hyperbolic functions and their inverses within 4 units in the last place of the
system's over 10 000 inputs; the pixel of a zoom, the latitude nearest the equator, the zoom
a terrain fetch chooses and the spacing it recommends, the values of the Python tests; the
tiles of an outline across three strips (8 964, 80 530, 8 964, as both bakers listed them).

Where the Python tests checked the reference's own functions beyond what the baker's give:
the baker's functions keep no sign of a zero, `atan(inf)` and `atanh(1)` are not their
bounds, and `atanh` is 13 units in the last place from the system's near ±1; the projection
gives them none of these inputs (|u| up to 0.1 for `atanh`), and the test covers that range.
The pinned SHA-256 of the Python tests' seeded inputs (NumPy's PCG64) and the Guidance Note's
Airy ellipsoid are not ported: the baker's projection is WGS84 only.

### 4.6 Conformance

`devkit/tests/conformance.rs`, 4 tests, all passed (log `4.6-conformance-1.txt`): the baker's
dump and `node viewer/tools/dump.mjs` equal for every golden and reader fixture, and equal to
the dump written by hand where there is one; every damaged file refused by both; the
viewer's merge of the set `point-1000` (`--merged`) equal to its joined file in the
buildings, segments, water lines, trees, walls and road points; every library of
`viewer/vendor/` with its licence and record under an allowed licence, and the check finds
a folder without licence and two licences not allowed.

## 5. Developer tools

Measured on this machine. `citybake-dev` is the release build of the clone with the tools of
task 5.1; the Python tools are those of `tools/`, run with the project's `.venv`. Raw outputs
are in `data/57/tools/`.

### 5.1 Tests

| Command | Result |
| --- | --- |
| `cargo test --release -p citybake-devkit --test tools` | 18 passed: 7 seams (the six situations of the Python tests and a folder without `set.json`), 7 compare (the six situations of the Python tests and a file only in one folder), 2 mask (cells met by an outline with a hole; other outlines refused, nothing written), 1 views (box centre, nearest point, inside a polygon, grid crossings), 1 JSON and Python forms |

### 5.2 Against the Python tools

| Tool | Input | Rust | Python | Verdict |
| --- | --- | --- | --- | --- |
| `seams` / `check_seams.py` | `data/56/final-grid/grid` (5 strips, 605 tiles) | exit 0, 3.8 s; 1 100 borders checked, 53 678 cut ends checked, 7 973 anchors equal, 0 failures | exit 0, 5.9 s; the same counts | `--json` files equal byte for byte once the Python file's CRLF line ends are LF (Python's text mode on Windows; the Rust tool writes LF on every system); stdout equal the same way |
| `compare` / `compare_bakes.py` | `data/55/final-point` vs `data/56/final-point` (2 032 files each) | exit 0, "equal", 0.5 s | exit 0, "equal", 0.8 s | same verdict |
| `compare` / `compare_bakes.py` | `data/56/final-point` vs a copy with bit 0 of byte 45 339 of `boston/tiles/-1_-1.city.parquet` flipped | exit 1, 1 difference, 0.5 s | exit 1, 1 difference, 0.8 s | same verdict, same file and the same two SHA-256; the dumps cannot be read in either (checksum mismatch, worded by each reader) |
| `views` | the five test areas' fetches in `data/raw/` (release 2026-11-18.0) | exit 0, 1.6 s, every view found | not run | output equals the committed `viewer/views.json` byte for byte (24 831 bytes, SHA-256 `49029dfa…6ca33`) |
| `mask` | `data/world/natural-earth-5.1.2` | exit 0, 0.6 s, 267 179 cells set | not run | output equals the committed `viewer/world-land.bin` byte for byte (129 600 bytes, SHA-256 `06ab0a36…c4392`) |

Not tested: `views` and `mask` were compared with the committed files, not with fresh runs of
`find_views.py` and `world_mask.py`; `seams` was compared on a grid without failures, so the
order of failures in the JSON was compared only in the tests; Linux (postponed).

Deviations from the Python tools: `seams` resolves the anchors with the native seam pass
(`lines::seams`) over every row of a line with heights, so only the order of failures can
differ; `mask` tests the cells with its own test, the same predicate as the world planner's;
`views` and `mask` take `--out <path>`, which defaults to the committed files. The tools were
written in a second clone (its run log `data/57/tools/run-log.md`).

## 6. Removal and documents

| Check | Result |
|---|---|
| `native/tests/` on disk | the four C# programs and `verification.test.mjs`, `observations.test.mjs`; the 26 Python scripts and `extras_dump.mjs` (a helper of `extras_parity.py`) removed |
| `native/tests.rs` | the ignored test `outline_tiles`, run only by `offline.py`, removed; its tile counts are the devkit test `outline_across_strips` |
| `native/classes.json` | the only table of class codes; `reference_tables.py` removed |
| documents | `docs/native.md` (the native checks with `--workspace`, the suite, the recording switch, the Node tests' fixture, one table of class codes), `docs/testing.md` (the native suite), `docs/ARCHITECTURE.md` (the crate `devkit/`), `AGENTS.md` (the native checks: `cargo test --workspace`); two links of `docs/reports/` to removed scripts made plain text |

## 7. Verification

### 7.1 The five test areas

Baked as the bakes before this change were (`data/57/final.ps1`, the steps of
`data/56/final.ps1`, the final build of this change), compared with `citybake-dev compare`
(logs `data/57/logs/final-compare-*.txt`):

| Folder | Files | Result |
|---|---|---|
| point mode, the five areas with terrain and Kamikochi's join | 2 032 | equal to `data/56/final-point` |
| grid mode, the five areas | 1 945 | equal to `data/56/final-grid` |
| grid mode from the fetches of 48, split by provider, with joins | 3 563 | equal to `data/56/final-grid48` |

The grid terrain bake stops at Boston, the tiles reaching past its terrain fetch, as the bake
before this change stopped (`data/56/steps.txt`); what it wrote before the stop is equal.

### 7.2 Checks

Run once the code was final, from a session with no Python on PATH (`data/57/checks.ps1`,
`node.ps1`); the documents' commands as written:

| Check | Result |
|---|---|
| `cargo build --workspace --locked --release` | exit 0 |
| `cargo fmt --all --check` | exit 0 |
| `cargo clippy --workspace --locked --release --all-targets -- -D warnings` | exit 0 |
| `cargo test --workspace --locked --release` | exit 0 in 63 s (compiling included, the bakes of 7.1 running beside it): `devkit` 62 tests (`bake_cases` 46 cases in 11 s, `process` 35 s, the others under 4 s each), the baker's 40 (1 ignored, as before) |
| the two Node tests of the native program | 2 of 2 passed, PATH = System32 and Node (see 2.4) |

Python and the viewer's code were not touched (no `.py`, no `viewer/` file): ruff, pyright,
pytest and the viewer's Node tests were not run. The first test run found the reader crate a
workspace member despite `exclude` (a member `"."` makes every folder an explicit member);
the members are now `devkit` alone, the reader and the desktop client are their own
workspace roots with their own lock files and build folders again, and the checks above
were run again after it. The package for the Node tests was staged before that edit of
`Cargo.toml`, which changes neither the program nor the package's crates.

### 7.3 Not tested

- Linux: postponed by the project's rules.
- The packaged DLLs loaded by another program: the C# programs of `native/tests/` were not
  run; the ABI is tested in process.
- The reader crate's own tests run with `cargo test --manifest-path reader/Cargo.toml`, the
  reader not being a workspace member; its code did not change. They ran once in this change,
  in the first workspace run, while the reader was still a member by mistake (9, 3 and 2
  passed), not again after the fix.
- Against the Python generators: only the rich release with its fetch and bake, the elevation
  tiles of the tiny areas of Tokyo and Boston, and the world outline. The rows of the other
  cases and of `situations` have no Python counterpart; the constant Mapterhorn tiles of the
  edge cases were not compared with Python's.
- The terrain anchor variants of `tests/golden_terrains.py`, written in memory by the Python
  tests and never committed, were not ported.
- Of `native/tests/panel.py`: the regional runs with a mask across two bands
  (`check_regions`), the listings of the static server, the desktop program; of
  `snapshots.py`: the comparison with `tools/publish.py`, the optional-field parts and the
  displaced bridge cut; of `workflows.py`: the world plans by box, cells, country and default
  rule against a served outline, the process measurements, and loads of empty files with an
  unrelated schema through the ABI; of `metadata_http.py`: the plans again after a renamed
  or resized object, another release and another origin.
- The developer tools: `find_views.py` and `world_mask.py` were not run again (`views` and
  `mask` were compared with the committed files); `seams` was compared with Python on a grid
  without failures only; `mask` does not repair invalid outlines (one Natural Earth country is
  invalid and does not touch the result).
- `testdata/anchors/lines.json` and the dumps beside the golden files are written by hand and
  are not generated.
