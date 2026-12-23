//! The notice beside terrain files.
use super::*;
use crate::notice;

/// After a city bake rewrote headers of terrain tiles of the grid (`headers`): when one
/// lists a source that the terrain part of the grid's `set.json` lacks, the source joins the
/// part, with its credit line, and the grid's terrain notice is written again into `out`.
pub(crate) fn sources_after_headers(
    info: &mut Value,
    headers: &[Value],
    out: &Path,
    g: &Grid,
    config: &settings::Bake,
) -> Result<()> {
    if info["terrain"].is_null() {
        return Ok(());
    }
    let mut known = info["terrain"]["sources"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let mut grew = false;
    for h in headers {
        for s in h["sources"].as_array().context("sources")? {
            if !known.iter().any(|k| k["key"] == s["key"]) {
                known.push(entry_without_points(s));
                grew = true;
            }
        }
    }
    if !grew {
        return Ok(());
    }
    ordered(&mut known)?;
    info["terrain"]["attribution"] = json!(credits(&known));
    info["terrain"]["sources"] = Value::Array(known);
    fs::write(
        out.join("terrain.NOTICE.txt"),
        TerrainNotice {
            name: "",
            grid: g,
            bounds: &Value::Null,
            part: &info["terrain"],
            config,
            counts: &Value::Null,
            total: 0,
            outside: None,
        }
        .text()?,
    )?;
    Ok(())
}
pub(super) struct TerrainNotice<'a> {
    pub(super) name: &'a str,
    pub(super) grid: &'a Grid,
    pub(super) bounds: &'a Value,
    pub(super) part: &'a Value,
    pub(super) config: &'a settings::Bake,
    pub(super) counts: &'a Value,
    pub(super) total: usize,
    pub(super) outside: Option<usize>,
}
impl TerrainNotice<'_> {
    pub(super) fn text(&self) -> Result<String> {
        use std::fmt::Write;
        let Self {
            name,
            grid,
            bounds,
            part,
            config,
            counts,
            total,
            outside,
        } = *self;
        let global = grid.strip.is_some() && outside.is_none();
        let title = if global {
            "the terrain tiles of the grid".into()
        } else if outside.is_some() {
            format!("{name}.terrain.parquet")
        } else {
            format!("the terrain tiles of {name}")
        };
        let mut text = format!(
            "NOTICE for {title}

These files hold ground heights only, taken from the elevation sources below; they
hold no Overture or OpenStreetMap data. Each source keeps its own licence. Hand them
on with this notice next to them.

Credit line:
{}

{}
",
            web::string(&part["attribution"])?,
            if global {
                "Sources of the terrain tiles of the grid:"
            } else {
                "Sources, with the grid points each one gave (each point counted once):"
            }
        );
        let table: Value = toml::from_str(SOURCES)?;
        let mut dated = false;
        for src in part["sources"].as_array().context("sources")? {
            let key = web::string(&src["key"])?;
            let fields = |k: &str| src[k].as_str().unwrap_or_default();
            writeln!(
                text,
                "- {key}: {} ({})\n  licence: {}",
                fields("name"),
                fields("producer"),
                fields("licence")
            )?;
            write!(
                text,
                "  kind: {}; datum: {}",
                fields("kind"),
                fields("datum")
            )?;
            if !global {
                write!(text, "; points: {}", counts[key].as_u64().unwrap_or(0))?;
            }
            writeln!(text, "\n  credit: {}", fields("credit"))?;
            let Some((_, entry)) = table_entry(key, &table) else {
                writeln!(
                    text,
                    "  credited from the provider's listing of its sources; the table of credits has no entry for it"
                )?;
                continue;
            };
            if let Some(d) = entry["duties"].as_str().filter(|s| !s.is_empty()) {
                writeln!(text, "  also: {d}")?;
            }
            write!(text, "  worded after: {}", web::string(&entry["page"])?)?;
            if let Some(date) = entry["read"].as_str() {
                dated = true;
                write!(text, " (read on {date})")?;
            }
            text.push('\n');
        }
        if !global {
            writeln!(
                text,
                "- points without data (height 0): {}\n- points in all: {total}",
                counts["none"].as_u64().unwrap_or(0)
            )?;
            if let Some(n) = outside.filter(|&n| n > 0) {
                writeln!(
                    text,
                    "- points of the joined grid that no tile holds (height 0, no source): {n}"
                )?;
            }
        }
        let p = &part["provider"];
        write!(text, "\nProvider: {}", web::string(&p["name"])?)?;
        if let Some(v) = p["version"].as_str().filter(|v| !v.is_empty()) {
            write!(text, " {v}")?;
        }
        writeln!(text, "\nFetched: {}", web::string(&p["fetched"])?)?;
        let size = canonical::general(grid.size);
        if global {
            writeln!(
                text,
                "Tiles: grid mode, edge {size} m, in the transverse Mercator of the strip of each tile (its header names the system)"
            )?;
        } else if let Some(k) = grid.strip {
            writeln!(
                text,
                "Tiles: grid mode, strip {k}, edge {size} m, in the transverse Mercator of central meridian {} (degrees) on WGS84",
                grid.system()["longitude_of_origin"]
            )?;
        } else {
            writeln!(
                text,
                "Tiles: point mode, edge {size} m, counted from the anchor {}, {} (degrees) in its transverse Mercator on WGS84",
                canonical::float(grid.anchor[0]),
                canonical::float(grid.anchor[1])
            )?;
        }
        writeln!(
            text,
            "Grid: every {} m from the system's origin",
            canonical::general(num(&part["settings"]["cell_m"])?)
        )?;
        if !global && let Some(b) = bounds.as_array() {
            let values = b
                .iter()
                .map(|v| Ok(canonical::float(num(v)?)))
                .collect::<Result<Vec<_>>>()?;
            writeln!(
                text,
                "Box of area {name} (west, south, east, north, degrees): {}",
                values.join(", ")
            )?;
        }
        writeln!(
            text,
            "\nHow these files were made:
- tool: terrabake {}; its source: {}
- settings: {}
- credits worded after the pages above, read on {}{}",
            env!("CARGO_PKG_VERSION"),
            notice::tool_source(config),
            canonical::header(&part["settings"])?,
            web::string(&table["read"])?,
            if dated {
                ", or on the date a source gives"
            } else {
                ""
            }
        )?;
        Ok(text)
    }
}
