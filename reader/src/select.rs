//! Read framing once and expose only verified group bytes to Parquet.
use super::*;
use bytes::Bytes;
use parquet::{
    arrow::arrow_reader::{ArrowReaderMetadata, ParquetRecordBatchReaderBuilder as Reader},
    errors::ParquetError,
    file::{
        metadata::ParquetMetaDataReader,
        reader::{ChunkReader, Length},
    },
};
use std::{
    collections::BTreeMap,
    fs::File,
    io::{Cursor, Read, Seek, SeekFrom},
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};

pub const ALL: u32 = (1 << 11) - 1;
/// Bit 31 of the layer mask of the C interface: the result ends with the header facts (the
/// cut anchors, the rows without a ground anchor and the header). Not a layer.
pub const HEADER_FACTS: u32 = 1 << 31;
pub struct Selection {
    pub header: Value,
    /// The header as the file stores it (UTF-8 JSON).
    pub header_text: String,
    pub verified: Vec<usize>,
    pub ranges: Vec<(usize, usize)>,
    pub rows: Vec<Row>,
}
pub(crate) fn footer_start(n: usize, head: &[u8], tail: &[u8]) -> Result<usize> {
    ensure!(
        n >= 12 && head == b"PAR1" && tail.len() == 8 && &tail[4..] == b"PAR1",
        "invalid Parquet framing"
    );
    let size = u32::from_le_bytes(tail[..4].try_into()?) as usize;
    ensure!(
        size <= n - 12 && size <= 64 * 1024 * 1024,
        "invalid footer length"
    );
    Ok(n - 8 - size)
}
pub(crate) struct Verified {
    pub(crate) size: u64,
    pub(crate) data: BTreeMap<u64, Bytes>,
}
impl Length for Verified {
    fn len(&self) -> u64 {
        self.size
    }
}
impl Verified {
    fn slice(&self, off: u64) -> parquet::errors::Result<Bytes> {
        if let Some((&start, data)) = self.data.range(..=off).next_back() {
            let index = (off - start) as usize;
            if index < data.len() {
                return Ok(data.slice(index..));
            }
        }
        Err(ParquetError::General("unverified offset".into()))
    }
}
impl ChunkReader for Verified {
    type T = Cursor<Bytes>;
    fn get_read(&self, off: u64) -> parquet::errors::Result<Self::T> {
        Ok(Cursor::new(self.slice(off)?))
    }
    fn get_bytes(&self, off: u64, n: usize) -> parquet::errors::Result<Bytes> {
        let b = self.slice(off)?;
        if n > b.len() {
            return Err(ParquetError::General("unverified range".into()));
        }
        Ok(b.slice(..n))
    }
}
pub fn read_file(path: &Path, mask: u32, cancel: &AtomicBool) -> Result<Selection> {
    read_with_header(path, mask, cancel, |_| Ok(()))
}

pub(crate) fn read_with_header(
    path: &Path,
    mask: u32,
    cancel: &AtomicBool,
    check: impl FnOnce(&Value) -> Result<()>,
) -> Result<Selection> {
    read_open(File::open(path)?, mask, cancel, false, check)
}

/// Check every compressed group, decoding only the selected layers.
pub fn verify_file(path: &Path, decode: u32, cancel: &AtomicBool) -> Result<Selection> {
    verify_open_file(File::open(path)?, decode, cancel)
}

/// Verify the file just written by a publisher without reopening its path.
pub fn verify_open_file(file: File, decode: u32, cancel: &AtomicBool) -> Result<Selection> {
    read_open(file, decode, cancel, true, |_| Ok(()))
}

/// Verify a city file already in memory without allocating feature rows.
pub fn verify_city(data: Bytes) -> Result<Value> {
    let (h, _) = codec::inspect(data)?;
    ensure!(h["format"] == "citymap", "expected city");
    Ok(h)
}

fn read_open(
    mut f: File,
    mask: u32,
    cancel: &AtomicBool,
    verify_all: bool,
    check: impl FnOnce(&Value) -> Result<()>,
) -> Result<Selection> {
    read_ranges(
        usize::try_from(f.metadata()?.len())?,
        mask,
        cancel,
        verify_all,
        check,
        |start, size| {
            f.seek(SeekFrom::Start(start as u64))?;
            let mut b = vec![0; size];
            f.read_exact(&mut b)?;
            Ok(b.into())
        },
    )
}
pub fn read_memory(bytes: Bytes, mask: u32, cancel: &AtomicBool) -> Result<Selection> {
    read_ranges(
        bytes.len(),
        mask,
        cancel,
        false,
        |_| Ok(()),
        |a, n| Ok(bytes.slice(a..a + n)),
    )
}
fn read_ranges(
    n: usize,
    mask: u32,
    cancel: &AtomicBool,
    verify_all: bool,
    check: impl FnOnce(&Value) -> Result<()>,
    mut source: impl FnMut(usize, usize) -> Result<Bytes>,
) -> Result<Selection> {
    ensure!(mask & !ALL == 0, "invalid layer mask");
    let mut ranges = vec![];
    let mut fetch = |a: usize, len: usize| -> Result<Bytes> {
        ensure!(!cancel.load(Ordering::Relaxed), "cancelled");
        ensure!(
            a.checked_add(len).is_some_and(|end| end <= n),
            "invalid range"
        );
        ranges.push((a, len));
        source(a, len)
    };
    ensure!(n >= 12, "short map");
    let footer = footer_start(n, &fetch(0, 4)?, &fetch(n - 8, 8)?)?;
    let meta = ParquetMetaDataReader::decode_metadata(&fetch(footer, n - 8 - footer)?)?;
    let md = ArrowReaderMetadata::try_new(Arc::new(meta), Default::default())?;
    let empty = || Verified {
        size: n as u64,
        data: BTreeMap::new(),
    };
    let header = codec::directory(&Reader::new_with_metadata(empty(), md.clone()), footer)?;
    ensure!(header["format"] == "citymap", "expected city");
    check(&header)?;
    let header_text = codec::header_text(md.metadata())?.1.to_owned();
    let mut verified = vec![];
    let mut rows = vec![];
    let mut across = codec::Across::new(&header);
    for (idx, g) in header["row_groups"]
        .as_array()
        .context("groups")?
        .iter()
        .enumerate()
    {
        let l = g["layer"].as_i64().context("layer")?;
        // A layer code the reader does not know is never selected: its rows are skipped.
        let selected = (1..=11).contains(&l) && (mask & (1 << (l - 1))) != 0;
        if !selected && !verify_all {
            continue;
        }
        let start = g["start"].as_u64().context("start")?;
        let b = fetch(
            start as usize,
            g["length"].as_u64().context("length")? as usize,
        )?;
        codec::checksum(g, &b)?;
        verified.push(idx);
        if !selected {
            continue;
        }
        let mut group = empty();
        group.data.insert(start, b);
        let batches = Reader::new_with_metadata(group, md.clone())
            .with_row_groups(vec![idx])
            .build()?;
        let before = rows.len();
        for batch in batches {
            ensure!(!cancel.load(Ordering::Relaxed), "cancelled");
            let batch = batch?;
            for i in 0..batch.num_rows() {
                let r = codec::decode(&batch, i)
                    .and_then(|r| {
                        ensure!(
                            i64::from(r.layer) == l && g["block"] == r.block,
                            "rows of another layer or block"
                        );
                        Ok(r)
                    })
                    .with_context(|| codec::place(idx, g))?;
                across.row(&batch, &r)?;
                rows.push(r)
            }
        }
        ensure!(g["rows"] == rows.len() - before, "row count mismatch");
    }
    // The anchor fields are checked against the segment layer when it is read.
    across.finish(&header, mask & 2 != 0)?;
    Ok(Selection {
        header,
        header_text,
        verified,
        ranges,
        rows,
    })
}
