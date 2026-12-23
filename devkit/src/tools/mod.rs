//! The developer tools of `terrabake-dev`: the seams check of a grid (`seams`), the comparison
//! of two baked folders (`compare`), the named views of the viewer (`views`) and the world land
//! mask (`mask`). What they share: JSON written as the project's tools write it, Python's
//! forms of a float, a string and a path in messages, and the orientation test of the
//! geometry they compute.
use anyhow::{Result, bail};
use std::{ffi::OsString, path::Path, process::ExitCode};

pub mod compare;
pub mod mask;
pub mod seams;
pub mod views;

/// Run one tool: `command` its name, `args` what follows the name on the command line.
pub fn run(command: &str, args: &[OsString]) -> Result<ExitCode> {
    match command {
        "seams" => seams::main(args),
        "compare" => compare::main(args),
        "views" => views::main(args),
        "mask" => mask::main(args),
        _ => bail!("no tool {command}"),
    }
}

/// A point in metres or degrees.
pub type P = [f64; 2];

/// A JSON value with its keys in the order given, written as `json.dumps(value, indent=1,
/// ensure_ascii=False)` writes it.
#[derive(Clone, Debug, PartialEq)]
pub enum Json {
    Null,
    Bool(bool),
    Int(i128),
    Float(f64),
    Str(String),
    List(Vec<Json>),
    Obj(Vec<(String, Json)>),
}

impl Json {
    /// An object of these fields, in this order.
    pub fn obj(fields: Vec<(&str, Json)>) -> Self {
        Json::Obj(fields.into_iter().map(|(k, v)| (k.to_owned(), v)).collect())
    }

    pub fn str(text: impl Into<String>) -> Self {
        Json::Str(text.into())
    }

    pub fn int(value: impl Into<i128>) -> Self {
        Json::Int(value.into())
    }

    /// The text with one space of indent per level and a newline at the end.
    pub fn text(&self) -> String {
        let mut out = String::new();
        self.write(&mut out, 0);
        out.push('\n');
        out
    }

    fn write(&self, out: &mut String, level: usize) {
        let indent = |out: &mut String, n: usize| {
            out.push('\n');
            out.extend(std::iter::repeat_n(' ', n));
        };
        match self {
            Json::Null => out.push_str("null"),
            Json::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
            Json::Int(v) => out.push_str(&v.to_string()),
            Json::Float(v) => out.push_str(&py_float(*v)),
            Json::Str(s) => json_string(out, s),
            Json::List(items) if items.is_empty() => out.push_str("[]"),
            Json::List(items) => {
                out.push('[');
                for (n, item) in items.iter().enumerate() {
                    if n > 0 {
                        out.push(',');
                    }
                    indent(out, level + 1);
                    item.write(out, level + 1);
                }
                indent(out, level);
                out.push(']');
            }
            Json::Obj(fields) if fields.is_empty() => out.push_str("{}"),
            Json::Obj(fields) => {
                out.push('{');
                for (n, (k, v)) in fields.iter().enumerate() {
                    if n > 0 {
                        out.push(',');
                    }
                    indent(out, level + 1);
                    json_string(out, k);
                    out.push_str(": ");
                    v.write(out, level + 1);
                }
                indent(out, level);
                out.push('}');
            }
        }
    }
}

/// A JSON string as Python's encoder writes it without ASCII escapes.
fn json_string(out: &mut String, s: &str) {
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\u{8}' => out.push_str("\\b"),
            '\u{c}' => out.push_str("\\f"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
}

/// A float as Python's `repr` writes it: the shortest digits that read back to it, in fixed
/// notation with at least one decimal from 1e-4 up to 1e16, in exponent notation outside.
pub fn py_float(x: f64) -> String {
    if x.is_nan() {
        return "NaN".into();
    }
    if x.is_infinite() {
        return if x > 0. { "Infinity" } else { "-Infinity" }.into();
    }
    if x == 0. {
        return if x.is_sign_negative() { "-0.0" } else { "0.0" }.into();
    }
    let sci = format!("{:e}", x.abs());
    let (mantissa, exponent) = sci.split_once('e').expect("exponent form");
    let exp: i32 = exponent.parse().expect("exponent");
    let digits: String = mantissa.chars().filter(|c| *c != '.').collect();
    let text = if (-4..16).contains(&exp) {
        let point = exp + 1;
        if point <= 0 {
            format!("0.{}{digits}", "0".repeat((-point) as usize))
        } else if point as usize >= digits.len() {
            format!("{digits}{}.0", "0".repeat(point as usize - digits.len()))
        } else {
            let (a, b) = digits.split_at(point as usize);
            format!("{a}.{b}")
        }
    } else {
        let m = if digits.len() == 1 {
            digits
        } else {
            format!("{}.{}", &digits[..1], &digits[1..])
        };
        format!("{m}e{}{:02}", if exp < 0 { '-' } else { '+' }, exp.abs())
    };
    if x < 0. { format!("-{text}") } else { text }
}

/// `round(x, digits)` as Python rounds a float: the binary value rounded once to the
/// decimal, halves to even, read back.
pub fn py_round(x: f64, digits: usize) -> f64 {
    format!("{x:.digits$}")
        .parse()
        .expect("a formatted float reads back")
}

/// A string as Python's `repr` writes it: in single quotes unless it holds one and no double
/// quote, with backslashes, the quote and control characters escaped.
pub fn py_repr(s: &str) -> String {
    let quote = if s.contains('\'') && !s.contains('"') {
        '"'
    } else {
        '\''
    };
    let mut out = String::new();
    out.push(quote);
    for c in s.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if c == quote => {
                out.push('\\');
                out.push(c);
            }
            c if (c as u32) < 0x20 || c as u32 == 0x7f => {
                out.push_str(&format!("\\x{:02x}", c as u32))
            }
            c => out.push(c),
        }
    }
    out.push(quote);
    out
}

/// A path as Python's `str(Path(...))` writes it: on Windows with backslashes, without `.`
/// parts, repeated separators or a separator at the end.
pub fn py_path(path: &Path) -> String {
    let text = path.to_string_lossy();
    let sep = if cfg!(windows) { '\\' } else { '/' };
    let text = if cfg!(windows) {
        text.replace('/', "\\")
    } else {
        text.into_owned()
    };
    let (prefix, rest) = if cfg!(windows) && text.len() >= 2 && text.as_bytes()[1] == b':' {
        text.split_at(2)
    } else {
        ("", text.as_str())
    };
    let mut out = prefix.to_owned();
    if rest.starts_with(sep) {
        out.push(sep);
    }
    let parts: Vec<&str> = rest
        .split(sep)
        .filter(|p| !p.is_empty() && *p != ".")
        .collect();
    out.push_str(&parts.join(&sep.to_string()));
    if out.is_empty() {
        out.push('.');
    }
    out
}

fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let bb = s - a;
    (s, (a - (s - bb)) + (b - bb))
}

fn two_product(a: f64, b: f64) -> (f64, f64) {
    let p = a * b;
    (p, a.mul_add(b, -p))
}

/// The sign of the exact sum of these values (a growing expansion of non-overlapping parts).
fn exact_sign(terms: &[f64]) -> i32 {
    let mut parts: Vec<f64> = Vec::with_capacity(terms.len() * 2);
    for &t in terms {
        let mut q = t;
        let mut next = Vec::with_capacity(parts.len() + 1);
        for &x in &parts {
            let (s, e) = two_sum(q, x);
            if e != 0. {
                next.push(e);
            }
            q = s;
        }
        next.push(q);
        parts = next;
    }
    parts
        .iter()
        .rev()
        .find(|v| **v != 0.)
        .map_or(0, |v| if *v > 0. { 1 } else { -1 })
}

/// Which side of the line `p1` to `p2` the point `q` lies on: 1 to the left, -1 to the right,
/// 0 on it. The fast test of GEOS's `Orientation::index` decides when it can; otherwise the
/// determinant is summed exactly.
pub fn orientation(p1: P, p2: P, q: P) -> i32 {
    let left = (p1[0] - q[0]) * (p2[1] - q[1]);
    let right = (p1[1] - q[1]) * (p2[0] - q[0]);
    let det = left - right;
    let sum = if left > 0. {
        if right <= 0. {
            return sign(det);
        }
        left + right
    } else if left < 0. {
        if right >= 0. {
            return sign(det);
        }
        -left - right
    } else {
        return sign(det);
    };
    if det >= 1e-15 * sum || -det >= 1e-15 * sum {
        return sign(det);
    }
    // (p2 - p1) x (q - p2), every difference and product split into exact parts
    let d = |a: f64, b: f64| {
        let (s, e) = two_sum(a, -b);
        [s, e]
    };
    let (dx1, dy1, dx2, dy2) = (
        d(p2[0], p1[0]),
        d(p2[1], p1[1]),
        d(q[0], p2[0]),
        d(q[1], p2[1]),
    );
    let mut terms = Vec::with_capacity(16);
    for &a in &dx1 {
        for &b in &dy2 {
            let (p, e) = two_product(a, b);
            terms.extend([p, e]);
        }
    }
    for &a in &dy1 {
        for &b in &dx2 {
            let (p, e) = two_product(a, b);
            terms.extend([-p, -e]);
        }
    }
    exact_sign(&terms)
}

fn sign(v: f64) -> i32 {
    if v > 0. {
        1
    } else if v < 0. {
        -1
    } else {
        0
    }
}

/// Where a point lies against a ring, as GEOS's ray crossing counts it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Location {
    Interior,
    Boundary,
    Exterior,
}

/// The location of `p` against a closed ring, by GEOS's `RayCrossingCounter`.
pub fn locate_in_ring(p: P, ring: &[P]) -> Location {
    let mut crossings = 0;
    for w in ring.windows(2) {
        let (p1, p2) = (w[0], w[1]);
        if p1[0] < p[0] && p2[0] < p[0] {
            continue;
        }
        if p[0] == p2[0] && p[1] == p2[1] {
            return Location::Boundary;
        }
        if p1[1] == p[1] && p2[1] == p[1] {
            let (lo, hi) = if p1[0] <= p2[0] {
                (p1[0], p2[0])
            } else {
                (p2[0], p1[0])
            };
            if p[0] >= lo && p[0] <= hi {
                return Location::Boundary;
            }
            continue;
        }
        if (p1[1] > p[1] && p2[1] <= p[1]) || (p2[1] > p[1] && p1[1] <= p[1]) {
            let mut orient = orientation(p1, p2, p);
            if orient == 0 {
                return Location::Boundary;
            }
            if p2[1] < p1[1] {
                orient = -orient;
            }
            if orient == 1 {
                crossings += 1;
            }
        }
    }
    if crossings % 2 == 1 {
        Location::Interior
    } else {
        Location::Exterior
    }
}

/// The location of `p` against a polygon of rings, the first its shell, the others its holes.
pub fn locate_in_polygon(p: P, rings: &[Vec<P>]) -> Location {
    let Some((shell, holes)) = rings.split_first() else {
        return Location::Exterior;
    };
    match locate_in_ring(p, shell) {
        Location::Interior => {}
        other => return other,
    }
    for hole in holes {
        match locate_in_ring(p, hole) {
            Location::Interior => return Location::Exterior,
            Location::Boundary => return Location::Boundary,
            Location::Exterior => {}
        }
    }
    Location::Interior
}

/// The value after `--<name>` in a tool's arguments, and the arguments without it.
fn option(args: &[OsString], name: &str) -> Result<(Option<OsString>, Vec<OsString>)> {
    let flag = format!("--{name}");
    let mut value = None;
    let mut rest = vec![];
    let mut it = args.iter();
    while let Some(a) = it.next() {
        if a.to_str() == Some(flag.as_str()) {
            let Some(v) = it.next() else {
                bail!("{flag} expects a value");
            };
            value = Some(v.clone());
        } else {
            rest.push(a.clone());
        }
    }
    Ok((value, rest))
}
