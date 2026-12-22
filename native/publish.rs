//! Publish a verified selection as one immutable, self-contained directory.
use super::*;
use rayon::prelude::*;
use std::io::{Seek, Write};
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
    fn city(self, file: fs::File, cancel: &AtomicBool) -> Result<worldmaps_reader::Selection> {
        let mask = match self {
            Self::Full => worldmaps_reader::ALL,
            // Segments, water lines and walls carry cut identities.
            Self::Fast => (1 << 1) | (1 << 3) | (1 << 6),
            Self::Crc => 0,
        };
        worldmaps_reader::verify_open_file(file, mask, cancel)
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
                .city(fs::File::open(p.with_extension("city.parquet"))?, cancel)
                .with_context(|| p.display().to_string())?;
            pipeline::verify_city_and_extras(
                || fs::File::open(p.with_extension("extras.parquet")).context("open extras"),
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

// Read the staged bytes through the same handle. Never alias the mutable working set.
fn copy_component(from: &Path, to: &Path, cancel: &AtomicBool) -> Result<fs::File> {
    check(cancel)?;
    let mut input = fs::File::open(from)
        .with_context(|| format!("missing tile component: {}", from.display()))?;
    let metadata = input.metadata()?;
    ensure!(
        metadata.is_file(),
        "invalid tile component: {}",
        from.display()
    );
    let mut file = fs::File::options()
        .create_new(true)
        .read(true)
        .write(true)
        .open(to)?;
    let n = std::io::copy(&mut input, &mut file)?;
    file.flush()?;
    ensure!(
        n == metadata.len() && file.metadata()?.len() == n,
        "incomplete tile copy"
    );
    file.rewind()?;
    check(cancel)?;
    Ok(file)
}

struct TileStage<'a> {
    src: &'a Path,
    out: &'a Path,
    grid: &'a Grid,
    settings: &'a Value,
    config: &'a Value,
    mode: Verify,
    skip_credit_check: bool,
    collect_names: bool,
    cancel: &'a AtomicBool,
}

struct CheckedTile {
    header: Value,
    rows: Vec<Row>,
    counts: notice::Counts,
    names: BTreeSet<String>,
    notices: Vec<String>,
}

impl TileStage<'_> {
    fn verify(&self, t: Q) -> Result<CheckedTile> {
        let stem = pipeline::stem(t);
        let src = self.src.join(&stem);
        let path = self.out.join(&stem);
        let copy = |ext: &str| {
            copy_component(
                &src.with_extension(ext),
                &path.with_extension(ext),
                self.cancel,
            )
            .with_context(|| format!("copy {ext}"))
        };
        let mut city = self.mode.city(copy("city.parquet")?, self.cancel)?;
        let h = &city.header;
        ensure!(
            h["row_groups"]
                .as_array()
                .is_some_and(|groups| groups.len() == city.verified.len()),
            "unverified city layers"
        );
        // After decoding, only line geometry and segment ordinals can affect seams.
        city.rows.retain(|row| row.layer == 2 || row.line.is_some());
        let notices = pipeline::verify_city_and_extras(
            || copy("extras.parquet"),
            h,
            self.grid,
            t,
            web::string(&h["release"])?,
            self.settings,
            self.config,
            self.mode,
        )?
        .map(|extra| extra.notices)
        .unwrap_or_default();
        let mut counts = notice::Counts::default();
        let mut names = BTreeSet::new();
        join::scan_source_file(copy("sources.parquet")?, h, None, |layer, name, first| {
            if !self.skip_credit_check {
                counts.observe(layer, name, first);
            } else if self.collect_names && !names.contains(name) {
                names.insert(name.to_owned());
            }
        })
        .context("invalid sources")?;
        Ok(CheckedTile {
            header: city.header,
            rows: city.rows,
            counts,
            names,
            notices,
        })
    }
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
        let work = TileStage {
            src: &src,
            out: &out,
            grid: &g,
            settings: &settings,
            config: &config,
            mode,
            skip_credit_check,
            collect_names: trusted_grid.is_some(),
            cancel,
        };
        // Indexed collection preserves scanline order and bounds the number of live tiles.
        for batch in tiles.chunks(rayon::current_num_threads()) {
            check(cancel)?;
            let results: Vec<_> = batch.par_iter().map(|&t| work.verify(t)).collect();
            for (&t, result) in batch.iter().zip(results) {
                check(cancel)?;
                let context = || format!("tile {sub}/{}", pipeline::stem(t));
                let tile = result.with_context(context)?;
                let h = &tile.header;
                // A plan pins the release. An area inherits it from its first ordered tile.
                let version = web::string(&h["release"])?;
                let pinned = release.get_or_insert_with(|| version.to_owned());
                ensure!(pinned == version, "{}: incompatible release", context());
                if !skip_credit_check {
                    sources
                        .add_tile(h, tile.counts, version)
                        .with_context(context)?;
                } else if let Some(names) = &mut trusted_grid {
                    names.extend(tile.names);
                }
                notices.extend(tile.notices);
                if mode != Verify::Crc {
                    seams.add(t, h, tile.rows).with_context(context)?;
                }
                count += 1;
            }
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
    // As in the notice and the set's settings: each of the last four optional fields is
    // named only when on, so a publication without one keeps its settings and their digest.
    if let Some(extras) = effective["extras"].as_object_mut() {
        extras.retain(|k, v| !fields::FIELDS[5..].contains(&k.as_str()) || *v != false);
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
    let tmp = web::Staging::new(&dest).with_context(|| format!("publication of {id}"))?;
    let stage_dir = tmp.path().join(id);
    fs::create_dir(&stage_dir)?;
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(args.threads())
        .build()?;
    let manifest = pool.install(|| {
        stage(
            selection,
            &stage_dir,
            id,
            name,
            args.skip_credit_check,
            args.verify.unwrap_or_default(),
            cancel,
        )
    })?;
    snapshot::pin(tmp.path(), id)?;
    check(cancel)?;
    ensure!(!dest.try_exists()?, "dataset already exists: {id}");
    fs::rename(stage_dir, dest)?;
    Ok(manifest)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn publish_defaults_and_overrides() -> Result<()> {
        let args = Args::try_parse_from(["cb", "publish", "root", "id", "--area", "demo"])?;
        assert_eq!(args.verify.unwrap_or_default(), Verify::Full);
        assert_eq!(args.threads(), 4);
        assert!(!args.skip_credit_check);
        let serial = Args::try_parse_from(["cb", "publish", "--workers", "1"])?;
        assert_eq!(serial.threads(), 1);
        assert_eq!(serial.verify.unwrap_or_default(), Verify::Full);
        for command in ["fetch", "fetch-terrain", "bake-terrain", "join", "inspect"] {
            let threads = |flags: &[&str]| -> Result<usize> {
                let argv = ["cb", command, "demo"].into_iter().chain(flags.to_vec());
                Ok(Args::try_parse_from(argv)?.threads())
            };
            assert_eq!(threads(&[])?, 1, "{command}");
            assert_eq!(threads(&["--workers", "3"])?, 3, "{command}");
        }
        Ok(())
    }

    #[test]
    fn staged_copy_is_independent_and_rewound() -> Result<()> {
        use std::io::Read;
        let dir = tempfile::tempdir()?;
        let from = dir.path().join("input");
        let to = dir.path().join("output");
        let cancel = AtomicBool::new(true);
        fs::write(&from, b"original")?;
        assert!(copy_component(&from, &to, &cancel).is_err());
        assert!(!to.exists());
        cancel.store(false, Ordering::Relaxed);
        let mut staged = copy_component(&from, &to, &cancel)?;
        fs::write(&from, b"changed")?;
        let mut bytes = Vec::new();
        staged.read_to_end(&mut bytes)?;
        assert_eq!(bytes, b"original");
        assert!(copy_component(&from, &to, &cancel).is_err());
        Ok(())
    }
}
