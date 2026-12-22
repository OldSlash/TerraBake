//! Optional raw columns, joined to final layer ordinals after clipping and sorting.
use super::*;
use arrow_array::*;
use arrow_schema::{DataType, Field, Schema};
use parquet::arrow::{ProjectionMask, arrow_reader::ParquetRecordBatchReaderBuilder as Reader};
use std::sync::Arc;
use worldmaps_reader::extras::{FIELDS, credits, identity};

#[derive(Default)]
pub struct Extras {
    counts: std::sync::Mutex<BTreeMap<&'static str, (usize, usize)>>,
    enabled: Vec<&'static str>,
    missing: BTreeSet<&'static str>,
    lookup: HashMap<&'static str, HashMap<String, Value>>,
    points: HashMap<(Option<i32>, Q), Vec<Value>>,
}

/// The optional fields read from the type `place` that the bake settings turn on.
pub fn of_place(s: &Value) -> Vec<&'static str> {
    ["places", "operating_status"]
        .into_iter()
        .filter(|k| s["extras"][k] == true)
        .collect()
}
fn text(a: Option<&dyn Array>, i: usize) -> Option<&str> {
    let v = a?.as_any().downcast_ref::<StringArray>()?;
    (!v.is_null(i))
        .then(|| v.value(i).trim())
        .filter(|s| !s.is_empty())
}
fn string<'a>(b: &'a RecordBatch, k: &str, i: usize) -> Option<&'a str> {
    text(b.column_by_name(k).map(|v| v.as_ref()), i)
}
fn primary<'a>(b: &'a RecordBatch, k: &str, i: usize) -> Option<&'a str> {
    let s = codec::array::<StructArray>(b, k)?;
    if s.is_null(i) {
        return None;
    }
    text(s.column_by_name("primary").map(|a| a.as_ref()), i)
}
// Keep nested conditions, intervals, direction, units and source references intact.
fn observation(a: &dyn Array, i: usize) -> Result<Value> {
    if a.is_null(i) {
        return Ok(Value::Null);
    }
    macro_rules! cast {
        ($ty:ty) => {
            a.as_any()
                .downcast_ref::<$ty>()
                .context("unexpected observation array")?
        };
    }
    Ok(match a.data_type() {
        DataType::Struct(_) => {
            let row = cast!(StructArray);
            let mut value = json!({});
            for (field, column) in row.fields().iter().zip(row.columns()) {
                value[field.name()] = observation(column.as_ref(), i)?;
            }
            value
        }
        DataType::List(_) => {
            let values = cast!(ListArray).value(i);
            Value::Array(
                (0..values.len())
                    .map(|j| observation(values.as_ref(), j))
                    .collect::<Result<_>>()?,
            )
        }
        DataType::Utf8 => json!(cast!(StringArray).value(i)),
        DataType::Int32 => json!(cast!(Int32Array).value(i)),
        DataType::Int64 => json!(cast!(Int64Array).value(i)),
        DataType::Boolean => json!(cast!(BooleanArray).value(i)),
        DataType::Float64 => json!(cast!(Float64Array).value(i)),
        other => bail!("unsupported restriction type {other}"),
    })
}

impl Extras {
    pub fn load(
        raw: &Path,
        config: &Value,
        grids: &[(Grid, Vec<Q>)],
        cancel: &AtomicBool,
    ) -> Result<Self> {
        let mut ex = Self {
            enabled: FIELDS
                .into_iter()
                .filter(|k| config["extras"][k] == true)
                .collect(),
            ..Self::default()
        };
        for ty in ["segment", "building", "place"] {
            let mut columns = match ty {
                "segment" => {
                    let mut keys = vec![];
                    if ex.enabled.contains(&"street_names") {
                        keys.extend(["names", "subtype"]);
                    }
                    keys.extend(
                        ["speed_limits", "prohibited_transitions"]
                            .into_iter()
                            .filter(|k| ex.enabled.contains(k)),
                    );
                    keys
                }
                "place"
                    if ex.enabled.contains(&"places")
                        || ex.enabled.contains(&"operating_status") =>
                {
                    let mut keys = vec!["geometry_wkb", "sources_json"];
                    if ex.enabled.contains(&"places") {
                        keys.extend(["names", "taxonomy", "basic_category"]);
                    }
                    if ex.enabled.contains(&"operating_status") {
                        keys.push("operating_status");
                    }
                    keys
                }
                "building" => [
                    "roof_shape",
                    "facade_material",
                    "num_floors",
                    "building_names",
                ]
                .iter()
                .copied()
                .filter(|k| ex.enabled.contains(k))
                .map(|k| if k == "building_names" { "names" } else { k })
                .collect(),
                _ => continue,
            };
            if columns.is_empty() {
                continue;
            }
            columns.push("id");
            let r = Reader::try_new(fs::File::open(raw.join(format!("{ty}.parquet")))?)?;
            for &k in &columns {
                if r.schema().field_with_name(k).is_err() {
                    let field = match (ty, k) {
                        ("building", "names") => "building_names",
                        ("segment", "names") => "street_names",
                        _ => k,
                    };
                    if ex.enabled.contains(&field) {
                        ex.missing.insert(field);
                    }
                }
            }
            let mask = ProjectionMask::roots(
                r.parquet_schema(),
                columns.iter().filter_map(|k| r.schema().index_of(k).ok()),
            );
            for batch in r.with_projection(mask).build()? {
                check(cancel)?;
                let b = batch?;
                for i in 0..b.num_rows() {
                    let Some(id) = string(&b, "id", i) else {
                        continue;
                    };
                    match ty {
                        "place" => ex.add_place(&b, i, id, grids)?,
                        "segment" => {
                            if string(&b, "subtype", i) == Some("road")
                                && let Some(name) = primary(&b, "names", i)
                            {
                                ex.lookup
                                    .entry("street_names")
                                    .or_default()
                                    .insert(id.into(), json!(name));
                            }
                            for key in ["speed_limits", "prohibited_transitions"] {
                                if let Some(col) = b.column_by_name(key)
                                    && !col.is_null(i)
                                {
                                    let rules = observation(col.as_ref(), i)?;
                                    if !rules.as_array().context("expected rule list")?.is_empty() {
                                        ex.lookup.entry(key).or_default().insert(
                                            id.into(),
                                            json!({"segment_id":id, "rules":rules}),
                                        );
                                    }
                                }
                            }
                        }
                        _ => {
                            for &k in &columns {
                                if k == "id" {
                                    continue;
                                }
                                let value = if k == "names" {
                                    json!(primary(&b, k, i))
                                } else if k == "num_floors" {
                                    let count = codec::array::<Int32Array>(&b, k)
                                        .filter(|a| !a.is_null(i))
                                        .map(|a| a.value(i))
                                        .or_else(|| {
                                            codec::array::<Int64Array>(&b, k)
                                                .filter(|a| !a.is_null(i))
                                                .and_then(|a| i32::try_from(a.value(i)).ok())
                                        });
                                    json!(count.filter(|v| *v > 0))
                                } else {
                                    json!(string(&b, k, i))
                                };
                                if !value.is_null() {
                                    let field = if k == "names" { "building_names" } else { k };
                                    ex.lookup.entry(field).or_default().insert(id.into(), value);
                                }
                            }
                        }
                    }
                }
            }
        }
        for rows in ex.points.values_mut() {
            rows.sort_by(|a, b| a[0].as_str().cmp(&b[0].as_str()))
        }
        Ok(ex)
    }
    fn add_place(
        &mut self,
        b: &RecordBatch,
        i: usize,
        id: &str,
        grids: &[(Grid, Vec<Q>)],
    ) -> Result<()> {
        let wkb = codec::array::<BinaryArray>(b, "geometry_wkb").context("missing place point")?;
        if wkb.is_null(i) {
            return Ok(());
        }
        let Ok(planar::Shape::Point(p)) = planar::from_wkb(wkb.value(i)) else {
            return Ok(());
        };
        let lonlat = [p.x(), p.y()];
        if !lonlat.iter().all(|x| x.is_finite()) {
            return Ok(());
        }
        let category = primary(b, "taxonomy", i).or_else(|| string(b, "basic_category", i));
        let name = primary(b, "names", i);
        let sources: Value = serde_json::from_str(string(b, "sources_json", i).unwrap_or("[]"))?;
        let credits = sources
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|s| {
                let ds = s["dataset"].as_str().filter(|v| !v.is_empty())?;
                Some(json!([
                    ds,
                    s["license"].as_str().unwrap_or(""),
                    s["record_id"].as_str().unwrap_or("")
                ]))
            })
            .collect::<Vec<_>>();
        for (g, _) in grids {
            let xy = quant(g.forward(lonlat), g.unit.recip());
            self.points
                .entry((g.strip, owner(xy, g.n)))
                .or_default()
                .push(json!([
                    id,
                    xy[0],
                    xy[1],
                    category,
                    name,
                    credits,
                    string(b, "operating_status", i)
                ]));
        }
        Ok(())
    }
    pub fn coverage(&self) -> Value {
        let mut fields = json!({});
        for (&key, &(known, total)) in self.counts.lock().unwrap().iter() {
            fields[key] = json!({"known":known,"total":total,"missing":self.missing.contains(key)});
        }
        fields
    }
    pub fn write(
        &self,
        g: &Grid,
        t: Q,
        rows: &[Row],
        path: &Path,
        base: &[u8],
        level: i32,
    ) -> Result<u64> {
        if self.enabled.is_empty() {
            return Ok(0);
        }
        let h = codec::inspect(bytes::Bytes::copy_from_slice(base))?.0;
        let schema = Arc::new(Schema::new(vec![Field::new(
            "payload",
            DataType::Binary,
            false,
        )]));
        let mut w = arrow_writer::Writer::new(schema.clone(), Some(level))?;
        let mut groups = vec![];
        let mut status_notices = None;
        let mut offset = 4;
        for &key in &self.enabled {
            let mut data: Vec<Value> = if matches!(key, "places" | "operating_status") {
                self.points
                    .get(&(g.strip, t))
                    .into_iter()
                    .flatten()
                    .map(|p| {
                        if key == "places" {
                            Value::Array(p.as_array().unwrap()[..6].to_vec())
                        } else if p[6].is_null() {
                            Value::Null
                        } else {
                            json!([p[0], p[6], p[5]])
                        }
                    })
                    .collect()
            } else {
                let layer = if matches!(
                    key,
                    "street_names" | "speed_limits" | "prohibited_transitions"
                ) {
                    2
                } else {
                    1
                };
                let lookup = self.lookup.get(key);
                rows.iter()
                    .filter(|r| r.layer == layer)
                    .map(|r| {
                        lookup
                            .and_then(|m| m.get(r.id.as_ref()))
                            .cloned()
                            .unwrap_or_default()
                    })
                    .collect()
            };
            let total = data.len();
            let known = data.iter().filter(|v| !v.is_null()).count();
            if key == "operating_status" && !self.enabled.contains(&"places") {
                status_notices = Some(worldmaps_reader::extras::status_credits(
                    &data,
                    h["release"].as_str().context("release")?,
                )?);
            }
            {
                let mut counts = self.counts.lock().unwrap();
                let entry = counts.entry(key).or_default();
                entry.0 += known;
                entry.1 += total;
            }
            if key == "street_names" {
                let names = data
                    .iter()
                    .filter_map(Value::as_str)
                    .collect::<BTreeSet<_>>()
                    .into_iter()
                    .collect::<Vec<_>>();
                let refs = data
                    .iter()
                    .map(|v| v.as_str().map(|s| names.binary_search(&s).unwrap()))
                    .collect::<Vec<_>>();
                data = vec![json!(names), json!(refs)];
            }
            let payload = serde_json::to_vec(&data)?;
            let bytes = w.push(RecordBatch::try_new(
                schema.clone(),
                vec![Arc::new(BinaryArray::from_vec(vec![&payload[..]]))],
            )?)?;
            groups.push(json!({"field":key,"missing":self.missing.contains(key),"total":total,"known":known,"start":offset,"length":bytes.len()-offset,"crc32":crc32fast::hash(&bytes[offset..])}));
            offset = bytes.len();
        }
        let mut header = json!({"version":1,"base":identity(&h),"groups":groups});
        if let Some(notices) = status_notices {
            header["notices"] = notices;
        } else if self.enabled.contains(&"places") {
            let places = self
                .points
                .get(&(g.strip, t))
                .map(Vec::as_slice)
                .unwrap_or_default();
            header["notices"] = credits(places, h["release"].as_str().context("release")?)?;
        }
        w.finish(Some(("cityextras", &canonical::header(&header)?)), |data| {
            fs::write(path, data)?;
            Ok(data.len() as u64)
        })
    }
}
