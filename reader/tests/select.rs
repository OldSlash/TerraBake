use anyhow::Result;
use bytes::Bytes;
use std::{path::PathBuf, sync::atomic::AtomicBool};
use worldmaps_reader::{ALL, codec, read_file, read_memory};
fn fixture(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../testdata/golden")
        .join(format!("{name}.city.parquet"))
}
const MIX: &[u8] = include_bytes!("../../testdata/golden/tile_point.city.parquet");
static RUN: AtomicBool = AtomicBool::new(false);

#[test]
fn path_and_memory_skip_other_groups() -> Result<()> {
    let b = Bytes::from_static(MIX);
    let full = read_memory(b.clone(), ALL, &RUN)?;
    assert_eq!(full.ranges.iter().map(|r| r.1).sum::<usize>(), MIX.len());
    let road = read_file(&fixture("tile_point"), 2, &RUN)?;
    assert_eq!(road.verified, [1]);
    assert_eq!(road.rows.len(), 4);
    assert_eq!(
        road.rows,
        full.rows
            .into_iter()
            .filter(|r| r.layer == 2)
            .collect::<Vec<_>>()
    );
    let mem = read_memory(b.clone(), 2, &RUN)?;
    assert_eq!(road.rows, mem.rows);
    assert_eq!(road.ranges, mem.ranges);
    let g = &road.header["row_groups"][0];
    let a = g["start"].as_u64().unwrap() as usize;
    let end = a + g["length"].as_u64().unwrap() as usize;
    assert!(road.ranges.iter().all(|&(o, n)| o >= end || o + n <= a));
    assert!(read_memory(b.clone(), 1 << 25, &RUN).is_err());
    assert!(read_memory(b, 1 << 10, &RUN)?.rows.is_empty());
    let graph = read_file(&fixture("tile_graph"), 2, &RUN)?;
    assert_eq!(graph.rows[2].line, Some((987654321098765432, 0)));
    assert_eq!(graph.rows[2].road.as_ref().unwrap().nodes, [(0, 3)]);
    Ok(())
}
#[test]
fn omitted_payload_and_metadata() -> Result<()> {
    let mut b = MIX.to_vec();
    b[4] ^= 1;
    assert!(read_memory(b.clone().into(), 2, &RUN).is_ok());
    assert!(read_memory(b.clone().into(), 1, &RUN).is_err());
    assert!(codec::inspect(b.clone().into()).is_err());
    b[0] = 0;
    assert!(read_memory(b.into(), 2, &RUN).is_err());
    for bad in [&b"start\": 4"[..], b"length\": ", b"rows\": "] {
        let mut b = MIX.to_vec();
        let p = b.windows(bad.len()).position(|w| w == bad).unwrap() + bad.len()
            - usize::from(bad.ends_with(b"4"));
        b[p] = b'0';
        assert!(read_memory(b.into(), 2, &RUN).is_err())
    }
    assert!(read_memory(Bytes::copy_from_slice(&MIX[..80]), ALL, &RUN).is_err());
    Ok(())
}
