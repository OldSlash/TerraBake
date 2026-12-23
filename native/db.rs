//! Minimal synchronous adapter to the stable DuckDB C API. Each worker owns
//! its database and connection. No pointers or database handles escape it.
use super::*;
use std::ffi::{CStr, CString, c_char, c_void};
type Handle = *mut c_void;
#[repr(C)]
#[derive(Default, Clone, Copy)]
struct Rows {
    counts: [u64; 3],
    columns: Handle,
    error: *mut c_char,
    data: Handle,
}
#[link(name = "duckdb")]
unsafe extern "C" {
    fn duckdb_open(path: *const c_char, out: *mut Handle) -> i32;
    fn duckdb_connect(db: Handle, out: *mut Handle) -> i32;
    fn duckdb_query(c: Handle, s: *const c_char, r: *mut Rows) -> i32;
    fn duckdb_result_error(r: *mut Rows) -> *const c_char;
    fn duckdb_destroy_result(r: *mut Rows);
    fn duckdb_disconnect(c: *mut Handle);
    fn duckdb_close(db: *mut Handle);
    fn duckdb_library_version() -> *const c_char;
    fn duckdb_fetch_chunk(rows: Rows) -> Handle;
    fn duckdb_destroy_data_chunk(chunk: *mut Handle);
    fn duckdb_data_chunk_get_size(chunk: Handle) -> u64;
    fn duckdb_data_chunk_get_vector(chunk: Handle, col: u64) -> Handle;
    fn duckdb_vector_get_data(vector: Handle) -> Handle;
    fn duckdb_string_t_length(s: DbString) -> u32;
    fn duckdb_string_t_data(s: *mut DbString) -> *const u8;
}
// Matches the 16-byte inline/pointer union of duckdb_string_t on Win64.
#[repr(C, align(8))]
#[derive(Clone, Copy)]
struct DbString([u8; 16]);
struct Query(Rows);
impl Drop for Query {
    fn drop(&mut self) {
        // SAFETY: exactly one Query owns the result of each duckdb_query call.
        unsafe { duckdb_destroy_result(&mut self.0) }
    }
}
struct Chunk(Handle);
impl Drop for Chunk {
    fn drop(&mut self) {
        // SAFETY: ownership was transferred by duckdb_fetch_chunk.
        unsafe { duckdb_destroy_data_chunk(&mut self.0) }
    }
}
pub struct Db {
    db: Handle,
    con: Handle,
    tmp: PathBuf,
}
impl Drop for Db {
    fn drop(&mut self) {
        // SAFETY: We own each successful initialization until this drop.
        unsafe {
            if !self.con.is_null() {
                duckdb_disconnect(&mut self.con)
            }
            if !self.db.is_null() {
                duckdb_close(&mut self.db)
            }
        }
        let _ = fs::remove_dir_all(&self.tmp);
    }
}
/// The statements that take the areas' rows of a type out of the work file, run on one
/// database.
pub struct Statements {
    db: Db,
    sort: String,
    retry: String,
}
impl Statements {
    /// `work` is the fetch's own folder, held by its lock.
    pub fn new(work: &Path, workers: usize, limits: &settings::Download) -> Result<Self> {
        let memory = |mb| format!("SET memory_limit='{mb}MB'");
        let made = Self {
            db: Db::new(&work.join("duckdb"), workers)?,
            sort: memory(limits.sort_memory_mb),
            retry: memory(limits.sort_memory_retry_mb),
        };
        made.db.exec(&made.sort)?;
        made.db
            .exec(include_str!("../resources/sql/place_key.sql"))?;
        Ok(made)
    }
    /// What the manifest names as the version of DuckDB.
    pub fn version(&self) -> Value {
        json!(self.db.version())
    }
    /// Write the rows of the file `from` that meet `bbox` to `to`, by the type's SQL.
    pub fn run(
        &self,
        (_, template): (&str, &str),
        from: &Path,
        bbox: acquire::Box4,
        to: &Path,
        cancel: &AtomicBool,
    ) -> Result<()> {
        let mut sql = template.to_string();
        for (key, value) in ["west", "south", "east", "north"].into_iter().zip(bbox) {
            sql = sql.replace(&format!("${{{key}}}"), &value.to_string())
        }
        sql = sql.replace("${files}", &quote(from));
        let copy = format!(
            "COPY ({sql}) TO {} (FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 16384)",
            quote(to)
        );
        if let Err(error) = self.db.exec(&copy) {
            if !error.to_string().contains("Out of Memory") {
                return Err(error);
            }
            // Some large nested columns cannot spill every sort buffer.
            check(cancel)?;
            if to.exists() {
                fs::remove_file(to)?;
            }
            self.db.exec(&self.retry)?;
            self.db.exec(&copy)?;
            self.db.exec(&self.sort)?;
        }
        Ok(())
    }
}
pub fn quote(path: &Path) -> String {
    format!(
        "'{}'",
        path.to_string_lossy()
            .replace('\\', "/")
            .replace('\'', "''")
    )
}
impl Db {
    /// `work` is the folder for spill files, named by the caller after what it works on and
    /// held by its lock; a leftover of a stopped run is removed, and the folder is removed
    /// when the database is dropped.
    pub fn new(work: &Path, workers: usize) -> Result<Self> {
        if work.exists() {
            fs::remove_dir_all(work)?;
        }
        fs::create_dir_all(work)?;
        let mut d = Self {
            db: std::ptr::null_mut(),
            con: std::ptr::null_mut(),
            tmp: work.to_owned(),
        };
        // SAFETY: null selects an in-memory database. Out pointers refer to live handles.
        unsafe {
            ensure!(
                duckdb_open(std::ptr::null(), &mut d.db) == 0
                    && duckdb_connect(d.db, &mut d.con) == 0,
                "cannot open DuckDB"
            )
        }
        d.exec(&format!("SET threads={workers}; SET memory_limit='768MB'; SET temp_directory={}; SET autoinstall_known_extensions=false; SET autoload_known_extensions=false;",quote(&d.tmp)))?;
        Ok(d)
    }
    pub fn version(&self) -> String {
        // SAFETY: the C library exports a static null-terminated version string.
        unsafe { CStr::from_ptr(duckdb_library_version()) }
            .to_string_lossy()
            .trim_start_matches('v')
            .into()
    }
    pub fn exec(&self, sql: &str) -> Result<()> {
        self.query(sql).map(drop)
    }
    fn query(&self, sql: &str) -> Result<Query> {
        let sql = CString::new(sql)?;
        let mut q = Query(Rows::default());
        // SAFETY: handles are local to the worker. Query owns the returned rows
        // until it is dropped and the error pointer is valid until that time.
        unsafe {
            if duckdb_query(self.con, sql.as_ptr(), &mut q.0) != 0 {
                let p = duckdb_result_error(&mut q.0);
                ensure!(!p.is_null(), "SQL error");
                bail!("{}", CStr::from_ptr(p).to_string_lossy())
            }
        }
        Ok(q)
    }
    // All callers select exactly one non-null UTF-8 JSON expression. Borrow
    // it from DuckDB and release each chunk as soon as its rows are consumed.
    fn json(&self, sql: &str) -> Result<Vec<Value>> {
        let q = self.query(sql)?;
        let mut out = vec![];
        loop {
            // SAFETY: duckdb_fetch_chunk borrows the live result by value.
            let p = unsafe { duckdb_fetch_chunk(q.0) };
            if p.is_null() {
                break;
            }
            let chunk = Chunk(p);
            // SAFETY: column zero is a string vector for the two private SQL
            // templates below. The chunk stays alive until all reads finish.
            unsafe {
                let count = duckdb_data_chunk_get_size(chunk.0);
                let vector = duckdb_data_chunk_get_vector(chunk.0, 0);
                let data = duckdb_vector_get_data(vector).cast::<DbString>();
                for i in 0..count as usize {
                    let s = data.add(i);
                    let n = duckdb_string_t_length(*s);
                    let raw = std::slice::from_raw_parts(duckdb_string_t_data(s), n as usize);
                    out.push(serde_json::from_slice(raw)?)
                }
            }
        }
        Ok(out)
    }
    pub fn rows(&self, sql: &str) -> Result<Vec<Value>> {
        self.json(&format!("SELECT to_json(t) FROM ({sql}) AS t"))
    }
    pub fn arrays(&self, sql: &str) -> Result<Vec<Value>> {
        self.json(&format!("SELECT json_array(*COLUMNS(*)) FROM ({sql}) AS t"))
    }
}
