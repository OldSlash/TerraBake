//! How the roads of a map are joined beside how the viewer joins them: every decision and every
//! number on the way, from its own modules run under Node.
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use terrabake_glb::{
    Cancel, City, breaks,
    city::Terrain,
    deck_ground, decks,
    drape::Ground,
    goes_on::{self, NONE},
    joints::{self, Cover, Look},
    lines,
    meets::{self, Does},
    net::Net,
    openings::Openings,
    road_room,
    roads::Roads,
    rules::{self, span},
    trees,
};
use terrabake_reader::{Part, Q, Road, Row};

mod viewer;

/// The lists of numbers that `joints.mjs` gives of a map.
fn theirs(city: &City, files: [Option<&Path>; 2], names: &[&str]) -> Option<Vec<Vec<f64>>> {
    let origin = city.origin.map(|v| v.to_string());
    let mut arguments = files.map(|path| path.unwrap_or(Path::new("-"))).to_vec();
    arguments.extend(origin.iter().map(Path::new));
    arguments.extend(names.iter().map(Path::new));
    let made = viewer::run("joints.mjs", &arguments)?;
    let end = made.iter().position(|b| *b == b'\n').expect("a first line");
    let head: Value = serde_json::from_slice(&made[..end]).expect("JSON");
    let counts: Vec<usize> = serde_json::from_value(head["counts"].clone()).expect("counts");
    let mut numbers = made[end + 1..].as_chunks::<8>().0.iter();
    let list = |n: usize| {
        let own = numbers.by_ref().take(n);
        own.map(|b| f64::from_le_bytes(*b)).collect()
    };
    Some(counts.into_iter().map(list).collect())
}

/// What the library has for the lists of the viewer.
struct Ours {
    name: &'static str,
    /// How many numbers belong together.
    wide: usize,
    numbers: Vec<f64>,
    /// How far a number may be from the viewer's.
    room: f64,
}

fn list(name: &'static str, wide: usize, numbers: impl IntoIterator<Item = f64>) -> Ours {
    Ours {
        name,
        wide,
        numbers: numbers.into_iter().collect(),
        room: 0.,
    }
}

/// How an end is cut, in the numbers of `cutRow` in `joints.mjs`.
fn cut_row(cut: Option<&joints::Cut>, looks: usize) -> Vec<f64> {
    let Some(cut) = cut else {
        return vec![0.; 24 + 16 * looks];
    };
    let cover = match cut.cover {
        None => 0.,
        Some(Cover::Slab) => 1.,
        Some(Cover::Light) => 2.,
        Some(Cover::Solid) => 3.,
    };
    let climb = cut
        .climb
        .map_or([0.; 3], |climb| [climb.by, climb.from, climb.to]);
    let stops = cut.stops.as_deref().unwrap_or_default();
    let stop = |k: usize| stops.iter().rev().nth(k).copied().unwrap_or_default();
    let mut out = vec![1., cut.from, cut.clear];
    out.extend([cut.keep, cut.guard, cut.slant].map(flag));
    out.extend(cut.heights.unwrap_or_default());
    out.extend(cut.rest.unwrap_or_default());
    out.extend([cover, flag(cut.closed), flag(cut.short)]);
    out.extend(climb);
    out.extend([
        number(cut.far.map_or(0, |side| side + 1)),
        number(stops.len()),
    ]);
    out.extend([0, 1, 2].map(stop));
    let lip = |place: Option<&f64>| place.copied().unwrap_or_default();
    out.extend([
        number(cut.lip.len()),
        lip(cut.lip.first()),
        lip(cut.lip.last()),
    ]);
    for look in 0..looks {
        let own = cut.look(look);
        for pair in [Some(own.at), own.own, own.narrow] {
            out.extend(pair.unwrap_or_default().into_iter().flatten());
        }
        out.extend(if cut.keep { own.s } else { [0.; 2] });
        out.push(number(own.border.len()));
        out.push(if cut.keep {
            own.leaves[0] + own.leaves[1]
        } else {
            0.
        });
    }
    out
}

/// The same of every way out of every point.
fn cut_rows(
    name: &'static str,
    table: &joints::Table,
    cuts: &[Option<std::rc::Rc<joints::Cut>>],
    looks: usize,
) -> Ours {
    let one = |out: usize| {
        let along = table.points.members[out / 2].along;
        cut_row(cuts[out].as_deref().filter(|_| along == 0.), looks)
    };
    Ours {
        room: 1e-7,
        ..list(name, 24 + 16 * looks, (0..cuts.len()).flat_map(one))
    }
}

fn number(n: usize) -> f64 {
    if n == NONE { -1. } else { n as f64 }
}

fn flag(yes: bool) -> f64 {
    f64::from(u8::from(yes))
}

/// Rows of numbers, the least first.
fn in_order(rows: impl Iterator<Item = Vec<f64>>) -> Vec<f64> {
    let mut rows: Vec<Vec<f64>> = rows.collect();
    rows.sort_by(|a, b| a.partial_cmp(b).expect("numbers"));
    rows.concat()
}

/// Of decks and of those of light ways, as the maps have it, in metres.
const THICKNESS: [f64; 2] = [1.5, 0.6];

fn ours(city: &City) -> Vec<Ours> {
    let ground = Ground::new(city);
    let on = (!ground.flat()).then_some(&ground);
    let cancel = Cancel::new();
    let net = Net::new(city);
    let points = meets::points(&net);
    let goes = goes_on::goes_on(&net, &points);
    let (room, places) = road_room::with_points(&net);
    let added = meets::with_added(&points, &net, &room, &places);
    let (mut room, rides) = road_room::fitted(
        room,
        &terrabake_glb::street_widths::street_widths(&net, city),
        &trees::places(city),
        1,
        &Cancel::new(),
    )
    .expect("the room of roads");
    let mut net = net;
    if on.is_some() {
        let one = deck_ground::bases(&net, &ground, &points);
        let one = road_room::on_added(&one, &net, &room, &places);
        road_room::carry(&mut room, &rides, &ground, &one);
        net.carry(road_room::without_added(
            room.carried(),
            &net,
            &room,
            &places,
        ));
    }
    let table =
        breaks::chosen(&net, points.clone(), goes.clone(), on, 1, &cancel).expect("a table");
    let chosen = table.joined.clone();
    let mountain = ground.highest() > rules::MOUNTAIN_M;
    let looks = [Look::Natural, Look::Model { mountain }, Look::Stated];
    let drawn = joints::Table {
        points: added.clone(),
        ..table.clone()
    };
    let (drawn, given) =
        breaks::without_breaks(&room, drawn, &looks[..2], on, &cancel).expect("breaks");
    let mut why = std::collections::BTreeMap::new();
    for (_, given) in &given {
        *why.entry(format!("{given:?}")).or_insert(0) += 1;
    }
    println!("given up: {why:?}");
    let open = Openings::new(city, &net, THICKNESS);
    let houses: Vec<&Row> = city.layer("buildings").collect();
    let stands = open.houses.iter().map(|(number, row)| {
        let first = houses[*number].points().next().expect("a corner");
        let [x, y] = city.units(first);
        let hall = open.halls.contains(number);
        vec![x, y, row.min.into(), row.height.into(), flag(hall)]
    });
    let mouths = open.mouths.iter().map(|mouth| {
        let [first, last] = [mouth.line[0], mouth.line[mouth.line.len() - 1]];
        let mut row = vec![mouth.foot, mouth.high, number(mouth.line.len())];
        row.extend([first, last].iter().flatten());
        row
    });
    let (stands, mouths) = (in_order(stands), in_order(mouths));
    let roads = Roads::new(city, &ground, &cancel).expect("roads");
    let planted =
        trees::standing(city, &roads, &trees::Paved::new(&roads), &cancel).expect("trees");
    let planted = in_order(planted.into_iter().flatten().map(|at| at.to_vec()));
    let (standing, bases) = joints::all_standing(&room, &drawn, on);
    let lying = joints::all_lying(&room, &drawn, &looks);
    let line = |line: &terrabake_glb::net::Line| {
        [
            line.kind.into(),
            line.class.into(),
            number(line.vertices.len()),
        ]
    };
    let member = |m: &meets::Member| {
        let does = match m.does {
            Does::Through => 0.,
            Does::Start => 1.,
            Does::End => 2.,
        };
        let [line, part, vertex] = [m.line, m.part, m.vertex].map(number);
        [line, part, vertex, m.along.into(), does]
    };
    vec![
        list("lines", 3, net.lines.iter().flat_map(line)),
        list("places", 2, net.units.iter().flatten().copied()),
        list("starts", 1, points.starts.iter().copied().map(number)),
        list("members", 5, points.members.iter().flat_map(member)),
        list("main", 2, goes.main.iter().flatten().copied().map(number)),
        list("roles", 1, goes.roles.iter().copied().map(f64::from)),
        list("square", 2, goes.square.iter().copied().map(flag)),
        list("high", 1, goes.high.iter().copied().map(number)),
        list(
            "room",
            3,
            (0..room.units.len()).flat_map(|v| {
                let [x, y] = room.units[v];
                [x, y, room.heights[v]]
            }),
        ),
        list(
            "states",
            7,
            room.lines.iter().flat_map(|line| {
                let last = line.vertices.end - 1;
                room.edges[line.vertices.start..last].iter().flat_map(|s| {
                    let [tunnel, bridge, enclosed] = [s.tunnel, s.bridge, s.enclosed].map(flag);
                    [
                        tunnel,
                        bridge,
                        enclosed,
                        s.order.into(),
                        s.width,
                        s.joined.into(),
                        s.structure.into(),
                    ]
                })
            }),
        ),
        list(
            "added",
            2,
            added
                .members
                .iter()
                .flat_map(|m| [number(m.vertex), m.along.into()]),
        ),
        list("chosen", 1, chosen.iter().copied().map(flag)),
        list("joined", 1, drawn.joined.iter().copied().map(flag)),
        list(
            "ends",
            3,
            drawn
                .roles
                .iter()
                .zip(drawn.square.as_chunks::<2>().0)
                .flat_map(|(role, square)| [f64::from(*role), flag(square[0]), flag(square[1])]),
        ),
        Ours {
            room: 1e-9,
            ..list("bases", 1, bases)
        },
        list("openings", 5, stands),
        Ours {
            room: 1e-6,
            ..list("mouths", 7, mouths)
        },
        cut_rows("standing", &drawn, &standing, 1),
        cut_rows("lying", &drawn, &lying, 3),
        Ours {
            room: 1e-6,
            ..list("trees", 2, planted)
        },
    ]
}

/// The rows of two lists that differ. Lists of unlike length differ from the end of the shorter one
/// on.
fn differ(ours: &Ours, theirs: &[f64]) -> Vec<usize> {
    let row = |list: &[f64], k: usize| {
        list.get(k * ours.wide..(k + 1) * ours.wide)
            .map(<[f64]>::to_vec)
    };
    let count = ours.numbers.len().max(theirs.len()).div_ceil(ours.wide);
    (0..count)
        .filter(|&k| match (row(&ours.numbers, k), row(theirs, k)) {
            (Some(a), Some(b)) => !a.iter().zip(&b).all(|(a, b)| (a - b).abs() <= ours.room),
            _ => true,
        })
        .collect()
}

/// The first rows that differ, for a message.
fn first(ours: &Ours, theirs: &[f64], rows: &[usize]) -> String {
    let row = |list: &[f64], k: usize| {
        let at = |k: usize| (k * ours.wide).min(list.len());
        format!("{:?}", &list[at(k)..at(k + 1)])
    };
    let one = |k: &usize| format!("\n  {k}: {} is {}", row(&ours.numbers, *k), row(theirs, *k));
    rows.iter().take(8).map(one).collect()
}

/// The least area in square metres of a triangle that is looked for.
const LEAST_M2: f64 = 1e-3;

fn large(corners: [[f64; 3]; 3], least: f64) -> bool {
    let [u, v] = [1, 2].map(|k| [0, 1, 2].map(|c| corners[k][c] - corners[0][c]));
    let twice = [(1, 2), (2, 0), (0, 1)].map(|(a, b)| u[a] * v[b] - u[b] * v[a]);
    twice.iter().map(|v| v * v).sum::<f64>().sqrt() > 2. * least
}

/// Compares the triangles the plain look has of a map; the numbers to tell, or what differs.
fn shapes(city: &City, files: [Option<&Path>; 2]) -> Option<Result<String, String>> {
    let theirs = theirs(city, files, &["ribbons", "bodies", "piers", "junctions"])?;
    let (ground, cancel) = (Ground::new(city), Cancel::new());
    let started = std::time::Instant::now();
    let roads = Roads::new(city, &ground, &cancel).expect("roads");
    let joined = started.elapsed();
    let strips = lines::strips(&roads, &ground, 1, &cancel).expect("ribbons");
    let laid = started.elapsed();
    let (layers, _) = decks::layers(city, &roads, &ground, &cancel).expect("decks");
    let took = started.elapsed();
    let ribbons = strips.iter().flat_map(|strip| {
        let colour = strip.colour;
        strip
            .triangles()
            .into_iter()
            .map(move |corners| viewer::Triangle {
                corners: corners.map(|([x, y], z)| [x, z, -y]),
                colour,
            })
    });
    let surfaces = terrabake_glb::junctions::areas(&roads, &ground);
    let surfaces = surfaces.iter().flat_map(|area| {
        let height = move |k: usize| area.heights.get(k).copied().unwrap_or(0.);
        let corner = move |k: usize| [area.rings[0][k][0], height(k), -area.rings[0][k][1]];
        (2..area.rings[0].len()).map(move |k| viewer::Triangle {
            corners: [0, k - 1, k].map(corner),
            colour: area.paint.colour,
        })
    });
    let own = |patch: &&terrabake_glb::mesh::Patch| patch.paint.colour != rules::PIER_COLOUR;
    let patches = &layers[0].patches;
    let bodies = viewer::of_patches(patches.iter().filter(own));
    let mut said = vec![format!(
        "joined {joined:.0?}, ribbons {laid:.0?}, all {took:.0?}"
    )];
    let mut wrong = String::new();
    for (name, own, other) in [
        ("ribbons", ribbons.collect(), &theirs[0]),
        ("bodies", bodies, &theirs[1]),
        ("junctions", surfaces.collect(), &theirs[3]),
    ] {
        let own: Vec<viewer::Triangle> = own;
        let other = other.as_chunks::<12>().0.iter().map(|n| viewer::Triangle {
            corners: [0, 3, 6].map(|k| [n[k], n[k + 1], n[k + 2]]),
            colour: [n[9], n[10], n[11]].map(|c| c as u8),
        });
        let kept = |t: &viewer::Triangle| large(t.corners, LEAST_M2);
        let (own, other): (Vec<_>, Vec<_>) = (
            own.into_iter().filter(kept).collect(),
            other.filter(kept).collect(),
        );
        let mut found = viewer::compare(&own, &other, 1e-3);
        // a sliver may have the least area on one side alone, which holds its places in 32 bits
        for list in [&mut found.only_ours, &mut found.only_theirs] {
            list.retain(|t| large(t.corners, 10. * LEAST_M2));
        }
        // the viewer leaves the end of a trench open where nothing goes on, and paints what is seen through it
        let before = found.only_ours.len();
        found.only_ours.retain(|t| t.colour != rules::TRENCH);
        let closed = before - found.only_ours.len();
        let (ours, others) = (&found.only_ours, &found.only_theirs);
        said.push(format!(
            "{name} {} triangles, at most {:.2} mm, {closed} more at the ends of trenches",
            found.same,
            1e3 * found.farthest
        ));
        if !ours.is_empty() || !others.is_empty() {
            wrong += &format!(
                "\n {name}: {} of {} only here {:.2?}, {} only in the viewer {:.2?}",
                ours.len(),
                own.len(),
                &ours[..ours.len().min(4)],
                others.len(),
                &others[..others.len().min(4)]
            );
        }
    }
    let own = viewer::piers_of(patches);
    let other = theirs[2].as_chunks::<6>().0.iter();
    let other: Vec<_> = other
        .map(|[x, y, foot, height, ..]| viewer::pier([*x, *foot, -y], *height))
        .collect();
    let found = viewer::compare(&own, &other, 1e-3);
    said.push(format!("piers {}", found.same));
    if own.len() != found.same || other.len() != found.same {
        let (own, other) = (own.len(), other.len());
        wrong += &format!(
            "\n piers: {} of {own} and {other} are the same; here {:.4?}, in the viewer {:.4?}",
            found.same,
            &found.only_ours[..found.only_ours.len().min(4)],
            &found.only_theirs[..found.only_theirs.len().min(4)]
        );
    }
    Some(if wrong.is_empty() {
        Ok(said.join(", "))
    } else {
        Err(format!("{wrong}\n {}", said.join(", ")))
    })
}

/// Compares every list of one map; the numbers to tell, or `None` where Node is missing.
fn beside_the_viewer(name: &str, city: &City, files: [Option<&Path>; 2]) -> Option<String> {
    let started = std::time::Instant::now();
    let ours = ours(city);
    let took = started.elapsed();
    let names: Vec<&str> = ours.iter().map(|list| list.name).collect();
    let theirs = theirs(city, files, &names)?;
    let mut said = vec![];
    let mut wrong = String::new();
    for (own, other) in ours.iter().zip(&theirs) {
        let rows = differ(own, other);
        let count = other.len() / own.wide;
        // of those that begin with a yes or no, how many say yes
        let some = match own.name {
            "chosen" | "joined" | "standing" | "lying" => {
                let yes = other.iter().step_by(own.wide).filter(|v| **v == 1.).count();
                format!("{yes} of ")
            }
            _ => String::new(),
        };
        said.push(format!("{} {some}{count}", own.name));
        if !rows.is_empty() {
            let first = first(own, other, &rows);
            let list = own.name;
            wrong += &format!("\n {list}: {} of {count} differ:{first}", rows.len());
        }
    }
    match shapes(city, files)? {
        Ok(more) => said.push(more),
        Err(more) => wrong += &more,
    }
    assert!(wrong.is_empty(), "{name}:{wrong}");
    Some(format!("{name}: equal: {} ({took:.0?})", said.join(", ")))
}

/// Compares the map of a city file, flat and, where it has a terrain, on that.
fn of_file(file: &Path, terrain: Option<&Path>) {
    let read = |path: &Path| std::fs::read(path).unwrap_or_else(|e| panic!("{path:?}: {e}"));
    std::thread::scope(|scope| {
        let grounds = [Some(None), terrain.map(Some)];
        for under in grounds.into_iter().flatten() {
            scope.spawn(move || {
                let city = City::read(&read(file), under.map(read).as_deref()).expect("a map");
                let own = file.file_name().expect("a name").to_string_lossy();
                let ground = if under.is_some() {
                    "on terrain"
                } else {
                    "flat"
                };
                let name = format!("{own} {ground}");
                if let Some(said) = beside_the_viewer(&name, &city, [Some(file), under]) {
                    println!("{said}");
                }
            });
        }
    });
}

/// The terrain file of a map, where there is one.
fn terrain_of(city: &Path) -> Option<PathBuf> {
    let name = city.to_string_lossy();
    let terrain = PathBuf::from(name.replace(".city.parquet", ".terrain.parquet"));
    terrain.exists().then_some(terrain)
}

#[test]
fn golden_maps_are_joined_as_the_viewer_joins_them() {
    for name in ["segments", "joined", "full", "tile_anchors", "tile_point"] {
        let file = viewer::golden(&format!("{name}.city.parquet"));
        // the terrain of the others is not that of their city file
        let terrain = terrain_of(&file).filter(|_| name == "tile_anchors");
        of_file(&file, terrain.as_deref());
    }
}

/// The same on the city files that `TERRABAKE_MAPS` lists as a PATH lists folders, each flat and,
/// where its terrain file lies beside it, on terrain.
#[test]
#[ignore = "needs maps, named by TERRABAKE_MAPS"]
fn maps_are_joined_as_the_viewer_joins_them() {
    let maps = std::env::var_os("TERRABAKE_MAPS").expect("TERRABAKE_MAPS");
    std::thread::scope(|scope| {
        for file in std::env::split_paths(&maps) {
            scope.spawn(move || of_file(&file, terrain_of(&file).as_deref()));
        }
    });
}

// ------------------------------------------------ towns made up here

/// The same numbers in turn on every system, 0 to 1.
struct Chance(u64);
impl Chance {
    fn next(&mut self) -> f64 {
        self.0 = self.0 * 48271 % 2_147_483_647;
        self.0 as f64 / 2_147_483_647.
    }
    fn below(&mut self, n: usize) -> usize {
        ((self.next() * n as f64) as usize).min(n - 1)
    }
    fn pick<T: Copy>(&mut self, of: &[T]) -> T {
        of[self.below(of.len())]
    }
}

/// Streets, walks, rails, decks, ramps and trenches of a town that meet every way there is: between places
/// of 400 x 400 m each of which has a height, most of them that of the ground.
fn town(seed: u64) -> Vec<Row> {
    let mut chance = Chance(seed);
    let places: Vec<(Q, i32)> = (0..70)
        .map(|_| {
            let at = [0; 2].map(|_: i32| (chance.next() * 4000.) as i32);
            (at, chance.pick(&[0, 0, 0, 0, 0, 60, 60, 60, 62, 120, -60]))
        })
        .collect();
    let mut rows = vec![];
    while rows.len() < 170 {
        let ((a, from), (b, to)) = (chance.pick(&places), chance.pick(&places));
        let way = [b[0] - a[0], b[1] - a[1]];
        let long = f64::from(way[0] * way[0] + way[1] * way[1]).sqrt();
        let ramp = from != to;
        if !(50. ..1700.).contains(&long) || (from - to).abs() > 65 || (ramp && chance.next() < 0.8)
        {
            continue;
        }
        // up to two bends between them
        let bends = chance.below(3);
        let mut points = vec![a];
        let mut zs = vec![from];
        for k in 1..=bends {
            let t = k as f64 / (bends + 1) as f64;
            let off = [0; 2].map(|_: i32| (chance.next() - 0.5) * 0.2 * long);
            points.push([0, 1].map(|c| a[c] + (t * f64::from(way[c]) + off[c]) as i32));
            zs.push(from + (t * f64::from(to - from)) as i32);
        }
        points.push(b);
        zs.push(to);
        let edges = points.len() as i32 - 1;
        let mut spans = vec![];
        if (from > 0 || to > 0) && chance.next() < 0.7 {
            spans.extend([span::BRIDGE, 0, 0, edges]);
        }
        if from < 0 && to < 0 {
            spans.extend([span::TUNNEL, 0, 0, edges]);
        }
        if chance.next() < 0.3 {
            let until = 1 + chance.below(edges as usize) as i32;
            spans.extend([span::WIDTH, 30 + (chance.next() * 200.) as i32, 0, until]);
        }
        if chance.next() < 0.1 {
            spans.extend([span::ORDER, chance.pick(&[-1, 1, 2]), 0, edges]);
        }
        let rail = chance.next() < 0.05;
        rows.push(Row {
            layer: 2,
            kind: if rail { 2 } else { 1 },
            parts: vec![Part {
                role: 0,
                pts: points,
            }],
            road: Some(Box::new(Road {
                class: if rail {
                    1
                } else {
                    chance.pick(&[1, 3, 4, 6, 6, 9, 11, 11, 12, 13])
                },
                oneway: chance.next() < 0.3,
                spans,
                ..Road::default()
            })),
            zs: if zs.iter().any(|z| *z != 0) {
                zs
            } else {
                vec![]
            },
            ..Row::default()
        });
    }
    rows
}

/// What a town has beside its ways: houses, a river across it, what its bridges are built as, and the places of
/// some of their supports. Its ways stay as `town` gives them, but some go through a house or under a roof.
fn bridges(seed: u64, ways: &mut [Row]) -> (Vec<Row>, Vec<Row>) {
    let mut chance = Chance(seed + 100);
    let mut more = Chance(seed + 200);
    let area = |layer: i8, height: u16, [x, y, w, h]: [i32; 4]| Row {
        layer,
        height,
        parts: vec![Part {
            role: 0,
            pts: vec![[x, y], [x + w, y], [x + w, y + h], [x, y + h]],
        }],
        ..Row::default()
    };
    let houses = (0..40)
        .map(|_| {
            let [x, y, w, h] = [0.; 4].map(|_| chance.next());
            let at = [x, y].map(|v| (v * 4000.) as i32);
            let size = [60 + (w * 200.) as i32, 60 + (h * 200.) as i32];
            Row {
                kind: more.pick(&[0, 0, 6, 8, 8]),
                source: more.pick(&[1, 2, 3, 4, 4]),
                ..area(
                    1,
                    more.pick(&[30, 60, 80, 80, 120, 200]),
                    [at[0], at[1], size[0], size[1]],
                )
            }
        })
        .collect();
    for row in ways.iter_mut() {
        let edges = row.parts[0].pts.len() as i32 - 1;
        let road = row.road.as_mut().expect("a road");
        if more.next() < 0.3 {
            let from = more.below(edges as usize) as i32;
            let kind = more.pick(&[span::TUNNEL, span::COVERED, span::COVERED]);
            road.spans.extend([kind, 0, from, edges]);
        }
    }
    // trees along some ways, as at a kerb, and some that stand alone
    let mut planted = Chance(seed + 300);
    let mut trees = vec![];
    for row in ways.iter() {
        let [a, b] = [row.parts[0].pts[0], row.parts[0].pts[1]].map(|q| q.map(f64::from));
        let way = [b[0] - a[0], b[1] - a[1]];
        let long = (way[0] * way[0] + way[1] * way[1]).sqrt();
        let [aside, step] = [planted.next() * 180. - 90., 60. + planted.next() * 80.];
        if planted.next() < 0.6 || long < 100. {
            continue;
        }
        for k in 0..(long / step) as i32 {
            let along = f64::from(k) * step / long;
            let across = [-way[1], way[0]].map(|v| v / long * aside);
            trees.push([0, 1].map(|c| (a[c] + along * way[c] + across[c]) as i32));
        }
    }
    trees.extend((0..200).map(|_| [0; 2].map(|_: i32| (planted.next() * 4000.) as i32)));
    let mut after = vec![area(
        3,
        0,
        [-500, 1300 + (chance.next() * 600.) as i32, 5000, 900],
    )];
    after.extend(trees.into_iter().map(|at| Row {
        layer: 6,
        parts: vec![Part {
            role: 0,
            pts: vec![at],
        }],
        ..Row::default()
    }));
    for row in ways {
        let edges = row.parts[0].pts.len() as i32 - 1;
        let road = row.road.as_mut().expect("a road");
        if road.spans.first() != Some(&span::BRIDGE) || chance.next() < 0.2 {
            continue;
        }
        let kind = chance.pick(&[1, 1, 1, 2, 3, 4, 5, 6, 7, 8]);
        road.spans.extend([span::STRUCTURE, kind, 0, edges]);
        if chance.next() < 0.3 {
            // at some shares of its first edge
            let [a, b] = [row.parts[0].pts[0], row.parts[0].pts[1]];
            for k in 1..=1 + chance.below(3) as i32 {
                let at = [0, 1].map(|c| a[c] + (b[c] - a[c]) * k / 5 + 3);
                after.push(Row {
                    layer: 9,
                    kind: rules::SUPPORT_KIND,
                    parts: vec![Part {
                        role: 0,
                        pts: vec![at],
                    }],
                    ..Row::default()
                });
            }
        }
    }
    (houses, after)
}

/// Hills under a town, in points 5 m apart; under every other one so high that the model look draws a mountain.
fn hills(seed: u64) -> Terrain {
    let mut chance = Chance(seed + 1);
    // the middles of some heights and hollows, how far they reach and how high they are
    let tops: Vec<[f64; 4]> = (0..12)
        .map(|_| {
            let [x, y, wide, high] = [0.; 4].map(|_| chance.next());
            [
                500. * x - 50.,
                500. * y - 50.,
                30. + 120. * wide,
                40. * high - 15.,
            ]
        })
        .collect();
    let points = [101, 101];
    let height = |k: usize| {
        let [x, y] = [k % 101, k / 101].map(|n| n as f64 * 5. - 50.);
        let one = |[a, b, wide, high]: &[f64; 4]| {
            let away = ((x - a) * (x - a) + (y - b) * (y - b)).sqrt() / wide;
            high * (1. - away * away).max(0.)
        };
        let foot = if seed.is_multiple_of(2) { 450. } else { 100. };
        ((foot + tops.iter().map(one).sum::<f64>()) * 10.).round() as i32
    };
    Terrain {
        cell: 5.,
        unit: 0.1,
        first: [-10, -10],
        points,
        heights: (0..points[0] * points[1]).map(height).collect(),
        anchors: Default::default(),
    }
}

#[test]
fn made_up_towns_are_joined_as_the_viewer_joins_them() {
    std::thread::scope(|scope| {
        for seed in 1..=6 {
            for on_terrain in [false, true] {
                scope.spawn(move || {
                    let mut ways = town(seed);
                    let (houses, after) = bridges(seed, &mut ways);
                    let rows: Vec<Row> = houses.into_iter().chain(ways).chain(after).collect();
                    let of = |layer: i8| rows.iter().filter(move |row| row.layer == layer);
                    let rings = |layer: i8| of(layer).map(|row| &row.parts[0].pts).collect::<Vec<_>>();
                    let terrain = on_terrain.then(|| hills(seed));
                    let line = |row: &Row| {
                        let road = row.road.as_ref().expect("a road");
                        json!({
                            "kind": row.kind, "class": road.class, "oneway": road.oneway,
                            "spans": road.spans, "zs": row.zs, "points": row.parts[0].pts,
                        })
                    };
                    let house = |row: &Row| {
                        json!({
                            "kind": row.kind, "source": row.source, "height": row.height,
                            "ring": row.parts[0].pts,
                        })
                    };
                    let grid = |t: &Terrain| {
                        json!({
                            "header": {"cell_m": t.cell, "height_unit_m": t.unit, "first_point": t.first},
                            "pointsX": t.points[0], "pointsY": t.points[1], "heights": t.heights,
                        })
                    };
                    let map = json!({
                        "unit": 0.1,
                        "lines": of(2).map(line).collect::<Vec<_>>(),
                        "houses": of(1).map(house).collect::<Vec<_>>(),
                        "water": rings(3),
                        "supports": of(9).map(|row| row.parts[0].pts[0]).collect::<Vec<_>>(),
                        "trees": of(6).map(|row| row.parts[0].pts[0]).collect::<Vec<_>>(),
                        "terrain": terrain.as_ref().map(grid),
                    });
                    let name = format!("town-{seed}-{on_terrain}.json");
                    let file = Path::new(env!("CARGO_TARGET_TMPDIR")).join(&name);
                    std::fs::write(&file, map.to_string()).expect("a file for the viewer");
                    let header = json!({"unit_m": 0.1, "extent_m": [0, 0, 400, 400]});
                    let city = City::of_rows(header, rows, terrain).expect("a map");
                    if let Some(said) = beside_the_viewer(&name, &city, [Some(&file), None]) {
                        println!("{said}");
                    }
                });
            }
        }
    });
}
