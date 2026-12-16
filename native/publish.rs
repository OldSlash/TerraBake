//! Publish a verified selection as one immutable, self-contained directory.
use super::*;
use worldmaps_reader::{extras as fields, snapshot};

mod seams;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, clap::ValueEnum)]
pub(super) enum Verify {
    #[default]
    Full,
    Fast,
    Crc,
}

impl Verify {
    fn city(self, path: &Path, cancel: &AtomicBool) -> Result<worldmaps_reader::Selection> {
        let mask = match self {
            Self::Full => worldmaps_reader::ALL,
            // Segments, water lines and walls carry cut identities.
            Self::Fast => (1 << 1) | (1 << 3) | (1 << 6),
            Self::Crc => 0,
        };
        worldmaps_reader::verify_file(&path.with_extension("city.parquet"), mask, cancel)
    }

    pub(super) fn baked(
        self,
        path: &Path,
        g: &Grid,
        ts: &[Q],
        release: &str,
        config: &Value,
        cancel: &AtomicBool,
    ) -> Result<()> {
        let mut ordered = ts.to_vec();
        ordered.sort_unstable_by_key(|&[i, j]| (j, i));
        let mut seams = seams::Strip::new(g, ts);
        let settings = pipeline::header_settings(config);
        for t in ordered {
            check(cancel)?;
            let p = path.join(pipeline::stem(t));
            let tile = self
                .city(&p, cancel)
                .with_context(|| p.display().to_string())?;
            pipeline::verify_city_and_extras(
                &p,
                &tile.header,
                g,
                t,
                release,
                &settings,
                config,
                self,
            )
            .with_context(|| p.display().to_string())?;
            join::read_sources(&p, &tile.header, None).with_context(|| p.display().to_string())?;
            if self != Self::Crc {
                seams.add(t, &tile.header, tile.rows)?;
            }
        }
        seams.finish()
    }
}

struct Selection {
    title: Option<String>,
    config: Value,
    grids: Vec<(Grid, Vec<Q>)>,
    release: Option<String>,
    source: PathBuf,
}

fn planned(args: &Args, world: &Path, name: &str, cancel: &AtomicBool) -> Result<Selection> {
    let dir = world.join("plans").join(name);
    let plan = pipeline::read_json(&dir.join("plan.json"))?;
    ensure!(plan["name"] == name, "wrong plan name");
    let config = world::settings_of(&fs::read_to_string(dir.join("bake.toml"))?, &plan["world"])?;
    let release = web::string(&plan["release"])?;
    let mut tiles = BTreeSet::<[i32; 3]>::new();
    for (index, piece) in plan["pieces"]
        .as_array()
        .context("missing plan pieces")?
        .iter()
        .enumerate()
    {
        check(cancel)?;
        let key = format!("{name}-{:04}", index + 1);
        ensure!(piece["key"] == key, "invalid plan key");
        let area = areas::load(&dir.join("areas").join(format!("{key}.toml")))?;
        let part: Vec<[i32; 3]> = serde_json::from_value(area["tiles"].clone())?;
        ensure!(
            !part.is_empty() && piece["tiles"] == part.len(),
            "incomplete plan {key}"
        );
        ensure!(
            part.into_iter().all(|t| tiles.insert(t)),
            "duplicate plan tile"
        );
    }
    ensure!(plan["tiles"] == tiles.len(), "invalid plan selection");
    let grids = grids(&json!({"tiles":tiles}), &config)?;
    let source = args
        .baked_dir
        .clone()
        .unwrap_or_else(|| world.join("baked"))
        .join("grid");
    Ok(Selection {
        title: None,
        config,
        grids,
        release: Some(release.to_owned()),
        source,
    })
}

fn area(args: &Args, name: &str) -> Result<Selection> {
    snapshot::validate_id(name)?;
    let config = settings(args)?;
    let area = pipeline::area(args, name, &Value::Null)?;
    let grids = grids(&area, &config)?;
    let g = &grids.first().context("empty area")?.0;
    let source = pipeline::folder(&args.out(), name, g);
    Ok(Selection {
        title: Some(format!(
            "area {name} ({})",
            area["name"].as_str().unwrap_or(name)
        )),
        config,
        grids,
        release: None,
        source,
    })
}

fn stage_tile(
    src: &Path,
    path: &Path,
    with_extras: bool,
    mode: Verify,
    cancel: &AtomicBool,
) -> Result<worldmaps_reader::Selection> {
    let suffixes = ["city.parquet", "sources.parquet", "extras.parquet"];
    for ext in &suffixes[..if with_extras { 3 } else { 2 }] {
        check(cancel)?;
        let from = src.with_extension(ext);
        ensure!(from.is_file(), "missing tile component: {}", from.display());
        fs::copy(&from, path.with_extension(ext)).with_context(|| from.display().to_string())?;
    }
    let city = mode.city(path, cancel)?;
    ensure!(
        city.header["row_groups"]
            .as_array()
            .is_some_and(|groups| groups.len() == city.verified.len()),
        "unverified city layers"
    );
    Ok(city)
}

fn stage(
    selection: Selection,
    stage: &Path,
    id: &str,
    name: &str,
    skip_credit_check: bool,
    mode: Verify,
    cancel: &AtomicBool,
) -> Result<Value> {
    let Selection {
        title,
        config,
        grids,
        mut release,
        source,
    } = selection;
    let mut notices = BTreeSet::new();
    let mut sources = notice::Counts::default();
    let mut count = 0usize;
    let settings = pipeline::header_settings(&config);
    let optional: Vec<_> = fields::FIELDS
        .into_iter()
        .filter(|k| config["extras"][k] == true)
        .collect();
    let common = pipeline::common(&grids[0].0);
    let set = pipeline::prior(&source, &grids[0].0)?;
    let mut trusted_grid = (skip_credit_check && set["mode"] == "grid").then(BTreeSet::new);
    for (g, mut tiles) in grids {
        let sub = g.folder();
        let src = source.join(&sub);
        let out = stage.join(&sub);
        fs::create_dir(&out)?;
        let mut seams = seams::Strip::new(&g, &tiles);
        tiles.sort_unstable_by_key(|&[i, j]| (j, i));
        for t in tiles {
            let stem = pipeline::stem(t);
            let path = out.join(&stem);
            let context = || format!("tile {sub}/{stem}");
            let city = stage_tile(&src.join(&stem), &path, !optional.is_empty(), mode, cancel)
                .with_context(context)?;
            let h = &city.header;
            if release.is_none() {
                release = Some(web::string(&h["release"])?.to_owned());
            }
            let version = release.as_deref().context("missing release")?;
            let extra = pipeline::verify_city_and_extras(
                &path, h, &g, t, version, &settings, &config, mode,
            )
            .with_context(context)?;
            if !skip_credit_check {
                let mut tile = notice::Counts::default();
                join::scan_sources(&path, h, None, |layer, name, first| {
                    tile.observe(layer, name, first);
                })
                .context("invalid sources")
                .with_context(context)?;
                sources.add_tile(h, tile, version).with_context(context)?;
            } else if let Some(names) = &mut trusted_grid {
                join::scan_sources(&path, h, None, |_, name, _| {
                    if !names.contains(name) {
                        names.insert(name.to_owned());
                    }
                })
                .context("invalid sources")
                .with_context(context)?;
            } else {
                join::read_sources(&path, h, None)
                    .context("invalid sources")
                    .with_context(context)?;
            }
            if let Some(extra) = extra {
                notices.extend(extra.notices);
            }
            if mode != Verify::Crc {
                seams.add(t, h, city.rows).with_context(context)?;
            }
            count += 1;
        }
        seams.finish().with_context(|| format!("strip {sub}"))?;
    }
    let release = release.context("missing release")?;
    let original = fs::read_to_string(source.join("NOTICE.txt")).context("missing NOTICE.txt")?;
    let mut credit = if skip_credit_check {
        notice::trusted_publication(&original, &release, trusted_grid.as_ref(), &config)
    } else {
        sources.publication(&original, &set, &config, title.as_deref(), &release)
    }
    .context("inconsistent NOTICE.txt")?;
    if !notices.is_empty() {
        credit.push('\n');
        for line in notices {
            credit.push_str(&line);
            credit.push('\n');
        }
    }
    fs::write(stage.join("NOTICE.txt"), credit)?;
    let mut effective = settings;
    for key in ["tiles", "output", "extras"] {
        effective[key] = config[key].clone();
    }
    let digest = web::sha(canonical::header(&effective)?.as_bytes());
    let manifest = json!({
        "id":id, "version":1, "citymap":0, "required":["citymap-v0"],
        "release":release, "grid":common, "settings":effective, "settings_sha256":digest,
        "optional":optional, "credits":["NOTICE.txt"], "tiles":count, "selection":name
    });
    fs::write(stage.join("manifest.json"), canonical::set(&manifest)?)?;
    Ok(manifest)
}

pub(super) fn run(args: &Args, cancel: &AtomicBool) -> Result<Value> {
    let [root, id] = args.areas.as_slice() else {
        bail!("publish ROOT DATASET (--area NAME | --plan NAME)")
    };
    snapshot::validate_id(id)?;
    ensure!(
        !args.force && args.layers.is_empty(),
        "publish cannot overwrite or filter layers"
    );
    let root = std::path::absolute(root)?;
    let dest = root.join(id);
    ensure!(!dest.try_exists()?, "dataset already exists: {id}");
    let world = args.data_dir.join("world");
    let _lock;
    let (name, selection) = match (&args.publish_area, &args.publish_plan) {
        (Some(name), None) => (name, area(args, name)?),
        (None, Some(name)) => {
            world::validate_name(name)?;
            ensure!(
                args.settings.is_none() && args.areas_dir.is_empty(),
                "a plan supplies settings and areas"
            );
            ensure!(world.is_dir(), "missing world directory");
            _lock = world::lock_world(&world)?;
            (name, planned(args, &world, name, cancel)?)
        }
        _ => bail!("select exactly one area or plan"),
    };
    ensure!(!selection.grids.is_empty(), "empty selection");
    let source = &selection.source;
    ensure!(source.join("set.json").is_file(), "missing set.json");
    let existing = root
        .ancestors()
        .find(|p| p.exists())
        .context("missing output volume")?;
    ensure!(
        !existing.canonicalize()?.starts_with(source.canonicalize()?),
        "snapshot inside working set"
    );
    fs::create_dir_all(&root)?;
    let tmp = tempfile::Builder::new()
        .prefix(".stage-")
        .tempdir_in(&root)?;
    let stage_dir = tmp.path().join(id);
    fs::create_dir(&stage_dir)?;
    let manifest = stage(
        selection,
        &stage_dir,
        id,
        name,
        args.skip_credit_check,
        args.verify.unwrap_or_default(),
        cancel,
    )?;
    snapshot::pin(tmp.path(), id)?;
    check(cancel)?;
    ensure!(!dest.try_exists()?, "dataset already exists: {id}");
    fs::rename(stage_dir, dest)?;
    Ok(manifest)
}
