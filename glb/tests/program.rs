//! The program: what it takes, what it writes beside the GLB, and how it ends.
mod common;
use common::{Glb, golden};
use std::{
    fs,
    path::{Path, PathBuf},
    process::{Command, Output},
};

/// An own folder holding `area.city.parquet` and its terrain file, removed at the end.
struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Folder {
        let path =
            std::env::temp_dir().join(format!("terrabake-glb-{name}-{}", std::process::id()));
        fs::create_dir_all(&path).unwrap();
        for kind in ["city", "terrain"] {
            let data = golden(&format!("tile_anchors.{kind}.parquet"));
            fs::write(path.join(format!("area.{kind}.parquet")), data).unwrap();
        }
        Folder(path)
    }

    fn names(&self) -> Vec<String> {
        let mut names: Vec<_> = fs::read_dir(&self.0)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .filter(|n| !n.ends_with(".parquet"))
            .collect();
        names.sort();
        names
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        // Best effort: it lies in the system's folder for temporary files.
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn run(folder: &Path, args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_terrabake-glb"))
        .current_dir(folder)
        .args(args)
        .output()
        .unwrap()
}

fn told(output: &Output) -> String {
    String::from_utf8_lossy(&output.stderr).into_owned()
}

#[test]
fn finds_the_terrain_and_writes_the_notices() {
    let folder = Folder::new("beside");
    fs::write(
        folder.0.join("area.NOTICE.txt"),
        "As the bake wrote it.\r\n",
    )
    .unwrap();
    let output = run(&folder.0, &["area.city.parquet"]);
    assert!(output.status.success(), "{}", told(&output));
    let report: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    let bytes = fs::read(folder.0.join("area.glb")).unwrap();
    assert_eq!(report["bytes"], bytes.len());
    let map = &Glb::parse(&bytes).root["asset"]["extras"]["terrabake"];
    assert_eq!(map["terrain"], true);
    let beside = [
        "area.NOTICE.txt",
        "area.glb",
        "area.glb.NOTICE.txt",
        "area.glb.terrain.NOTICE.txt",
    ];
    assert_eq!(folder.names(), beside);
    let notice = fs::read_to_string(folder.0.join("area.glb.NOTICE.txt")).unwrap();
    assert!(
        notice.contains("Open Database License") && notice.ends_with("As the bake wrote it.\n")
    );
}

#[test]
fn options() {
    let folder = Folder::new("options");
    let output = run(
        &folder.0,
        &[
            "area.city.parquet",
            "--flat",
            "--small",
            "--editable",
            "--threads",
            "2",
            "-o",
            "out.glb",
        ],
    );
    assert!(output.status.success(), "{}", told(&output));
    assert_eq!(folder.names(), ["out.glb", "out.glb.NOTICE.txt"]);
    let glb = Glb::parse(&fs::read(folder.0.join("out.glb")).unwrap());
    let map = &glb.root["asset"]["extras"]["terrabake"];
    assert_eq!(map["terrain"], false);
    assert_eq!(map["editable"], true);
    assert_eq!(glb.root["extensionsRequired"][0], "KHR_mesh_quantization");
}

#[test]
fn refusals_leave_no_file() {
    let folder = Folder::new("refusals");
    fs::write(
        folder.0.join("other.parquet"),
        golden("tile_grid.terrain.parquet"),
    )
    .unwrap();
    let whole = golden("tile_anchors.city.parquet");
    fs::write(folder.0.join("cut.parquet"), &whole[..whole.len() / 2]).unwrap();
    for (code, args, message) in [
        (2, &["area.city.parquet", "--quick"][..], "unknown option"),
        (2, &[], "no city file"),
        (2, &["area.city.parquet", "--threads", "0"], "--threads"),
        (
            2,
            &["area.city.parquet", "--style", "realistic"],
            "no look is called",
        ),
        (
            2,
            &[
                "area.city.parquet",
                "--style",
                "model",
                "--style",
                "natural",
            ],
            "one look, not two",
        ),
        (
            2,
            &["area.city.parquet", "--flat", "--terrain", "x"],
            "exclude",
        ),
        (1, &["missing.city.parquet"], "missing.city.parquet"),
        (1, &["cut.parquet"], "the city file cannot be read"),
        (
            1,
            &["area.city.parquet", "--terrain", "other.parquet"],
            "coordinate system",
        ),
    ] {
        let output = run(&folder.0, args);
        assert_eq!(
            output.status.code(),
            Some(code),
            "{args:?}: {}",
            told(&output)
        );
        assert!(
            told(&output).contains(message),
            "{args:?}: {}",
            told(&output)
        );
    }
    assert!(folder.names().is_empty(), "{:?}", folder.names());
}

#[test]
fn a_look_by_its_name() {
    let folder = Folder::new("look");
    fs::write(
        folder.0.join("map.city.parquet"),
        golden("full.city.parquet"),
    )
    .unwrap();
    for style in ["plain", "natural", "model"] {
        let output = run(
            &folder.0,
            &["map.city.parquet", "--style", style, "-o", "out.glb"],
        );
        assert!(output.status.success(), "{}", told(&output));
        let glb = Glb::parse(&fs::read(folder.0.join("out.glb")).unwrap());
        let named = &glb.root["asset"]["extras"]["terrabake"]["style"];
        assert_eq!(named.as_str().unwrap_or("plain"), style);
        // (its houses are too low for a front of the model look)
        assert_eq!(glb.root.get("textures").is_some(), style == "natural");
    }
}
