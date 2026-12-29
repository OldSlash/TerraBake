//! The roads and rails of a map with what is decided where they meet, cut as all the looks of the viewer need
//! it.
use crate::{
    Cancel, City, breaks, deck_ground,
    drape::Ground,
    goes_on::goes_on,
    joints::{Look, Table},
    lines::Clearance,
    meets,
    net::Net,
    openings::Openings,
    road_room::{self, Ride},
    rules,
};
use anyhow::Result;

/// The roads and rails of a map, joined.
#[derive(Debug)]
pub struct Roads {
    /// The lines as they are drawn, and how they are joined.
    pub net: Net,
    pub table: Table,
    /// The looks that share the ribbons on the ground, the plain one last.
    pub looks: [Look; 3],
    /// Where the bridges lie as the file has them, in units and wider by as much as the ridge of one falls
    /// over, which an elevation model may have kept in the ground.
    pub decks: Clearance,
    /// What stays open under the buildings and through them.
    pub openings: Openings,
}

impl Roads {
    /// Joins the roads of a map on its ground.
    ///
    /// # Errors
    ///
    /// Once `cancel` is set.
    pub fn new(city: &City, ground: &Ground, cancel: &Cancel) -> Result<Roads> {
        let net = Net::new(city);
        let (room, added) = match city.corrected {
            true => road_room::with_points(&net),
            false => (net.clone(), vec![vec![]; net.lines.len()]),
        };
        // (by the places and the widths of the data, for a corrected deck reaches over the gap to its walk)
        let rides = match ground.flat() {
            true => vec![],
            false => road_room::rides(&room, city.threads, cancel)?,
        };
        let nets = [net, road_room::corrected(room, city)];
        let looks = looks(ground.highest());
        let mut out = Self::joined(nets, &added, &rides, looks, ground, city.threads, cancel)?;
        out.openings = Openings::new(city);
        Ok(out)
    }

    /// Joins the lines of the first net, which meet where the data have them meet, as they are drawn: as those of the
    /// second one, in which each has its own place and more vertices (`added`, `road_room::with_points`).
    /// `rides`: what the walks of the second lie on (`road_room::rides`). Nothing is open under buildings yet.
    pub(crate) fn joined(
        [mut net, mut room]: [Net; 2],
        added: &[Vec<usize>],
        rides: &[Ride],
        looks: [Look; 3],
        ground: &Ground,
        threads: usize,
        cancel: &Cancel,
    ) -> Result<Roads> {
        let on = (!ground.flat()).then_some(ground);
        let decks = decks(&net);
        let points = meets::points(&net);
        cancel.check()?;
        let goes = goes_on(&net, &points);
        cancel.check()?;
        let points_there = meets::with_added(&points, &net, &room, added);
        if on.is_some() {
            let one = deck_ground::bases(&net, ground, &points);
            let one = road_room::on_added(&one, &net, &room, added);
            road_room::carry(&mut room, rides, ground, &one);
            net.carry(road_room::without_added(room.carried(), &net, &room, added));
        }
        let table = breaks::chosen(&net, points, goes, on, threads, cancel)?;
        drop(net);
        let table = Table {
            points: points_there,
            ..table
        };
        let (table, _) = breaks::without_breaks(&room, table, &looks[..2], on, cancel)?;
        Ok(Roads {
            net: room,
            table,
            looks,
            decks,
            openings: Openings::default(),
        })
    }
}

/// The looks that share the ribbons on the ground, of a map whose highest land lies so many metres high.
pub(crate) fn looks(highest: f64) -> [Look; 3] {
    let mountain = highest > rules::MOUNTAIN_M;
    [Look::Natural, Look::Model { mountain }, Look::Stated]
}

/// So far beside a deck its ridge falls.
const BENEATH_M: f64 = 8.;

fn decks(net: &Net) -> Clearance {
    let mut out = vec![];
    for line in &net.lines {
        for part in &net.parts[line.parts.clone()] {
            for v in part.vertices.start..part.vertices.end.saturating_sub(1) {
                let state = &net.edges[v];
                if state.bridge && !state.hidden() {
                    let half = line.half(state) / net.unit + BENEATH_M / net.unit;
                    out.push((net.units[v], net.units[v + 1], half));
                }
            }
        }
    }
    Clearance::new(out, 500.)
}
