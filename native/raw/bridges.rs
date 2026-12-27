//! What the infrastructure rows of type bridge say of the roads on bridges. Those that are lines
//! copy a road or walk of the segment layer with the tags of its record, the number of lanes among
//! them; a segment names the same record for the stretch it takes from it. Those that are areas are
//! the outlines of whole bridges.
use super::*;
use network::bridges::{Bridges, Outline};

/// Read the bridges whose box meets `region`; of the rows whose lanes are no whole number above 0
/// those whose middle lies in the tiles are counted.
pub(super) fn read(
    path: &Path,
    g: &Grid,
    region: acquire::Box4,
    tiles: &Tiles,
    cancel: &AtomicBool,
) -> Result<Bridges> {
    let file = open(path)?;
    let reader = ArrowReaderMetadata::load(&file, ArrowReaderOptions::default())?;
    let schema = reader.parquet_schema();
    let names = ["subtype", "class", "geometry_wkb", "source_tags"];
    for k in names.iter().chain(&["sources"]) {
        let field = reader.schema().field_with_name(k);
        let field = field.map_err(|_| anyhow::anyhow!("infrastructure.parquet missing {k}"))?;
        ensure!(
            readable(k, field.data_type()),
            "{}: column {k} has the type {}, which the bake does not read",
            path.display(),
            field.data_type()
        );
    }
    let leaves = |wanted: &dyn Fn(&[String], &str) -> bool| {
        let columns = schema.columns().iter().enumerate();
        let chosen = columns.filter_map(|(i, c)| wanted(c.path().parts(), c.name()).then_some(i));
        ProjectionMask::leaves(schema, chosen)
    };
    let mask = leaves(&|p, leaf| {
        names.contains(&p[0].as_str()) || p[0] == "sources" && leaf == "record_id"
    });
    // the type is read of the rows in the region, the rest of the bridges among them
    let is_bridge = |b: RecordBatch| {
        let types = b.column(0);
        Ok((0..b.num_rows())
            .map(|i| Some(string(types, i) == "bridge"))
            .collect::<BooleanArray>())
    };
    let subtype = leaves(&|p, _| p[0] == "subtype");
    let mut out = Bridges::default();
    for group in groups_in(&reader, region) {
        check(cancel)?;
        let filter = RowFilter::new(vec![
            box_predicate(schema, region),
            Box::new(ArrowPredicateFn::new(subtype.clone(), is_bridge)),
        ]);
        let batches = Reader::new_with_metadata(file.try_clone()?, reader.clone())
            .with_projection(mask.clone())
            .with_batch_size(4096)
            .with_row_groups(vec![group])
            .with_row_filter(filter)
            .build()?;
        for b in batches {
            let b = b?;
            for i in 0..b.num_rows() {
                row(&b, i, g, tiles, &mut out)?;
            }
        }
    }
    Ok(out)
}

fn row(b: &RecordBatch, i: usize, g: &Grid, tiles: &Tiles, out: &mut Bridges) -> Result<()> {
    let feature = Feature { batch: b, index: i };
    let wkb = array::<BinaryArray>(b, "geometry_wkb").context("expected geometry_wkb")?;
    if wkb.is_null(i) || feature.text("class") == "bridge_support" {
        return Ok(());
    }
    let shape = planar::from_wkb(wkb.value(i))?;
    let said = |key| tag(b, i, key).unwrap_or("");
    let structure = match structure(said("bridge:structure")) {
        plain @ (1 | 2) => arch(
            plain,
            [said("material"), said("bridge:material")],
            said("start_date"),
        ),
        code => code,
    };
    match planar::kind(&shape) {
        G::LineString | G::MultiLineString => {
            if structure > 0 {
                for (record, _) in records(b, i) {
                    let known = out.structures.entry(record.into()).or_insert(structure);
                    *known = structure.min(*known);
                }
            }
            let Some(lanes) = tag(b, i, "lanes") else {
                return Ok(());
            };
            let whole = !lanes.is_empty() && lanes.bytes().all(|c| c.is_ascii_digit());
            match lanes.parse::<u32>() {
                Ok(n) if whole && n > 0 => {
                    for (record, _) in records(b, i) {
                        let known = out.lanes.entry(record.into()).or_insert(n);
                        // one record, one number, whatever the order of its rows
                        *known = n.max(*known);
                    }
                }
                _ => {
                    let lines = planar::lines(&shape).into_iter().flat_map(planar::coords);
                    let line: Vec<Q> = lines.map(|p| quant(g.forward(p), g.unit.recip())).collect();
                    if !line.is_empty()
                        && tiles.contains_key(&owner(center(bounds(line.into_iter())), g.n))
                    {
                        out.no_number += 1;
                    }
                }
            }
        }
        G::Polygon | G::MultiPolygon => {
            for p in planar::polygons(&shape) {
                let rings = planar::rings(p).into_iter();
                let rings = rings.map(|r| r.into_iter().map(|p| g.forward(p)).collect());
                out.outlines
                    .extend(Outline::new(rings.collect(), structure));
            }
        }
        _ => {}
    }
    Ok(())
}

const STONE: [&str; 6] = [
    "stone",
    "brick",
    "sandstone",
    "masonry",
    "granite",
    "limestone",
];
const METAL: [&str; 7] = [
    "steel",
    "iron",
    "cast_iron",
    "wrought_iron",
    "metal",
    "concrete",
    "reinforced_concrete",
];

/// The code of an arch bridge, `plain` where neither its materials nor its date tell more: 7 of stone, or from
/// before iron was common; 8 of steel or concrete, or from after 1920, whose arches are longer and flatter. What it
/// says it is of counts before its date.
fn arch(plain: i32, materials: [&str; 2], date: &str) -> i32 {
    let said = |known: &[&str]| materials.iter().any(|own| known.contains(own));
    let digits = date.trim_start_matches(['-', '~']);
    let digits = digits.split(|c: char| !c.is_ascii_digit()).next();
    let year = digits.filter(|y| y.len() <= 4).and_then(|y| y.parse().ok());
    let year = year.map(|y: i32| if date.starts_with('-') { -y } else { y });
    match (said(&METAL), said(&STONE), year) {
        (true, ..) => 8,
        (_, true, _) => 7,
        (.., Some(y)) if y < 1860 => 7,
        (.., Some(y)) if y >= 1920 => 8,
        _ => plain,
    }
}

/// The code of what a bridge is built as in the format, 0 for a value it does not name; of several the
/// first counts.
fn structure(value: &str) -> i32 {
    match value.split(';').next().unwrap_or("").trim() {
        "arch" => 1,
        "humpback" => 2,
        "beam" | "girder" => 3,
        "truss" => 4,
        "suspension" | "simple-suspension" => 5,
        "cable-stayed" => 6,
        _ => 0,
    }
}

/// The value of a tag of a row; the last entry of a key counts.
pub(super) fn tag<'a>(b: &'a RecordBatch, i: usize, key: &str) -> Option<&'a str> {
    let map = array::<MapArray>(b, "source_tags")?;
    let o = map.value_offsets();
    let mut entries = (o[i] as usize..o[i + 1] as usize).rev();
    let at = entries.find(|&j| string(map.keys(), j) == key)?;
    Some(string(map.values(), at).trim())
}

/// The records a row's sources name for its geometry, each with the stretch it covers.
pub(super) fn records(b: &RecordBatch, i: usize) -> Vec<(&str, [f64; 2])> {
    let Some(a) = array::<ListArray>(b, "sources") else {
        return vec![];
    };
    let entries = a.values().as_any().downcast_ref::<StructArray>();
    let Some((entries, records)) = entries.and_then(|e| Some((e, e.column_by_name("record_id")?)))
    else {
        return vec![];
    };
    let between = entries
        .column_by_name("between")
        .and_then(|b| b.as_any().downcast_ref::<ListArray>());
    let o = a.value_offsets();
    (o[i] as usize..o[i + 1] as usize)
        .filter_map(|j| {
            let record = string(records, j);
            let stretch = match between {
                Some(b) if b.is_valid(j) => {
                    let v = b.value(j);
                    let v = v.as_any().downcast_ref::<Float64Array>()?;
                    if v.len() != 2 {
                        return None;
                    }
                    [v.value(0), v.value(1)]
                }
                _ => [0., 1.],
            };
            (!record.is_empty() && stretch[0] >= 0. && stretch[1] <= 1. && stretch[1] > stretch[0])
                .then_some((record, stretch))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::arch;

    #[test]
    fn arches_by_material_and_date() {
        for (material, date, code) in [
            ("", "", 1),
            ("stone", "1402", 7),
            ("", "-23", 7),
            ("", "1831", 7),
            ("brick", "1935", 7),
            ("", "1901-05-25", 1),
            ("steel", "", 8),
            ("iron", "1779", 8),
            ("", "1949-05", 8),
            ("", "C18", 1),
        ] {
            assert_eq!(arch(1, [material, ""], date), code, "{material} {date}");
        }
        assert_eq!(arch(1, ["", "brick"], "1901"), 7);
        assert_eq!(arch(2, ["", ""], ""), 2);
    }
}
