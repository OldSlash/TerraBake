//! The JSON conventions of the bake's files and reports. serde_json maps are sorted.
use anyhow::{Result, ensure};
use serde::Serialize;
use serde_json::{
    Serializer, Value,
    ser::{Formatter, PrettyFormatter},
};
use std::io::{self, Write};

struct MapJson<'a>(Option<PrettyFormatter<'a>>);

macro_rules! container {
    ($name:ident, $byte:literal) => {
        fn $name<W: Write + ?Sized>(&mut self, w: &mut W) -> io::Result<()> {
            match &mut self.0 {
                Some(fmt) => fmt.$name(w),
                None => w.write_all($byte),
            }
        }
    };
}
macro_rules! separator {
    ($name:ident) => {
        fn $name<W: Write + ?Sized>(&mut self, w: &mut W, first: bool) -> io::Result<()> {
            match &mut self.0 {
                Some(fmt) => fmt.$name(w, first),
                None if first => Ok(()),
                None => w.write_all(b", "),
            }
        }
    };
}
impl Formatter for MapJson<'_> {
    container!(begin_array, b"[");
    container!(end_array, b"]");
    container!(begin_object, b"{");
    container!(end_object, b"}");
    container!(begin_object_value, b": ");
    container!(end_object_value, b"");
    container!(end_array_value, b"");
    separator!(begin_array_value);
    separator!(begin_object_key);

    fn write_string_fragment<W: Write + ?Sized>(&mut self, w: &mut W, s: &str) -> io::Result<()> {
        if self.0.is_some() {
            return w.write_all(s.as_bytes());
        }
        let mut start = 0;
        for (i, c) in s.char_indices() {
            if c >= '\x7f' {
                w.write_all(&s.as_bytes()[start..i])?;
                for unit in c.encode_utf16(&mut [0; 2]) {
                    write!(w, "\\u{unit:04x}")?;
                }
                start = i + c.len_utf8();
            }
        }
        w.write_all(&s.as_bytes()[start..])
    }
    fn write_f64<W: Write + ?Sized>(&mut self, w: &mut W, v: f64) -> io::Result<()> {
        // Use the same shortest, ties-to-even conversion as serde_json.
        // Exponential notation starts one decade earlier than serde_json's: at 1e-5, not 1e-6,
        // with a sign and two digits in the exponent.
        let mut buf = zmij::Buffer::new();
        let text = buf.format_finite(v);
        if let Some((digits, exp)) = text.split_once('e') {
            return write!(w, "{digits}e{:+03}", exp.parse::<i32>().unwrap());
        }
        if let Some(digits) = text.trim_start_matches('-').strip_prefix("0.0000") {
            if v.is_sign_negative() {
                w.write_all(b"-")?;
            }
            w.write_all(&digits.as_bytes()[..1])?;
            if digits.len() > 1 {
                write!(w, ".{}", &digits[1..])?;
            }
            return w.write_all(b"e-05");
        }
        w.write_all(text.as_bytes())
    }
}

pub fn header(v: &Value) -> Result<String> {
    let mut bytes = vec![];
    v.serialize(&mut Serializer::with_formatter(&mut bytes, MapJson(None)))?;
    ensure!(bytes.len() <= 1 << 20, "header too large");
    Ok(String::from_utf8(bytes)?)
}
pub fn set(v: &Value) -> Result<Vec<u8>> {
    let mut bytes = vec![];
    v.serialize(&mut Serializer::with_formatter(
        &mut bytes,
        MapJson(Some(PrettyFormatter::with_indent(b" "))),
    ))?;
    bytes.push(b'\n');
    Ok(bytes)
}

/// Python's default :g format in notices has six significant digits.
pub fn general(value: f64) -> String {
    let scientific = format!("{value:.5e}");
    let (digits, exponent) = scientific.split_once('e').unwrap();
    let e = exponent.parse::<i32>().unwrap();
    if !(-4..6).contains(&e) {
        let digits = digits.trim_end_matches('0').trim_end_matches('.');
        return format!("{digits}e{e:+03}");
    }
    let decimals = (5 - e) as usize;
    let mut fixed = format!("{value:.decimals$}");
    if decimals > 0 {
        fixed.truncate(fixed.trim_end_matches('0').trim_end_matches('.').len());
    }
    fixed
}

pub fn float(value: f64) -> String {
    let mut bytes = vec![];
    MapJson(None).write_f64(&mut bytes, value).unwrap();
    String::from_utf8(bytes).unwrap()
}
