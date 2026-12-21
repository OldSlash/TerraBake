//! Verify cut pairs and the stored road anchors in scanline order within one strip.
use super::*;

struct Cut {
    tile: Q,
    distance: u32,
    height: i32,
    singles: Vec<[i32; 2]>,
}

#[derive(Default)]
struct Chain {
    wait_until: i32,
    open: bool,
    rows: lines::SeamRows,
    stored: BTreeMap<Q, lines::Seams>,
}

impl Chain {
    fn verify(self, key: u64, unit: f64) -> Result<()> {
        // Only a continuation outside this selection can supply unseen anchors.
        if self.open {
            return Ok(());
        }
        let computed = lines::seams(&self.rows, unit);
        for (tile, stored) in self.stored {
            ensure!(
                computed
                    .get(&tile)
                    .is_some_and(|c| c.anchors == stored.anchors && c.missing == stored.missing),
                "invalid internal seam: anchors at {tile:?}, line {key}"
            );
        }
        Ok(())
    }
}

type Meeting = (i8, u64, Q, u8);

pub(super) struct Strip {
    present: BTreeSet<Q>,
    edge: i32,
    unit: f64,
    row: Option<i32>,
    cuts: BTreeMap<Meeting, [Vec<Cut>; 2]>,
    chains: BTreeMap<u64, Chain>,
}

impl Strip {
    pub(super) fn new(grid: &Grid, tiles: &[Q]) -> Self {
        Self {
            present: tiles.iter().copied().collect(),
            edge: grid.n,
            unit: grid.unit,
            row: None,
            cuts: BTreeMap::new(),
            chains: BTreeMap::new(),
        }
    }

    // At a corner there may be four tiles. Euclidean division also handles negative coordinates.
    fn boundary(&self, tile: Q, point: Q) -> Result<(bool, i32)> {
        let [x, y] = point.map(|v| v.div_euclid(self.edge));
        let [dx, dy] = point.map(|v| i32::from(v.rem_euclid(self.edge) == 0));
        let mut open = false;
        let mut last = tile[1];
        ensure!(
            dx + dy > 0 && (x - dx..=x).contains(&tile[0]) && (y - dy..=y).contains(&tile[1]),
            "invalid internal seam: cut {point:?} is not on tile {tile:?}"
        );
        for i in x - dx..=x {
            for j in y - dy..=y {
                if self.present.contains(&[i, j]) {
                    last = last.max(j);
                } else {
                    open = true;
                }
            }
        }
        Ok((open, last))
    }

    pub(super) fn add(&mut self, tile: Q, h: &Value, rows: Vec<Row>) -> Result<()> {
        if let Some(prev) = self.row.replace(tile[1])
            && prev != tile[1]
        {
            self.flush(prev)?;
        }
        let ints = |key: &str| -> Result<Vec<i32>> {
            if h[key].is_null() {
                return Ok(vec![]);
            }
            Ok(serde_json::from_value(h[key].clone())?)
        };
        let mut anchors = ints("cut_anchors")?.into_iter();
        let mut missing: BTreeSet<_> = ints("anchorless_rows")?.into_iter().collect();
        let mut segments = 0;
        for row in rows {
            let index = segments;
            if row.layer == 2 {
                segments += 1;
            }
            let Some((key, distance)) = row.line else {
                continue;
            };
            if row.cuts == [0, 0] {
                continue;
            }
            ensure!(
                row.parts.len() == 1 && row.parts[0].pts.len() >= 2,
                "bad cut geometry"
            );
            let pts = &row.parts[0].pts;
            let mut raised = false;
            for (side, vertex) in [0, pts.len() - 1].into_iter().enumerate() {
                let code = row.cuts[side];
                if code == 0 {
                    continue;
                }
                let point = pts[vertex];
                let height = row.z(vertex);
                let (open, wait) = self.boundary(tile, point)?;
                // Open edges may lack a matching tile. Closed edges require a one-to-one match.
                if !open {
                    let mut singles: Vec<_> = row
                        .road
                        .iter()
                        .flat_map(|r| r.spans.as_chunks::<4>().0)
                        .filter(|s| s[2] == s[3] && s[2] as usize == vertex)
                        .map(|s| [s[0], s[1]])
                        .collect();
                    singles.sort_unstable();
                    self.cuts.entry((row.layer, key, point, code)).or_default()[side].push(Cut {
                        tile,
                        distance,
                        height,
                        singles,
                    });
                }
                if height != 0 && row.layer == 2 {
                    raised = true;
                    let chain = self.chains.entry(key).or_insert_with(|| Chain {
                        wait_until: wait,
                        ..Chain::default()
                    });
                    chain.open |= open;
                    chain.wait_until = chain.wait_until.max(wait);
                    let stored = chain.stored.entry(tile).or_default();
                    for _ in 0..3 {
                        stored
                            .anchors
                            .push(anchors.next().context("missing cut anchor")?);
                    }
                }
            }
            if raised {
                let chain = self.chains.get_mut(&key).context("missing anchor chain")?;
                if missing.remove(&(index as i32)) {
                    chain.stored.entry(tile).or_default().missing.push(index);
                }
                chain.rows.entry(tile).or_default().push((index, row));
            }
        }
        ensure!(
            anchors.next().is_none() && missing.is_empty(),
            "unexpected cut anchors or anchorless rows"
        );
        Ok(())
    }

    fn flush(&mut self, row: i32) -> Result<()> {
        let edge = self.edge;
        for ((layer, key, point, code), [mut starts, mut ends]) in self
            .cuts
            .extract_if(.., |k, _| k.2[1].div_euclid(edge) <= row)
        {
            let context = || {
                format!(
                    "invalid internal seam: {} line {key} at {point:?}, code {code}",
                    LAYERS[layer as usize]
                )
            };
            ensure!(starts.len() == ends.len(), "{}", context());
            starts.sort_by_key(|c| (c.distance, c.tile));
            ends.sort_by_key(|c| (c.distance, c.tile));
            for end in ends {
                let i = starts
                    .iter()
                    .position(|start| {
                        start.tile != end.tile
                            && start.height == end.height
                            && start.distance >= end.distance
                            && start.singles == end.singles
                    })
                    .with_context(context)?;
                starts.remove(i);
            }
        }
        for (key, chain) in self.chains.extract_if(.., |_, c| c.wait_until <= row) {
            chain.verify(key, self.unit)?;
        }
        Ok(())
    }

    pub(super) fn finish(mut self) -> Result<()> {
        self.flush(i32::MAX)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bridge() -> [Row; 2] {
        [0, 1].map(|i| Row {
            layer: 2,
            line: Some((123, i * 50)),
            road: Some(Box::default()),
            parts: vec![Part {
                role: 0,
                pts: if i == 0 {
                    vec![[-50, -25], [0, -25]]
                } else {
                    vec![[0, -25], [50, -25]]
                },
            }],
            zs: if i == 0 { vec![0, 30] } else { vec![30, 0] },
            cuts: if i == 0 { [0, 1] } else { [1, 0] },
            ..Row::default()
        })
    }

    fn verify([west, east]: [Row; 2], distance: i32) -> Result<()> {
        let g = Grid::new(
            [0., 0.],
            None,
            &json!({"tiles":{"size_m":10.0},"format":{"unit_m":0.1}}),
        )?;
        let mut strip = Strip::new(&g, &[[-1, -1], [0, -1]]);
        strip.add(
            [-1, -1],
            &json!({"cut_anchors":[distance,50,0]}),
            vec![west],
        )?;
        strip.add([0, -1], &json!({"cut_anchors":[500,-50,0]}), vec![east])?;
        strip.finish()
    }

    #[test]
    fn verify_internal_anchors_and_cut_values() {
        verify(bridge(), 500).unwrap();
        assert!(verify(bridge(), 501).is_err());
        let mut bad = bridge();
        bad[1].zs[0] += 1;
        assert!(verify(bad, 500).is_err());
        let mut bad = bridge();
        bad[0].road.as_mut().unwrap().spans = vec![1, 3, 1, 1];
        assert!(verify(bad, 500).is_err());
    }

    #[test]
    fn open_edges_still_require_anchor_metadata() -> Result<()> {
        let g = Grid::new(
            [0., 0.],
            None,
            &json!({"tiles":{"size_m":10.0},"format":{"unit_m":0.1}}),
        )?;
        let mut strip = Strip::new(&g, &[[-1, -1]]);
        let [west, _] = bridge();
        strip.add(
            [-1, -1],
            &json!({"cut_anchors":[500,50,0]}),
            vec![west.clone()],
        )?;
        strip.finish()?;
        let mut strip = Strip::new(&g, &[[-1, -1]]);
        assert!(strip.add([-1, -1], &json!({}), vec![west]).is_err());
        Ok(())
    }
}
