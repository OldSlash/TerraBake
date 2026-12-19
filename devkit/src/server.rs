//! A local HTTP server for the fetch, terrain fetch and base map tests: it listens on
//! 127.0.0.1 only, answers each request through the test's handler, records every request
//! with its headers, and can fail, drop a connection, stall before its headers or stall
//! during a body.
use anyhow::{Result, anyhow};
use std::{
    collections::BTreeMap,
    io::Read,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::{Duration, Instant},
};
use tiny_http::{Header, Response, StatusCode};

/// A request as the handler sees it.
#[derive(Clone, Debug)]
pub struct Request {
    pub path: String,
    pub query: String,
    pub headers: Vec<(String, String)>,
    /// how many requests of this path came, this one included
    pub count: usize,
}

impl Request {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }

    /// The value of a query parameter, percent-decoded.
    pub fn param(&self, name: &str) -> Option<String> {
        self.query.split('&').find_map(|pair| {
            let (k, v) = pair.split_once('=')?;
            (k == name).then(|| decode(v))
        })
    }

    /// The (first, last) bytes of a `Range: bytes=a-b` header.
    pub fn range(&self) -> Option<(usize, usize)> {
        let r = self.header("Range")?.strip_prefix("bytes=")?;
        let (a, b) = r.split_once('-')?;
        Some((a.parse().ok()?, b.parse().ok()?))
    }
}

fn decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = vec![];
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'%' if i + 2 < b.len() => {
                let hex = std::str::from_utf8(&b[i + 1..i + 3]).unwrap_or("");
                out.push(u8::from_str_radix(hex, 16).unwrap_or(b'?'));
                i += 3;
            }
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            c => {
                out.push(c);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// What the server answers.
pub enum Reply {
    /// a status, headers and a body
    Answer {
        status: u16,
        headers: Vec<(String, String)>,
        body: Vec<u8>,
    },
    /// no HTTP answer: a broken connection, as the client sees it
    Drop,
    /// no answer until the server's release (or `limit`), then a drop
    StallHeaders { limit: Duration },
    /// headers announcing `length` bytes and the first bytes of the body, then nothing until
    /// the server's release (or `limit`)
    StallBody {
        length: usize,
        first: Vec<u8>,
        limit: Duration,
    },
}

impl Reply {
    pub fn ok(body: Vec<u8>) -> Self {
        Reply::Answer {
            status: 200,
            headers: vec![],
            body,
        }
    }
    pub fn status(status: u16, body: &[u8]) -> Self {
        Reply::Answer {
            status,
            headers: vec![],
            body: body.to_vec(),
        }
    }
    pub fn with_header(mut self, name: &str, value: &str) -> Self {
        if let Reply::Answer { headers, .. } = &mut self {
            headers.push((name.to_owned(), value.to_owned()));
        }
        self
    }
}

type Handler = dyn Fn(&Request) -> Reply + Send + Sync;

/// A running server; it stops when dropped.
pub struct Server {
    pub base: String,
    http: Arc<tiny_http::Server>,
    requests: Arc<Mutex<Vec<Request>>>,
    released: Arc<AtomicBool>,
    acceptor: Option<thread::JoinHandle<()>>,
}

/// A body that gives its first bytes, then waits for the release or its limit.
struct Stalled {
    first: Vec<u8>,
    at: usize,
    limit: Instant,
    released: Arc<AtomicBool>,
}

impl Read for Stalled {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        if self.at < self.first.len() {
            let n = buf.len().min(self.first.len() - self.at);
            buf[..n].copy_from_slice(&self.first[self.at..self.at + n]);
            self.at += n;
            return Ok(n);
        }
        while !self.released.load(Ordering::Relaxed) && Instant::now() < self.limit {
            thread::sleep(Duration::from_millis(10));
        }
        Err(std::io::Error::other("stalled body ends"))
    }
}

fn header(k: &str, v: &str) -> Header {
    Header::from_bytes(k.as_bytes(), v.as_bytes()).expect("a valid header")
}

impl Server {
    /// A server answering every request through `handler`, each on a thread of its own.
    pub fn start(handler: impl Fn(&Request) -> Reply + Send + Sync + 'static) -> Result<Self> {
        let http = Arc::new(tiny_http::Server::http("127.0.0.1:0").map_err(|e| anyhow!("{e}"))?);
        let port = http
            .server_addr()
            .to_ip()
            .ok_or_else(|| anyhow!("no address"))?
            .port();
        let requests = Arc::new(Mutex::new(Vec::<Request>::new()));
        let released = Arc::new(AtomicBool::new(false));
        let handler: Arc<Handler> = Arc::new(handler);
        let acceptor = {
            let (http, requests, released) = (http.clone(), requests.clone(), released.clone());
            thread::spawn(move || {
                for incoming in http.incoming_requests() {
                    let (handler, requests, released) =
                        (handler.clone(), requests.clone(), released.clone());
                    thread::spawn(move || serve(incoming, &*handler, &requests, &released));
                }
            })
        };
        Ok(Self {
            base: format!("http://127.0.0.1:{port}"),
            http,
            requests,
            released,
            acceptor: Some(acceptor),
        })
    }

    /// A server of fixed bytes by path: 200 with an ETag for a path it holds, 404 for any other.
    pub fn routes(routes: BTreeMap<String, Vec<u8>>) -> Result<Self> {
        Self::start(move |r| match routes.get(&r.path) {
            Some(body) => {
                Reply::ok(body.clone()).with_header("ETag", &format!("\"{}\"", body.len()))
            }
            None => Reply::status(404, b"not found"),
        })
    }

    /// Every request so far.
    pub fn requests(&self) -> Vec<Request> {
        self.requests.lock().unwrap().clone()
    }

    /// End every stall at once.
    pub fn release(&self) {
        self.released.store(true, Ordering::Relaxed);
    }
}

fn serve(
    incoming: tiny_http::Request,
    handler: &Handler,
    requests: &Mutex<Vec<Request>>,
    released: &Arc<AtomicBool>,
) {
    let url = incoming.url().to_owned();
    let (path, query) = url.split_once('?').unwrap_or((&url, ""));
    let request = {
        let mut seen = requests.lock().unwrap();
        let count = seen.iter().filter(|r| r.path == path).count() + 1;
        let r = Request {
            path: path.to_owned(),
            query: query.to_owned(),
            headers: incoming
                .headers()
                .iter()
                .map(|h| (h.field.to_string(), h.value.to_string()))
                .collect(),
            count,
        };
        seen.push(r.clone());
        r
    };
    let reply = handler(&request);
    let closing = || header("Connection", "close");
    let _ = match reply {
        Reply::Answer {
            status,
            headers,
            body,
        } => {
            let mut response = Response::from_data(body).with_status_code(StatusCode(status));
            for (k, v) in headers {
                response.add_header(header(&k, &v));
            }
            incoming.respond(response)
        }
        Reply::Drop => {
            // no HTTP answer at all: the client sees the connection fail at once
            let mut w = incoming.into_writer();
            let _ = std::io::Write::write_all(&mut w, b"BROKEN\r\n\r\n");
            let _ = std::io::Write::flush(&mut w);
            Ok(())
        }
        Reply::StallHeaders { limit } => {
            let end = Instant::now() + limit;
            while !released.load(Ordering::Relaxed) && Instant::now() < end {
                thread::sleep(Duration::from_millis(10));
            }
            incoming.respond(Response::new(
                StatusCode(200),
                vec![closing()],
                std::io::empty(),
                Some(1),
                None,
            ))
        }
        Reply::StallBody {
            length,
            first,
            limit,
        } => incoming.respond(Response::new(
            StatusCode(200),
            vec![closing()],
            Stalled {
                first,
                at: 0,
                limit: Instant::now() + limit,
                released: released.clone(),
            },
            Some(length),
            None,
        )),
    };
}

impl Drop for Server {
    fn drop(&mut self) {
        self.release();
        self.http.unblock();
        if let Some(t) = self.acceptor.take() {
            let _ = t.join();
        }
    }
}
