//! Geometry and connector measures used by inspect.
use super::*;
use analysis::round;
use db::Db;
use geo::{
    BooleanOps, Buffer, Euclidean, Length, MultiLineString,
    algorithm::buffer::{BufferStyle, LineCap, LineJoin},
};
use geographiclib_rs::{Geodesic, InverseGeodesic};
use planar::{Kind as G, MultiPolygon, Polygon, Shape};
use web::string;
fn percentile(a: &[f64], q: f64) -> f64 {
    if a.is_empty() {
        return 0.;
    }
    let f = (a.len() - 1) as f64 * q;
    let i = f.floor() as usize;
    a[i] + f.fract() * (a[f.ceil() as usize] - a[i])
}
fn geom(v: &Value) -> Result<Shape> {
    planar::from_hex(string(v)?)
}
/// Lines in degrees with points added along them, projected.
fn lines(g: &MultiLineString, grid: &Grid) -> MultiLineString {
    MultiLineString(
        g.0.iter()
            .map(|l| {
                planar::LineString(
                    geometry::dense(&planar::coords(l))
                        .into_iter()
                        .map(|p| {
                            let [x, y] = grid.forward(p);
                            planar::Coord { x, y }
                        })
                        .collect(),
                )
            })
            .collect(),
    )
}
/// The intersection of two sets of polygons, each a union.
fn intersection(a: &[Polygon], b: &[Polygon]) -> Vec<Polygon> {
    planar::from_float(planar::float_overlay(
        &planar::turned_rings(a),
        &planar::turned_rings(b),
        planar::OverlayRule::Intersect,
        planar::FillRule::NonZero,
    ))
}
/// The union of two sets of polygons, each a union.
fn union(a: &[Polygon], b: &[Polygon]) -> Vec<Polygon> {
    let mut rings = planar::turned_rings(a);
    rings.extend(planar::turned_rings(b));
    planar::from_float(planar::float_overlay(
        &rings,
        &[],
        planar::OverlayRule::Subject,
        planar::FillRule::NonZero,
    ))
}
fn connectors(db: &Db, grid: &Grid) -> Result<Value> {
    let sql="SELECT s.id, hex(s.geometry_wkb) AS line_hex,c.at AS pos, hex(k.geometry_wkb) AS pt FROM (
 SELECT id,geometry_wkb,connectors FROM segment WHERE len(list_filter(connectors, lambda c: c.at > 0 AND c.at < 1)) > 0 ORDER BY md5(id) LIMIT 2000
 ) AS s, unnest(s.connectors) AS u(c) JOIN connector AS k ON k.id=c.connector_id WHERE c.at>0 AND c.at<1 ORDER BY s.id,c.at";
    let mut segments = BTreeSet::new();
    let mut vertices = 0;
    let geod = Geodesic::wgs84();
    let mut errors: [Vec<f64>; 5] = Default::default();
    for r in db.rows(sql)? {
        let a: Vec<P> = planar::lines(&geom(&r["line_hex"])?)
            .into_iter()
            .flat_map(planar::coords)
            .collect();
        let Shape::Point(p) = geom(&r["pt"])? else {
            bail!("a connector that is not a point");
        };
        let p = [p.x(), p.y()];
        let mut best = (0, 0., f64::INFINITY);
        for (i, w) in a.windows(2).enumerate() {
            let [dx, dy] = [w[1][0] - w[0][0], w[1][1] - w[0][1]];
            let d = dx * dx + dy * dy;
            let t = if d > 0. {
                (((p[0] - w[0][0]) * dx + (p[1] - w[0][1]) * dy) / d).clamp(0., 1.)
            } else {
                0.
            };
            let distance = len(lerp(w[0], w[1], t), p);
            if distance < best.2 {
                best = (i, t, distance)
            }
        }
        let (i, t, d) = best;
        if d > 1e-5 {
            continue;
        }
        if d <= 1e-7 && (t == 0. || t == 1.) {
            vertices += 1
        }
        segments.insert(r["id"].to_string());
        let at = num(&r["pos"])?;
        let lengths: Vec<f64> = a
            .windows(2)
            .map(|v| geod.inverse(v[0][1], v[0][0], v[1][1], v[1][0]))
            .collect();
        let total = lengths.iter().sum::<f64>();
        let err = |a: &[f64]| {
            let sum = a.iter().sum::<f64>();
            (at - if sum > 0. {
                (a[..i].iter().sum::<f64>() + t * a[i]) / sum
            } else {
                0.
            })
            .abs()
        };
        let distances = |v: &[P]| v.windows(2).map(|w| len(w[0], w[1])).collect::<Vec<_>>();
        let g = err(&lengths);
        let p = err(&distances(&a));
        let l = err(&distances(
            &geometry::dense(&a)
                .into_iter()
                .map(|x| grid.forward(x))
                .collect::<Vec<_>>(),
        ));
        for (v, x) in errors.iter_mut().zip([g, p, l, g * total, l * total]) {
            v.push(x)
        }
    }
    let mut out = json!({"segments":segments.len(),"connectors_compared":errors[0].len(),"connectors_on_a_vertex":vertices});
    for (k, mut a) in [
        "geodesic",
        "planar",
        "area_projection",
        "geodesic_difference_m",
        "local_plane_difference_m",
    ]
    .into_iter()
    .zip(errors)
    {
        a.sort_by(f64::total_cmp);
        out[k] = json!({"median":(!a.is_empty()).then(||percentile(&a,0.5)),"max":a.last()})
    }
    Ok(out)
}
struct Plane {
    grid: Grid,
    rect: Polygon,
    boundary: Polygon,
}
/// The polygons of a shape, valid.
fn valid(g: &Shape) -> Vec<Polygon> {
    let polys: Vec<Polygon> = planar::polygons(g).into_iter().cloned().collect();
    if planar::valid(&polys) {
        polys
    } else {
        planar::repair(&polys)
    }
}
impl Plane {
    fn polygons(&self, db: &Db, query: &str, clip: bool) -> Result<(usize, Vec<Polygon>)> {
        let mut shapes = vec![];
        let mut count = 0;
        for r in db.rows(&format!("SELECT hex(geometry_wkb) AS shape FROM {query}"))? {
            let g = geom(&r["shape"])?;
            if !matches!(planar::kind(&g), G::MultiPolygon | G::Polygon) {
                continue;
            }
            count += 1;
            let mut a = valid(&g);
            if clip {
                a = intersection(&a, std::slice::from_ref(&self.rect));
            }
            shapes.extend(geometry::projected(
                &Shape::MultiPolygon(MultiPolygon(a)),
                &self.grid,
                0.,
                0.,
                true,
            ));
        }
        Ok((count, planar::union(&shapes)))
    }
    fn land(&self, db: &Db, dir: &Path, cancel: &AtomicBool) -> Result<Value> {
        let mut kinds = BTreeMap::new();
        let mut vertices = vec![];
        let mut holes = 0;
        // Decode just the WKB column and retain only vertex counts across batches.
        use parquet::arrow::{ProjectionMask, arrow_reader::ParquetRecordBatchReaderBuilder};
        let reader = ParquetRecordBatchReaderBuilder::try_new(fs::File::open(
            dir.join("building.parquet"),
        )?)?;
        let index = reader.schema().index_of("geometry_wkb")?;
        let projection = ProjectionMask::roots(reader.parquet_schema(), [index]);
        for batch in reader.with_projection(projection).build()? {
            check(cancel)?;
            let b = batch?;
            let shapes = codec::array::<arrow_array::BinaryArray>(&b, "geometry_wkb")
                .context("missing building geometry")?;
            for bytes in shapes.iter().flatten() {
                let g = planar::from_wkb(bytes)?;
                *kinds.entry(planar::kind(&g).name()).or_insert(0) += 1;
                vertices.push(planar::num_coords(&g) as f64);
                if planar::polygons(&g)
                    .iter()
                    .any(|p| !p.interiors().is_empty())
                {
                    holes += 1
                }
            }
        }
        vertices.sort_by(f64::total_cmp);
        let mut out = json!({"building_geometry_types":kinds,"building_vertices":{"median":percentile(&vertices,0.5),"mean":round(vertices.iter().sum::<f64>()/vertices.len().max(1)as f64,3),"p95":percentile(&vertices,0.95),"max":vertices.last().copied().unwrap_or(0.)},"building_vertices_note":"stored coordinates per building, closing vertices included","buildings_with_holes":holes});
        let mut water = BTreeMap::new();
        let mut ocean = 0;
        for r in db.rows("SELECT subtype,hex(geometry_wkb) AS shape FROM water")? {
            let ty = r["subtype"].as_str().unwrap_or("(null)").to_owned();
            ocean += usize::from(ty == "ocean");
            *water
                .entry((ty, planar::kind(&geom(&r["shape"])?).name()))
                .or_insert(0) += 1
        }
        out["water_subtype_geometry"] = json!(
            water
                .into_iter()
                .map(|((s, g), n)| (s, g, n))
                .collect::<Vec<_>>()
        );
        out["ocean_features"] = json!(ocean);
        let polys = |sql: &str| -> Result<Vec<Polygon>> {
            check(cancel)?;
            Ok(self.polygons(db, sql, true)?.1)
        };
        let physical = polys("water WHERE subtype='physical'")?;
        let other = polys("water WHERE subtype IS DISTINCT FROM 'physical'")?;
        out["water_polygon_area_km2_without_physical"] = km(&other);
        out["physical_water_area_km2"] = km(&physical);
        out["physical_overlapping_other_water_km2"] = km(&intersection(&physical, &other));
        let forest = polys("land WHERE subtype='forest'")?;
        out["forest_land_km2"] = km(&forest);
        let mut trees = BTreeMap::new();
        for r in db.rows("SELECT hex(geometry_wkb) AS shape FROM land WHERE subtype='tree'")? {
            *trees
                .entry(planar::kind(&geom(&r["shape"])?).name())
                .or_insert(0) += 1
        }
        out["single_trees"] = json!(trees);
        let mut levels = vec![];
        let mut sizes = vec![];
        let mut cover = vec![];
        let levels_sql = "SELECT DISTINCT cartography.min_zoom AS lo,cartography.max_zoom AS hi FROM land_cover WHERE subtype='forest' ORDER BY hi,lo";
        for level in db.rows(levels_sql)? {
            let (lo, hi) = (num(&level["lo"])?, num(&level["hi"])?);
            let (n,g)=self.polygons(db,&format!("land_cover WHERE subtype='forest' AND cartography.min_zoom={lo} AND cartography.max_zoom={hi}"),true)?;
            sizes.push(json!([lo, hi, n, km(&g)]));
            levels.push([lo, hi]);
            cover = g;
        }
        out["land_cover_forest_levels"] = json!(levels);
        out["land_cover_finest_level"] = json!(levels.last());
        out["land_cover_forest_area_per_level_km2"] = json!(sizes);
        out["forest_land_cover_finest_km2"] = km(&cover);
        out["forest_overlap_km2"] = km(&intersection(&forest, &cover));
        out["box_area_km2"] = km(std::slice::from_ref(&self.boundary));
        let park = polys("land_use WHERE subtype='park'")?;
        let grass = polys(
            "(SELECT geometry_wkb FROM land_use WHERE subtype='grass' UNION ALL SELECT geometry_wkb FROM land WHERE subtype='grass')",
        )?;
        let green = union(&park, &grass);
        out["park_km2"] = km(&park);
        out["grass_km2"] = km(&grass);
        out["park_and_grass_km2"] = km(&green);
        out["park_and_grass_overlapping_forest_land_km2"] = km(&intersection(&green, &forest));
        out["park_and_grass_overlapping_forest_land_cover_km2"] = km(&intersection(&green, &cover));
        Ok(out)
    }
    fn infra(&self, db: &Db) -> Result<Value> {
        #[derive(Default)]
        struct Barrier {
            n: usize,
            kinds: BTreeMap<String, usize>,
            len: f64,
            heights: Vec<f64>,
        }
        let mut bars = BTreeMap::<String, Barrier>::new();
        let mut along = BTreeMap::<String, (f64, f64)>::new();
        let (moats, all) = self.polygons(db, "water WHERE class='moat'", false)?;
        // round joins and caps of 8 segments a quarter
        let step = std::f64::consts::PI / 16.;
        let near = MultiPolygon(all).buffer_with_style(
            BufferStyle::new(5.)
                .line_join(LineJoin::Round(step))
                .line_cap(LineCap::Round(step)),
        );
        let barriers = "SELECT class,height,hex(geometry_wkb) AS shape FROM infrastructure WHERE subtype='barrier'";
        for r in db.rows(barriers)? {
            let g = geom(&r["shape"])?;
            let cls = r["class"].as_str().unwrap_or("(null)");
            let b = bars.entry(cls.into()).or_default();
            b.n += 1;
            *b.kinds.entry(planar::kind(&g).name().into()).or_default() += 1;
            if let Some(v) = r["height"].as_f64() {
                b.heights.push(v)
            }
            let line = MultiLineString(match planar::kind(&g) {
                G::Point | G::MultiPoint => continue,
                G::Polygon | G::MultiPolygon => planar::polygons(&g)
                    .into_iter()
                    .flat_map(|p| std::iter::once(p.exterior()).chain(p.interiors()).cloned())
                    .collect(),
                _ => planar::lines(&g).into_iter().cloned().collect(),
            });
            let inside = self.rect.clip(&line, false);
            b.len += Euclidean.length(&lines(&inside, &self.grid)) / 1000.;
            if matches!(cls, "wall" | "retaining_wall" | "city_wall") {
                let l = self.boundary.clip(&lines(&line, &self.grid), false);
                let e = along.entry(cls.into()).or_default();
                e.0 += Euclidean.length(&l) / 1000.;
                e.1 += Euclidean.length(&near.clip(&l, false)) / 1000.;
            }
        }
        let mut out = json!({"barriers":{},"walls_along_moats":{"distance_m":5.,"moat_polygons":moats,"by_class":{}}});
        for (k, mut b) in bars {
            b.heights.sort_by(f64::total_cmp);
            let mut h = json!({"with_height":b.heights.len()});
            if !b.heights.is_empty() {
                for (key, q) in [("p25", 0.25), ("median", 0.5), ("p75", 0.75)] {
                    h[key] = json!(round(percentile(&b.heights, q), 3))
                }
            }
            out["barriers"][k] =
                json!({"count":b.n,"geometry":b.kinds,"km_in_box":round(b.len,3),"heights":h})
        }
        for (k, (a, b)) in along {
            out["walls_along_moats"]["by_class"][k] =
                json!({"km_in_box":round(a,3),"km_within_distance_of_a_moat":round(b,3)})
        }
        for (k, q) in [
            ("parking", "subtype='transit' AND class='parking'"),
            ("bridge_outlines", "subtype='bridge'"),
        ] {
            let (n, g) = self.polygons(db, &format!("infrastructure WHERE {q}"), true)?;
            out[k] = json!({"polygons":n,"km2_in_box":km(&g)})
        }
        let mut castles = vec![];
        let castles_sql = "SELECT coalesce(names.primary,'(no name)') AS label,subtype,class,hex(geometry_wkb) AS shape FROM land_use WHERE source_tags['historic']='castle' ORDER BY id";
        for r in db.rows(castles_sql)? {
            let g = intersection(
                &valid(&geom(&r["shape"])?),
                std::slice::from_ref(&self.rect),
            );
            let polygons = geometry::projected(
                &Shape::MultiPolygon(MultiPolygon(g)),
                &self.grid,
                0.,
                0.,
                true,
            );
            castles.push(json!({"name":r["label"],"subtype":r["subtype"],"class":r["class"],"km2_in_box":km(&planar::union(&polygons))}))
        }
        out["castle_areas"] = json!(castles);
        Ok(out)
    }
}
fn km(g: &[Polygon]) -> Value {
    json!(round(g.iter().map(planar::area).sum::<f64>() / 1e6, 4))
}
/// The figures of a fetch, the range measure only when its connectors were fetched.
pub fn measure(
    db: &Db,
    dir: &Path,
    result: &mut Value,
    with_connectors: bool,
    cancel: &AtomicBool,
) -> Result<()> {
    let [w, s, e, n]: acquire::Box4 = serde_json::from_value(result["box"].clone())?;
    let shipped = settings::shipped()?;
    let grid = Grid::new(
        [(w + e) / 2., (s + n) / 2.],
        None,
        shipped.tiles.size_m,
        shipped.format.unit_m,
    )?;
    let rect = planar::polygon(vec![vec![[w, s], [e, s], [e, n], [w, n], [w, s]]]);
    let boundary = geometry::projected(&Shape::Polygon(rect.clone()), &grid, 0., 0., true)
        .pop()
        .context("bad region")?;
    let plane = Plane {
        grid,
        rect,
        boundary,
    };
    result["geometry"] = plane.land(db, dir, cancel)?;
    check(cancel)?;
    result["infrastructure"] = plane.infra(db)?;
    check(cancel)?;
    if with_connectors {
        result["range_measure"] = connectors(db, &plane.grid)?;
    }
    Ok(())
}
