//! `terrabake-dev`: the developer program of the native baker. It is built beside
//! `terrabake` and never packaged.
use anyhow::{Result, bail};
use std::{ffi::OsString, io::Write, path::PathBuf, process::ExitCode, sync::atomic::AtomicBool};
use terrabake_native::{Args, run};

const USAGE: &str = "usage: terrabake-dev <command> [arguments]

commands:
  native <arguments>          run the native baker in this process, as terrabake does
  fixtures <folder>           write the committed fixtures of testdata/ into <folder>
  release rich|demo <folder>  write a synthetic Overture release into <folder>
  elevation-tiles <folder>    write the synthetic elevation tiles of the terrain cases
  outline <world folder>      write the synthetic Natural Earth outline of the world cases
  fixture-demo <folder>       write the fixture of the Node tests of the native program
  case <name> <folder>        write the inputs and steps of a bake case
  edit <name> <folder>        apply a bake case's edit to a folder
  seams <grid folder> [--json <path>]
                              check the seams of a grid, strip by strip
  compare <folder A> <folder B>
                              compare two baked folders by SHA-256 and their reports
  views                       write viewer/views.json from the fetched test areas
  mask <Natural Earth folder> write viewer/world-land.bin
";

fn main() -> ExitCode {
    let mut args = std::env::args_os().skip(1);
    let Some(command) = args.next() else {
        eprint!("{USAGE}");
        return ExitCode::from(2);
    };
    let rest: Vec<OsString> = args.collect();
    let done = match command.to_str() {
        Some("native") => return native(rest),
        Some("fixtures") => fixtures(&rest),
        Some("release") => release(&rest),
        Some("elevation-tiles") => elevation_tiles(&rest),
        Some("outline") => outline(&rest),
        Some("case") => case(&rest),
        Some("fixture-demo") => fixture_demo(&rest),
        Some("edit") => edit(&rest),
        Some(tool @ ("seams" | "compare" | "views" | "mask")) => {
            terrabake_devkit::tools::run(tool, &rest)
        }
        _ => {
            eprint!("{USAGE}");
            return ExitCode::from(2);
        }
    };
    match done {
        Ok(code) => code,
        Err(e) => {
            eprintln!("terrabake-dev: {e:#}");
            ExitCode::from(1)
        }
    }
}

fn one_folder(rest: &[OsString], what: &str) -> Result<PathBuf> {
    match rest {
        [folder] => Ok(PathBuf::from(folder)),
        _ => bail!("{what} expects one folder"),
    }
}

/// Write a synthetic release (`rich`: the rows of the tile bake cases; `demo`: those with
/// every optional field) into `<folder>/2099-01-01.0/`.
fn release(rest: &[OsString]) -> Result<ExitCode> {
    use terrabake_devkit::release::{Place, RELEASE, TOKYO, demo_rows, rich_rows, write_release};
    let [name, folder] = rest else {
        bail!("release expects a name (rich or demo) and a folder")
    };
    let p = Place::new(TOKYO);
    let rows = match name.to_str() {
        Some("rich") => rich_rows(&p),
        Some("demo") => demo_rows(&p),
        _ => bail!("no release {}", name.to_string_lossy()),
    };
    write_release(&PathBuf::from(folder), RELEASE, &rows, None)?;
    Ok(ExitCode::SUCCESS)
}

/// Write the synthetic elevation tiles the terrain cases serve for the tiny areas of Tokyo
/// and Boston, each at its served path under the folder.
fn elevation_tiles(rest: &[OsString]) -> Result<ExitCode> {
    use terrabake_devkit::elevation::{JAPAN, Routes, serve_boston, serve_japan};
    let folder = one_folder(rest, "elevation-tiles")?;
    let mut routes = Routes::new();
    serve_japan(&mut routes, JAPAN.bbox, Some(139.751), None)?;
    serve_boston(&mut routes, &[("us1zz", 1.0), ("glo30", 30.0)])?;
    for (path, data) in &routes {
        let file = folder.join(path.trim_start_matches('/'));
        std::fs::create_dir_all(file.parent().unwrap())?;
        std::fs::write(file, data)?;
    }
    println!("{} files written under {}", routes.len(), folder.display());
    Ok(ExitCode::SUCCESS)
}

/// Write the synthetic outline of land, islands and countries where `world plan` reads
/// Natural Earth's files, under `<world folder>/natural-earth-5.1.2/`.
fn outline(rest: &[OsString]) -> Result<ExitCode> {
    let folder = one_folder(rest, "outline")?;
    terrabake_devkit::world::write_outline(&folder, "ADM0_A3")?;
    Ok(ExitCode::SUCCESS)
}

/// Write the fixture of the Node tests of the native program into a folder: the area
/// `areas/demo.toml` (Tokyo's anchor, 2 000 m) and the synthetic release `point/2099-01-01.0`
/// of the rich rows with named roads, building fields and two places, so that every optional
/// field has values.
fn fixture_demo(rest: &[OsString]) -> Result<ExitCode> {
    use terrabake_devkit::release::{Place, RELEASE, TOKYO, demo_rows, write_release};
    let folder = one_folder(rest, "fixture-demo")?;
    write_release(
        &folder.join("point"),
        RELEASE,
        &demo_rows(&Place::new(TOKYO)),
        None,
    )?;
    terrabake_devkit::files::write_area(
        &folder.join("areas"),
        "demo",
        &format!(
            "anchor = {}\nsize_m=[2000,2000]\n",
            terrabake_devkit::files::py_json(&serde_json::json!(TOKYO))?
        ),
    )?;
    Ok(ExitCode::SUCCESS)
}

/// Write the inputs of a bake case into a folder: its release, areas, settings, elevation
/// tiles and `case.json` with its steps.
fn case(rest: &[OsString]) -> Result<ExitCode> {
    let [name, folder] = rest else {
        bail!("case expects a case name and a folder")
    };
    let def = terrabake_devkit::cases::named(&name.to_string_lossy())?;
    def.write(&PathBuf::from(folder))?;
    Ok(ExitCode::SUCCESS)
}

/// Apply a case's edit to a folder.
fn edit(rest: &[OsString]) -> Result<ExitCode> {
    let [name, folder] = rest else {
        bail!("edit expects an edit name and a folder")
    };
    terrabake_devkit::edits::apply(&name.to_string_lossy(), &PathBuf::from(folder))?;
    Ok(ExitCode::SUCCESS)
}

/// Write the committed fixtures of `testdata/` into a folder.
fn fixtures(rest: &[OsString]) -> Result<ExitCode> {
    let folder = one_folder(rest, "fixtures")?;
    let n = terrabake_devkit::golden::write_fixtures(&terrabake_devkit::repo(), &folder)?;
    println!("{n} files written under {}", folder.display());
    Ok(ExitCode::SUCCESS)
}

/// What `native/main.rs` does: parse the baker's arguments, run them, print the result.
fn native(rest: Vec<OsString>) -> ExitCode {
    let args = std::iter::once(OsString::from("terrabake")).chain(rest);
    let args = Args::read(args).unwrap_or_else(|e| e.exit());
    match run(&args, &AtomicBool::new(false)) {
        Ok(data) => {
            if let Err(e) = std::io::stdout().lock().write_all(&data) {
                eprintln!("{e}");
                return ExitCode::from(1);
            }
            ExitCode::SUCCESS
        }
        Err(e) => {
            if args.debug {
                eprintln!("terrabake: {e:?}");
            } else {
                eprintln!("terrabake: {e:#}");
            }
            ExitCode::from(1)
        }
    }
}
