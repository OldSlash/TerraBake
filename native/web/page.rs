//! A request through the page of the browser build.
use super::*;

pub struct Client;
/// The limits of a request are the page's.
pub fn client(_connect: Duration, _wait: Duration) -> Result<Client> {
    Ok(Client)
}
impl Client {
    pub fn request(&self, ask: &Ask, _cancel: &AtomicBool) -> Result<Result<Reply, Failure>> {
        let range = ask.range().unwrap_or_default();
        // The tag is not sent: with `If-Match` the browser would first have to ask the server
        // whether the page may send it. The caller compares the answer's tag.
        let _ = (ask.timeout, ask.etag);
        let failure = |why: String, repeat| {
            Ok(Err(Failure {
                error: anyhow::anyhow!("{why} for url ({})", ask.url),
                repeat,
            }))
        };
        let Some((status, bytes)) = browser::get(ask.url.as_str(), &range) else {
            return failure("no answer".into(), true);
        };
        if let Some(counter) = ask.counter {
            counter.fetch_add(bytes.len() as u64, Relaxed);
        }
        if status >= 400 && status != 404 {
            return failure(format!("HTTP status {status}"), passing(status));
        }
        Ok(Ok(Reply {
            bytes,
            etag: json!(browser::header("etag")),
            modified: json!(browser::header("last-modified")),
            status,
        }))
    }
}
