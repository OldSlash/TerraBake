//! The roads and rails of a map with what is decided where they meet: what stands is drawn from the lines
//! as the file has them, and what lies on the ground is cut as all the looks of the viewer need it.
use crate::{
    Cancel, City, breaks,
    drape::Ground,
    goes_on::goes_on,
    joints::{Look, Table},
    meets,
    net::Net,
    road_room, rules,
};
use anyhow::Result;

/// The roads and rails of a map, joined.
#[derive(Debug)]
pub struct Roads {
    /// The lines as the file has them, and how they are joined off the ground.
    pub net: Net,
    pub table: Table,
    /// The lines with every road as wide as it has room, and how they are joined on the ground.
    pub room: Net,
    pub lying: Table,
    /// The looks that share the ribbons on the ground, the plain one last.
    pub looks: [Look; 3],
}

impl Roads {
    /// Joins the roads of a map on its ground.
    ///
    /// # Errors
    ///
    /// Once `cancel` is set.
    pub fn new(city: &City, ground: &Ground, cancel: &Cancel) -> Result<Roads> {
        let on = (!ground.flat()).then_some(ground);
        let net = Net::new(city);
        let points = meets::points(&net);
        cancel.check()?;
        let goes = goes_on(&net, &points);
        cancel.check()?;
        let (room, added) = road_room::with_points(&net);
        let points_there = meets::with_added(&points, &net, &room, &added);
        let room = road_room::fitted(room, city.threads, cancel)?;
        let mut table = breaks::chosen(&net, points, goes, on, city.threads, cancel)?;
        let mountain = ground.highest() > rules::MOUNTAIN_M;
        let looks = [Look::Natural, Look::Model { mountain }, Look::Plain];
        let lying = Table {
            points: points_there,
            ..table.clone()
        };
        let (lying, _) = breaks::without_breaks(&room, lying, &looks[..2], on, cancel)?;
        table.joined.clone_from(&lying.joined);
        Ok(Roads {
            net,
            table,
            room,
            lying,
            looks,
        })
    }
}
