//! The rows, their order and the columns of a raw file as `ordered` and as DuckDB write it, from
//! the same synthetic files of the ten types. DuckDB writes those files too, with the nested
//! columns of the release.
use super::*;
use acquire::Box4;
use arrow_array::{BinaryArray, ListArray, MapArray, StructArray};
use arrow_schema::DataType;

const REGION: Box4 = [
    139.63133049732195,
    35.585797152971374,
    139.87466950267802,
    35.784140105599356,
];
/// The rows of a file: `n` rows with the number `i` and the box `x0`, `y0`, `x1`, `y1`, about
/// half of them in `REGION`, some sharing a place, some without a whole box.
fn scattered(n: usize) -> String {
    format!(
        "SELECT i, x - w AS x0, y - w AS y0, CASE WHEN i % 501 = 7 THEN NULL ELSE x + w END AS x1, \
         y + w AS y1 FROM (SELECT i, 139.4 + (i // 3 * 37 % 1009) / 2000 AS x, \
         35.5 + (i // 3 * 53 % 997) / 2500 AS y, (i % 17) / 100000 AS w FROM range({n}) AS t(i))"
    )
}
/// The columns of a type in the release, as SQL over the rows of `scattered`: the nested types
/// of the real schema, values missing, empty and beyond ASCII.
fn release(ty: &str) -> String {
    let when = "{'during': CASE WHEN i % 4 = 0 THEN 'Mo-Fr 07:00-19:00' END, 'heading': 'forward', \
        'using': CASE WHEN i % 5 = 0 THEN ['as_customer', NULL] END, 'recognized': []::VARCHAR[], \
        'mode': ['vehicle'], 'vehicle': [{'dimension': 'height', 'comparison': 'less_than', \
        'value': 3.5 + i / 7, 'unit': 'm'}]}";
    let flags = "CASE i % 4 WHEN 0 THEN [{'values': ['is_bridge', 'is_\"quoted\"'], 'between': [0.1, 1 / 3]::DOUBLE[]}] \
        WHEN 1 THEN [{'values': NULL, 'between': NULL}, NULL] WHEN 2 THEN [] END";
    let names = "CASE WHEN i % 3 > 0 THEN {'primary': 'Straße 東京 \\ ' || i, \
        'common': MAP {'en': 'Street ' || i, 'ja': NULL}, 'rules': [{'variant': 'common', \
        'value': 'a', 'between': [0.0, 0.5]::DOUBLE[]}]} END AS names";
    let height = "CASE WHEN i % 5 > 0 THEN i / 8 END::DOUBLE AS height";
    let tags = "CASE WHEN i % 3 = 0 THEN MAP {'crossing:markings': 'zebra', 'note': NULL} \
        WHEN i % 3 = 1 THEN MAP {} END::MAP(VARCHAR, VARCHAR) AS source_tags";
    let text = |k: &str| format!("CASE WHEN i % 6 > 0 THEN '{k}-' || i % 6 END AS {k}");
    let mut columns = vec![
        "CASE i % 5 WHEN 0 THEN '' WHEN 1 THEN 'é' WHEN 2 THEN 'z' ELSE 'A' END || i * 7919 % 100003 \
         AS id"
            .to_owned(),
        "[{'property': '', 'dataset': CASE WHEN i % 9 > 0 THEN 'OpenStreetMap' END, \
         'license': 'ODbL-1.0', 'record_id': 'w' || i || '@1', 'update_time': NULL::VARCHAR, \
         'confidence': i / 3, 'between': [0.25, 1.0]::DOUBLE[]}, NULL][: i % 3] AS sources"
            .to_owned(),
        "('LINESTRING (' || x0 || ' ' || y0 || ', ' || x0 + 0.001 || ' ' || y1 || ')')::GEOMETRY \
         AS geometry"
            .to_owned(),
        "CASE WHEN i % 503 <> 9 THEN {'xmin': x0::DOUBLE, 'ymin': y0::DOUBLE, \
         'xmax': x1::DOUBLE, 'ymax': y1::DOUBLE} END AS bbox"
            .to_owned(),
        "1::INTEGER AS version".to_owned(),
    ];
    if !matches!(ty, "place" | "connector" | "building_part") {
        columns.push(text("subtype"));
    }
    if !matches!(ty, "place" | "connector" | "building_part" | "land_cover") {
        columns.push(text("class"));
    }
    if !matches!(ty, "connector" | "land_cover") {
        columns.push(names.to_owned());
    }
    match ty {
        "building" => columns.extend([
            height.to_owned(),
            "(i % 40)::INTEGER AS num_floors".into(),
            "(i / 9)::DOUBLE AS min_height".into(),
            "i % 2 = 0 AS has_parts".into(),
            "CASE WHEN i % 7 > 0 THEN i % 7 = 1 END AS is_underground".into(),
            text("roof_shape"),
            text("facade_material"),
        ]),
        "segment" => {
            columns.extend([
                text("subclass"),
                format!("{flags} AS road_flags"),
                format!("{flags} AS rail_flags"),
                "[{'connector_id': 'c' || i, 'at': 0.0}, {'connector_id': 'd', 'at': i / 40000}] \
                 AS connectors"
                    .into(),
                format!(
                    "[{{'access_type': 'denied', 'when': {when}, 'between': [0.2, 0.9]::DOUBLE[]}}][: i % 2] \
                     AS access_restrictions"
                ),
                format!(
                    "[{{'min_speed': NULL::STRUCT(value INTEGER, unit VARCHAR), 'max_speed': \
                     {{'value': (i % 130)::INTEGER, 'unit': 'km/h'}}, 'is_max_speed_variable': \
                     i % 2 = 0, 'when': {when}, 'between': [0.0, 1.0]::DOUBLE[]}}] AS speed_limits"
                ),
                format!(
                    "[{{'sequence': [{{'connector_id': 'c', 'segment_id': 's' || i}}], \
                     'final_heading': 'forward', 'when': {when}, 'between': NULL::DOUBLE[]}}] \
                     AS prohibited_transitions"
                ),
            ]);
            for (rules, value) in [
                ("level_rules", "(i % 5 - 2)::INTEGER"),
                ("width_rules", "(i % 9)::DOUBLE"),
                ("subclass_rules", "'link'"),
            ] {
                columns.push(format!(
                    "[{{'value': {value}, 'between': [0.1, 0.30000000000000004]::DOUBLE[]}}] AS {rules}"
                ));
            }
        }
        "place" => columns.extend([
            text("basic_category"),
            text("operating_status"),
            "{'primary': 'cafe', 'hierarchy': ['food', 'cafe'], 'alternates': NULL::VARCHAR[]} \
             AS taxonomy"
                .into(),
        ]),
        "land" => columns.push("(i % 3000)::INTEGER AS elevation".into()),
        "land_cover" => columns.push(
            "{'prominence': 1::INTEGER, 'min_zoom': (i % 14)::INTEGER, 'max_zoom': 15::INTEGER} \
             AS cartography"
                .into(),
        ),
        "land_use" => columns.push(tags.into()),
        "infrastructure" => columns.extend([
            height.to_owned(),
            "CASE WHEN i % 5 > 0 THEN (i % 5 - 3)::INTEGER END AS level".into(),
            tags.into(),
        ]),
        _ => (),
    }
    columns.join(", ")
}
/// A value of a column: a map as its pairs, a JSON column as what its text says.
fn value(a: &dyn Array, i: usize, json: bool) -> Result<Value> {
    if a.is_null(i) {
        return Ok(Value::Null);
    }
    let any = a.as_any();
    if let Some(a) = any.downcast_ref::<StructArray>() {
        let fields = a.fields().iter().zip(a.columns());
        let fields = fields.map(|(f, c)| Ok((f.name().clone(), value(c, i, false)?)));
        return Ok(Value::Object(fields.collect::<Result<_>>()?));
    }
    let items = |a: &dyn Array| {
        (0..a.len())
            .map(|j| value(a, j, false))
            .collect::<Result<_>>()
    };
    if let Some(a) = any.downcast_ref::<MapArray>() {
        return Ok(Value::Array(items(&a.value(i))?));
    }
    if let Some(a) = any.downcast_ref::<ListArray>() {
        return Ok(Value::Array(items(&a.value(i))?));
    }
    if let Some(a) = any.downcast_ref::<BinaryArray>() {
        return Ok(json!(a.value(i)));
    }
    let v = extras::observation(a, i)?;
    match v.as_str() {
        Some(text) if json => Ok(serde_json::from_str(text)?),
        _ => Ok(v),
    }
}
/// A raw file: the rows of its groups, and per row the values of the columns `names`.
fn table(path: &Path, names: &[&str]) -> Result<(Vec<i64>, Vec<Vec<Value>>)> {
    let options = ArrowReaderOptions::new().with_skip_arrow_metadata(true);
    let reader = Reader::try_new_with_options(raw::open(path)?, options)?;
    let groups = reader.metadata().row_groups();
    let groups = groups.iter().map(|g| g.num_rows()).collect();
    for name in names {
        let shown = path.display();
        let field = reader.schema().field_with_name(name);
        let field = field.with_context(|| format!("{shown}: no column {name}"))?;
        // the fields of `[extras]` read these as they are
        let nested = matches!(field.data_type(), DataType::Struct(_) | DataType::List(_));
        ensure!(
            raw::readable(name, field.data_type()) || nested,
            "{shown}: the bake does not read {name} as {}",
            field.data_type()
        );
    }
    let mut rows = vec![];
    for b in reader.build()? {
        let b = b?;
        for i in 0..b.num_rows() {
            let of = |k: &&str| value(&b[*k], i, k.ends_with("_json"));
            rows.push(names.iter().map(of).collect::<Result<Vec<_>>>()?);
        }
    }
    Ok((groups, rows))
}
/// The type's SQL and what `fetch` gives of it.
fn kind(ty: &str) -> (&str, &'static str) {
    let kind = acquire::TYPES.into_iter().find(|k| k.1 == ty).unwrap();
    (ty, kind.2)
}
struct Fixture {
    tmp: tempfile::TempDir,
    db: db::Db,
    duckdb: db::Statements,
    ordered: Statements,
}
impl Fixture {
    fn new() -> Result<Self> {
        let tmp = tempfile::tempdir()?;
        let limits = settings::fetch(json!({}))?.download;
        Ok(Self {
            db: db::Db::new(&tmp.path().join("maker"), 1)?,
            duckdb: db::Statements::new(&tmp.path().join("one"), 1, &limits)?,
            ordered: Statements::new(&tmp.path().join("other"), 1, &limits)?,
            tmp,
        })
    }
    /// A file of the type as the release holds it, with the rows `rows` in groups of 3 000.
    fn file(&self, ty: &str, rows: &str) -> Result<PathBuf> {
        let path = self.tmp.path().join(format!("{ty}-work.parquet"));
        self.db.exec(&format!(
            "COPY (SELECT {} FROM ({rows}) ORDER BY i) TO {} (FORMAT parquet, ROW_GROUP_SIZE 3000)",
            release(ty),
            db::quote(&path)
        ))?;
        Ok(path)
    }
    /// The rows both write of a file in `region` are the same; how many there are.
    fn same(&self, ty: &str, file: &Path, region: Box4) -> Result<usize> {
        let cancel = AtomicBool::new(false);
        let [a, b] =
            ["duckdb", "ordered"].map(|k| self.tmp.path().join(format!("{ty}-{k}.parquet")));
        self.duckdb.run(kind(ty), file, region, &a, &cancel)?;
        self.ordered.run(kind(ty), file, region, &b, &cancel)?;
        let names = columns(ty);
        let (_, expected) = table(&a, &names)?;
        let (groups, found) = table(&b, &names)?;
        ensure!(
            groups.iter().all(|n| *n <= 16384),
            "{ty}: groups of {groups:?}"
        );
        ensure!(
            expected.len() == found.len(),
            "{ty}: {} rows, not {}",
            found.len(),
            expected.len()
        );
        for (i, (one, other)) in expected.iter().zip(&found).enumerate() {
            for (k, name) in names.iter().enumerate() {
                ensure!(
                    one[k] == other[k],
                    "{ty} row {i} {name}: {} is {}",
                    one[k],
                    other[k]
                );
            }
        }
        Ok(found.len())
    }
}

#[test]
fn the_rows_of_every_type_as_duckdb_writes_them() -> Result<()> {
    let f = Fixture::new()?;
    assert!(f.ordered.version().is_null());
    for (_, ty, _) in acquire::TYPES {
        // one type of more than one row group in the raw file
        let n = if ty == "building" { 70_000 } else { 7_000 };
        let rows = f.same(ty, &f.file(ty, &scattered(n))?, REGION)?;
        assert!(rows > n / 8 && rows < n, "{ty}: {rows} of {n} rows");
    }
    Ok(())
}

#[test]
fn a_type_without_a_row_keeps_its_columns() -> Result<()> {
    let f = Fixture::new()?;
    for (_, ty, _) in acquire::TYPES {
        let file = f.file(ty, &scattered(30))?;
        assert_eq!(f.same(ty, &file, [10., 50., 10.1, 50.1])?, 0, "{ty}");
    }
    Ok(())
}

#[test]
fn rows_of_one_place_and_on_the_edges_of_the_region() -> Result<()> {
    let f = Fixture::new()?;
    // one box for all rows: the ids alone order them, by their bytes
    let one =
        "SELECT i, 139.7 AS x0, 35.7 AS y0, 139.7001 AS x1, 35.7001 AS y1 FROM range(300) AS t(i)";
    assert_eq!(f.same("water", &f.file("water", one)?, REGION)?, 299);
    // boxes that end on a side of the region, a step of the last digit before it and after it
    let [w, s, e, n] = REGION;
    let mut rows = vec![];
    for step in [-1i64, 0, 1] {
        let at = |v: f64| f64::from_bits(v.to_bits().wrapping_add_signed(step));
        rows.extend([
            [w - 1., 35.7, at(w), 35.7],
            [at(e), 35.7, e + 1., 35.7],
            [139.7, s - 1., 139.7, at(s)],
            [139.7, at(n), 139.7, n + 1.],
        ]);
    }
    let rows: Vec<String> = rows
        .iter()
        .enumerate()
        .map(|(i, b)| {
            let b = b.map(|v| format!("'{v}'::DOUBLE")).join(", ");
            format!("({i}, {b})")
        })
        .collect();
    let rows = format!(
        "SELECT * FROM (VALUES {}) AS t(i, x0, y0, x1, y1)",
        rows.join(", ")
    );
    assert_eq!(f.same("land", &f.file("land", &rows)?, REGION)?, 8);
    Ok(())
}

#[test]
fn a_box_over_the_antimeridian() -> Result<()> {
    let f = Fixture::new()?;
    // a third of the rows east of 180 degrees, a third west of it, a third with the box of a
    // feature on both sides, which goes around the world
    let rows = "SELECT i, CASE i % 3 WHEN 0 THEN 179.95 WHEN 1 THEN -179.99 ELSE -180.0 END \
                    + i / 100000 AS x0, -16.5 AS y0, \
                CASE i % 3 WHEN 0 THEN 179.951 + i / 100000 WHEN 1 THEN -179.98 ELSE 180.0 END \
                    AS x1, -16.49 AS y1 FROM range(3000) AS t(i)";
    let file = f.file("segment", rows)?;
    let whole = f.same("segment", &file, [179.94, -16.6, 180.05, -16.4])?;
    // the rows without a box are left out
    assert!((1990..=2000).contains(&whole), "{whole}");
    f.same("segment", &file, [-180.05, -16.6, -179.95, -16.4])?;
    Ok(())
}

#[test]
fn sorted_runs_merged() -> Result<()> {
    let mut f = Fixture::new()?;
    for (ty, n, memory) in [
        ("building", 60_000, 2_000_000),
        ("segment", 14_000, 500_000),
    ] {
        let file = f.file(ty, &scattered(n))?;
        f.ordered.memory = memory;
        fs::create_dir_all(&f.ordered.runs)?;
        let cancel = AtomicBool::new(false);
        let (held, runs) = f.ordered.take(ty, &file, REGION, &cancel)?;
        println!("{ty}: {runs} runs written, {} batches held", held.len());
        assert!(runs >= 3, "{ty}: {runs} runs");
        f.same(ty, &file, REGION)?;
        assert!(!f.ordered.runs.exists());
    }
    // the last rows of the file end a run: nothing is held for the last one
    f.ordered.memory = 0;
    f.same("water", &f.file("water", &scattered(500))?, REGION)?;
    Ok(())
}

/// Every column a bake with any settings asks for is in the files `ordered` writes, with a type
/// it reads: `table` stops for one that is not.
#[test]
fn every_column_a_bake_reads() -> Result<()> {
    let f = Fixture::new()?;
    let layers: Vec<i8> = (1..LAYERS.len() as i8).collect();
    let mut read = BTreeMap::new();
    for (ty, _) in TYPES {
        read.insert(ty, raw::columns(ty, &layers));
    }
    for ty in ["segment", "building", "place"] {
        let of_fields = extras::columns(ty, &terrabake_reader::extras::FIELDS);
        assert!(of_fields.len() >= 4, "{ty}: {of_fields:?}");
        read.entry(ty).or_insert(vec!["id"]).extend(of_fields);
    }
    assert_eq!(read.len(), 8);
    for (ty, names) in read {
        let file = f.file(ty, &scattered(40))?;
        let to = f.tmp.path().join("columns.parquet");
        let cancel = AtomicBool::new(false);
        f.ordered.run(kind(ty), &file, REGION, &to, &cancel)?;
        let (_, rows) = table(&to, &names).with_context(|| format!("the raw file of {ty}"))?;
        assert!(!rows.is_empty(), "{ty}");
    }
    Ok(())
}
