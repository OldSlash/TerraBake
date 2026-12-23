//! A request over the system's network.
use super::*;
use tokio::runtime::{Builder, Runtime};

pub struct Client {
    http: reqwest::Client,
    runtime: Runtime,
}
pub fn client(connect: Duration, wait: Duration) -> Result<Client> {
    Ok(Client {
        http: reqwest::Client::builder()
            .user_agent(concat!("terrabake-native/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(connect)
            .read_timeout(wait)
            .build()?,
        runtime: Builder::new_current_thread().enable_all().build()?,
    })
}
impl Client {
    // Keep one in-flight future across timer ticks. Dropping it cancels both
    // the wait for headers and the body read, without a detached worker.
    pub fn request(&self, ask: &Ask, cancel: &AtomicBool) -> Result<Result<Reply, Failure>> {
        let mut req = self.http.get(ask.url.clone());
        if !ask.timeout.is_zero() {
            req = req.timeout(ask.timeout)
        }
        if let Some(range) = ask.range() {
            req = req.header("Range", range)
        }
        if let Some(tag) = ask.etag {
            req = req.header("If-Match", tag);
        }
        self.runtime.block_on(async {
            let mut pending = std::pin::pin!(async {
                let mut res = req.send().await?;
                let status = res.status().as_u16();
                let mut bytes = bytes::BytesMut::new();
                if let Some(counter) = ask.counter {
                    while let Some(chunk) = res.chunk().await? {
                        counter.fetch_add(chunk.len() as u64, Relaxed);
                        if status == 206 {
                            bytes.extend_from_slice(&chunk);
                        }
                    }
                }
                if status != 404 {
                    res.error_for_status_ref()?;
                }
                let field = |k: &str| json!(res.headers().get(k).and_then(|s| s.to_str().ok()));
                Ok(Reply {
                    etag: field("etag"),
                    modified: field("last-modified"),
                    status,
                    bytes: if ask.counter.is_some() {
                        bytes.freeze()
                    } else {
                        res.bytes().await?
                    },
                })
            });
            loop {
                check(cancel)?;
                if let Ok(result) =
                    tokio::time::timeout(Duration::from_millis(50), pending.as_mut()).await
                {
                    check(cancel)?;
                    return Ok(result.map_err(failure));
                }
            }
        })
    }
}
fn failure(e: reqwest::Error) -> Failure {
    let repeat = e.status().map_or_else(
        // A pooled connection can be closed by S3 before it sends headers.
        // reqwest reports that as a request error, not a connect error.
        || {
            e.is_connect()
                || e.is_timeout()
                || e.is_body()
                || e.is_decode()
                || (e.is_request() && !e.is_builder() && !e.is_redirect())
        },
        |s| passing(s.as_u16()),
    );
    Failure {
        error: e.into(),
        repeat,
    }
}
