//! Synthetic elevation tiles built from a height function: GSI's PNG encoding and Terrarium in
//! lossless WebP, Mapterhorn's coverage index as a small PMTiles archive, and the sets of
//! tiles the terrain cases serve. No elevation data is in here.
use anyhow::Result;
use serde_json::json;
use std::{collections::BTreeMap, io::Write};

/// Longitude and latitude of every pixel centre of a tile, rows from the north.
pub fn tile_lonlat(z: u32, x: i64, y: i64, px: usize) -> (Vec<f64>, Vec<f64>) {
    let scale = (px as f64) * f64::from(1u32 << z);
    let lon = (0..px)
        .map(|i| (i as f64 + x as f64 * px as f64 + 0.5) / scale * 360.0 - 180.0)
        .collect();
    let lat = (0..px)
        .map(|j| {
            let j = j as f64 + y as f64 * px as f64 + 0.5;
            (std::f64::consts::PI * (1.0 - 2.0 * j / scale))
                .sinh()
                .atan()
                .to_degrees()
        })
        .collect();
    (lon, lat)
}

/// A grid of heights in metres (NaN for no data) over a tile's pixels, rows from the north.
pub type Heights = Vec<Vec<f64>>;

/// A grid of heights from a function of (lon, lat).
pub fn heights(z: u32, x: i64, y: i64, px: usize, f: &dyn Fn(f64, f64) -> f64) -> Heights {
    let (lon, lat) = tile_lonlat(z, x, y, px);
    lat.iter()
        .map(|&la| lon.iter().map(|&lo| f(lo, la)).collect())
        .collect()
}

fn png_rgb(rgb: &[u8], w: usize, h: usize) -> Result<Vec<u8>> {
    let mut out = vec![];
    {
        let mut e = png::Encoder::new(&mut out, w as u32, h as u32);
        e.set_color(png::ColorType::Rgb);
        e.set_depth(png::BitDepth::Eight);
        let mut writer = e.write_header()?;
        writer.write_image_data(rgb)?;
    }
    Ok(out)
}

/// GSI's PNG encoding: x = 2^16 R + 2^8 G + B at 0.01 m, (128, 0, 0) for no data.
pub fn gsi_png(h: &Heights) -> Result<Vec<u8>> {
    let mut rgb = vec![];
    for row in h {
        for &v in row {
            let x: i64 = if v.is_nan() {
                1 << 23
            } else {
                let x = (v / 0.01).round_ties_even() as i64;
                if x < 0 { x + (1 << 24) } else { x }
            };
            rgb.extend([(x >> 16) as u8, (x >> 8) as u8, x as u8]);
        }
    }
    png_rgb(&rgb, h[0].len(), h.len())
}

/// Terrarium in lossless WebP: h + 32768 = 256 R + G + B / 256.
pub fn terrarium_webp(h: &Heights) -> Result<Vec<u8>> {
    let mut rgb = vec![];
    for row in h {
        for &v in row {
            let x = ((v + 32768.0) * 256.0).round_ties_even() as i64;
            rgb.extend([(x >> 16) as u8, (x >> 8) as u8, x as u8]);
        }
    }
    let mut out = vec![];
    image_webp::WebPEncoder::new(&mut out).encode(
        &rgb,
        h[0].len() as u32,
        h.len() as u32,
        image_webp::ColorType::Rgb8,
    )?;
    Ok(out)
}

/// The tile id of (z, x, y) in a PMTiles archive: the tiles of all lower zooms, then the
/// position along the Hilbert curve of zoom z.
pub fn tile_id(z: u32, mut x: i64, mut y: i64) -> u64 {
    let acc = ((1u64 << (2 * z)) - 1) / 3;
    let mut d: i64 = 0;
    let mut s: i64 = (1i64 << z) >> 1;
    while s > 0 {
        let rx = i64::from(x & s != 0);
        let ry = i64::from(y & s != 0);
        d += s * s * ((3 * rx) ^ ry);
        if ry == 0 {
            if rx == 1 {
                x = s - 1 - x;
                y = s - 1 - y;
            }
            std::mem::swap(&mut x, &mut y);
        }
        s >>= 1;
    }
    acc + d as u64
}

fn varint(mut v: u64, out: &mut Vec<u8>) {
    loop {
        let b = (v & 0x7f) as u8;
        v >>= 7;
        if v == 0 {
            out.push(b);
            return;
        }
        out.push(b | 0x80);
    }
}

/// A PMTiles v3 archive: a gzip root directory, plain tiles, no metadata.
pub fn pmtiles(tiles: &BTreeMap<(u32, i64, i64), Vec<u8>>) -> Result<Vec<u8>> {
    let mut entries: Vec<(u64, &Vec<u8>)> = tiles
        .iter()
        .map(|(&(z, x, y), d)| (tile_id(z, x, y), d))
        .collect();
    entries.sort_by_key(|e| e.0);
    let data: Vec<u8> = entries
        .iter()
        .flat_map(|(_, d)| d.iter().copied())
        .collect();
    let mut offsets = vec![];
    let mut position = 0;
    for (_, d) in &entries {
        offsets.push(position);
        position += d.len() as u64;
    }
    let mut dir = vec![];
    varint(entries.len() as u64, &mut dir);
    let mut last = 0;
    for (id, _) in &entries {
        varint(id - last, &mut dir);
        last = *id;
    }
    for _ in &entries {
        varint(1, &mut dir);
    }
    for (_, d) in &entries {
        varint(d.len() as u64, &mut dir);
    }
    for o in &offsets {
        varint(o + 1, &mut dir);
    }
    let mut gz = flate2::GzBuilder::new()
        .mtime(0)
        .write(vec![], flate2::Compression::best());
    gz.write_all(&dir)?;
    let root = gz.finish()?;
    let header_size: u64 = 127;
    let root_offset = header_size;
    let tile_offset = root_offset + root.len() as u64;
    let n = entries.len() as u64;
    let mut h = b"PMTiles".to_vec();
    h.push(3);
    for v in [
        root_offset,
        root.len() as u64,
        tile_offset,
        0,
        tile_offset,
        0,
        tile_offset,
        data.len() as u64,
        n,
        n,
        n,
    ] {
        h.extend(v.to_le_bytes());
    }
    h.extend([1u8, 2, 1, 0, 12, 12]);
    for v in [0i32, 0, 0, 0] {
        h.extend(v.to_le_bytes());
    }
    h.push(12);
    for v in [0i32, 0] {
        h.extend(v.to_le_bytes());
    }
    let mut out = h;
    out.extend(root);
    out.extend(data);
    Ok(out)
}

/// The tiles (x, y) of zoom `zoom` over a box widened by `margin` degrees.
pub fn tiles_over(bbox: [f64; 4], zoom: u32, margin: f64) -> Vec<(i64, i64)> {
    let xy = |lon: f64, lat: f64| {
        let n = f64::from(1u32 << zoom);
        (
            ((lon + 180.0) / 360.0 * n).floor() as i64,
            ((1.0 - lat.to_radians().tan().asinh() / std::f64::consts::PI) / 2.0 * n).floor()
                as i64,
        )
    };
    let [w, s, e, n] = bbox;
    let (x0, y0) = xy(w - margin, n + margin);
    let (x1, y1) = xy(e + margin, s - margin);
    let mut out = vec![];
    for y in y0..=y1 {
        for x in x0..=x1 {
            out.push((x, y));
        }
    }
    out
}

/// Mapterhorn's description of its sources, by key and resolution in metres, its fields in
/// the provider's order.
pub fn coverage_json(sources: &[(&str, f64)]) -> Vec<u8> {
    let entries: Vec<String> = sources
        .iter()
        .map(|(key, resolution)| {
            let key = json!(key).to_string();
            let name = json!(format!("Example {}", key.trim_matches('"'))).to_string();
            format!(
                "{key}: {{\"name\": {name}, \"website\": \"https://example.org\", \
                 \"license\": \"Example licence\", \"producer\": \"Example producer\", \
                 \"producer_short\": \"Example\", \"resolution\": {}, \"access_year\": 2099}}",
                py(*resolution)
            )
        })
        .collect();
    format!("{{{}}}", entries.join(", ")).into_bytes()
}

// ------------------------------------------------------------------------- the test areas

/// An area of the terrain cases: key, name, box, anchor and size.
#[derive(Clone, Debug)]
pub struct TerrainArea {
    pub key: &'static str,
    pub name: &'static str,
    pub bbox: [f64; 4],
    pub anchor: [f64; 2],
    pub size_m: [f64; 2],
}

impl TerrainArea {
    /// The area file's text.
    pub fn text(&self) -> String {
        let [w, s, e, n] = self.bbox;
        format!(
            "name = \"{}\"\nbox = [{}, {}, {}, {}]\nanchor = [{}, {}]\nsize_m = [{}, {}]\n",
            self.name,
            py(w),
            py(s),
            py(e),
            py(n),
            py(self.anchor[0]),
            py(self.anchor[1]),
            py(self.size_m[0]),
            py(self.size_m[1])
        )
    }
}

fn py(v: f64) -> String {
    terrabake_native::dev::float(v)
}

/// A tiny box in Tokyo, four tiles of 100 m.
pub const JAPAN: TerrainArea = TerrainArea {
    key: "tiny-tokyo",
    name: "A tiny box in Tokyo",
    bbox: [139.7500, 35.6800, 139.7520, 35.6815],
    anchor: [139.7510, 35.68075],
    size_m: [150.0, 120.0],
};

/// A tiny box in Boston, four tiles of 100 m.
pub const BOSTON: TerrainArea = TerrainArea {
    key: "tiny-boston",
    name: "A tiny box in Boston",
    bbox: [-71.0700, 42.3550, -71.0680, 42.3565],
    anchor: [-71.0690, 42.35575],
    size_m: [150.0, 120.0],
};

/// A gentle slope: 10 m plus 1 m per 100 m east and north, roughly.
pub fn slope(lon: f64, lat: f64) -> f64 {
    10.0 + (lon - 139.75) * 900.0 + (lat - 35.68) * 1100.0
}

/// Served tiles by path.
pub type Routes = BTreeMap<String, Vec<u8>>;

/// GSI's levels dem5a (zoom 15) and dem (zoom 14) over `bbox` from the slope, with NaN south
/// of `sea_south_of`; with `dem1a_east_of`, dem1a (zoom 17) half a metre higher east of that
/// longitude and absent west of it.
pub fn serve_japan(
    routes: &mut Routes,
    bbox: [f64; 4],
    dem1a_east_of: Option<f64>,
    sea_south_of: Option<f64>,
) -> Result<()> {
    let h = |lon: f64, lat: f64| match sea_south_of {
        Some(s) if lat < s => f64::NAN,
        _ => slope(lon, lat),
    };
    for (layer, zoom) in [("dem5a_png", 15), ("dem_png", 14)] {
        for (x, y) in tiles_over(bbox, zoom, 0.002) {
            routes.insert(
                format!("/gsi/{layer}/{zoom}/{x}/{y}.png"),
                gsi_png(&heights(zoom, x, y, 256, &h))?,
            );
        }
    }
    if let Some(east) = dem1a_east_of {
        for (x, y) in tiles_over(bbox, 17, 0.002) {
            let f = |lon: f64, lat: f64| {
                if lon > east {
                    h(lon, lat) + 0.5
                } else {
                    f64::NAN
                }
            };
            routes.insert(
                format!("/gsi/dem1a_png/17/{x}/{y}.png"),
                gsi_png(&heights(17, x, y, 256, &f))?,
            );
        }
    }
    Ok(())
}

/// Mapterhorn over Boston's box: the version, a coverage index of `sources` at zoom 12 and
/// zoom 15 tiles of a slope to the north.
pub fn serve_boston(routes: &mut Routes, sources: &[(&str, f64)]) -> Result<()> {
    routes.insert(
        "/mt/download_urls.json".into(),
        br#"{"version": "9.9.9"}"#.to_vec(),
    );
    let index: BTreeMap<_, _> = tiles_over(BOSTON.bbox, 12, 0.002)
        .into_iter()
        .map(|(x, y)| ((12, x, y), coverage_json(sources)))
        .collect();
    routes.insert("/mt/coverage-index.pmtiles".into(), pmtiles(&index)?);
    for (x, y) in tiles_over(BOSTON.bbox, 15, 0.002) {
        let f = |_: f64, lat: f64| 20.0 + (lat - 42.355) * 1000.0;
        routes.insert(
            format!("/mt/15/{x}/{y}.webp"),
            terrarium_webp(&heights(15, x, y, 512, &f))?,
        );
    }
    Ok(())
}

/// The settings of the terrain cases: GSI and, unless `gsi_only`, Mapterhorn served from
/// `base`; `zoom_keys` gives Mapterhorn's zoom (`zoom = 15` in most cases).
pub fn settings_text(base: &str, gsi_only: bool, zoom_keys: &str, cell_m: f64) -> String {
    let gsi = format!(
        r#"
[grid]
cell_m = {cell}
height_unit_m = 0.1
block_m = 2000.0
zstd_level = 19

[requests]
at_a_time = 4
timeout_s = 10

[[providers]]
name = "gsi"
boxes = [[122.0, 20.0, 154.0, 46.0]]
url = "{base}/gsi/{{layer}}/{{z}}/{{x}}/{{y}}.png"
levels = [
    {{ layer = "dem1a_png", zoom = 17, source = "gsi-dem1a" }},
    {{ layer = "dem5a_png", zoom = 15, source = "gsi-dem5a" }},
    {{ layer = "dem_png", zoom = 14, source = "gsi-dem10b" }},
]
"#,
        cell = py(cell_m)
    );
    if gsi_only {
        return gsi;
    }
    gsi + &mapterhorn_text(base, zoom_keys)
}

fn mapterhorn_text(base: &str, zoom_keys: &str) -> String {
    format!(
        r#"
[[providers]]
name = "mapterhorn"
boxes = [[-180.0, -85.0511, 180.0, 85.0511]]
url = "{base}/mt/{{z}}/{{x}}/{{y}}.webp"
{zoom_keys}
min_zoom = 12
coverage_index = "{base}/mt/coverage-index.pmtiles"
version = "{base}/mt/download_urls.json"
"#
    )
}
