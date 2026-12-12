//! Safe, single-owner wrapper around Arrow C++'s Parquet writer.
use anyhow::{Result, anyhow};
use arrow_array::{
    Array, RecordBatch, StructArray,
    ffi::{FFI_ArrowArray, FFI_ArrowSchema},
};
use arrow_schema::SchemaRef;
use std::{
    ffi::{CStr, CString, c_char, c_void},
    ptr::{self, NonNull},
};

unsafe extern "C" {
    fn cb_arrow_open(schema: *mut FFI_ArrowSchema, level: i32, error: *mut c_char) -> *mut c_void;
    fn cb_arrow_write(
        writer: *mut c_void,
        batch: *mut FFI_ArrowArray,
        key: *const c_char,
        value: *const c_char,
        size: *mut usize,
        error: *mut c_char,
    ) -> *const u8;
    fn cb_arrow_destroy(writer: *mut c_void);
}

fn failure(error: &[c_char; 1024]) -> anyhow::Error {
    // SAFETY: the bridge terminates every error message with NUL.
    let msg = unsafe { CStr::from_ptr(error.as_ptr()) };
    anyhow!("Arrow writer: {}", msg.to_string_lossy())
}

pub struct Writer(NonNull<c_void>, SchemaRef);

impl Writer {
    /// None selects the standard source table settings.
    pub fn new(fields: SchemaRef, level: Option<i32>) -> Result<Self> {
        let mut schema = FFI_ArrowSchema::try_from(fields.as_ref())?;
        let mut error = [0; 1024];
        // SAFETY: ImportSchema consumes the release callback or leaves it for Drop.
        let ptr =
            unsafe { cb_arrow_open(&mut schema, level.unwrap_or_default(), error.as_mut_ptr()) };
        Ok(Self(
            NonNull::new(ptr).ok_or_else(|| failure(&error))?,
            fields,
        ))
    }

    pub fn push(&mut self, batch: RecordBatch) -> Result<&[u8]> {
        // An ArrowArray carries no type information of its own. Never let the
        // importer interpret its buffers using an incompatible schema.
        anyhow::ensure!(batch.schema_ref() == &self.1, "Arrow batch schema mismatch");
        let mut array = FFI_ArrowArray::new(&StructArray::from(batch).to_data());
        self.write(&mut array, None)
    }

    pub fn finish<T>(
        mut self,
        metadata: Option<(&str, &str)>,
        consume: impl FnOnce(&[u8]) -> Result<T>,
    ) -> Result<T> {
        let strings = if let Some((k, v)) = metadata {
            Some((CString::new(k)?, CString::new(v)?))
        } else {
            None
        };
        consume(self.write(ptr::null_mut(), strings)?)
    }

    fn write(
        &mut self,
        batch: *mut FFI_ArrowArray,
        metadata: Option<(CString, CString)>,
    ) -> Result<&[u8]> {
        let mut size = 0;
        let mut error = [0; 1024];
        let (k, v) = metadata
            .as_ref()
            .map_or((ptr::null(), ptr::null()), |(k, v)| {
                (k.as_ptr(), v.as_ptr())
            });
        // SAFETY: push supplies a live ArrowArray, finish supplies null. Imported
        // buffers are retained by their Arrow release callbacks. The bridge owns
        // the returned bytes and cannot mutate or drop them during this borrow.
        unsafe {
            let bytes = cb_arrow_write(self.0.as_ptr(), batch, k, v, &mut size, error.as_mut_ptr());
            if bytes.is_null() {
                return Err(failure(&error));
            }
            Ok(std::slice::from_raw_parts(bytes, size))
        }
    }
}

impl Drop for Writer {
    fn drop(&mut self) {
        // SAFETY: unique owner, only constructed on a successful open.
        unsafe { cb_arrow_destroy(self.0.as_ptr()) }
    }
}
