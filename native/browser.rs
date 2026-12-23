//! What the browser build has instead of an operating system: the functions of its page
//! (`docs/browser-bake.md` lists them), one thread, and files opened once.
use super::*;
use bytes::Bytes;
use parquet::file::reader::{ChunkReader, Length};
use std::{
    io::{BufReader, Read, Seek, SeekFrom},
    sync::{
        Arc,
        atomic::{AtomicU32, Ordering::Relaxed},
    },
};

#[link(wasm_import_module = "terrabake")]
unsafe extern "C" {
    fn http_get(url: *const u8, url_len: usize, range: *const u8, range_len: usize) -> i32;
    fn http_body_len() -> i32;
    fn http_body_take(to: *mut u8);
    fn http_header(name: *const u8, name_len: usize, to: *mut u8, cap: usize) -> i32;
    #[link_name = "progress"]
    fn page_progress(done: u32, total: u32);
}

/// The commands of this build.
const COMMANDS: [&str; 5] = ["fetch", "fetch-terrain", "bake", "bake-terrain", "join"];
pub fn offered(command: &str) -> Result<()> {
    ensure!(
        COMMANDS.contains(&command),
        "{command} is not in the browser build"
    );
    Ok(())
}

/// The page's answer to a request: the status and the body, or none when it had no answer.
/// `range` is the value of the `Range` header, or empty. The call waits for the whole answer.
pub fn get(url: &str, range: &str) -> Option<(u16, Bytes)> {
    // SAFETY: the page reads the two texts during the call.
    let status = unsafe { http_get(url.as_ptr(), url.len(), range.as_ptr(), range.len()) };
    let status = u16::try_from(status).ok().filter(|s| *s > 0)?;
    // SAFETY: the page writes the length it told before, which is the buffer's.
    let body = unsafe {
        let mut body = vec![0; usize::try_from(http_body_len()).ok()?];
        http_body_take(body.as_mut_ptr());
        body
    };
    Some((status, body.into()))
}
/// A header of the last answer, when the page may read it.
pub fn header(name: &str) -> Option<String> {
    let mut text = vec![0; 256];
    loop {
        // SAFETY: the page writes at most the length of the buffer.
        let n = unsafe { http_header(name.as_ptr(), name.len(), text.as_mut_ptr(), text.len()) };
        let n = usize::try_from(n).ok()?;
        if n <= text.len() {
            text.truncate(n);
            return String::from_utf8(text).ok();
        }
        text.resize(n, 0);
    }
}

static DONE: AtomicU32 = AtomicU32::new(0);
static PARTS: AtomicU32 = AtomicU32::new(0);
/// A bake of `total` parts begins.
pub fn parts(total: usize) {
    PARTS.store(total as u32, Relaxed);
    DONE.store(0, Relaxed);
}
/// Tell the page that one more part is done.
pub fn part_done() {
    let done = DONE.fetch_add(1, Relaxed) + 1;
    // SAFETY: two numbers.
    unsafe { page_progress(done, PARTS.load(Relaxed)) }
}

/// The caller's own thread in the place of a pool; `rayon` falls back to it.
pub struct Caller;
impl Caller {
    pub fn install<R>(&self, work: impl FnOnce() -> R) -> R {
        work()
    }
}
pub fn pool(_threads: usize) -> Result<Caller> {
    Ok(Caller)
}

/// A file read in parts through the one handle it was opened with: WASI cannot copy a handle,
/// as the `parquet` crate does for a `File`.
#[derive(Clone)]
pub struct Handle(Arc<fs::File>);
impl Handle {
    pub fn open(path: &Path) -> std::io::Result<Self> {
        Ok(Self(Arc::new(fs::File::open(path)?)))
    }
    pub fn try_clone(&self) -> std::io::Result<Self> {
        Ok(self.clone())
    }
}
impl Length for Handle {
    fn len(&self) -> u64 {
        self.0.metadata().map_or(0, |m| m.len())
    }
}
impl ChunkReader for Handle {
    type T = BufReader<Part>;
    fn get_read(&self, start: u64) -> parquet::errors::Result<Self::T> {
        Ok(BufReader::new(Part {
            file: self.clone(),
            at: start,
        }))
    }
    fn get_bytes(&self, start: u64, length: usize) -> parquet::errors::Result<Bytes> {
        let mut bytes = vec![0; length];
        Part {
            file: self.clone(),
            at: start,
        }
        .read_exact(&mut bytes)?;
        Ok(bytes.into())
    }
}
/// The bytes of a file from `at` on, whatever else is read of it in between.
pub struct Part {
    file: Handle,
    at: u64,
}
impl Read for Part {
    fn read(&mut self, to: &mut [u8]) -> std::io::Result<usize> {
        let mut file = &*self.file.0;
        file.seek(SeekFrom::Start(self.at))?;
        let n = file.read(to)?;
        self.at += n as u64;
        Ok(n)
    }
}
