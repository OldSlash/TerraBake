//! The repository's damaged and golden city files, read as the format's readers read them:
//! every damaged file refused with the format's message for it, every golden city file read.
use anyhow::Result;
use bytes::Bytes;
use std::{fs, path::PathBuf, sync::atomic::AtomicBool};
use terrabake_reader::{ALL, codec, read_memory};

static RUN: AtomicBool = AtomicBool::new(false);

/// Each damaged file with the message the format gives for it, and whether a read of the
/// buildings alone is refused too (a fault of the header or of the layers' order).
const DAMAGED: [(&str, &str, bool); 36] = [
    (
        "corrected-mouth",
        "row group 0 (layer buildings, block 0): a mouth of a passage is not whole",
        true,
    ),
    (
        "corrected-span",
        "row group 1 (layer segments, block 0): a span lies outside its feature's vertices",
        false,
    ),
    (
        "corrected-tree",
        "row group 2 (layer trees, block 0): a tree's correction is not two numbers",
        false,
    ),
    (
        "graph-node-alone",
        "row group 0 (layer segments, block 0): the road graph's columns are not both there",
        false,
    ),
    (
        "graph-node-gap",
        "the road graph's node numbers do not first appear as 0, 1, 2 and so on",
        false,
    ),
    (
        "graph-node-lengths",
        "row group 0 (layer segments, block 0): a feature's node vertices and node numbers differ in length",
        false,
    ),
    (
        "graph-node-negative",
        "row group 0 (layer segments, block 0): a node number is negative",
        false,
    ),
    (
        "graph-node-order",
        "row group 0 (layer segments, block 0): a feature's node vertices are not in increasing order",
        false,
    ),
    (
        "graph-node-outside",
        "row group 0 (layer segments, block 0): a node lies outside its feature's vertices",
        false,
    ),
    (
        "heights-wrong",
        "row group 0 (layer segments, block 0): a feature's heights are neither empty nor one per vertex",
        false,
    ),
    (
        "infrastructure-line-in-land-use",
        "row group 0 (layer land_use, block 0): a part role other than 0 or 1",
        false,
    ),
    (
        "infrastructure-point-and-line",
        "row group 0 (layer infrastructure, block 0): an infrastructure row mixes point, line and ring parts",
        false,
    ),
    (
        "joined-blocks-across-tiles",
        "block_m is not a whole number of tile edges",
        true,
    ),
    (
        "joined-both-objects",
        "the header holds both tile and tile_grid",
        true,
    ),
    (
        "joined-extent-off-tiles",
        "extent_m does not lie on tile borders",
        true,
    ),
    (
        "spans-outside",
        "row group 0 (layer segments, block 0): a span lies outside its feature's vertices",
        false,
    ),
    (
        "terrain-two-elevations",
        "row group 4 (layer terrain_points, block -1): a terrain point holds more than one elevation",
        false,
    ),
    (
        "tile_anchors-anchors-too-few",
        "cut_anchors holds 4 cut ends, the segment layer 5 off the ground",
        false,
    ),
    (
        "tile_anchors-corner-disagrees",
        "tile.corner is not i and j times the edge in units",
        true,
    ),
    (
        "tile_anchors-distance-below",
        "cut_anchors holds the distance -2, below -1",
        true,
    ),
    (
        "tile_anchors-extent-disagrees",
        "extent_m is not the tile's square",
        true,
    ),
    (
        "tile_anchors-field-without-end",
        "cut_anchors is given in a file without a cut end off the ground",
        false,
    ),
    (
        "tile_anchors-key-without-distance",
        "row group 0 (layer segments, block 0): a line piece has a key without a distance or a distance without a key",
        false,
    ),
    (
        "tile_anchors-none-with-a-point",
        "cut_anchors holds -1 (no anchor beyond) with a point other than 0, 0",
        true,
    ),
    (
        "tile_anchors-row-cut-at-both-ends",
        "anchorless_rows names row 0, which is cut at both ends",
        false,
    ),
    (
        "tile_anchors-row-past-the-layer",
        "anchorless_rows names row 9, and the segment layer holds 5",
        false,
    ),
    (
        "tile_anchors-rows-out-of-order",
        "anchorless_rows is not in ascending order without repeats",
        true,
    ),
    (
        "tile_grid-corner-disagrees",
        "tile.corner is not i and j times the edge in units",
        true,
    ),
    (
        "tile_grid-extent-disagrees",
        "extent_m is not the tile's square",
        true,
    ),
    (
        "tile_grid-key-without-distance",
        "row group 0 (layer segments, block 0): a line piece has a key without a distance or a distance without a key",
        false,
    ),
    (
        "tile_handmade-corner-disagrees",
        "tile.corner is not i and j times the edge in units",
        true,
    ),
    (
        "tile_handmade-extent-disagrees",
        "extent_m is not the tile's square",
        true,
    ),
    (
        "tile_handmade-key-without-distance",
        "row group 1 (layer water_lines, block 0): a line piece has a key without a distance or a distance without a key",
        false,
    ),
    (
        "tile_point-corner-disagrees",
        "tile.corner is not i and j times the edge in units",
        true,
    ),
    (
        "tile_point-extent-disagrees",
        "extent_m is not the tile's square",
        true,
    ),
    (
        "tile_point-key-without-distance",
        "row group 1 (layer segments, block 0): a line piece has a key without a distance or a distance without a key",
        false,
    ),
];

fn files(folder: &str) -> Vec<(String, Bytes)> {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../testdata")
        .join(folder);
    let mut found: Vec<_> = fs::read_dir(&dir)
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.to_string_lossy().ends_with(".city.parquet"))
        .map(|p| {
            let name = p.file_name().unwrap().to_string_lossy().into_owned();
            (name, fs::read(&p).unwrap().into())
        })
        .collect();
    found.sort();
    found
}

/// Every row decoded in file order with the checks of a whole read, as the native dump,
/// statistics and load read a file.
fn whole(data: Bytes) -> Result<usize> {
    let (h, reader) = codec::inspect(data)?;
    let mut rows = 0;
    codec::rows(&h, reader, |_, _, _| {
        rows += 1;
        Ok(())
    })?;
    Ok(rows)
}

/// Every known layer, as a game reads a tile.
fn typed(data: Bytes) -> Result<usize> {
    Ok(read_memory(data, ALL, &RUN)?.rows.len())
}

/// The buildings alone.
fn buildings(data: Bytes) -> Result<usize> {
    Ok(read_memory(data, 1, &RUN)?.rows.len())
}

type Read = fn(Bytes) -> Result<usize>;
const READS: [(&str, Read); 2] = [("whole", whole), ("typed", typed)];

#[test]
fn every_damaged_file_is_refused() {
    let damaged = files("damaged");
    assert_eq!(damaged.len(), DAMAGED.len());
    let mut wrong = vec![];
    for ((name, data), (stem, message, header)) in damaged.iter().zip(DAMAGED) {
        assert_eq!(*name, format!("{stem}.city.parquet"));
        for (how, read) in READS {
            match read(data.clone()) {
                Ok(_) => wrong.push(format!("{how} read of {name} passed")),
                Err(e) if !format!("{e:#}").contains(message) => {
                    wrong.push(format!("{how} read of {name}: {e:#}"))
                }
                Err(_) => {}
            }
        }
        // A fault the buildings do not hold leaves a read of the buildings alone passing.
        match (buildings(data.clone()), header) {
            (Ok(_), true) => wrong.push(format!("buildings read of {name} passed")),
            (Err(e), false) => wrong.push(format!("buildings read of {name}: {e:#}")),
            (Err(e), true) if !format!("{e:#}").contains(message) => {
                wrong.push(format!("buildings read of {name}: {e:#}"))
            }
            _ => {}
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

/// The values of `attr <key>` in a dump, in the order of its features: `None` for null.
fn dumped(dump: &str, key: &str) -> Vec<Option<u64>> {
    let prefix = format!("attr {key} ");
    dump.lines()
        .filter_map(|l| l.strip_prefix(&prefix))
        .map(|v| v.parse().ok())
        .collect()
}

/// The reader's fixtures in `testdata/reader/`: a tile whose line columns are stored signed
/// and a file holding a row group of 0 rows. Both are read whole and typed, with the rows and
/// the line pieces of the dump beside them.
#[test]
fn signed_lines_and_empty_groups_are_read() {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../testdata/reader");
    for (name, rows) in [("signed_lines", 8), ("empty_group", 2)] {
        let data: Bytes = fs::read(dir.join(format!("{name}.city.parquet")))
            .unwrap()
            .into();
        let dump = fs::read_to_string(dir.join(format!("{name}.dump"))).unwrap();
        assert_eq!(whole(data.clone()).unwrap(), rows, "{name}");
        let tile = read_memory(data, ALL, &RUN).unwrap();
        assert_eq!(tile.rows.len(), rows, "{name}");
        let keys: Vec<_> = tile.rows.iter().map(|r| r.line.map(|l| l.0)).collect();
        let starts: Vec<_> = tile
            .rows
            .iter()
            .map(|r| r.line.map(|l| u64::from(l.1)))
            .collect();
        if name == "signed_lines" {
            assert_eq!(keys, dumped(&dump, "line_key"));
            assert_eq!(starts, dumped(&dump, "piece_start_dm"));
            assert_eq!(keys[7], Some(1 << 63));
        } else {
            assert!(dump.contains("header row_groups.1.rows 0\n"));
        }
    }
}

/// A file that names another tool is read as the project's own: the header and the rows of the
/// same file under the project's name, the tool's name apart.
#[test]
fn file_of_another_tool_is_read() {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../testdata/golden");
    let [own, former] = ["buildings", "former_tool"].map(|name| {
        let data: Bytes = fs::read(dir.join(format!("{name}.city.parquet")))
            .unwrap()
            .into();
        let (mut h, _) = codec::inspect(data.clone()).unwrap();
        let tool = h["tool"]["name"].take();
        (tool, h, read_memory(data, ALL, &RUN).unwrap().rows)
    });
    assert_eq!(own.0, "terrabake");
    assert_ne!(own.0, former.0);
    assert_eq!((own.1, own.2), (former.1, former.2));
}

#[test]
fn every_golden_city_file_is_read() {
    let golden = files("golden");
    assert_eq!(golden.len(), 20);
    let mut wrong = vec![];
    for (how, read) in READS {
        let refused: Vec<_> = golden
            .iter()
            .filter_map(|(name, data)| read(data.clone()).err().map(|e| format!("{name} ({e:#})")))
            .collect();
        if !refused.is_empty() {
            wrong.push(format!(
                "{how} read: {} of {} golden files refused: {refused:?}",
                refused.len(),
                golden.len()
            ));
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}
