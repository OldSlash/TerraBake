//! The statement of a type (`resources/sql/fetch_<type>.sql`) without DuckDB, for the browser
//! build: the rows whose box meets the region, ordered by place key and id, in row groups of
//! 16 384 rows, with the geometry as WKB and the JSON copies. Only the columns a bake reads are
//! kept. The tests run it beside DuckDB.
use super::*;
use arrow_array::{Array, ArrayRef, BooleanArray, Float64Array, RecordBatch, StringArray};
use arrow_schema::{ArrowError, Field, Schema};
use parquet::{
    arrow::{
        ArrowWriter, ProjectionMask,
        arrow_reader::{
            ArrowPredicateFn, ArrowReaderMetadata, ArrowReaderOptions, ParquetRecordBatchReader,
            ParquetRecordBatchReaderBuilder as Reader, RowFilter,
        },
    },
    basic::{Compression, ZstdLevel},
    file::properties::{WriterProperties, WriterPropertiesBuilder},
};
use std::sync::Arc;

/// The rows of a row group of a raw file.
const GROUP: usize = 16384;
/// The rows read at a time from the work file, and from each sorted run, whose batches the merge
/// holds side by side.
const READ: usize = 8192;
const STEP: usize = 1024;

/// The columns of a type's raw file that a bake with any settings reads.
fn columns(ty: &str) -> Vec<&'static str> {
    let layers: Vec<i8> = (1..LAYERS.len() as i8).collect();
    let mut names = vec!["id", "bbox", "geometry_wkb"];
    if TYPES.iter().any(|t| t.0 == ty) {
        names.extend(raw::columns(ty, &layers));
    }
    names.extend(extras::columns(ty, &worldmaps_reader::extras::FIELDS));
    names.sort_unstable();
    names.dedup();
    names
}
/// The column of the release a column of the raw file is made from, and whether it is its JSON
/// text.
fn origin(name: &str) -> (&str, bool) {
    match name.strip_suffix("_json") {
        Some(nested) => (nested, true),
        None if name == "geometry_wkb" => ("geometry", false),
        None => (name, false),
    }
}
/// A batch of the release's columns as the raw file holds them.
fn shaped(batch: &RecordBatch, names: &[&str]) -> Result<RecordBatch> {
    let (mut fields, mut arrays) = (vec![], Vec::<ArrayRef>::new());
    for name in names {
        let (from, json) = origin(name);
        let Some(column) = batch.column_by_name(from) else {
            // a plain column the release lacks is missing in DuckDB's file too
            ensure!(
                !json && from != "geometry",
                "the release has no column {from}"
            );
            continue;
        };
        arrays.push(if json {
            let text = |i| match column.is_null(i) {
                true => Ok(None),
                false => Ok(Some(extras::observation(column, i)?.to_string())),
            };
            let texts: Vec<Option<String>> = (0..column.len()).map(text).collect::<Result<_>>()?;
            Arc::new(StringArray::from(texts))
        } else {
            column.clone()
        });
        fields.push(Field::new(
            *name,
            arrays[arrays.len() - 1].data_type().clone(),
            true,
        ));
    }
    Ok(RecordBatch::try_new(Arc::new(Schema::new(fields)), arrays)?)
}
/// The four sides of the boxes, as xmin, ymin, xmax, ymax.
fn sides(batch: &RecordBatch) -> Result<[&Float64Array; 4]> {
    let boxes = codec::array::<arrow_array::StructArray>(batch, "bbox").context("missing bbox")?;
    let side = |k: &str| {
        boxes
            .column_by_name(k)
            .and_then(|a| a.as_any().downcast_ref::<Float64Array>())
            .with_context(|| format!("bbox.{k} is not a column of doubles"))
    };
    Ok([side("xmin")?, side("ymin")?, side("xmax")?, side("ymax")?])
}
/// The filter that keeps the rows whose box meets `region`, its edges included; a row without
/// a whole box is left out.
fn meeting(schema: &parquet::schema::types::SchemaDescriptor, region: acquire::Box4) -> RowFilter {
    let [w, s, e, n] = region;
    let kept = move |b: RecordBatch| {
        let [xmin, ymin, xmax, ymax] =
            sides(&b).map_err(|e| ArrowError::SchemaError(e.to_string()))?;
        let boxes = b.column(0);
        let is =
            |a: &Float64Array, i: usize, f: &dyn Fn(f64) -> bool| a.is_valid(i) && f(a.value(i));
        Ok(BooleanArray::from_iter((0..b.num_rows()).map(|i| {
            Some(
                boxes.is_valid(i)
                    && is(xmin, i, &|x| x <= e)
                    && is(xmax, i, &|x| x >= w)
                    && is(ymin, i, &|y| y <= n)
                    && is(ymax, i, &|y| y >= s),
            )
        })))
    };
    let mask = ProjectionMask::columns(schema, ["bbox"]);
    RowFilter::new(vec![Box::new(ArrowPredicateFn::new(mask, kept))])
}
/// The place key of each row, as `resources/sql/place_key.sql` defines it.
fn place_keys(batch: &RecordBatch) -> Result<Vec<u64>> {
    let [xmin, ymin, xmax, ymax] = sides(batch)?;
    let key = |i| {
        let cell = |a: &Float64Array, b: &Float64Array, low: f64, span: f64| {
            let centre = (a.value(i) + b.value(i)) / 2.;
            ((centre - low) * 16777216. / span)
                .floor()
                .clamp(0., 16777215.) as u64
        };
        spread(cell(xmin, xmax, -180., 360.)) | spread(cell(ymin, ymax, -90., 180.)) << 1
    };
    Ok((0..batch.num_rows()).map(key).collect())
}
/// The bits of a cell's number on the even places.
fn spread(v: u64) -> u64 {
    let steps = [
        (16, 0x0000_FFFF_0000_FFFF),
        (8, 0x00FF_00FF_00FF_00FF),
        (4, 0x0F0F_0F0F_0F0F_0F0F),
        (2, 0x3333_3333_3333_3333),
        (1, 0x5555_5555_5555_5555),
    ];
    steps.iter().fold(v, |v, (by, mask)| (v | v << by) & mask)
}
/// Rows with their place keys.
struct Rows {
    batch: RecordBatch,
    keys: Vec<u64>,
    ids: StringArray,
}
impl Rows {
    fn new(batch: RecordBatch) -> Result<Self> {
        let ids = codec::array::<StringArray>(&batch, "id").context("missing id")?;
        Ok(Self {
            keys: place_keys(&batch)?,
            ids: ids.clone(),
            batch,
        })
    }
    /// What the rows are ordered by.
    fn place(&self, i: usize) -> (u64, &str) {
        (self.keys[i], self.ids.value(i))
    }
}
/// The rows `at` (a batch and a row in it) of `held` as one batch.
fn gathered(held: &[Rows], at: &[(usize, usize)]) -> Result<RecordBatch> {
    let schema = held[0].batch.schema();
    let columns = (0..schema.fields().len()).map(|c| {
        let parts: Vec<&dyn Array> = held.iter().map(|r| r.batch.column(c).as_ref()).collect();
        arrow_select::interleave::interleave(&parts, at)
    });
    let columns = columns.collect::<Result<_, _>>()?;
    Ok(RecordBatch::try_new(schema, columns)?)
}
fn zstd() -> WriterPropertiesBuilder {
    WriterProperties::builder().set_compression(Compression::ZSTD(ZstdLevel::default()))
}
/// Rows sorted and written as one file.
fn write_sorted(held: &[Rows], to: &Path, properties: WriterProperties) -> Result<()> {
    let mut order: Vec<(usize, usize)> = held
        .iter()
        .enumerate()
        .flat_map(|(b, r)| (0..r.keys.len()).map(move |i| (b, i)))
        .collect();
    order.sort_by_key(|&(b, i)| held[b].place(i));
    let schema = held[0].batch.schema();
    let mut out = ArrowWriter::try_new(fs::File::create(to)?, schema, Some(properties))?;
    for part in order.chunks(GROUP) {
        out.write(&gathered(held, part)?)?;
        out.flush()?;
    }
    out.close()?;
    Ok(())
}
/// The statements that take the areas' rows of a type out of the work file.
pub struct Statements {
    runs: PathBuf,
    /// the bytes of rows held before they are written as a sorted run
    memory: usize,
}
impl Statements {
    /// `work` is the fetch's own folder, held by its lock; it is made here, as DuckDB's is.
    pub fn new(work: &Path, _workers: usize, limits: &settings::Download) -> Result<Self> {
        fs::create_dir_all(work)?;
        Ok(Self {
            runs: work.join("runs"),
            // more than the target can address holds everything it can
            memory: usize::try_from(limits.sort_memory_mb * 1_000_000).unwrap_or(usize::MAX),
        })
    }
    /// The manifest names no version of DuckDB.
    pub fn version(&self) -> Value {
        Value::Null
    }
    /// Write the rows of the file `from` that meet `bbox` to `to`.
    pub fn run(
        &self,
        (name, _): (&str, &str),
        from: &Path,
        bbox: acquire::Box4,
        to: &Path,
        cancel: &AtomicBool,
    ) -> Result<()> {
        web::remove(&self.runs)?;
        fs::create_dir_all(&self.runs)?;
        let (held, runs) = self.take(name, from, bbox, cancel)?;
        if runs == 0 {
            write_sorted(&held, to, zstd().build())?;
        } else {
            self.write_run(runs, &held)?;
            drop(held);
            self.merge(runs + 1, to, cancel)?;
        }
        Ok(web::remove(&self.runs)?)
    }
    /// Read the rows of a type that meet `bbox`: those still held, and the number of sorted
    /// runs written for the rows before them.
    fn take(
        &self,
        name: &str,
        from: &Path,
        bbox: acquire::Box4,
        cancel: &AtomicBool,
    ) -> Result<(Vec<Rows>, usize)> {
        let names = columns(name);
        let file = raw::open(from)?;
        // the types of the columns as the file stores them, not as its writer held them
        let options = ArrowReaderOptions::new().with_skip_arrow_metadata(true);
        let reader = ArrowReaderMetadata::load(&file, options)?;
        let wanted = names.iter().map(|k| origin(k).0);
        let mask = ProjectionMask::columns(reader.parquet_schema(), wanted);
        // a type without a row still has its columns
        let none = shaped(&RecordBatch::new_empty(reader.schema().clone()), &names)?;
        let mut held = vec![Rows::new(none)?];
        let (mut bytes, mut runs) = (0, 0);
        for group in 0..reader.metadata().num_row_groups() {
            check(cancel)?;
            let batches = Reader::new_with_metadata(file.try_clone()?, reader.clone())
                .with_projection(mask.clone())
                .with_batch_size(READ)
                .with_row_groups(vec![group])
                .with_row_filter(meeting(reader.parquet_schema(), bbox))
                .build()?;
            for batch in batches {
                let rows = Rows::new(shaped(&batch?, &names)?)?;
                bytes += rows.batch.get_array_memory_size();
                held.push(rows);
                if bytes > self.memory {
                    check(cancel)?;
                    self.write_run(runs, &held)?;
                    held.truncate(1);
                    (bytes, runs) = (0, runs + 1);
                }
            }
        }
        Ok((held, runs))
    }
    fn path(&self, run: usize) -> PathBuf {
        self.runs.join(format!("{run}.parquet"))
    }
    /// A sorted run, in small pages, since the merge holds a page of every column of every run.
    fn write_run(&self, run: usize, held: &[Rows]) -> Result<()> {
        let small = zstd()
            .set_dictionary_enabled(false)
            .set_data_page_size_limit(64 * 1024)
            .set_write_batch_size(64);
        write_sorted(held, &self.path(run), small.build())
    }
    /// Merge the sorted runs into the raw file.
    fn merge(&self, runs: usize, to: &Path, cancel: &AtomicBool) -> Result<()> {
        // the batches the next row group takes its rows from, the first of them each run's own
        let mut held = vec![];
        let mut heads = vec![];
        for run in 0..runs {
            let mut head = Run::open(&self.path(run))?;
            if let Some(rows) = head.next()? {
                head.batch = held.len();
                held.push(rows);
                heads.push(head);
            }
        }
        let schema = held
            .first()
            .context("sorted runs without a row")?
            .batch
            .schema();
        let mut out = ArrowWriter::try_new(fs::File::create(to)?, schema, Some(zstd().build()))?;
        let mut taken = Vec::with_capacity(GROUP);
        while !heads.is_empty() {
            // equal rows keep the order of the runs, which is that of the work file
            let first = (0..heads.len())
                .min_by_key(|&h| held[heads[h].batch].place(heads[h].row))
                .context("no run")?;
            let head = &mut heads[first];
            taken.push((head.batch, head.row));
            head.row += 1;
            if head.row == held[head.batch].keys.len() {
                match head.next()? {
                    Some(rows) => {
                        (head.batch, head.row) = (held.len(), 0);
                        held.push(rows);
                    }
                    None => {
                        heads.remove(first);
                    }
                }
            }
            if taken.len() == GROUP || heads.is_empty() {
                check(cancel)?;
                out.write(&gathered(&held, &taken)?)?;
                out.flush()?;
                taken.clear();
                // only the runs' current batches are taken from again
                let mut old: Vec<_> = held.drain(..).map(Some).collect();
                for head in &mut heads {
                    held.extend(old[head.batch].take());
                    head.batch = held.len() - 1;
                }
            }
        }
        out.close()?;
        Ok(())
    }
}
/// A sorted run in the merge: its reader, and the row it has reached in the batch `batch`.
struct Run {
    batches: ParquetRecordBatchReader,
    batch: usize,
    row: usize,
}
impl Run {
    fn open(path: &Path) -> Result<Self> {
        let reader = Reader::try_new(raw::open(path)?)?;
        Ok(Self {
            batches: reader.with_batch_size(STEP).build()?,
            batch: 0,
            row: 0,
        })
    }
    fn next(&mut self) -> Result<Option<Rows>> {
        self.batches.next().map(|b| Rows::new(b?)).transpose()
    }
}
#[cfg(test)]
mod tests;
