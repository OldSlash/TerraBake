//! Shared area interpretation for acquisition, baking and panel previews.
use super::*;
use acquire::Box4;
pub fn ring(g: &Grid, [w, s, e, n]: Box4) -> Vec<P> {
    let mut a = vec![];
    for edge in [[w, s], [e, s], [e, n], [w, n], [w, s]].windows(2) {
        let steps = (len(edge[0], edge[1]) / 100.).ceil() as usize;
        for i in 0..steps {
            a.push(g.inverse(lerp(edge[0], edge[1], i as f64 / steps as f64)))
        }
    }
    a.push(g.inverse([w, s]));
    a
}
pub fn load(path: &Path) -> Result<Value> {
    normalize(&read_toml(path)?)
}
pub fn normalize(doc: &Value) -> Result<Value> {
    let mut a = doc.clone();
    web::string(&a["name"]).context(refusal(Cause::AreaName {}, "area needs a name"))?;
    if !a["tiles"].is_null() {
        ensure!(
            ["anchor", "size_m", "box", "polygon"]
                .iter()
                .all(|&k| a[k].is_null()),
            refusal(Cause::AreaTiles {}, "give tiles alone")
        );
        let ts: Vec<[i32; 3]> = serde_json::from_value(a["tiles"].clone())?;
        ensure!(
            !ts.is_empty()
                && ts.iter().collect::<BTreeSet<_>>().len() == ts.len()
                && ts.iter().all(|t| (-180..180).contains(&t[0])),
            refusal(Cause::AreaTiles {}, "invalid or duplicate grid tile")
        );
        let lo = ts.iter().map(|t| t[0]).min().unwrap();
        let hi = ts.iter().map(|t| t[0]).max().unwrap() + 1;
        a["box"] = json!([lo, -90, hi, 90]);
        return Ok(a);
    }
    if a["box"].is_array() {
        let [w, s, e, n]: Box4 = serde_json::from_value(a["box"].clone())?;
        ensure!(
            -180. <= w && w < e && e <= 180. && -90. <= s && s < n && n <= 90.,
            refusal(Cause::AreaBox {}, "invalid area box")
        );
        if !a["anchor"].is_null() {
            let [x, y] = pair(&a["anchor"])?;
            ensure!(
                w <= x && x <= e && s <= y && y <= n,
                refusal(Cause::AreaAnchorOutside {}, "anchor outside box")
            )
        }
    }
    if !a["anchor"].is_null() {
        let [x, y] = pair(&a["anchor"])?;
        ensure!(
            x.abs() <= 180. && y.abs() < 90.,
            refusal(Cause::AreaAnchor {}, "invalid anchor")
        )
    }
    if let Some(points) = a["polygon"].as_array() {
        ensure!(
            a["size_m"].is_null(),
            refusal(
                Cause::AreaPolygonSize {},
                "polygon and size_m are incompatible"
            )
        );
        let mut pts = points.iter().map(pair).collect::<Result<Vec<_>>>()?;
        let p = outline(pts.clone())?;
        let b = extent(&pts);
        ensure!(
            planar::valid(&[p])
                && b[2] - b[0] < 180.
                && pts.iter().all(|p| p[0].abs() <= 180. && p[1].abs() <= 90.),
            refusal(Cause::AreaPolygon {}, "invalid polygon")
        );
        if pts.first() != pts.last() {
            pts.push(pts[0])
        }
        a["polygon"] = json!(pts);
        if a["box"].is_null() {
            a["box"] = json!(b)
        }
        return Ok(a);
    }
    let centred = |anchor| Grid::new(anchor, None, 1000., 0.1);
    if !a["box"].is_null() {
        let [w, s, e, n]: Box4 = serde_json::from_value(a["box"].clone())?;
        let (x, y) = ((w + e) * 0.5, (s + n) * 0.5);
        let g = centred([x, y])?;
        if a["anchor"].is_null() {
            a["anchor"] = json!([x, y])
        }
        if a["size_m"].is_null() {
            a["size_m"] = json!([
                (g.forward([e, y])[0] - g.forward([w, y])[0]).round_ties_even(),
                (g.forward([x, n])[1] - g.forward([x, s])[1]).round_ties_even()
            ])
        }
    }
    let g = centred(pair(&a["anchor"])?)?;
    let [x, y] = pair(&a["size_m"])?.map(|v| v * 0.5);
    ensure!(
        x > 0. && y > 0. && x + y < 2e7,
        refusal(Cause::AreaSize {}, "bad area size")
    );
    if a["box"].is_null() {
        a["box"] = json!(acquire::border(&g, [-x, -y, x, y], 100.))
    }
    Ok(a)
}
pub fn preview(a: &Value, s: &settings::Bake) -> Result<Value> {
    let [w, south, e, n]: Box4 = serde_json::from_value(a["box"].clone())?;
    let anchor = if a["anchor"].is_array() {
        pair(&a["anchor"])?
    } else {
        [(w + e) / 2., (south + n) / 2.]
    };
    let g = Grid::new(anchor, None, s.tiles.size_m, s.format.unit_m)?;
    let (size, outline, km2) = if let Some(pts) = a["polygon"].as_array() {
        let points = pts.iter().map(pair).collect::<Result<Vec<_>>>()?;
        let projected = geometry::dense(&points)
            .into_iter()
            .map(|p| g.forward(p))
            .collect::<Vec<_>>();
        let size = std::array::from_fn::<_, 2, _>(|i| {
            2. * projected
                .iter()
                .map(|p| p[i].abs())
                .fold(0., f64::max)
                .ceil()
        });
        ensure!(projected.len() >= 3, "empty outline");
        (
            size,
            points,
            planar::twice_signed(&projected).abs() / 2. / 1e6,
        )
    } else if let Some(ts) = a["tiles"].as_array() {
        (
            [0., 0.],
            vec![[w, south], [e, south], [e, n], [w, n], [w, south]],
            ts.len() as f64 * g.size.powi(2) / 1e6,
        )
    } else {
        let [x, y] = pair(&a["size_m"])?;
        (
            [x, y],
            ring(&g, [-x / 2., -y / 2., x / 2., y / 2.]),
            x * y / 1e6,
        )
    };
    Ok(
        json!({"name":a["name"],"anchor":anchor,"size_m":size,"box":a["box"],"km2":km2,"outline":outline}),
    )
}
