//! The roads and rails of a map with what is decided where they meet, cut as all the looks of the viewer need
//! it.
use crate::{
    Cancel, City, breaks, deck_ground,
    decks::Thickness,
    drape::Ground,
    goes_on::goes_on,
    joints::{Look, Table},
    lines::Clearance,
    meets,
    net::Net,
    openings::Openings,
    road_room, rules, street_widths,
};
use anyhow::Result;

/// The roads and rails of a map, joined.
#[derive(Debug)]
pub struct Roads {
    /// The lines with every road as wide as it has room, and how they are joined.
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
        let on = (!ground.flat()).then_some(ground);
        let mut net = Net::new(city);
        let decks = decks(&net);
        let Thickness { deck, light } = Thickness::new(city);
        let openings = Openings::new(city, &net, [deck, light]);
        cancel.check()?;
        let points = meets::points(&net);
        cancel.check()?;
        let goes = goes_on(&net, &points);
        cancel.check()?;
        let sides = street_widths::street_widths(&net, city);
        cancel.check()?;
        let (room, added) = road_room::with_points(&net);
        let points_there = meets::with_added(&points, &net, &room, &added);
        let (mut room, rides) = road_room::fitted(
            room,
            &sides,
            &crate::trees::places(city),
            city.threads,
            cancel,
        )?;
        if on.is_some() {
            let one = deck_ground::bases(&net, ground, &points);
            let one = road_room::on_added(&one, &net, &room, &added);
            road_room::carry(&mut room, &rides, ground, &one);
            net.carry(road_room::without_added(
                room.carried(),
                &net,
                &room,
                &added,
            ));
        }
        let table = breaks::chosen(&net, points, goes, on, city.threads, cancel)?;
        drop(net);
        let mountain = ground.highest() > rules::MOUNTAIN_M;
        let looks = [Look::Natural, Look::Model { mountain }, Look::Stated];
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
            openings,
        })
    }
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
