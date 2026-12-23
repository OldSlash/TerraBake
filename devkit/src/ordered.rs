//! A JSON value that keeps the order of its objects' keys, read from JSON or TOML and written
//! as the panel's description is written: one space per level, non-ASCII text as it is.
use anyhow::Result;
use serde::de::{Deserialize, Deserializer, MapAccess, SeqAccess, Visitor};
use std::fmt;
use std::io::Write;

#[derive(Clone, Debug, PartialEq)]
pub enum Ordered {
    Null,
    Bool(bool),
    Int(i64),
    Float(f64),
    Text(String),
    List(Vec<Ordered>),
    Object(Vec<(String, Ordered)>),
}

impl Ordered {
    pub fn get(&self, key: &str) -> Option<&Ordered> {
        match self {
            Ordered::Object(entries) => entries.iter().find(|(k, _)| k == key).map(|(_, v)| v),
            _ => None,
        }
    }

    pub fn get_mut(&mut self, key: &str) -> Option<&mut Ordered> {
        match self {
            Ordered::Object(entries) => entries.iter_mut().find(|(k, _)| k == key).map(|(_, v)| v),
            _ => None,
        }
    }

    /// Set `key` to `value`, in its place when the key is there, else at the end.
    pub fn set(&mut self, key: &str, value: Ordered) {
        if let Ordered::Object(entries) = self {
            if let Some(entry) = entries.iter_mut().find(|(k, _)| k == key) {
                entry.1 = value;
            } else {
                entries.push((key.to_owned(), value));
            }
        }
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            Ordered::Text(s) => Some(s),
            _ => None,
        }
    }

    /// The value at a dotted path, or None.
    pub fn at(&self, path: &str) -> Option<&Ordered> {
        path.split('.').try_fold(self, |v, k| v.get(k))
    }

    /// The text of the value with an indent of one space per level and a closing newline.
    pub fn pretty(&self) -> Result<Vec<u8>> {
        let mut out = vec![];
        self.write(&mut out, 0)?;
        out.push(b'\n');
        Ok(out)
    }

    fn write(&self, out: &mut Vec<u8>, depth: usize) -> Result<()> {
        let indent = |out: &mut Vec<u8>, depth: usize| {
            out.push(b'\n');
            out.extend(std::iter::repeat_n(b' ', depth));
        };
        match self {
            Ordered::Null => out.extend(b"null"),
            Ordered::Bool(b) => out.extend(if *b { &b"true"[..] } else { b"false" }),
            Ordered::Int(i) => write!(out, "{i}")?,
            Ordered::Float(f) => out.extend(terrabake_native::dev::float(*f).as_bytes()),
            Ordered::Text(s) => {
                let mut ser = serde_json::Serializer::new(&mut *out);
                serde::Serialize::serialize(s, &mut ser)?;
            }
            Ordered::List(items) if items.is_empty() => out.extend(b"[]"),
            Ordered::List(items) => {
                out.push(b'[');
                for (n, item) in items.iter().enumerate() {
                    if n > 0 {
                        out.push(b',');
                    }
                    indent(out, depth + 1);
                    item.write(out, depth + 1)?;
                }
                indent(out, depth);
                out.push(b']');
            }
            Ordered::Object(entries) if entries.is_empty() => out.extend(b"{}"),
            Ordered::Object(entries) => {
                out.push(b'{');
                for (n, (k, v)) in entries.iter().enumerate() {
                    if n > 0 {
                        out.push(b',');
                    }
                    indent(out, depth + 1);
                    let mut ser = serde_json::Serializer::new(&mut *out);
                    serde::Serialize::serialize(k, &mut ser)?;
                    out.extend(b": ");
                    v.write(out, depth + 1)?;
                }
                indent(out, depth);
                out.push(b'}');
            }
        }
        Ok(())
    }
}

/// A TOML document with its tables' keys in the order the document gives them.
pub fn toml_ordered(text: &str) -> Result<Ordered> {
    use toml::de::{DeTable, DeValue};
    fn table(t: &DeTable) -> Result<Ordered> {
        let mut entries: Vec<_> = t.iter().collect();
        entries.sort_by_key(|(k, _)| k.span().start);
        Ok(Ordered::Object(
            entries
                .into_iter()
                .map(|(k, v)| Ok((k.get_ref().to_string(), value(v.get_ref())?)))
                .collect::<Result<_>>()?,
        ))
    }
    fn value(v: &DeValue) -> Result<Ordered> {
        Ok(match v {
            DeValue::String(s) => Ordered::Text(s.to_string()),
            DeValue::Integer(i) => Ordered::Int(i64::from_str_radix(
                &i.as_str().replace('_', ""),
                i.radix(),
            )?),
            DeValue::Float(f) => Ordered::Float(f.as_str().replace('_', "").parse()?),
            DeValue::Boolean(b) => Ordered::Bool(*b),
            DeValue::Datetime(d) => Ordered::Text(d.to_string()),
            DeValue::Array(a) => Ordered::List(
                a.iter()
                    .map(|e| value(e.get_ref()))
                    .collect::<Result<_>>()?,
            ),
            DeValue::Table(t) => table(t)?,
        })
    }
    table(DeTable::parse(text)?.get_ref())
}

impl<'de> Deserialize<'de> for Ordered {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> Visitor<'de> for V {
            type Value = Ordered;
            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                f.write_str("a JSON or TOML value")
            }
            fn visit_unit<E>(self) -> Result<Ordered, E> {
                Ok(Ordered::Null)
            }
            fn visit_none<E>(self) -> Result<Ordered, E> {
                Ok(Ordered::Null)
            }
            fn visit_bool<E>(self, v: bool) -> Result<Ordered, E> {
                Ok(Ordered::Bool(v))
            }
            fn visit_i64<E>(self, v: i64) -> Result<Ordered, E> {
                Ok(Ordered::Int(v))
            }
            fn visit_u64<E: serde::de::Error>(self, v: u64) -> Result<Ordered, E> {
                i64::try_from(v)
                    .map(Ordered::Int)
                    .map_err(|_| E::custom("integer too large"))
            }
            fn visit_f64<E>(self, v: f64) -> Result<Ordered, E> {
                Ok(Ordered::Float(v))
            }
            fn visit_str<E>(self, v: &str) -> Result<Ordered, E> {
                Ok(Ordered::Text(v.to_owned()))
            }
            fn visit_string<E>(self, v: String) -> Result<Ordered, E> {
                Ok(Ordered::Text(v))
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut a: A) -> Result<Ordered, A::Error> {
                let mut items = vec![];
                while let Some(item) = a.next_element()? {
                    items.push(item);
                }
                Ok(Ordered::List(items))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut a: A) -> Result<Ordered, A::Error> {
                let mut entries = vec![];
                while let Some((k, v)) = a.next_entry::<String, Ordered>()? {
                    entries.push((k, v));
                }
                Ok(Ordered::Object(entries))
            }
        }
        d.deserialize_any(V)
    }
}
