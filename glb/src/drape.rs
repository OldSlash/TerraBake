//! The ground a map stands on: the viewer's `Ground` (`drape.js`).
//!
//! The drawn ground is a mesh of points every `step` metres, at heights sampled bilinearly from
//! the terrain file's grid; each of its squares is split into two triangles along the diagonal
//! from the south-west to the north-east corner. `height_at` gives the height of that surface,
//! `surface_at` that of the file's own grid. Without a terrain file the ground lies at 0.
use crate::{
    City,
    city::Terrain,
    rules::{SHADE_GAIN, SHADE_MAX, SHADE_MIN, SUN, TERRAIN_STEP_M},
};
use std::collections::BTreeMap;

pub struct Ground {
    mesh: Option<Drawn>,
}

/// The heights of the drawn ground and the file's grid under them.
struct Drawn {
    step: f64,
    /// The south-west point, in metres from the map's origin.
    corner: [f64; 2],
    /// Points of the mesh from west to east and from south to north.
    points: [usize; 2],
    /// Metres, the south row first; 32 bits, as the viewer keeps them.
    heights: Vec<f32>,
    /// The shade of every point of the mesh, `shade_at` there.
    shades: Vec<f64>,
    cell: f64,
    /// The first point of the file's grid from the map's origin, in cells times the cell.
    grid_points: [usize; 2],
    /// The file's heights in metres.
    grid: Vec<f64>,
    /// The middle of the map in metres from the system's origin.
    origin: [f64; 2],
    anchors: BTreeMap<[i64; 2], Option<[f64; 4]>>,
}

/// The heights at the corners of a square and where in it a point lies: the height of the plane
/// of the triangle that holds it.
fn over_triangle([sw, se, nw, ne]: [f64; 4], [fx, fy]: [f64; 2]) -> f64 {
    if fx >= fy {
        sw + fx * (se - sw) + fy * (ne - se)
    } else {
        sw + fx * (ne - nw) + fy * (nw - sw)
    }
}

/// The least index and fraction of a place in a row of `points` points, held to its squares; the
/// fraction runs on beyond the ends.
fn square(place: f64, points: usize) -> (usize, f64) {
    let last = points.saturating_sub(2);
    // a negative place saturates to 0
    let i = (place.floor() as usize).min(last);
    (i, place - i as f64)
}

impl Drawn {
    fn new(terrain: &Terrain, origin: [f64; 2]) -> Drawn {
        let cell = terrain.cell;
        // the viewer refuses a spacing that does not divide its step; here the nearest that does
        let step = cell * (TERRAIN_STEP_M / cell).round().max(1.);
        let grid: Vec<f64> = terrain
            .heights
            .iter()
            .map(|h| f64::from(*h) * terrain.unit)
            .collect();
        let points = terrain
            .points
            .map(|n| (n.saturating_sub(1) as f64 * cell / step - 1e-9).ceil() as usize + 1);
        let mut out = Drawn {
            step,
            corner: [0, 1].map(|k| terrain.first[k] as f64 * cell - origin[k]),
            points,
            heights: Vec::with_capacity(points[0] * points[1]),
            shades: vec![],
            cell,
            grid_points: terrain.points,
            grid,
            origin,
            anchors: terrain.anchors.clone(),
        };
        for j in 0..points[1] {
            for i in 0..points[0] {
                let place = [i, j].map(|n| n as f64 * step / cell);
                out.heights.push(out.in_grid(place) as f32);
            }
        }
        out.shades = (0..points[1])
            .flat_map(|j| (0..points[0]).map(move |i| [i, j]))
            .map(|node| out.shade_at([0, 1].map(|k| out.corner[k] + node[k] as f64 * step)))
            .collect();
        out
    }

    /// Bilinear in the file's grid at a place in cells from its first point, held to its edges.
    fn in_grid(&self, place: [f64; 2]) -> f64 {
        let [nx, ny] = self.grid_points;
        let hold = |k: usize| {
            let last = self.grid_points[k].saturating_sub(1);
            let at = place[k].clamp(0., last as f64);
            let i = (at.floor() as usize).min(last.saturating_sub(1));
            (i, (i + 1).min(last), at - i as f64)
        };
        debug_assert_eq!(self.grid.len(), nx * ny);
        let (i0, i1, fx) = hold(0);
        let (j0, j1, fy) = hold(1);
        let row = |j: usize| self.grid[j * nx + i0] * (1. - fx) + self.grid[j * nx + i1] * fx;
        row(j0) * (1. - fy) + row(j1) * fy
    }

    /// The square of the mesh that holds a point, and where in it.
    fn place(&self, p: [f64; 2]) -> (usize, [f64; 2]) {
        let [(i, fx), (j, fy)] =
            [0, 1].map(|k| square((p[k] - self.corner[k]) / self.step, self.points[k]));
        (j * self.points[0] + i, [fx, fy])
    }

    fn height_at(&self, p: [f64; 2]) -> f64 {
        if self.points[0] < 2 || self.points[1] < 2 {
            return self.heights.first().map_or(0., |h| f64::from(*h));
        }
        let (n, at) = self.place(p);
        let nx = self.points[0];
        let corners = [n, n + 1, n + nx, n + nx + 1].map(|k| f64::from(self.heights[k]));
        over_triangle(corners, at)
    }

    /// How bright the ground is at a point: 1 where it is level, darker on slopes that face
    /// away from the sun. The slope is taken over one step of the mesh on each side.
    fn shade_at(&self, [x, y]: [f64; 2]) -> f64 {
        let d = self.step;
        let slope = |a: [f64; 2], b: [f64; 2]| (self.height_at(a) - self.height_at(b)) / (2. * d);
        let east = slope([x + d, y], [x - d, y]);
        let north = slope([x, y + d], [x, y - d]);
        let sun = SUN.map(|v| v / (SUN[0] * SUN[0] + SUN[1] * SUN[1] + SUN[2] * SUN[2]).sqrt());
        let length = (east * east + north * north + 1.).sqrt();
        let facing = (-east * sun[0] - north * sun[1] + sun[2]) / length;
        (1. + SHADE_GAIN * (facing - sun[2])).clamp(SHADE_MIN, SHADE_MAX)
    }
}

impl Ground {
    pub fn new(city: &City) -> Ground {
        Ground {
            mesh: city
                .terrain
                .as_ref()
                .map(|terrain| Drawn::new(terrain, city.origin_m())),
        }
    }

    /// The ground of a terrain whose first point lies on its lines, for tests.
    #[cfg(test)]
    pub(crate) fn over(terrain: Option<&Terrain>) -> Ground {
        Ground {
            mesh: terrain.map(|terrain| Drawn::new(terrain, [0., 0.])),
        }
    }

    /// Whether the map lies on a plane at height 0.
    pub fn flat(&self) -> bool {
        self.mesh.is_none()
    }

    /// The height of the drawn ground at a point (east, north) in metres from the origin; beyond
    /// the mesh its outer triangles go on.
    pub fn height_at(&self, p: [f64; 2]) -> f64 {
        self.mesh.as_ref().map_or(0., |mesh| mesh.height_at(p))
    }

    /// The height of the terrain file's surface at a point, held to its edges: what level roads
    /// and the anchors of bridges take.
    pub fn surface_at(&self, p: [f64; 2]) -> f64 {
        self.mesh.as_ref().map_or(0., |mesh| {
            mesh.in_grid([0, 1].map(|k| (p[k] - mesh.corner[k]) / mesh.cell))
        })
    }

    /// The height at a ground anchor beyond a cut, a point in metres from the origin: bilinear in
    /// the four points the terrain file holds for its cell; the file's surface there when it
    /// holds none; `None` when no terrain is baked where it lies, so that it counts as no anchor.
    pub fn anchor_height(&self, p: [f64; 2]) -> Option<f64> {
        let Some(mesh) = &self.mesh else {
            return Some(0.);
        };
        // whole units of 1 mm from the system's origin, so that a point on a line of the grid
        // lies in the cell the bake found it in
        let per = (mesh.cell * 1000.).round() as i64;
        let at = [0, 1].map(|k| ((p[k] + mesh.origin[k]) * 1000.).round() as i64);
        match mesh.anchors.get(&at.map(|v| v.div_euclid(per))) {
            None => Some(self.surface_at(p)),
            Some(None) => None,
            Some(Some([sw, se, nw, ne])) => {
                let [fx, fy] = at.map(|v| v.rem_euclid(per) as f64 / per as f64);
                let south = sw * (1. - fx) + se * fx;
                let north = nw * (1. - fx) + ne * fx;
                Some(south * (1. - fy) + north * fy)
            }
        }
    }

    /// The highest point of the drawn ground; 0 on a flat map.
    pub fn highest(&self) -> f64 {
        let heights = self.mesh.iter().flat_map(|mesh| &mesh.heights);
        heights.fold(0., |most: f64, h| most.max(f64::from(*h)))
    }

    /// The mesh's own numbers for what is cut along it: the distance of its points, its first
    /// point (east, north) and how many it has. `None` for a flat map.
    pub fn grid(&self) -> Option<(f64, [f64; 2], [usize; 2])> {
        self.mesh.as_ref().map(|m| (m.step, m.corner, m.points))
    }

    /// How bright the drawn ground is at a point: the shades of the mesh's points laid over the
    /// triangle that holds it; 1 on a flat map.
    pub fn shade_at(&self, p: [f64; 2]) -> f64 {
        let Some(mesh) = &self.mesh else { return 1. };
        if mesh.points[0] < 2 || mesh.points[1] < 2 {
            return mesh.shades.first().copied().unwrap_or(1.);
        }
        let (n, at) = mesh.place(p);
        let nx = mesh.points[0];
        over_triangle([n, n + 1, n + nx, n + nx + 1].map(|k| mesh.shades[k]), at)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A terrain of 200 m by its height function, first point at `first` cells of 5 m.
    fn ground(first: [i64; 2], height: impl Fn(f64, f64) -> f64) -> Ground {
        let points = [41, 41];
        let heights = (0..41)
            .flat_map(|j| (0..41).map(move |i| [i, j]))
            .map(|[i, j]| {
                let [x, y] = [first[0] + i, first[1] + j].map(|v| v as f64 * 5.);
                (height(x, y) * 10.).round() as i32
            })
            .collect();
        let terrain = Terrain {
            cell: 5.,
            unit: 0.1,
            first,
            points,
            heights,
            anchors: BTreeMap::from([([50, 0], Some([1., 2., 3., 4.])), ([51, 0], None)]),
        };
        Ground::over(Some(&terrain))
    }

    #[test]
    fn a_plane_is_that_plane() {
        let plane = |x: f64, y: f64| 3. + 0.2 * x - 0.1 * y;
        for first in [[0, 0], [-7, 4]] {
            let g = ground(first, plane);
            let [w, s] = first.map(|v| v as f64 * 5.);
            for [x, y] in [
                [0., 0.],
                [13., 77.],
                [199.9, 0.1],
                [55.5, 155.5],
                [-30., 230.],
            ] {
                let p = [w + x, s + y];
                assert!((g.height_at(p) - plane(p[0], p[1])).abs() < 1e-4);
                if x >= 0. {
                    assert!((g.surface_at(p) - plane(p[0], p[1])).abs() < 1e-9);
                }
            }
        }
    }

    #[test]
    fn the_diagonal_runs_north_east() {
        // one square whose south-east corner alone is high
        let g = ground([0, 0], |x, y| if x == 20. && y == 0. { 10. } else { 0. });
        assert_eq!(g.height_at([10., 10.]), 0.);
        assert_eq!(g.height_at([5., 15.]), 0.);
        assert!((g.height_at([15., 5.]) - 5.).abs() < 1e-6);
    }

    #[test]
    fn slopes_are_shaded() {
        let level = ground([0, 0], |_, _| 7.);
        assert_eq!(level.shade_at([33., 44.]), 1.);
        // the sun stands in the south-west
        let away = ground([0, 0], |x, _| 100. - x / 2.);
        let toward = ground([0, 0], |x, _| x / 2.);
        assert!(away.shade_at([100., 100.]) < 1. && toward.shade_at([100., 100.]) > 1.);
    }

    #[test]
    fn anchors_beyond_the_cut() {
        let g = ground([0, 0], |x, _| x);
        assert_eq!(g.anchor_height([250., 0.]), Some(1.));
        assert_eq!(g.anchor_height([252.5, 2.5]), Some(2.5));
        assert_eq!(g.anchor_height([255., 2.5]), None);
        assert_eq!(g.anchor_height([50., 2.5]), Some(50.));
    }
}
