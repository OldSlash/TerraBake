use super::*;
use std::{
    collections::HashMap,
    path::Path,
    sync::{
        LazyLock, Mutex,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
};

#[unsafe(no_mangle)]
pub extern "C" fn tbr_poll(id: u64) -> i32 {
    jobs::poll(id)
}
#[unsafe(no_mangle)]
pub extern "C" fn tbr_cancel(id: u64) -> i32 {
    jobs::cancel(id)
}
#[unsafe(no_mangle)]
pub extern "C" fn tbr_release(id: u64) -> i32 {
    jobs::release(id)
}
#[unsafe(no_mangle)]
pub extern "C" fn tbr_size(id: u64) -> u64 {
    jobs::size(id)
}
/// # Safety
/// The caller must provide a writable buffer of capacity bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn tbr_copy(id: u64, offset: u64, dst: *mut u8, capacity: usize) -> usize {
    // SAFETY: The caller supplies the writable span.
    unsafe { jobs::copy(id, offset, dst, capacity) }
}
#[unsafe(no_mangle)]
pub extern "C" fn tbr_abi_version() -> u32 {
    1
}

/// # Safety
/// Input must be readable until return. No caller memory is retained.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn tbr_verify_city(data: *const u8, len: usize) -> i32 {
    if data.is_null() || len == 0 || len > i32::MAX as usize {
        return 0;
    }
    std::panic::catch_unwind(|| {
        // SAFETY: The caller guarantees this span during verification.
        let bytes = unsafe { std::slice::from_raw_parts(data, len) };
        i32::from(verify_city(bytes::Bytes::copy_from_slice(bytes)).is_ok())
    })
    .unwrap_or(0)
}

/// # Safety
/// Valid input and optional companion spans are borrowed only for this call.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn tbr_start(
    data: *const u8,
    len: usize,
    path: i32,
    mask: u32,
    extra: *const u8,
    extra_len: usize,
    fields: u32,
) -> u64 {
    // SAFETY: Same borrowed spans, no notification.
    unsafe { submit(data, len, path, mask, extra, extra_len, fields, None) }
}

/// # Safety
/// Same spans as tbr_start. The callback and its context must remain valid
/// through release. The callback must return normally on the worker thread.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn tbr_start_notify(
    data: *const u8,
    len: usize,
    path: i32,
    mask: u32,
    extra: *const u8,
    extra_len: usize,
    fields: u32,
    notify: Option<jobs::Notify>,
    context: usize,
) -> u64 {
    let Some(notify) = notify else { return 0 };
    // SAFETY: The caller guarantees both spans and the notification lifetime.
    unsafe {
        submit(
            data,
            len,
            path,
            mask,
            extra,
            extra_len,
            fields,
            Some((notify, context)),
        )
    }
}

type Snapshots = HashMap<u64, Arc<snapshot::Snapshot>>;
static SNAPSHOTS: LazyLock<Mutex<Snapshots>> = LazyLock::new(|| Mutex::new(HashMap::new()));
fn snapshots() -> std::sync::MutexGuard<'static, Snapshots> {
    SNAPSHOTS.lock().unwrap_or_else(|e| e.into_inner())
}

/// # Safety
/// Both input spans must be readable and available writable until return.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn tbr_snapshot_open(
    folder: *const u8,
    len: usize,
    manifest: *const u8,
    size: usize,
    flags: u32,
    available: *mut u32,
) -> u64 {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    if folder.is_null()
        || manifest.is_null()
        || available.is_null()
        || len == 0
        || len > i32::MAX as usize
        || size == 0
        || size > 1024 * 1024
        || flags > 1
    {
        return 0;
    }
    std::panic::catch_unwind(|| {
        // SAFETY: The caller supplies both spans for the duration of this call.
        let path = unsafe { std::slice::from_raw_parts(folder, len) };
        let data = unsafe { std::slice::from_raw_parts(manifest, size) };
        let Ok(path) = std::str::from_utf8(path) else {
            return 0;
        };
        let Ok(pin) = snapshot::parse(data, Path::new(path)) else {
            return 0;
        };
        // SAFETY: The output belongs to the caller until this call returns.
        unsafe { available.write(pin.fields) };
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        snapshots().insert(id, Arc::new(pin.with_tile_verification(flags == 0)));
        id
    })
    .unwrap_or(0)
}

#[unsafe(no_mangle)]
pub extern "C" fn tbr_snapshot_release(id: u64) -> i32 {
    if snapshots().remove(&id).is_some() {
        1
    } else {
        -1
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn tbr_snapshot_read(
    id: u64,
    grid: i32,
    strip: i32,
    i: i32,
    j: i32,
    layers: u32,
    fields: u32,
    notify: Option<jobs::Notify>,
    context: usize,
) -> u64 {
    if !matches!(grid, 0 | 1) {
        return 0;
    }
    let Some(pin) = snapshots().get(&id).cloned() else {
        return 0;
    };
    jobs::start(false, notify.map(|f| (f, context)), move |c| {
        snapshot_result(
            &pin,
            (grid == 1).then_some(strip),
            [i, j],
            layers,
            fields,
            c,
        )
    })
}

fn snapshot_result(
    pin: &snapshot::Snapshot,
    strip: Option<i32>,
    address: Q,
    layers: u32,
    fields: u32,
    c: &AtomicBool,
) -> Result<Vec<u8>> {
    let (tile, extra) = pin.read(strip, address, layers & !HEADER_FACTS, fields, c)?;
    let mut buf = pack(&tile, c)?;
    if let Some(extra) = extra {
        pack_extras(&mut buf, &extra, fields, c)?;
    } else {
        buf.extend(0u32.to_le_bytes());
    }
    if layers & HEADER_FACTS != 0 {
        pack_header(&mut buf, &tile)?;
    }
    Ok(buf)
}

/// # Safety
/// The caller owns both readable spans until return. The optional notification
/// and its context must stay valid through release, as for tbr_start_notify.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn tbr_start_snapshot(
    folder: *const u8,
    len: usize,
    manifest: *const u8,
    size: usize,
    grid: i32,
    strip: i32,
    i: i32,
    j: i32,
    layers: u32,
    fields: u32,
    notify: Option<jobs::Notify>,
    context: usize,
) -> u64 {
    if folder.is_null()
        || manifest.is_null()
        || len == 0
        || len > i32::MAX as usize
        || size == 0
        || size > 1024 * 1024
        || !matches!(grid, 0 | 1)
    {
        return 0;
    }
    std::panic::catch_unwind(|| {
        // SAFETY: Both spans are copied while the caller still owns them.
        let path = unsafe { std::slice::from_raw_parts(folder, len) }.to_vec();
        let data = unsafe { std::slice::from_raw_parts(manifest, size) }.to_vec();
        jobs::start(false, notify.map(|f| (f, context)), move |c| {
            let snapshot = snapshot::parse(&data, Path::new(std::str::from_utf8(&path)?))?;
            snapshot_result(
                &snapshot,
                (grid == 1).then_some(strip),
                [i, j],
                layers,
                fields,
                c,
            )
        })
    })
    .unwrap_or(0)
}

#[allow(clippy::too_many_arguments)]
unsafe fn submit(
    data: *const u8,
    len: usize,
    path: i32,
    mask: u32,
    extra: *const u8,
    extra_len: usize,
    fields: u32,
    notification: Option<(jobs::Notify, usize)>,
) -> u64 {
    if data.is_null()
        || len == 0
        || len > i32::MAX as usize
        || !matches!(path, 0 | 1)
        || extra_len > i32::MAX as usize
        || (extra_len != 0 && extra.is_null())
    {
        return 0;
    }
    std::panic::catch_unwind(|| {
        // SAFETY: the caller owns both input buffers until this function returns.
        let input = unsafe { std::slice::from_raw_parts(data, len) }.to_vec();
        let more = if extra_len == 0 {
            None
        } else {
            Some(unsafe { std::slice::from_raw_parts(extra, extra_len) }.to_vec())
        };
        jobs::start(false, notification, move |c| {
            let layers = mask & !HEADER_FACTS;
            let tile = if path == 1 {
                read_file(Path::new(std::str::from_utf8(&input)?), layers, c)?
            } else {
                read_memory(input.into(), layers, c)?
            };
            let mut buf = pack(&tile, c)?;
            if let Some(extra) = more {
                let result = if path == 1 {
                    extras::file(
                        &tile.header,
                        Path::new(std::str::from_utf8(&extra)?),
                        fields,
                    )?
                } else {
                    extras::memory(&tile.header, extra.into(), fields)?
                };
                pack_extras(&mut buf, &result, fields, c)?;
            } else {
                ensure!(fields == 0, "missing companion");
                buf.extend(0u32.to_le_bytes());
            }
            if mask & HEADER_FACTS != 0 {
                pack_header(&mut buf, &tile)?;
            }
            Ok(buf)
        })
    })
    .unwrap_or(0)
}

/// The header facts a game needs beside the rows, after the result: the integers of
/// `cut_anchors`, those of `anchorless_rows` (each a count and its values, none when the
/// header holds no such field) and the header as the file stores it (a byte length and its
/// UTF-8 JSON).
fn pack_header(buf: &mut Vec<u8>, tile: &Selection) -> Result<()> {
    for key in [codec::CUT_ANCHORS, codec::ANCHORLESS_ROWS] {
        let values = tile.header[key].as_array().map_or(&[][..], Vec::as_slice);
        buf.extend(i32::try_from(values.len())?.to_le_bytes());
        for v in values {
            let n = v
                .as_i64()
                .or_else(|| v.as_f64().filter(|f| f.fract() == 0.).map(|f| f as i64))
                .and_then(|n| i32::try_from(n).ok())
                .with_context(|| format!("{key} holds {v}, not a 32-bit integer"))?;
            buf.extend(n.to_le_bytes());
        }
    }
    let text = tile.header_text.as_bytes();
    buf.extend(i32::try_from(text.len())?.to_le_bytes());
    buf.extend(text);
    Ok(())
}

fn pack(tile: &Selection, c: &AtomicBool) -> Result<Vec<u8>> {
    let h = &tile.header;
    let mut out = Vec::new();
    for v in [
        &h["unit_m"],
        &h["system"]["longitude_of_origin"],
        &h["system"]["latitude_of_origin"],
        &h["system"]["scale_factor"],
    ] {
        out.extend(num(v)?.to_le_bytes())
    }
    let mut features = vec![];
    let mut points = vec![];
    let mut parts = vec![];
    let mut spans = vec![];
    let mut nodes = vec![];
    let mut heights = vec![];
    let mut verified = vec![];
    for &i in &tile.verified {
        verified.push(i32::try_from(i)?)
    }
    for r in &tile.rows {
        ensure!(!c.load(Ordering::Relaxed), "cancelled");
        let road = r.road.as_deref();
        let (key, dist) = r.line.unwrap_or_default();
        features.extend([
            r.layer as i32,
            r.kind as i32,
            r.block,
            r.height as i32,
            r.min as i32,
            r.source as i32,
            r.has_parts as i32,
            r.marking as i32,
            r.cuts[0] as i32,
            r.cuts[1] as i32,
            r.line.is_some() as i32,
            key as i32,
            (key >> 32) as i32,
            dist as i32,
            road.map_or(0, |v| v.class as i32),
            road.map_or(0, |v| v.subclass as i32),
            road.map_or(0, |v| v.oneway as i32),
            i32::try_from(parts.len() / 2)?,
            i32::try_from(spans.len() / 4)?,
            i32::try_from(nodes.len() / 2)?,
            i32::try_from(heights.len())?,
        ]);
        for part in &r.parts {
            parts.extend([part.role as i32, i32::try_from(points.len() / 2)?]);
            for xy in &part.pts {
                points.extend(*xy)
            }
        }
        if let Some(rd) = road {
            spans.extend_from_slice(&rd.spans);
            for &(v, n) in &rd.nodes {
                nodes.extend([i32::try_from(v)?, i32::try_from(n)?]);
            }
        }
        heights.extend_from_slice(&r.zs);
    }
    for data in [verified, features, parts, points, spans, nodes, heights] {
        out.extend(i32::try_from(data.len())?.to_le_bytes());
        for i in data {
            out.extend(i.to_le_bytes())
        }
    }
    Ok(out)
}

fn put_text(buf: &mut Vec<u8>, v: &Value) -> Result<()> {
    if let Some(s) = v.as_str() {
        buf.extend(i32::try_from(s.len())?.to_le_bytes());
        buf.extend(s.as_bytes())
    } else {
        buf.extend((-1i32).to_le_bytes())
    }
    Ok(())
}
fn pack_extras(
    buf: &mut Vec<u8>,
    extras: &extras::Extras,
    fields: u32,
    c: &AtomicBool,
) -> Result<()> {
    buf.extend(extras.available.to_le_bytes());
    buf.extend((fields & extras.available).to_le_bytes());
    for (i, key) in extras::FIELDS.iter().enumerate() {
        let Some(data) = extras.values.get(key) else {
            continue;
        };
        let rows = if i == 0 { &data[1] } else { data }
            .as_array()
            .context("extra array")?;
        buf.extend(i32::try_from(rows.len())?.to_le_bytes());
        for v in rows {
            ensure!(!c.load(Ordering::Relaxed), "cancelled");
            match i {
                0 => put_text(
                    buf,
                    &v.as_u64()
                        .map(|j| &data[0][j as usize])
                        .cloned()
                        .unwrap_or_default(),
                )?,
                8 if v.is_null() => put_text(buf, v)?,
                1 | 8 => {
                    put_text(buf, &v[0])?;
                    if i == 1 {
                        for xy in [&v[1], &v[2]] {
                            buf.extend(i32::try_from(xy.as_i64().context("point")?)?.to_le_bytes())
                        }
                        put_text(buf, &v[3])?;
                        put_text(buf, &v[4])?;
                    } else {
                        put_text(buf, &v[1])?;
                    }
                    let sources = v[if i == 1 { 5 } else { 2 }]
                        .as_array()
                        .context("place sources")?;
                    buf.extend(i32::try_from(sources.len())?.to_le_bytes());
                    for s in sources {
                        for k in 0..3 {
                            put_text(buf, &s[k])?
                        }
                    }
                }
                4 => buf.extend((v.as_i64().unwrap_or(-1) as i32).to_le_bytes()),
                6 | 7 if !v.is_null() => put_text(buf, &Value::String(serde_json::to_string(v)?))?,
                _ => put_text(buf, v)?,
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;

    static CALLS: AtomicUsize = AtomicUsize::new(0);
    extern "C" fn unexpected(_: usize, _: i32) {
        CALLS.fetch_add(1, Ordering::Relaxed);
    }

    /// The result of a read of `data` from memory with `mask`.
    fn result(data: &[u8], mask: u32) -> Vec<u8> {
        // SAFETY: The input lives until tbr_start returns and there is no companion.
        let id = unsafe { tbr_start(data.as_ptr(), data.len(), 0, mask, std::ptr::null(), 0, 0) };
        assert_ne!(id, 0);
        while tbr_poll(id) == 0 {
            std::thread::sleep(std::time::Duration::from_millis(1));
        }
        assert_eq!(tbr_poll(id), 1);
        let mut out = vec![0; tbr_size(id) as usize];
        // SAFETY: out is writable for its whole length.
        assert_eq!(
            unsafe { tbr_copy(id, 0, out.as_mut_ptr(), out.len()) },
            out.len()
        );
        assert_eq!(tbr_release(id), 1);
        out
    }

    #[test]
    fn header_facts_after_the_result() {
        let run = AtomicBool::new(false);
        for (name, data) in [
            (
                "tile_anchors",
                &include_bytes!("../../testdata/golden/tile_anchors.city.parquet")[..],
            ),
            (
                "tile_point",
                &include_bytes!("../../testdata/golden/tile_point.city.parquet")[..],
            ),
        ] {
            let tile = read_memory(bytes::Bytes::copy_from_slice(data), 0, &run).unwrap();
            for layers in [0, 2, ALL] {
                let plain = result(data, layers);
                let facts = result(data, layers | HEADER_FACTS);
                assert_eq!(&facts[..plain.len()], &plain[..], "{name}");
                let mut at = plain.len();
                let mut int = || {
                    at += 4;
                    i32::from_le_bytes(facts[at - 4..at].try_into().unwrap())
                };
                for key in [codec::CUT_ANCHORS, codec::ANCHORLESS_ROWS] {
                    let listed: Vec<i64> = tile.header[key]
                        .as_array()
                        .map_or(vec![], |a| a.iter().map(|v| v.as_i64().unwrap()).collect());
                    let n = int();
                    assert_eq!(n as usize, listed.len(), "{name} {key}");
                    let held: Vec<i64> = (0..n).map(|_| i64::from(int())).collect();
                    assert_eq!(held, listed, "{name} {key}");
                }
                let n = int() as usize;
                assert_eq!(facts.len() - at, n, "{name}");
                assert_eq!(&facts[at..], tile.header_text.as_bytes(), "{name}");
            }
        }
        // The anchors of the golden tile: five cut ends off the ground, row 4 listed.
        let tile = read_memory(
            bytes::Bytes::from_static(include_bytes!(
                "../../testdata/golden/tile_anchors.city.parquet"
            )),
            0,
            &run,
        )
        .unwrap();
        assert_eq!(
            tile.header[codec::CUT_ANCHORS].as_array().unwrap().len(),
            15
        );
        assert_eq!(tile.header[codec::ANCHORLESS_ROWS], serde_json::json!([4]));
        // Any other bit beyond the layers is refused.
        let data = include_bytes!("../../testdata/golden/tile_point.city.parquet");
        // SAFETY: as in result.
        let id = unsafe {
            tbr_start(
                data.as_ptr(),
                data.len(),
                0,
                1 << 30,
                std::ptr::null(),
                0,
                0,
            )
        };
        while tbr_poll(id) == 0 {
            std::thread::sleep(std::time::Duration::from_millis(1));
        }
        assert_eq!(tbr_poll(id), 2);
        assert_eq!(tbr_release(id), 1);
        assert_eq!(tbr_abi_version(), 1);
    }

    #[test]
    fn rejected_submissions_never_notify() {
        let data = [0u8];
        for (len, callback) in [(0, Some(unexpected as jobs::Notify)), (1, None)] {
            // SAFETY: Both lengths fit the live input and there is no companion.
            let id = unsafe {
                tbr_start_notify(
                    data.as_ptr(),
                    len,
                    0,
                    1,
                    std::ptr::null(),
                    0,
                    0,
                    callback,
                    0,
                )
            };
            assert_eq!(id, 0);
        }
        assert_eq!(CALLS.load(Ordering::Relaxed), 0);
    }
}
