//! `terrabake-glb`: a GLB from a city file and the terrain file beside it.
use anyhow::{Context, Result, bail, ensure};
use std::{
    ffi::OsString,
    fs,
    path::{Path, PathBuf},
    process::ExitCode,
};
use terrabake_glb::{Cancel, Options, Style, export};

const USAGE: &str = "\
Usage: terrabake-glb <city file> [options]

Makes a GLB, the one-file form of glTF 2.0, from a city file (<area>.city.parquet) and the
terrain file beside it (<area>.terrain.parquet), and writes the notices beside it.

  -o, --output <file>   the GLB to write (default: <area>.glb beside the city file)
      --terrain <file>  the terrain file, when it does not lie beside the city file
      --flat            without terrain, also when there is one
      --small           places as 16-bit whole numbers; a program needs KHR_mesh_quantization
      --editable        separate named objects for editing houses, road segments and other features
      --style <look>    natural or model: with the colours, windows, road markings and trees of
                        that look of the TerraBake viewer (default: plain, one colour a surface)
      --trees           with the template trees of forests
      --shapes-only     without the city file and the terrain file inside, from which the
                        TerraBake viewer draws all its looks
      --threads <n>     how many threads work (default: one per processor)
  -h, --help            this text
  -V, --version         the version

The report of the export is written to the standard output as JSON.";

struct Asked {
    city: PathBuf,
    output: PathBuf,
    terrain: Option<PathBuf>,
    options: Options,
}

fn main() -> ExitCode {
    let args: Vec<OsString> = std::env::args_os().skip(1).collect();
    if args.iter().any(|a| a == "-h" || a == "--help") {
        println!("{USAGE}");
        return ExitCode::SUCCESS;
    }
    if args.iter().any(|a| a == "-V" || a == "--version") {
        println!("terrabake-glb {}", env!("CARGO_PKG_VERSION"));
        return ExitCode::SUCCESS;
    }
    let asked = match parse(args) {
        Ok(asked) => asked,
        Err(error) => {
            eprintln!("{error:#}\n\n{USAGE}");
            return ExitCode::from(2);
        }
    };
    match run(&asked) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{error:#}");
            ExitCode::FAILURE
        }
    }
}

fn parse(args: Vec<OsString>) -> Result<Asked> {
    let (mut city, mut output, mut terrain, mut flat) = (None, None, None, false);
    let mut options = Options::default();
    let mut style = None;
    let mut args = args.into_iter();
    while let Some(arg) = args.next() {
        let name = arg.to_string_lossy().into_owned();
        let mut value = || args.next().with_context(|| format!("{name} needs a value"));
        match name.as_str() {
            "-o" | "--output" => output = Some(PathBuf::from(value()?)),
            "--terrain" => terrain = Some(PathBuf::from(value()?)),
            "--threads" => {
                let n = value()?;
                options.threads = n
                    .to_str()
                    .and_then(|n| n.parse().ok())
                    .filter(|n| (1..=1024).contains(n))
                    .context("--threads needs a number from 1 to 1024")?;
            }
            "--style" => {
                let name = value()?;
                let own = Style::named(&name.to_string_lossy())?;
                ensure!(
                    style.is_none_or(|other| other == own),
                    "a file has one look, not two"
                );
                style = Some(own);
                options.style = own;
            }
            "--flat" => flat = true,
            "--small" => options.small = true,
            "--trees" => options.trees = true,
            "--editable" => options.editable = true,
            "--shapes-only" => options.source = false,
            _ if name.starts_with('-') => bail!("unknown option {name}"),
            _ if city.is_some() => bail!("more than one city file"),
            _ => city = Some(PathBuf::from(arg)),
        }
    }
    let city: PathBuf = city.context("no city file named")?;
    ensure!(
        !(flat && terrain.is_some()),
        "--flat and --terrain exclude each other"
    );
    let file = city.file_name().context("no city file named")?;
    let file = file.to_string_lossy();
    let area = file.strip_suffix(".city.parquet");
    if terrain.is_none() && !flat {
        terrain = area
            .map(|a| city.with_file_name(format!("{a}.terrain.parquet")))
            .filter(|p| p.is_file());
    }
    let area = area.unwrap_or(file.strip_suffix(".parquet").unwrap_or(&file));
    let output = output.unwrap_or_else(|| city.with_file_name(format!("{area}.glb")));
    Ok(Asked {
        output,
        terrain,
        options,
        city,
    })
}

fn run(asked: &Asked) -> Result<()> {
    let read = |path: &Path| fs::read(path).with_context(|| format!("reading {}", path.display()));
    let city = read(&asked.city)?;
    let terrain = asked.terrain.as_deref().map(read).transpose()?;
    let made = export(&city, terrain.as_deref(), &asked.options, &Cancel::new())?;
    let beside = |ending: &str| {
        let mut name = asked.output.as_os_str().to_owned();
        name.push(ending);
        PathBuf::from(name)
    };
    // Under another name first, so that no file is left half written.
    let part = beside(".part");
    let written = fs::write(&part, &made.bytes)
        .and_then(|()| fs::rename(&part, &asked.output))
        .with_context(|| format!("writing {}", asked.output.display()));
    if written.is_err() {
        // Best effort: the error of the writing is the one to tell.
        let _ = fs::remove_file(&part);
    }
    written?;
    let sources = [Some(&asked.city), asked.terrain.as_ref()];
    for ((name, text), source) in made.notices.iter().zip(sources) {
        let path = beside(&format!(".{name}"));
        let text = with_original(text, source.map(PathBuf::as_path));
        fs::write(&path, text).with_context(|| format!("writing {}", path.display()))?;
    }
    println!("{}", serde_json::to_string_pretty(&made.report)?);
    Ok(())
}

/// A notice with the one that lies beside the file it was made from, which holds what the
/// header does not: the features and points of each source, and what else a licence asks.
fn with_original(text: &str, source: Option<&Path>) -> String {
    let original = source.and_then(|path| {
        let name = path.file_name()?.to_str()?;
        let stem = match name.strip_suffix(".city.parquet") {
            Some(area) => area,
            None => name.strip_suffix(".parquet")?,
        };
        fs::read_to_string(path.with_file_name(format!("{stem}.NOTICE.txt"))).ok()
    });
    match original {
        Some(original) => format!(
            "{text}\nThe notice of the file it was made from:\n\n{}",
            original.replace("\r\n", "\n")
        ),
        None => text.to_owned(),
    }
}
