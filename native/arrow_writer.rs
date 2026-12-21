//! Single-owner Parquet writer over the `parquet` crate's `ArrowWriter`, writing into memory.
use anyhow::{Result, ensure};
use arrow_array::RecordBatch;
use arrow_schema::SchemaRef;
use parquet::{
    arrow::{ArrowWriter, arrow_writer::ArrowWriterOptions},
    basic::{Compression, Encoding, ZstdLevel},
    file::{
        metadata::KeyValue,
        properties::{EnabledStatistics, WriterProperties},
    },
};

pub struct Writer(ArrowWriter<Vec<u8>>, SchemaRef);

impl Writer {
    /// `Some(level)`: a map file, ZSTD at `level`, PLAIN values without a dictionary, one row
    /// group per `push`. `None`: a source table, dictionary on, ZSTD at the crate's default
    /// level, row groups of the crate's default size. Neither writes a page index.
    pub fn new(fields: SchemaRef, level: Option<i32>) -> Result<Self> {
        let props = WriterProperties::builder()
            .set_statistics_enabled(EnabledStatistics::Chunk)
            .set_offset_index_disabled(true);
        let props = match level {
            Some(level) => props
                .set_compression(Compression::ZSTD(ZstdLevel::try_new(level)?))
                .set_dictionary_enabled(false)
                .set_encoding(Encoding::PLAIN)
                .set_max_row_group_row_count(None),
            None => props.set_compression(Compression::ZSTD(ZstdLevel::default())),
        };
        let options = ArrowWriterOptions::new().with_properties(props.build());
        let writer = ArrowWriter::try_new_with_options(Vec::new(), fields.clone(), options)?;
        Ok(Self(writer, fields))
    }

    /// Writes `batch` (closing its row group for a map file) and returns the file's bytes so
    /// far.
    pub fn push(&mut self, batch: RecordBatch) -> Result<&[u8]> {
        ensure!(batch.schema_ref() == &self.1, "Arrow batch schema mismatch");
        self.0.write(&batch)?;
        self.0.flush()?;
        self.0.sync()?;
        Ok(self.0.inner())
    }

    /// Adds the one key-value pair, if any, writes the footer and hands the whole file to
    /// `consume`.
    pub fn finish<T>(
        mut self,
        metadata: Option<(&str, &str)>,
        consume: impl FnOnce(&[u8]) -> Result<T>,
    ) -> Result<T> {
        if let Some((k, v)) = metadata {
            self.0
                .append_key_value_metadata(KeyValue::new(k.to_owned(), v.to_owned()));
        }
        consume(&self.0.into_inner()?)
    }
}
