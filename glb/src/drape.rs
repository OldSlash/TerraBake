//! The ground a map stands on: the viewer's `Ground` (`drape.js`).
//!
//! The drawn ground is a mesh of points every `step` metres, at the heights of the terrain file's
//! grid shaped for what lies on it (`shape`); each of its squares, and each of the finer ones some
//! of them hold, is split into two triangles along the diagonal from the south-west to the
//! north-east corner. `height_at` gives the height of that surface, `surface_at` that of the
//! shaped grid. Without a terrain file the ground lies at 0.
use crate::{
    City,
    city::Terrain,
    looks::{
        Dress,
        land::{self, Land},
    },
    rules::{MOUNTAIN_M, SHADE_GAIN, SHADE_MAX, SHADE_MIN, SUN, TERRAIN_STEP_M},
    shape::{self, Grid, Mesh, over_triangle},
};
use std::collections::BTreeMap;

pub struct Ground {
    mesh: Option<Drawn>,
    dress: Dress,
    /// How the ground of a look is painted; none in the plain one.
    land: Option<Land>,
}

/// The drawn ground and the grid under it.
struct Drawn {
    mesh: Mesh,
    /// The shade of every point of the mesh, `shade_at` there.
    shades: Vec<f64>,
    grid: Grid,
    /// The points of the grid that the streets have changed under decks, as they were.
    before: shape::Before,
    anchors: BTreeMap<[i64; 2], Option<[f64; 4]>>,
}

impl Drawn {
    fn new(terrain: &Terrain, origin: [f64; 2], city: Option<&City>) -> Drawn {
        let cell = terrain.cell;
        // the viewer refuses a spacing that does not divide its step; here the nearest that does
        let step = cell * (TERRAIN_STEP_M / cell).round().max(1.);
        let grid = Grid {
            heights: terrain.heights.clone(),
            points: terrain.points,
            cell,
            unit: terrain.unit,
            corner: [0, 1].map(|k| terrain.first[k] as f64 * cell - origin[k]),
            origin,
        };
        let (mesh, grid, before) = shape::shaped(city, grid, step);
        let mut out = Drawn {
            mesh,
            shades: vec![],
            grid,
            before,
            anchors: terrain.anchors.clone(),
        };
        let [nx, ny] = out.mesh.points;
        out.shades = (0..ny)
            .flat_map(|j| (0..nx).map(move |i| [i, j]))
            .map(|node| out.shade_at([0, 1].map(|k| out.mesh.corner[k] + node[k] as f64 * step)))
            .collect();
        out
    }

    /// How bright the ground is at a point: 1 where it is level, darker on slopes that face
    /// away from the sun. The slope is taken over one step of the mesh on each side.
    fn shade_at(&self, [x, y]: [f64; 2]) -> f64 {
        let d = self.mesh.step;
        let slope =
            |a: [f64; 2], b: [f64; 2]| (self.mesh.height_at(a) - self.mesh.height_at(b)) / (2. * d);
        let east = slope([x + d, y], [x - d, y]);
        let north = slope([x, y + d], [x, y - d]);
        let sun = SUN.map(|v| v / (SUN[0] * SUN[0] + SUN[1] * SUN[1] + SUN[2] * SUN[2]).sqrt());
        let length = (east * east + north * north + 1.).sqrt();
        let facing = (-east * sun[0] - north * sun[1] + sun[2]) / length;
        (1. + SHADE_GAIN * (facing - sun[2])).clamp(SHADE_MIN, SHADE_MAX)
    }
}

impl Ground {
    /// The ground of a map without terrain.
    pub(crate) fn level() -> Ground {
        Ground {
            mesh: None,
            dress: Dress::default(),
            land: None,
        }
    }

    pub fn new(city: &City) -> Ground {
        let terrain = city.terrain.as_ref();
        let mut out = Ground {
            mesh: terrain.map(|terrain| Drawn::new(terrain, city.origin_m(), Some(city))),
            ..Ground::level()
        };
        out.dress = Dress {
            style: city.style,
            high: out.highest() > MOUNTAIN_M,
        };
        if !out.dress.plain() {
            let mesh = out.mesh.as_ref().map(|own| &own.mesh);
            out.land = Some(Land::new(city, mesh, out.dress));
        }
        out
    }

    /// How the things that stand on it are painted.
    pub fn dress(&self) -> &Dress {
        &self.dress
    }

    /// How itself is painted in a look.
    pub fn land(&self) -> Option<&Land> {
        self.land.as_ref()
    }

    /// The way the drawn ground faces at a point: east, north, up.
    pub fn normal_at(&self, p: [f64; 2]) -> [f64; 3] {
        let mesh = self.mesh.as_ref();
        mesh.map_or([0., 0., 1.], |own| land::normal(&own.mesh, p))
    }

    /// The ground of a terrain whose first point lies on its lines, for tests.
    #[cfg(test)]
    pub(crate) fn over(terrain: Option<&Terrain>) -> Ground {
        Ground {
            mesh: terrain.map(|terrain| Drawn::new(terrain, [0., 0.], None)),
            ..Ground::level()
        }
    }

    /// Whether the map lies on a plane at height 0.
    pub fn flat(&self) -> bool {
        self.mesh.is_none()
    }

    /// The height of the drawn ground at a point (east, north) in metres from the origin; beyond
    /// the mesh its outer triangles go on.
    pub fn height_at(&self, p: [f64; 2]) -> f64 {
        self.mesh.as_ref().map_or(0., |own| own.mesh.height_at(p))
    }

    /// The height of the shaped grid at a point, held to its edges: what level roads and the
    /// anchors of bridges take.
    pub fn surface_at(&self, p: [f64; 2]) -> f64 {
        self.mesh.as_ref().map_or(0., |own| own.grid.height_on(p))
    }

    /// The same for a deck that ends above the ground: with the humps and pits the streets do not have, so that it stands
    /// where it did.
    pub fn anchor_at(&self, p: [f64; 2]) -> f64 {
        let own = self.mesh.as_ref();
        own.map_or(0., |own| own.grid.height_with(p, &own.before))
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
        let per = (mesh.grid.cell * 1000.).round() as i64;
        let at = [0, 1].map(|k| ((p[k] + mesh.grid.origin[k]) * 1000.).round() as i64);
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
        let heights = self.mesh.iter().flat_map(|own| &own.mesh.heights);
        heights.fold(0., |most: f64, h| most.max(f64::from(*h)))
    }

    /// The mesh's own numbers for what is cut along it: the distance of its points, its first
    /// point (east, north) and how many it has. `None` for a flat map.
    pub fn grid(&self) -> Option<(f64, [f64; 2], [usize; 2])> {
        self.mesh
            .as_ref()
            .map(|own| (own.mesh.step, own.mesh.corner, own.mesh.points))
    }

    /// Into how many finer ones some squares of the mesh are cut each way.
    pub fn parts(&self) -> usize {
        let finer = self.mesh.as_ref().and_then(|own| own.mesh.finer.as_ref());
        finer.map_or(1, |finer| finer.parts)
    }

    /// The columns and rows of the squares of the mesh that hold finer ones.
    pub fn finer(&self) -> Vec<[usize; 2]> {
        let Some(mesh) = self.mesh.as_ref().map(|own| &own.mesh) else {
            return vec![];
        };
        let wide = mesh.points[0] - 1;
        let cut = mesh
            .finer
            .iter()
            .flat_map(|finer| finer.at.iter().enumerate());
        cut.filter(|(_, at)| at.is_some())
            .map(|(s, _)| [s % wide, s / wide])
            .collect()
    }

    /// The highest point of the mesh in a rectangle from `low` to `high` for which `counts` holds,
    /// asked only for one that lies above `over`; else that.
    pub(crate) fn highest_in(
        &self,
        [low, high]: [[f64; 2]; 2],
        over: f64,
        counts: impl Fn([f64; 2]) -> bool,
    ) -> f64 {
        let Some(mesh) = self.mesh.as_ref().map(|own| &own.mesh) else {
            return over;
        };
        mesh.points_in(low, high).fold(
            over,
            |most, (p, h)| if h > most && counts(p) { h } else { most },
        )
    }

    /// How bright the drawn ground is at a point: the shades of the mesh's points laid over the
    /// triangle that holds it; 1 on a flat map.
    pub fn shade_at(&self, p: [f64; 2]) -> f64 {
        let Some(mesh) = &self.mesh else { return 1. };
        let [nx, ny] = mesh.mesh.points;
        if nx < 2 || ny < 2 {
            return mesh.shades.first().copied().unwrap_or(1.);
        }
        let (n, at) = mesh.mesh.place(p);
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
