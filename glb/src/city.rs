//! A city file and its terrain read into memory, with places counted from the middle of the map.
use crate::looks::Style;
use anyhow::{Context, Result, bail, ensure};
use arrow_array::types::{Int8Type, Int32Type};
use serde_json::Value;
use std::{collections::BTreeMap, ops::Range, sync::atomic::AtomicBool};
use terrabake_reader::{ENHANCEMENT, LAYERS, Q, Row, codec};

/// The origin lies on a whole multiple of this from the system's origin, so that the squares
/// begin on the ground's lines.
const ORIGIN_STEP_M: f64 = 10.;

#[derive(Debug)]
pub struct City {
    pub header: Value,
    pub terrain_header: Option<Value>,
    /// A unit of the file in metres.
    pub unit: f64,
    /// The middle of the map in units from the system's origin.
    pub origin: [i64; 2],
    /// West, south, east, north in metres from the origin.
    pub extent: [f64; 4],
    /// The rows in file order: layer by layer, block by block.
    pub rows: Vec<Row>,
    pub terrain: Option<Terrain>,
    /// Whether the bake has corrected its data (`data_enhancement`).
    pub corrected: bool,
    /// How many threads a layer may use for its squares.
    pub threads: usize,
    /// Keep features apart through all the steps that normally combine them.
    pub editable: bool,
    /// The look its things are painted in.
    pub style: Style,
    layers: [Range<usize>; LAYERS.len()],
}

/// The heights of a terrain file.
#[derive(Debug)]
pub struct Terrain {
    /// The distance between two points in metres.
    pub cell: f64,
    /// A unit of the heights in metres.
    pub unit: f64,
    /// The south-west point, in cells from the system's origin.
    pub first: [i64; 2],
    /// Points from west to east and from south to north.
    pub points: [usize; 2],
    /// Heights in units, the south row first, each from west to east.
    pub heights: Vec<i32>,
    /// The points around each ground anchor beyond a cut, by their cell counted from the
    /// system's origin: heights in metres at (I, J), (I + 1, J), (I, J + 1), (I + 1, J + 1);
    /// `None` where no terrain is baked.
    pub anchors: BTreeMap<[i64; 2], Option<[f64; 4]>>,
}

impl City {
    pub(crate) fn object(&self, object: crate::mesh::Object) -> crate::mesh::Object {
        if self.editable {
            object
        } else {
            crate::mesh::Object::Square
        }
    }

    /// Read a city file and, if given, the terrain file of the same area.
    pub fn read(city: &[u8], terrain: Option<&[u8]>) -> Result<City> {
        Self::read_with(city, terrain, &AtomicBool::new(false))
    }

    pub(crate) fn read_with(
        city: &[u8],
        terrain: Option<&[u8]>,
        cancel: &AtomicBool,
    ) -> Result<City> {
        let bytes = bytes::Bytes::copy_from_slice(city);
        let read = terrabake_reader::read_memory(bytes, terrabake_reader::ALL, cancel)
            .context("the city file cannot be read")?;
        let mut out = City::of_rows(read.header, read.rows, None)?;
        if let Some(bytes) = terrain {
            let (header, grid) = Terrain::read(bytes).context("the terrain file cannot be read")?;
            out.belongs(&header)?;
            out.terrain_header = Some(header);
            out.terrain = Some(grid);
        }
        Ok(out)
    }

    /// A map of rows that are in memory already, in file order: what `read` makes of a file's,
    /// and what tests make up. A terrain is not checked against the header.
    #[doc(hidden)]
    pub fn of_rows(header: Value, rows: Vec<Row>, terrain: Option<Terrain>) -> Result<City> {
        let unit = number(&header, "unit_m")?;
        let place = extent(&header)?;
        let per = ORIGIN_STEP_M * (1. / unit);
        let middle = |a: f64, b: f64| {
            let steps = ((a + b) / 2. / ORIGIN_STEP_M).floor();
            (steps * per).round() as i64
        };
        let origin = [middle(place[0], place[2]), middle(place[1], place[3])];
        let [ox, oy] = origin.map(|v| v as f64 * unit);
        let mut layers = std::array::from_fn(|_| 0..0);
        let mut from = 0;
        for (code, range) in layers.iter_mut().enumerate() {
            let n = rows[from..]
                .iter()
                .take_while(|r| usize::try_from(r.layer).is_ok_and(|l| l == code))
                .count();
            *range = from..from + n;
            from += n;
        }
        ensure!(from == rows.len(), "rows out of the order of their layers");
        Ok(City {
            corrected: header[ENHANCEMENT] == true,
            unit,
            origin,
            extent: [place[0] - ox, place[1] - oy, place[2] - ox, place[3] - oy],
            header,
            terrain_header: None,
            rows,
            terrain,
            threads: 1,
            editable: false,
            style: Style::Plain,
            layers,
        })
    }

    /// The rows of a layer by the name the format gives it, in file order.
    pub fn layer(&self, name: &str) -> impl Iterator<Item = &Row> {
        let range = LAYERS
            .iter()
            .position(|l| *l == name && !name.is_empty())
            .map_or(0..0, |code| self.layers[code].clone());
        self.rows[range].iter()
    }

    /// A vertex in metres from the origin: east, north.
    pub fn at(&self, q: Q) -> [f64; 2] {
        self.units(q).map(|v| v * self.unit)
    }

    /// A vertex in units from the origin: east, north.
    pub fn units(&self, q: Q) -> [f64; 2] {
        [0, 1].map(|k| (i64::from(q[k]) - self.origin[k]) as f64)
    }

    /// The origin in metres in the file's coordinate system.
    pub fn origin_m(&self) -> [f64; 2] {
        self.origin.map(|v| v as f64 * self.unit)
    }

    /// Whether a terrain file lies under this map: its system, its extent, and the cells of
    /// the ground anchors beyond the map's cut ends.
    fn belongs(&self, terrain: &Value) -> Result<()> {
        for (key, name) in [
            ("system", "coordinate system"),
            ("extent_m", "extent (extent_m)"),
        ] {
            ensure!(
                same(&self.header[key], &terrain[key]),
                "the terrain file belongs to another area: its {name} is {} and the city file's {}",
                terrain[key],
                self.header[key]
            );
        }
        let want = self.anchor_cells(number(terrain, "cell_m")?)?;
        let held: Vec<i64> = integers(terrain, "anchor_cells")?;
        ensure!(
            held == want,
            "the terrain file does not fit the city file: it holds the cells of {} ground anchors \
             beyond the cuts and the city file asks for {}{}",
            held.len() / 2,
            want.len() / 2,
            if held.len() == want.len() {
                ", others"
            } else {
                ""
            }
        );
        Ok(())
    }

    /// The grid cells of the anchors that `cut_anchors` gives, in its order, without the ends
    /// that have none.
    fn anchor_cells(&self, cell: f64) -> Result<Vec<i64>> {
        let triples: Vec<i64> = integers(&self.header, codec::CUT_ANCHORS)?;
        let per = (cell / self.unit).round() as i64;
        ensure!(per > 0, "the spacing of the terrain is smaller than a unit");
        let ends = self.layer("segments").flat_map(|r| {
            let (first, last) = (r.zs.first(), r.zs.last());
            let start =
                (r.cuts[0] != 0 && first.is_some_and(|z| *z != 0)).then(|| r.parts[0].pts[0]);
            let end = (r.cuts[1] != 0 && last.is_some_and(|z| *z != 0))
                .then(|| r.parts.last().and_then(|p| p.pts.last().copied()))
                .flatten();
            start.into_iter().chain(end)
        });
        let mut cells = vec![];
        for (t, at) in triples.as_chunks::<3>().0.iter().zip(ends) {
            if t[0] >= 0 {
                cells.push((i64::from(at[0]) + t[1]).div_euclid(per));
                cells.push((i64::from(at[1]) + t[2]).div_euclid(per));
            }
        }
        Ok(cells)
    }
}

impl Terrain {
    fn read(data: &[u8]) -> Result<(Value, Terrain)> {
        let (header, reader) = codec::inspect(bytes::Bytes::copy_from_slice(data))?;
        ensure!(
            header["format"] == "cityterrain",
            "it is not a terrain file"
        );
        let cell = number(&header, "cell_m")?;
        let first: [i64; 2] = serde_json::from_value(header["first_point"].clone())?;
        let points = [
            number(&header, "points_x")? as usize,
            number(&header, "points_y")? as usize,
        ];
        let place = extent(&header)?;
        for k in 0..2 {
            let from = (place[k] / cell + 1e-9).floor() as i64;
            let to = (place[k + 2] / cell - 1e-9).ceil() as i64;
            ensure!(
                first[k] == from && points[k] as i64 == to - from + 1 && points[k] <= 1 << 20,
                "its grid does not cover its extent"
            );
        }
        let mut out = Terrain {
            cell,
            unit: number(&header, "height_unit_m")?,
            first,
            points,
            heights: vec![0; points[0] * points[1]],
            anchors: anchors(&header)?,
        };
        let blocks = out.blocks(&header)?;
        let mut next = blocks.iter();
        for batch in reader.build()? {
            let batch = batch?;
            for i in 0..batch.num_rows() {
                let block = next.next().context("more blocks than its grid has")?;
                out.fill(
                    block,
                    codec::values::<Int32Type>(&batch, "heights", i)?,
                    codec::values::<Int8Type>(&batch, "sources", i)?,
                )?;
            }
        }
        ensure!(next.next().is_none(), "fewer blocks than its grid has");
        Ok((header, out))
    }

    /// The blocks in file order: columns and rows of the grid.
    fn blocks(&self, header: &Value) -> Result<Vec<[Range<usize>; 2]>> {
        let [nx, ny] = self.points;
        if header["tile"].is_object() {
            return Ok(vec![[0..nx, 0..ny]]);
        }
        let k = (number(header, "block_m")? / self.cell).round() as i64;
        ensure!(k > 0, "its blocks are smaller than its cells");
        let ranges = |axis: usize| {
            let (a, n) = (self.first[axis], self.points[axis] as i64);
            (a.div_euclid(k)..=(a + n - 1).div_euclid(k))
                .map(|b| ((b * k).max(a) - a) as usize..(((b + 1) * k).min(a + n) - a) as usize)
                .collect::<Vec<_>>()
        };
        let columns = ranges(0);
        Ok(ranges(1)
            .into_iter()
            .flat_map(|rows| columns.iter().map(move |c| [c.clone(), rows.clone()]))
            .collect())
    }

    /// Write one block's points: the first value whole, the first of each later row counted
    /// from the row before, every other from its west neighbour.
    fn fill(
        &mut self,
        [columns, rows]: &[Range<usize>; 2],
        stored: &[i32],
        sources: &[i8],
    ) -> Result<()> {
        ensure!(
            stored.len() == columns.len() * rows.len() && sources.len() == stored.len(),
            "a block does not hold its points"
        );
        let mut first = 0i64;
        for (y, line) in rows.clone().zip(stored.chunks_exact(columns.len())) {
            let mut value = 0;
            for (n, (x, step)) in columns.clone().zip(line).enumerate() {
                if n == 0 {
                    first += i64::from(*step);
                    value = first;
                } else {
                    value += i64::from(*step);
                }
                ensure!(value.abs() < 1 << 30, "a height is beyond 2^30 units");
                self.heights[y * self.points[0] + x] = value as i32;
            }
        }
        Ok(())
    }
}

/// The points a terrain header holds for the anchors beyond the cuts.
fn anchors(header: &Value) -> Result<BTreeMap<[i64; 2], Option<[f64; 4]>>> {
    let unit = number(header, "height_unit_m")?;
    let cells = integers(header, "anchor_cells")?;
    let heights = integers(header, "anchor_heights")?;
    let sources = integers(header, "anchor_sources")?;
    ensure!(
        cells.len() * 2 == heights.len()
            && heights.len() == sources.len()
            && heights.len().is_multiple_of(4),
        "its anchor fields differ in length"
    );
    let mut out: BTreeMap<_, Option<[f64; 4]>> = BTreeMap::new();
    for ((cell, h), s) in cells
        .as_chunks::<2>()
        .0
        .iter()
        .zip(heights.as_chunks::<4>().0)
        .zip(sources.as_chunks::<4>().0)
    {
        let held = (s[0] != -1).then(|| h.map(|v| v as f64 * unit));
        let place = out.entry(*cell).or_insert(held);
        *place = place.or(held);
    }
    Ok(out)
}

fn number(header: &Value, key: &str) -> Result<f64> {
    header[key]
        .as_f64()
        .filter(|v| v.is_finite())
        .with_context(|| format!("header field {key} is not a number"))
}

fn extent(header: &Value) -> Result<[f64; 4]> {
    serde_json::from_value(header["extent_m"].clone()).context("header field extent_m")
}

/// The whole numbers of a header list; none when the header does not hold it.
fn integers(header: &Value, key: &str) -> Result<Vec<i64>> {
    match &header[key] {
        Value::Null => Ok(vec![]),
        Value::Array(list) => list
            .iter()
            .map(|v| v.as_i64().with_context(|| format!("header field {key}")))
            .collect(),
        _ => bail!("header field {key} is not a list"),
    }
}

/// Equal JSON values, numbers by their value.
fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => x.as_f64() == y.as_f64(),
        (Value::Array(x), Value::Array(y)) => {
            x.len() == y.len() && x.iter().zip(y).all(|(p, q)| same(p, q))
        }
        (Value::Object(x), Value::Object(y)) => {
            x.len() == y.len() && x.iter().all(|(k, v)| y.get(k).is_some_and(|w| same(v, w)))
        }
        _ => a == b,
    }
}
