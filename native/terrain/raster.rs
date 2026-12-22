//! The grid points of a terrain file, merged, encoded and read back.
use super::*;

/// A terrain tile's header and its grid points, sources as the header's numbers.
pub(super) fn read_tile(bytes: Vec<u8>) -> Result<(Value, Raster)> {
    let (h, reader) = codec::inspect(bytes.into())?;
    ensure!(h["format"] == "cityterrain", "expected terrain file");
    let n = num(&h["points_x"])? as usize;
    ensure!(n >= 2 && h["points_y"] == n, "expected a terrain tile");
    let origin: Q = serde_json::from_value(h["first_point"].clone())?;
    let mut raster = Raster {
        origin,
        w: n,
        h: n,
        heights: vec![0; n * n],
        sources: vec![-1; n * n],
    };
    let count = h["sources"].as_array().context("sources")?.len();
    let index = (0..=count as i8).collect::<Vec<_>>();
    let b = reader.build()?.next().context("empty terrain")??;
    merge_samples(&mut raster, &b, origin, n as i32 - 1, &index)?;
    Ok((h, raster))
}
pub(super) struct Raster {
    pub(super) origin: Q,
    pub(super) w: usize,
    pub(super) h: usize,
    pub(super) heights: Vec<i32>,
    // -1 marks a gap in a sparse join. Zero is a real sample with no provider.
    pub(super) sources: Vec<i8>,
}
impl Raster {
    pub(super) fn merge(&mut self, at: usize, (height, source): Sample) -> Result<()> {
        ensure!(
            self.sources[at] < 0 || (self.heights[at], self.sources[at]) == (height, source),
            "terrain seam mismatch"
        );
        self.heights[at] = height;
        self.sources[at] = source;
        Ok(())
    }

    pub(super) fn encode(
        &self,
        mut h: Value,
        sources: &[Value],
        level: i32,
        extra: &[(Q, [Sample; 4])],
        listed: u128,
    ) -> Result<Vec<u8>> {
        let tile = h["tile"].is_object();
        let mut counts = vec![0; sources.len() + 1];
        for &src in &self.sources {
            counts[src.max(0) as usize] += 1;
        }
        let index = source_table(&mut h, sources, &counts, extra, listed)?;
        let (k, first, last) = grid_fields(&mut h, (self.origin, self.w, self.h), level)?;
        let [_, y0] = self.origin;
        let y1 = y0 + self.h as i32 - 1;
        let schema = codec::terrain_schema();
        let mut enc = codec::Encoder::new(schema.clone(), level)?;
        let mut block = 0;
        for j in first[1]..=last[1] {
            let rows = if tile {
                (y0, y1)
            } else {
                band_rows(j, k, y0, y1)
            };
            self.push_band(
                &mut enc,
                rows,
                (first[0], last[0], tile),
                k,
                &index,
                &mut block,
            )?;
        }
        enc.finish(h, "cityterrain")
    }

    /// The blocks of one block row (its rows of points `ya..=yb`, all held by this raster,
    /// whose origin is the band's first point), blocks `i0..=i1` of `k` points, in order; a
    /// tile is one block of all its points.
    pub(super) fn push_band(
        &self,
        enc: &mut codec::Encoder,
        (ya, yb): (i32, i32),
        (i0, i1, tile): (i32, i32, bool),
        k: i32,
        index: &[i8],
        block: &mut i32,
    ) -> Result<()> {
        let schema = codec::terrain_schema();
        let [x0, oy] = self.origin;
        let x1 = x0 + self.w as i32 - 1;
        for i in i0..=i1 {
            let mut heights = ListBuilder::new(Int32Builder::new()).with_field(Field::new(
                "element",
                D::Int32,
                false,
            ));
            let mut names = ListBuilder::new(Int8Builder::new()).with_field(Field::new(
                "element",
                D::Int8,
                false,
            ));
            let mut prev = 0;
            let start = if tile { x0 } else { (i * k).max(x0) };
            let end = if tile { x1 } else { ((i + 1) * k - 1).min(x1) };
            for y in ya..=yb {
                let mut left = prev;
                for x in start..=end {
                    let at = (y - oy) as usize * self.w + (x - x0) as usize;
                    let v = self.heights[at];
                    let src = self.sources[at].max(0);
                    if x == start {
                        prev = v;
                    }
                    heights.values().append_value(v - left);
                    left = v;
                    names.values().append_value(index[src as usize]);
                }
            }
            heights.append(true);
            names.append(true);
            enc.push(
                RecordBatch::try_new(
                    schema.clone(),
                    vec![
                        Arc::new(Int32Array::from(vec![*block])),
                        Arc::new(heights.finish()),
                        Arc::new(names.finish()),
                    ],
                )?,
                *block,
                None,
            )?;
            *block += 1;
        }
        Ok(())
    }
}

/// The grid fields of a terrain file of `w` by `h` points from `origin` into its header; the
/// points of a block's edge and the first and last block.
pub(super) fn grid_fields(
    v: &mut Value,
    (origin, w, h): (Q, usize, usize),
    level: i32,
) -> Result<(i32, Q, Q)> {
    let tile = v["tile"].is_object();
    v["points_x"] = json!(w);
    v["points_y"] = json!(h);
    v["first_point"] = json!(origin);
    v["settings"]["zstd_level"] = json!(level);
    let k = (num(&v["block_m"])? / num(&v["cell_m"])?).round() as i32;
    ensure!(k > 0, "zero block size");
    let last_point = [origin[0] + w as i32 - 1, origin[1] + h as i32 - 1];
    let first = owner(origin, k);
    let last = if tile { first } else { owner(last_point, k) };
    v["block_min"] = json!(first);
    v["blocks_x"] = json!(last[0] - first[0] + 1);
    Ok((k, first, last))
}

/// The rows of points of block row `j` of `k` points, within the raster's rows `y0..=y1`.
pub(super) fn band_rows(j: i32, k: i32, y0: i32, y1: i32) -> (i32, i32) {
    ((j * k).max(y0), ((j + 1) * k - 1).min(y1))
}
