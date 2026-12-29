use super::*;
use sha2::{Digest, Sha256};

pub use terrabake_reader::{CITY_VERSION, ENHANCEMENT, LAYERS, Part, Road, Row, TERRAIN_VERSION};
pub const TYPES: [(&str, &[i8]); 7] = [
    ("building", &[1]),
    ("segment", &[2]),
    ("water", &[3, 4]),
    ("land", &[5, 6, 7, 8, 10]),
    ("land_cover", &[5]),
    ("land_use", &[5, 8]),
    ("infrastructure", &[7, 8, 9, 11]),
];
pub fn key(id: &str) -> u64 {
    u64::from_be_bytes(Sha256::digest(id.as_bytes())[..8].try_into().unwrap())
}

pub trait RowPlacement {
    fn location(&self) -> Q;
    fn store(self, tiles: &mut Tiles, n: i32);
}
impl RowPlacement for Row {
    fn location(&self) -> Q {
        center(bounds(self.points()))
    }
    fn store(self, tiles: &mut Tiles, n: i32) {
        if !self.parts.is_empty()
            && let Some(rows) = tiles.get_mut(&owner(self.location(), n))
        {
            rows.push(self);
        }
    }
}
pub fn sort(rows: &mut [Row], origin: Q) {
    rows.sort_by_cached_key(|r| {
        (
            r.layer,
            morton(r.location(), origin),
            r.id.clone(),
            r.distance(),
        )
    });
}
pub fn number_nodes(rows: &mut [Row]) {
    let mut ids = std::collections::HashMap::new();
    for r in rows {
        if let Some(road) = r.road.as_mut() {
            for (_, id) in &mut road.nodes {
                let n = ids.len() as u64;
                *id = *ids.entry(*id).or_insert(n);
            }
        }
    }
}
pub fn datasets(rows: &[Row]) -> BTreeSet<String> {
    rows.iter()
        .flat_map(|r| r.sources.iter().cloned())
        .collect()
}
pub fn dataset_credit(name: &str) -> std::borrow::Cow<'_, str> {
    CREDITS["datasets"][name]["credit"]
        .as_str()
        .map(std::borrow::Cow::Borrowed)
        .unwrap_or_else(|| format!("{name} (through Overture Maps)").into())
}
pub fn credit(release: &str, names: &BTreeSet<String>) -> String {
    let mut text = format!("© Overture Maps Foundation (release {release})");
    for n in ordered(names) {
        text.push_str("; ");
        text.push_str(&dataset_credit(n));
    }
    text
}
pub fn ordered(names: &BTreeSet<String>) -> Vec<&String> {
    let mut names = names.iter().collect::<Vec<_>>();
    names.sort_by_key(|n| {
        include_str!("../resources/attribution.toml")
            .find(&format!("[datasets.\"{n}\"]"))
            .unwrap_or(usize::MAX)
    });
    names
}
pub static CREDITS: std::sync::LazyLock<Value> = std::sync::LazyLock::new(|| {
    toml::from_str(include_str!("../resources/attribution.toml")).unwrap()
});
pub static CLASSES: std::sync::LazyLock<Value> =
    std::sync::LazyLock::new(|| serde_json::from_str(include_str!("classes.json")).unwrap());
pub fn code(group: &str, name: &str) -> i16 {
    CLASSES[group][name].as_i64().unwrap_or(0) as i16
}
pub fn index(group: &str, name: &str) -> u8 {
    CLASSES[group]
        .as_array()
        .unwrap()
        .iter()
        .position(|x| x == name)
        .unwrap_or(0) as u8
}
