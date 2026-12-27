//! What the browser build has instead of an operating system: the functions of its page
//! (`docs/browser-bake.md` lists them), one thread that has them, and files opened once.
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

#[cfg(terrabake_threads)]
mod memory;
#[cfg(terrabake_threads)]
#[global_allocator]
static MEMORY: memory::Kept = memory::Kept;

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
    #[cfg(terrabake_threads)]
    if threads::helper() {
        return threads::part_done();
    }
    let done = DONE.fetch_add(1, Relaxed) + 1;
    // SAFETY: two numbers.
    unsafe { page_progress(done, PARTS.load(Relaxed)) }
}

/// The threads a bake is shared among at most.
pub const MOST_WORKERS: usize = if cfg!(terrabake_threads) { 4 } else { 1 };
/// The caller's own thread in the place of a pool, since it alone has the files and the network:
/// `rayon` falls back to it. The bakes share work inside a chunk by `threads` where the module
/// is built with them.
pub struct Caller;
impl Caller {
    pub fn install<R>(&self, work: impl FnOnce() -> R) -> R {
        work()
    }
}
pub fn pool(_threads: usize) -> Result<Caller> {
    Ok(Caller)
}

/// The helpers of a bake in the module built with threads. The command stays on the thread it was
/// started on, which has the page's functions. While the helpers compute, that thread waits
/// and reads and writes the files they ask it for.
#[cfg(terrabake_threads)]
pub mod threads {
    use super::*;
    use std::{
        io,
        sync::{
            Mutex, OnceLock,
            mpsc::{Receiver, Sender, channel},
        },
    };

    /// What the helpers ask of the thread that has the files.
    enum Ask {
        Read(PathBuf, Sender<io::Result<Vec<u8>>>),
        Write(PathBuf, Vec<u8>, Sender<io::Result<()>>),
        PartDone,
        /// The work is done: nothing more is asked.
        Done,
    }
    struct Helpers {
        pool: rayon::ThreadPool,
        asks: Sender<Ask>,
        asked: Mutex<Receiver<Ask>>,
    }
    static HELPERS: OnceLock<Helpers> = OnceLock::new();
    /// The stack of a helper: twice what the native program's threads have.
    const STACK: usize = 4 << 20;

    /// Keep on this thread all that is not given to the helpers: `rayon` would start a thread for it.
    pub fn stay() -> Result<()> {
        let own = rayon::ThreadPoolBuilder::new().num_threads(1);
        Ok(own.use_current_thread().build_global()?)
    }
    /// Start the helpers of a bake with more than one worker.
    pub fn start(workers: usize) -> Result<()> {
        if workers > 1 {
            let pool = rayon::ThreadPoolBuilder::new()
                .num_threads(workers)
                .stack_size(STACK)
                .build()
                .with_context(|| format!("the page did not start {workers} threads"))?;
            let (asks, asked) = channel();
            let asked = Mutex::new(asked);
            let helpers = Helpers { pool, asks, asked };
            ensure!(HELPERS.set(helpers).is_ok(), "the threads are started once");
        }
        Ok(())
    }
    /// The helpers, when the caller is one of them.
    fn of_helper() -> Option<&'static Helpers> {
        HELPERS
            .get()
            .filter(|h| h.pool.current_thread_index().is_some())
    }
    pub fn helper() -> bool {
        of_helper().is_some()
    }

    /// `work`, which uses no file but by `read` and `write`, on the helpers.
    pub fn compute<R: Send>(work: impl FnOnce() -> R + Send) -> R {
        beside(work, || ()).0
    }
    /// `compute` with `own` at the same time on this thread, which has the files. Without helpers,
    /// or on one, `work` comes first.
    pub fn beside<A: Send, B>(work: impl FnOnce() -> A + Send, own: impl FnOnce() -> B) -> (A, B) {
        let Some(helpers) = HELPERS.get().filter(|_| !helper()) else {
            return (work(), own());
        };
        let mut result = None;
        let owned = helpers.pool.in_place_scope(|scope| {
            scope.spawn(|_| {
                result = Some(work());
                helpers.ask(Ask::Done);
            });
            let owned = own();
            helpers.serve();
            owned
        });
        (result.expect("the work is done"), owned)
    }
    impl Helpers {
        fn ask(&self, ask: Ask) {
            self.asks.send(ask).expect("the receiver is never dropped");
        }
        /// Do what the helpers ask for until the work is done.
        fn serve(&self) {
            let asked = self.asked.lock().expect("one thread serves");
            // an answer nobody waits for any more is let go
            loop {
                match asked.recv().expect("the sender is never dropped") {
                    Ask::Read(path, to) => drop(to.send(fs::read(path))),
                    Ask::Write(path, data, to) => drop(to.send(fs::write(path, data))),
                    Ask::PartDone => super::part_done(),
                    Ask::Done => return,
                }
            }
        }
        /// The answer to a question.
        fn answer<R>(&self, ask: impl FnOnce(Sender<R>) -> Ask) -> R {
            let (to, answer) = channel();
            self.ask(ask(to));
            answer.recv().expect("every question is answered")
        }
    }
    /// `fs::read` on the thread that has the files.
    pub fn read(path: impl AsRef<Path>) -> io::Result<Vec<u8>> {
        let path = path.as_ref();
        match of_helper() {
            Some(helpers) => helpers.answer(|to| Ask::Read(path.to_owned(), to)),
            None => fs::read(path),
        }
    }
    /// `fs::write` on the thread that has the files.
    pub fn write(path: impl AsRef<Path>, data: impl AsRef<[u8]>) -> io::Result<()> {
        let (path, data) = (path.as_ref(), data.as_ref());
        match of_helper() {
            Some(helpers) => helpers.answer(|to| Ask::Write(path.to_owned(), data.to_vec(), to)),
            None => fs::write(path, data),
        }
    }
    pub(super) fn part_done() {
        if let Some(helpers) = of_helper() {
            helpers.ask(Ask::PartDone);
        }
    }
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
