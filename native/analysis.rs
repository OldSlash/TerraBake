//! Canonical dumps and size reports. Decode one record batch at a time.
use super::*;
use arrow_array::*;
use codec::values;
use std::fmt::Write;
use types::{Int8Type, Int32Type};
fn leaves(v: &Value, path: &str, lines: &mut Vec<(String, String)>) {
    match v {
        Value::Object(o) if !o.is_empty() => {
            for (k, item) in o {
                leaves(item, &format!("{path}.{k}"), lines)
            }
        }
        Value::Array(a) if !a.is_empty() => {
            for (i, item) in a.iter().enumerate() {
                leaves(item, &format!("{path}.{i}"), lines)
            }
        }
        _ => {
            let text = if let Some(f) = v.as_f64() {
                if f.fract() == 0. && f.abs() < 9007199254740992. {
                    (f as i64).to_string()
                } else {
                    format!("f64:{:016x}", f.to_bits())
                }
            } else {
                v.to_string()
            };
            lines.push((path[1..].into(), text))
        }
    }
}
fn attributes(b: &RecordBatch, i: usize, r: &Row, out: &mut String) -> Result<()> {
    let keys: &[&str] = match r.layer {
        1 => &[
            "has_parts",
            "height_dm",
            "height_source",
            "min_height_dm",
            "spans",
        ],
        2 => &[
            "class",
            "cut_end",
            "cut_start",
            "line_key",
            "node",
            "node_vertex",
            "oneway",
            "piece_start_dm",
            "spans",
            "subclass",
            "zs",
        ],
        4 => &["cut_end", "cut_start", "line_key", "piece_start_dm"],
        7 => &[
            "cut_end",
            "cut_start",
            "height_dm",
            "height_source",
            "line_key",
            "piece_start_dm",
        ],
        6 => &["spans"],
        9 => &["marking"],
        10 => &["zs"],
        11 => &["height_dm"],
        _ => &[],
    };
    for &k in keys {
        let Some(c) = b.column_by_name(k) else {
            continue;
        };
        // only a file with corrections says something of a building or a tree there
        if k == "spans" && r.layer != 2 && c.is_null(i) {
            continue;
        }
        write!(out, "attr {k}")?;
        if c.as_any().is::<ListArray>() {
            if c.is_valid(i) {
                for v in values::<Int32Type>(b, k, i)? {
                    write!(out, " {v}")?
                }
            }
        } else if c.is_null(i) {
            out.push_str(" null")
        } else {
            macro_rules! scalar {
                ($t:ty) => {
                    if let Some(a) = c.as_any().downcast_ref::<$t>() {
                        write!(out, " {}", a.value(i))?
                    }
                };
            }
            scalar!(BooleanArray);
            scalar!(UInt16Array);
            scalar!(UInt8Array);
            scalar!(UInt32Array);
            scalar!(UInt64Array);
            // A line column stored signed prints its bits unsigned.
            if let Some(a) = c.as_any().downcast_ref::<Int64Array>() {
                write!(out, " {}", a.value(i) as u64)?
            }
            if let Some(a) = c.as_any().downcast_ref::<Int32Array>() {
                write!(out, " {}", a.value(i) as u32)?
            }
        }
        out.push('\n')
    }
    for p in &r.parts {
        let role = match p.role {
            1 => "hole",
            2 => "line",
            3 => "point",
            _ => "outer",
        };
        writeln!(out, "part {role} {}", p.pts.len())?;
        for [x, y] in &p.pts {
            writeln!(out, "vertex {x} {y}")?
        }
    }
    Ok(())
}
pub fn round(v: f64, n: usize) -> f64 {
    // Scaling first can erase which side of a decimal midpoint the input
    // occupied. Round the original binary value once, as Python's `round` does.
    format!("{v:.n$}").parse().unwrap()
}
fn add(v: &mut Value, k: &str, n: i64) {
    v[k] = json!(v[k].as_i64().unwrap_or(0) + n)
}
pub fn file(args: &Args, cancel: &AtomicBool) -> Result<Vec<u8>> {
    ensure!(args.areas.len() == 1, "expected a file");
    let data = fs::read(&args.areas[0])?;
    let (stats, text) = summarize(data, args.command == "dump", cancel)?;
    if args.command == "dump" {
        Ok(text.into_bytes())
    } else {
        output(stats)
    }
}
pub fn summarize(data: Vec<u8>, dump: bool, cancel: &AtomicBool) -> Result<(Value, String)> {
    let bytes = data.len();
    let (h, reader) = codec::inspect(data.into())?;
    let meta = reader.metadata().clone();

    let city = h["format"] == "citymap";
    let mut text = String::new();
    if dump {
        writeln!(text, "{}-dump 0", h["format"].as_str().unwrap())?;
        let mut lines = vec![];
        leaves(&h, "", &mut lines);
        lines.sort();
        for (path, v) in lines {
            writeln!(text, "header {path} {v}")?
        }
    }
    let mut stats = json!({"file_bytes":bytes});
    if city {
        let mut layers = json!({});
        report::columns(&h, &meta, &mut layers)?;
        let mut indices = HashMap::<i8, usize>::new();
        codec::rows(&h, reader, |b, i, r| {
            check(cancel)?;
            let l = terrabake_reader::layer_name(r.layer.into());
            let idx = indices.entry(r.layer).or_default();
            let layer = &mut layers[&l];
            if dump {
                if *idx == 0 {
                    writeln!(text, "layer {l} {} {}", r.layer, layer["features"])?
                }
                writeln!(text, "feature {idx} block {} kind {}", r.block, r.kind)?;
                attributes(b, i, &r, &mut text)?
            }
            *idx += 1;
            add(layer, "vertices", r.points().count() as i64);
            Ok(())
        })?;
        let [w, s, e, n]: acquire::Box4 = serde_json::from_value(h["extent_m"].clone())?;
        stats = report::sizes(layers, bytes, (e - w) * (n - s) / 1e6);
    } else {
        let mut stored = json!({});
        for group in meta.row_groups() {
            for c in group.columns() {
                add(
                    &mut stored,
                    &c.column_path().parts()[0],
                    c.compressed_size(),
                )
            }
        }
        let count = |key: &str| -> Result<i64> {
            h[key]
                .as_i64()
                .filter(|v| *v > 0 && *v <= i32::MAX as i64)
                .context("bad grid")
        };
        let nx = count("points_x")?;
        let ny = count("points_y")?;
        let cols = count("blocks_x")?;
        let [x0, y0]: [i64; 2] = serde_json::from_value(h["first_point"].clone())?;
        let k = (num(&h["block_m"])? / num(&h["cell_m"])?).round() as i64;
        ensure!(k > 0, "bad block size");
        let span = |x: i64, n: i64, i: i64| {
            if h["tile"].is_object() {
                return n;
            }
            let a = (x.div_euclid(k) + i) * k;
            (a + k).min(x + n) - a.max(x)
        };
        let mut blocks = 0;
        let mut lo = i32::MAX;
        let mut hi = i32::MIN;
        let mut total = 0;
        let mut counts = vec![0i64; h["sources"].as_array().context("sources")?.len() + 1];
        // A single terrain row holds a full block of samples.
        for batch in reader.with_batch_size(1).build()? {
            check(cancel)?;
            let b = batch?;
            for i in 0..b.num_rows() {
                let width = span(x0, nx, blocks % cols);
                let height = span(y0, ny, blocks / cols);
                let src = values::<Int8Type>(&b, "sources", i)?;
                let z = values::<Int32Type>(&b, "heights", i)?;
                ensure!(
                    width > 0
                        && height > 0
                        && z.len() == (width * height) as usize
                        && src.len() == z.len(),
                    "bad terrain block"
                );
                let mut by = vec![0; counts.len()];
                let mut min = i32::MAX;
                let mut max = i32::MIN;
                let mut sum = 0i64;
                let mut prev = 0i32;
                let mut crc = crc32fast::Hasher::new();
                for row in z.chunks(width as usize) {
                    let mut left = prev;
                    for (j, d) in row.iter().enumerate() {
                        left = left.checked_add(*d).context("terrain overflow")?;
                        if j == 0 {
                            prev = left
                        }
                        sum += left as i64;
                        min = min.min(left);
                        max = max.max(left);
                        if dump {
                            crc.update(&left.to_le_bytes())
                        }
                    }
                }
                for &a in src {
                    *by.get_mut(a as usize).context("bad terrain source")? += 1
                }
                if dump {
                    write!(
                        text,
                        "block {blocks} points {width} {height} min {min} max {max} sum {sum} crc32 {} sources",
                        crc.finalize()
                    )?;
                    for (j, n) in by.iter().enumerate() {
                        if *n > 0 {
                            write!(text, " {j}:{n}")?
                        }
                    }
                    text.push('\n')
                }
                for (a, b) in counts.iter_mut().zip(by) {
                    *a += b
                }
                total += width * height;
                lo = lo.min(min);
                hi = hi.max(max);
                blocks += 1;
            }
        }
        ensure!(total == nx * ny, "missing terrain blocks");
        let unit = num(&h["height_unit_m"])?;
        let mut by = json!({"none":counts[0]});
        for (i, n) in counts.iter().enumerate().skip(1) {
            by[web::string(&h["sources"][i - 1]["key"])?] = json!(n)
        }
        let hbytes = meta
            .file_metadata()
            .key_value_metadata()
            .unwrap()
            .iter()
            .find(|v| v.key == "cityterrain")
            .unwrap()
            .value
            .as_ref()
            .unwrap()
            .len();
        stats = json!({"file_bytes":bytes,"header_bytes":hbytes,"stored_bytes":stored,"points":{"x":nx,"y":ny,"total":total},"blocks":blocks,"cell_m":h["cell_m"],"bytes_per_point":round(num(&stored["heights"])?/total as f64,4),"points_by_source":by,"heights_m":{"lowest":round(lo as f64*unit,2),"highest":round(hi as f64*unit,2)}});
    }
    Ok((stats, text))
}

/// An inspection query without its `UNION ALL` lines over a type of `missing`, or none when
/// another of its lines reads one.
#[cfg(not(target_arch = "wasm32"))]
fn without(sql: &str, missing: &[&str]) -> Option<String> {
    let reads = |line: &str| {
        let words: Vec<_> = line
            .split(|c: char| c != '_' && !c.is_ascii_alphanumeric())
            .collect();
        words
            .windows(2)
            .any(|w| matches!(w[0], "FROM" | "JOIN") && missing.contains(&w[1]))
    };
    let lines: Vec<_> = sql
        .lines()
        .filter(|l| !(l.trim_start().starts_with("UNION ALL") && reads(l)))
        .collect();
    (!lines.iter().any(|l| reads(l))).then(|| lines.join("\n"))
}

#[cfg(not(target_arch = "wasm32"))]
pub fn inspect(args: &Args, name: &str, cancel: &AtomicBool) -> Result<Value> {
    let (dir, m) = raw::latest(&args.data_dir.join("raw").join(name))?;
    let work = web::Staging::new(&args.data_dir.join("duckdb").join(name))
        .with_context(|| format!("inspection of {name}"))?;
    let db = db::Db::new(&work.path().join("duckdb"), args.threads())?;
    let mut result = json!({"area":name,"release":m["release"],"box":m["box"],"tool":tool(),"rows_per_type":{},"fetch":{"seconds":m["run"]["seconds"],"bytes_read":m["run"]["bytes_read"],"areas_in_run":m["run"]["areas"],"file_bytes":0,"per_type":{}},"queries":{}});
    let missing: Vec<&str> = acquire::OPTIONAL
        .into_iter()
        .filter(|&k| m["types"][k].is_null())
        .collect();
    if !missing.is_empty() {
        result["types_not_fetched"] = json!(missing);
    }
    for (_, kind, _) in acquire::TYPES {
        if missing.contains(&kind) {
            continue;
        }
        let path = dir.join(format!("{kind}.parquet"));
        db.exec(&format!(
            "CREATE VIEW {kind} AS SELECT * FROM read_parquet({}, hive_partitioning=false)",
            db::quote(&path)
        ))?;
        let t = &m["types"][kind];
        result["rows_per_type"][kind] = t["rows"].clone();
        add(
            &mut result["fetch"],
            "file_bytes",
            t["file_bytes"].as_i64().context("missing size")?,
        );
        result["fetch"]["per_type"][kind] =
            json!({"run_seconds":t["run_seconds"],"run_bytes_read":t["run_bytes_read"]});
    }
    for query in include_str!("../resources/sql/inspect.sql")
        .split("\n-- name: ")
        .skip(1)
    {
        check(cancel)?;
        let (k, sql) = query.split_once('\n').context("bad query")?;
        let Some(sql) = without(sql.trim().trim_end_matches(';'), &missing) else {
            continue;
        };
        let mut rows = db.arrays(&sql)?;
        for r in &mut rows {
            for v in r.as_array_mut().context("expected query columns")? {
                if v.is_f64() {
                    *v = json!(round(num(v)?, 6))
                }
            }
        }
        result["queries"][k.trim()] = Value::Array(rows);
    }
    let connectors = !missing.contains(&"connector");
    figures::measure(&db, &dir, &mut result, connectors, cancel)?;
    check(cancel)?;
    pipeline::json_file(&dir.join("inspection.json"), &result)?;
    Ok(json!({"area":name,"path":dir.join("inspection.json")}))
}
