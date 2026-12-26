//! Why a request or a setting is refused: a cause with its values, which the API gives as a code for a page
//! to word in its own language, and the English sentence the command line and the logs say.
use super::*;
use serde::Serialize;

/// The causes with their values. `testdata/viewer/refusals.json` lists them for the test of the viewer's words.
macro_rules! causes {
    ($($(#[$about:meta])* $name:ident { $($value:ident: $kind:ty),* })*) => {
        #[derive(Clone, Debug, Serialize)]
        #[serde(tag = "code", content = "values", rename_all = "snake_case")]
        pub enum Cause { $($(#[$about])* $name { $($value: $kind),* }),* }
        #[cfg(test)]
        const CAUSES: &[(&str, &[&str])] = &[$((stringify!($name), &[$(stringify!($value)),*])),*];
    };
}
causes! {
    /// What no page of the project asks for: a field nobody knows, a list in the place of a number.
    Request {}
    /// What the system or a library refused, in its own words.
    Internal { reason: String }
    Missing {}
    Forbidden {}
    TooLarge {}
    Name {}
    FolderOutside { folder: String }
    Path {}
    /// A file of settings, an area or a preset that cannot be read.
    File { file: String, reason: String }
    ViewerLanguage {}

    AreaFolder {}
    AreaReadOnly {}
    AreaMissing { area: String }
    AreaName {}
    AreaBox {}
    AreaAnchor {}
    AreaAnchorOutside {}
    AreaPolygon {}
    AreaPolygonSize {}
    AreaSize {}
    AreaTiles {}
    AnchorMissing {}

    PresetMissing { preset: String }
    RunMissing {}
    RunNotActive {}
    NoStep {}
    NoArea {}

    SettingUnknown { setting: String }
    SettingValue { setting: String }
    SettingUnset { setting: String }
    OptionValue { option: String }
    LayersEmpty {}
    JoinBlock { block: f64, edge: f64 }
    Margin { margin: f64, reach: f64, held: f64 }
    EdgeUnit { edge: f64, unit: f64 }
    TerrainEdge { cell: f64, edge: f64 }
    TerrainBlock { block: f64, cell: f64 }
    RetryMemory { retry: u64, first: u64 }
    PausesMissing {}
    /// `parts`: what the address of the tiles has to hold.
    ProviderUrl { parts: String }
    ProviderBoxes {}
    ProviderLevels {}
    ProviderZoom { least: u32 }
    ProviderName {}
    ProviderKeys {}

    TileSize { size: f64 }
    UnitSmall { least: f64 }
    ReplaceRegion {}
    ReplaceTiles {}
    TileCount { most: usize }
    TileEdits { most: usize }
    TileOutside {}
    SelectionWide { km: u32 }
    NoRegion {}
    GridWithoutSet { folder: String }
    GridDiffers { file: String, field: String }
}

/// An error that is told by its sentence, as any other, and holds what the API answers.
#[derive(Clone, Debug)]
pub struct Refusal {
    status: u16,
    cause: Cause,
    /// The settings it is about, each with its file: `bake.tiles.margin_m`.
    paths: Vec<String>,
    said: String,
}
impl std::fmt::Display for Refusal {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.said)
    }
}
impl std::error::Error for Refusal {}

/// A refusal with the status 400 that says `said`. One that is about a single setting names it as its path.
pub fn refusal(cause: Cause, said: impl Into<String>) -> Refusal {
    let paths = match &cause {
        Cause::SettingUnknown { setting }
        | Cause::SettingValue { setting }
        | Cause::SettingUnset { setting } => vec![setting.clone()],
        _ => vec![],
    };
    let said = said.into();
    Refusal {
        status: 400,
        cause,
        paths,
        said,
    }
}
impl Refusal {
    pub fn at(self, status: u16) -> Self {
        Self { status, ..self }
    }
    pub fn on(self, paths: &[&str]) -> Self {
        let paths = paths.iter().map(|&p| p.to_owned()).collect();
        Self { paths, ..self }
    }
}

/// A value of the setting `path` that it does not take.
pub fn bad_setting(path: impl Into<String>, said: impl Into<String>) -> Refusal {
    let setting = path.into();
    refusal(Cause::SettingValue { setting }, said)
}

/// The status and the answer of the API for an error: the refusal in it, or else its own words as the reason.
pub fn answer(e: &anyhow::Error) -> (u16, Value) {
    let found = e.downcast_ref::<Refusal>().cloned();
    let r = found.or_else(|| e.chain().find_map(|c| c.downcast_ref::<Refusal>().cloned()));
    let r = r.unwrap_or_else(|| {
        let reason = format!("{e:#}");
        refusal(Cause::Internal { reason }, "")
    });
    let mut out = json!(r.cause);
    out["paths"] = json!(r.paths);
    (r.status, out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn snake(name: &str) -> String {
        let mut out = String::new();
        for c in name.chars() {
            if c.is_uppercase() && !out.is_empty() {
                out.push('_')
            }
            out.extend(c.to_lowercase())
        }
        out
    }

    #[test]
    fn causes_listed_for_the_words_of_the_viewer() -> Result<()> {
        let listed: BTreeMap<String, Vec<String>> =
            serde_json::from_str(include_str!("../testdata/viewer/refusals.json"))?;
        let own = CAUSES.iter().map(|(name, values)| {
            let values = values.iter().map(|&v| v.to_owned()).collect();
            (snake(name), values)
        });
        assert_eq!(listed, own.collect::<BTreeMap<_, Vec<String>>>());
        Ok(())
    }

    #[test]
    fn a_refusal_is_found_under_and_over_other_errors() {
        let margin = || {
            let (margin, reach, held) = (2000., 1400., 150.);
            let cause = Cause::Margin {
                margin,
                reach,
                held,
            };
            refusal(cause, "too small").on(&["bake.tiles.margin_m"])
        };
        let expected = json!({"code": "margin", "values": {"margin": 2000.0, "reach": 1400.0, "held": 150.0},
            "paths": ["bake.tiles.margin_m"]});
        let under = anyhow::Error::new(margin()).context("bake.toml");
        assert_eq!(answer(&under), (400, expected.clone()));
        assert_eq!(format!("{under:#}"), "bake.toml: too small");
        let over = anyhow::anyhow!("a cause").context(margin().at(409));
        assert_eq!(answer(&over), (409, expected));
        let other = answer(&anyhow::anyhow!("the disk is full")).1;
        assert_eq!(
            other,
            json!({"code": "internal", "values": {"reason": "the disk is full"}, "paths": []})
        );
    }
}
