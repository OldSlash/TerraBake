//! What the bake repairs in the data of a whole map before its file is written, once, so that nothing that draws the map
//! has to: the widths and places of streets and decks (`street_widths`, `road_room`), what stands over a street or ends
//! under a deck and the mouths of passages (`openings`), and the mapped trees that stand on what is paved, in a house or in
//! water (`trees`).
//!
//! The rows are those of the file, in its order and its units. Where a line is moved its vertices keep the places of
//! the data, by which lines meet, and it keeps the widths these state, by which one is chosen to go on there and the ground is made
//! level: spans of their own hold what is corrected (`rules::span`), and `road_room::corrected` reads them.
use crate::{
    Cancel, City, deck_widths,
    decks::Thickness,
    drape::Ground,
    net::{Net, State, round},
    openings,
    road_room::{self, Moves},
    roads::{Roads, looks},
    rules::span,
    shifts::Shift,
    street_widths,
    trees::{self, Paved},
};
use anyhow::{Context, Result};
use serde_json::{Value, json};
use terrabake_reader::{ENHANCEMENT, OVER_HALL, OVER_WAY, Row};

/// How many things were corrected, for the report of a bake.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Counts {
    /// Lines with other widths than the data state, and those with another place.
    pub widened: usize,
    pub moved: usize,
    /// Houses with another foot or top, stations among them, and mouths of passages.
    pub houses: usize,
    pub halls: usize,
    pub mouths: usize,
    /// Trees set beside where they are mapped, and those without room.
    pub trees_moved: usize,
    pub trees_left_out: usize,
}
impl Counts {
    pub fn report(&self) -> Value {
        json!({
            "lines_with_other_widths": self.widened,
            "lines_moved": self.moved,
            "houses_with_other_heights": self.houses,
            "stations_over_streets": self.halls,
            "mouths_of_passages": self.mouths,
            "trees_moved": self.trees_moved,
            "trees_left_out": self.trees_left_out,
        })
    }
}

/// Corrects the rows of a map, in file order, and notes it in its header. Trees that find no room are left out; a moved one
/// keeps its place in the order. The result does not depend on `threads`.
///
/// # Errors
///
/// Where the header has no place, unit or extent, the rows are not in the order of their layers, a place is beyond 32 bits, or
/// once `cancel` is set.
pub fn correct(
    header: &mut Value,
    rows: Vec<Row>,
    threads: usize,
    cancel: &Cancel,
) -> Result<(Vec<Row>, Counts)> {
    let mut city = City::of_rows(header.clone(), rows, None)?;
    city.threads = threads.max(1);
    let net = Net::new(&city);
    let Thickness { deck, light } = Thickness::new(&city);
    let found = openings::Corrected::new(&city, &net, [deck, light]);
    cancel.check()?;
    let sides = street_widths::street_widths(&net, &city);
    cancel.check()?;
    let (given, added) = road_room::with_points(&net);
    let planted = trees::places(&city);
    let mut even = given.clone();
    road_room::even_decks(&mut even, deck_widths::Lanes::of(header));
    let (mut room, moves) = road_room::fitted(even, &sides, &planted, city.threads, cancel)?;
    let mut standing = vec![];
    if !planted.is_empty() {
        let ground = Ground::new(&city);
        let looks = looks(highest(&city));
        let nets = [net.clone(), room];
        let roads = Roads::joined(nets, &added, &[], looks, &ground, city.threads, cancel)?;
        standing = trees::standing(&city, &roads, &Paved::new(&roads), cancel)?;
        room = roads.net;
    }

    let mut counts = Counts {
        houses: found.houses.len(),
        halls: found.halls.len(),
        mouths: found.mouths.len(),
        ..Counts::default()
    };
    // of every row of the segments its line
    let mut lines = vec![usize::MAX; net.lines.len()];
    for (k, line) in net.lines.iter().enumerate() {
        lines[line.number] = k;
    }
    let mut mouths: Vec<Vec<i32>> = vec![vec![]; city.layer("buildings").count()];
    for mouth in &found.mouths {
        let row = city.layer("buildings").nth(mouth.house);
        let from = row.and_then(|row| row.points().next());
        let from = from.context("a mouth in a house without a corner")?;
        mouths[mouth.house].extend(mouth.stored(&city, from)?);
    }
    let moves = by_line(&room, moves);
    let mut numbers = [0; 3];
    let mut out = Vec::with_capacity(city.rows.len());
    let mut next = |k: usize| {
        numbers[k] += 1;
        numbers[k] - 1
    };
    for mut row in std::mem::take(&mut city.rows) {
        match row.name() {
            "buildings" => {
                let number = next(0);
                if let Some(&[foot, top]) = found.houses.get(&number) {
                    (row.min, row.height) = (foot, top);
                    row.over = match found.halls.contains(&number) {
                        true => OVER_HALL,
                        false => OVER_WAY,
                    };
                }
                row.mouths = std::mem::take(&mut mouths[number]);
            }
            "segments" => {
                let k = lines[next(1)];
                let [widened, moved] = line(&mut row, [&given, &room], k, &moves[k])?;
                counts.widened += usize::from(widened);
                counts.moved += usize::from(moved);
            }
            "trees" => {
                let first = row.parts.first_mut().and_then(|part| part.pts.first_mut());
                let at = first.context("a tree without a place")?;
                let Some(place) = standing[next(2)] else {
                    counts.trees_left_out += 1;
                    continue;
                };
                if place != *at {
                    row.mapped = Some([at[0] - place[0], at[1] - place[1]]);
                    *at = place;
                    counts.trees_moved += 1;
                }
            }
            _ => {}
        }
        out.push(row);
    }
    header[ENHANCEMENT] = true.into();
    Ok((out, counts))
}

/// How a line was moved: its shifts, and how far some of its vertices lie from there (`Moves`).
type LineMoves = (Vec<Shift>, Vec<(usize, [f64; 2])>);

/// How each line of a net was moved.
fn by_line(net: &Net, moves: Moves) -> Vec<LineMoves> {
    let line = |v: usize| net.lines.partition_point(|line| line.vertices.end <= v);
    let own = moves.shifts.into_iter().map(|own| (own, vec![]));
    let mut out: Vec<LineMoves> = own.collect();
    for (v, off) in moves.apart {
        out[line(v)].1.push((v, off));
    }
    out
}

/// The highest land the data name, in metres above the sea, for the bake has no terrain; 0 where they name none.
fn highest(city: &City) -> f64 {
    let points = city.layer("terrain_points");
    let named = points.filter_map(|row| row.zs.first());
    named.fold(0., |most, z| most.max(f64::from(*z) / 10.))
}

/// Adds what was corrected of line `k` to the spans of its row, which stay as the data have them: `given` is the net before with
/// the long edges of its decks divided, `room` the same corrected, `moves` how the line was moved. A range from 0 to 0 stands for the
/// whole line. Whether it has other widths, and whether it was moved.
fn line(row: &mut Row, [given, room]: [&Net; 2], k: usize, moves: &LineMoves) -> Result<[bool; 2]> {
    let line = &room.lines[k];
    let first = line.vertices.start;
    let count = line.vertices.len() - 1;
    let spans = &mut row
        .road
        .as_mut()
        .context("a segment without its road")?
        .spans;
    let range = |from: usize, to: usize| match (from, to) {
        (0, to) if to == count => [0, 0],
        (from, to) => [from, to].map(|v| v as i32),
    };
    let edges = |net: &Net, of: fn(&State) -> i32| -> Vec<i32> {
        let own = &net.edges[first..first + count];
        own.iter().map(of).collect()
    };
    let width = |edge: &State| round(edge.width * 10.) as i32;
    let (now, before) = (edges(room, width), edges(given, width));
    let others = now.iter().zip(&before);
    let widths: Vec<i32> = others.map(|(a, b)| if a == b { 0 } else { *a }).collect();
    let widened = widths.iter().any(|w| *w > 0);
    for (kind, list) in [
        (span::BESIDE, edges(room, |edge| edge.joined.into())),
        (span::CORRECTED, widths),
    ] {
        let mut from = 0;
        for run in list.chunk_by(|a, b| a == b) {
            let to = from + run.len();
            if run[0] > 0 {
                let [a, b] = range(from, to);
                spans.extend([kind, run[0], a, b]);
            }
            from = to;
        }
    }
    let (shifts, apart) = moves;
    let moved = !(shifts.is_empty() && apart.is_empty());
    for own in shifts {
        let at = if shifts.len() == 1 {
            range(own.from, own.to)
        } else {
            [own.from, own.to].map(|v| v as i32)
        };
        spans.extend([span::SHIFT, fine(own.by), at[0], at[1]]);
    }
    // the first vertex by itself, which alone would stand for the whole line
    if matches!(shifts[..], [Shift { to: 0, .. }]) {
        spans.extend([span::SHIFT, 0, 1, 1]);
    }
    for (v, off) in apart {
        let at = (v - first) as i32;
        for (kind, off) in [span::EAST, span::NORTH].into_iter().zip(off) {
            spans.extend([kind, fine(off * room.unit), at, at]);
        }
    }
    Ok([widened, moved])
}

fn fine(metres: f64) -> i32 {
    round(metres / span::FINE_M) as i32
}
