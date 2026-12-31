//! A city file and its terrain as one GLB that 3D programs open without knowing the project's
//! formats.
use anyhow::{Context, Result, ensure};
use serde_json::Value;
use std::{
    panic::resume_unwind,
    sync::{
        Mutex,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    },
};

#[cfg(feature = "c-interface")]
mod abi;
mod arches;
pub mod breaks;
pub mod buildings;
pub mod city;
pub mod corrections;
mod deck_floor;
pub mod deck_ground;
mod deck_plate;
mod deck_widths;
pub mod decks;
pub mod drape;
pub mod goes_on;
pub mod ground;
#[cfg(feature = "c-interface")]
mod jobs;
pub mod joints;
mod judge;
pub mod junctions;
pub mod lines;
pub mod looks;
/// The transcendental functions of the bake, which give the same bits on every system.
#[path = "../../native/math.rs"]
#[allow(dead_code)]
mod math;
pub mod meets;
pub mod mesh;
pub mod meta;
pub mod net;
pub mod openings;
pub mod outline;
mod piers;
mod rings;
pub mod road_room;
pub mod roads;
pub mod rules;
pub mod sections;
mod shape;
mod shifts;
pub mod street_widths;
pub mod structures;
pub mod trees;
pub mod walls;
mod water;
pub mod write;

pub use city::City;
pub use looks::Style;
pub use mesh::Layer;

/// What the caller chooses.
#[derive(Clone, Copy, Debug)]
pub struct Options {
    /// Places as 16-bit whole numbers instead of 32-bit floats; a program needs
    /// `KHR_mesh_quantization` to open it.
    pub small: bool,
    /// The template trees of forests, which no file stores.
    pub trees: bool,
    /// Write separate named objects with independent geometry for editing.
    pub editable: bool,
    /// Which of the viewer's looks the file has in its own materials.
    pub style: Style,
    /// The city file and its terrain file inside the GLB, as they are, from which the viewer
    /// draws the map in all its looks. Other programs pass over them.
    pub source: bool,
    /// How many threads work; 0 for one per processor. The bytes do not depend on it.
    pub threads: usize,
    /// The most bytes the GLB may have; less than what the form can hold only in tests.
    #[doc(hidden)]
    pub limit: u64,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            small: false,
            trees: false,
            editable: false,
            style: Style::Plain,
            source: true,
            threads: 0,
            limit: write::LIMIT,
        }
    }
}

/// A finished GLB.
#[derive(Debug)]
pub struct Export {
    pub bytes: Vec<u8>,
    /// Counts by layer, the features left out by reason, and sizes.
    pub report: Value,
    /// The notices to lie beside the file: `NOTICE.txt` and, for a map on terrain,
    /// `terrain.NOTICE.txt`, each with its text.
    pub notices: Vec<(String, String)>,
}

/// Stops a running export from another thread.
#[derive(Debug, Default)]
pub struct Cancel(AtomicBool);

impl Cancel {
    pub fn new() -> Self {
        Self::default()
    }
    pub fn cancel(&self) {
        self.0.store(true, Ordering::Relaxed);
    }
    pub fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::Relaxed)
    }
    /// An error once the export is cancelled; asked between two pieces of work.
    pub fn check(&self) -> Result<()> {
        ensure!(!self.is_cancelled(), "cancelled");
        Ok(())
    }
}

/// Make a GLB from the bytes of a city file and, for a map on terrain, of its terrain file.
pub fn export(
    file: &[u8],
    terrain: Option<&[u8]>,
    options: &Options,
    cancel: &Cancel,
) -> Result<Export> {
    let mut city = City::read_with(file, terrain, &cancel.0)?;
    city.editable = options.editable;
    city.style = options.style;
    city.threads = match options.threads {
        0 => std::thread::available_parallelism().map_or(1, usize::from),
        n => n,
    };
    let layers = layers(&city, options, cancel)?;
    cancel.check()?;
    let mut asset = meta::asset(&city)?;
    if options.editable {
        asset["extras"][meta::KEY]["editable"] = true.into();
    }
    if options.style != Style::Plain {
        asset["extras"][meta::KEY]["style"] = options.style.name().into();
    }
    let within: Vec<&[u8]> = match options.source {
        true => [Some(file), terrain].into_iter().flatten().collect(),
        false => vec![],
    };
    if !within.is_empty() {
        asset["extras"][meta::KEY]["source"] = meta::source(terrain.is_some());
    }
    let notices = meta::notices(&city)?;
    let mut report = meta::report(&city, &layers);
    let form = write::Form {
        editable: options.editable,
        small: options.small.then_some(city.unit),
        threads: city.threads,
        limit: options.limit.min(write::LIMIT),
        within: &within,
        cancel,
    };
    // The rows are not needed any more, and the finished file may be large.
    drop(city);
    let layers = layers
        .into_iter()
        .map(|layer| {
            let counts = meta::counts(&layer);
            (layer, counts)
        })
        .collect();
    let made = write::glb(&asset, layers, &form)?;
    report["bytes"] = made.bytes.len().into();
    report["vertices"] = made.vertices.into();
    report["triangles"] = made.triangles.into();
    if options.style != Style::Plain {
        report["style"] = options.style.name().into();
        report["textures"] = made.textures.into();
    }
    if options.editable {
        report["objects"] = serde_json::to_value(made.objects)?;
    }
    Ok(Export {
        bytes: made.bytes,
        report,
        notices,
    })
}

/// Every layer of the map, parts of one name put together.
fn layers(city: &City, options: &Options, cancel: &Cancel) -> Result<Vec<Layer>> {
    let ground = drape::Ground::new(city);
    let roads = roads::Roads::new(city, &ground, cancel).context("segments")?;
    let mut areas = lines::ribbons(&roads, &ground, city.threads, cancel).context("segments")?;
    areas.extend(walls::cliffs(city, &ground).context("walls")?);
    areas.extend(structures::flat(city, &ground).context("infrastructure")?);
    let (raised, openings) = decks::layers(city, &roads, &ground, cancel).context("segments")?;
    let parapets = walls::parapets(city, &roads.net);
    let paved = trees::Paved::new(&roads);
    let decks = roads.decks;
    let mut parts = ground::ground(city, &ground, areas, openings, cancel).context("the ground")?;
    parts.extend(raised);
    parts.push(buildings::layer(city, &decks, &ground, cancel).context("buildings")?);
    parts.push(walls::layer(city, &parapets, &ground, cancel).context("walls")?);
    parts.push(structures::layer(city, &ground, cancel).context("infrastructure")?);
    parts.push(trees::mapped(city, &ground));
    if options.trees {
        parts.push(trees::template(city, &paved, &ground, cancel).context("template trees")?);
    }
    let mut out: Vec<Layer> = vec![];
    for part in parts {
        match out.iter_mut().find(|l| l.name == part.name) {
            Some(whole) => {
                whole.patches.extend(part.patches);
                whole.copies.extend(part.copies);
                whole.drawn += part.drawn;
                for (reason, n) in part.left_out {
                    *whole.left_out.entry(reason).or_default() += n;
                }
            }
            None => out.push(part),
        }
    }
    Ok(out)
}

/// Work out `one` for every item in `threads` threads and give the results in the order of the
/// items, so that nothing depends on the number of threads. The first error in that order ends
/// it, and so does the cancellation.
pub fn in_order<T: Sync, R: Send>(
    items: &[T],
    threads: usize,
    cancel: &Cancel,
    one: impl Fn(&T) -> Result<R> + Sync,
) -> Result<Vec<R>> {
    let next = AtomicUsize::new(0);
    let found: Vec<Mutex<Option<Result<R>>>> = items.iter().map(|_| Mutex::new(None)).collect();
    let work = || {
        loop {
            let i = next.fetch_add(1, Ordering::Relaxed);
            let Some(item) = items.get(i) else { break };
            let result = cancel.check().and_then(|()| one(item));
            *found[i].lock().expect("a result is written once") = Some(result);
        }
    };
    std::thread::scope(|scope| {
        let others: Vec<_> = (1..threads.min(items.len()))
            .map(|_| scope.spawn(work))
            .collect();
        work();
        for other in others {
            if let Err(panic) = other.join() {
                resume_unwind(panic);
            }
        }
    });
    found
        .into_iter()
        .map(|slot| {
            slot.into_inner()
                .expect("a result is written once")
                .context("a piece of work without a result")?
        })
        .collect()
}
