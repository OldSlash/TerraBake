//! Which points are joined. A joint is laid only where the lines have a fault when they are drawn by
//! themselves, and only if it brings none of its own; it is decided once, for every look.
use crate::{
    Cancel,
    drape::Ground,
    goes_on::{ENDS, ENDS_BACK, Goes},
    in_order,
    joints::{Joints, Look, Only, Table},
    meets::Points,
    net::{Net, between},
};
use anyhow::Result;
use std::collections::BTreeSet;

/// What one sees of two decks beside each other, in metres.
const APART_LEAST_M: f64 = 0.35;

/// Why a point that was joined at first is given up.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Given {
    /// An edge leaves the others far behind the point in a look as it is drawn.
    Short,
    /// A stair falls away along its slanted end.
    Falls,
    /// Lines that hang on others would come to stand apart from them elsewhere.
    Apart,
    /// It takes away more than it mends.
    Judged,
}

/// The table of a net as its file has it: where the lines at a point off the ground have a fault and would
/// have none if they were joined, they are.
pub fn chosen(
    net: &Net,
    points: Points,
    goes: Goes,
    ground: Option<&Ground>,
    threads: usize,
    cancel: &Cancel,
) -> Result<Table> {
    let mut table = Table {
        joined: vec![true; points.len()],
        points,
        main: goes.main,
        roles: goes.roles,
        square: goes.square,
        raised: vec![],
    };
    let shares: Vec<&[usize]> = goes.high.chunks(64).collect();
    let better = in_order(&shares, threads, cancel, |share| {
        let mut joints = Joints::new(net, &table, &[Look::Stated], ground, Only::All);
        joints.wary = true;
        Ok(share
            .iter()
            .map(|&point| joints.better(point))
            .collect::<Vec<_>>())
    })?;
    for (&point, better) in goes.high.iter().zip(better.into_iter().flatten()) {
        table.joined[point] = better;
    }
    let raised = goes.high.iter().copied();
    table.raised = raised.filter(|&point| table.joined[point]).collect();
    Ok(table)
}

/// The table without the joints that would break an outer edge in the looks as they are drawn, which move
/// and widen the lines of the file, and without those that take away more than they mend: the lines there
/// stay as they are by themselves. And which these are.
pub fn without_breaks(
    net: &Net,
    mut table: Table,
    looks: &[Look],
    ground: Option<&Ground>,
    cancel: &Cancel,
) -> Result<(Table, Vec<(usize, Given)>)> {
    let mut given = vec![];
    let joints = Joints::new(net, &table, looks, ground, Only::Standing);
    let mut roles = table.roles.clone();
    for &point in &table.raised {
        for (m, bits) in joints.beside_bits(point) {
            roles[m] |= bits;
        }
    }
    // An end that meets a line right where that turns sharply and gets wider or narrower stays square: the
    // line has no corner drawn there that would cover the place.
    let mut square = table.square.clone();
    for point in 0..table.points.len() {
        if joints.turns_and_changes(point) {
            for m in table.points.of(point) {
                if roles[m] & (ENDS | ENDS_BACK) != 0 {
                    square[2 * m..2 * m + 2].fill(true);
                }
            }
        }
    }
    drop(joints);
    (table.roles, table.square) = (roles, square);

    let mut joints = Joints::new(net, &table, looks, ground, Only::Standing);
    let mut joined = table.joined.clone();
    joints.wary = true;
    for &point in &table.raised {
        cancel.check()?;
        let mut members = table.points.of(point);
        // only an end that meets others that go on may be short
        let some = members
            .clone()
            .any(|m| table.roles[m] & (ENDS | ENDS_BACK) != 0);
        if some && !members.all(|m| joints.as_stated(m)) && joints.short(point) {
            joined[point] = false;
            given.push((point, Given::Short));
        }
    }
    for &point in &table.raised {
        if joined[point] && joints.falls(point) {
            joined[point] = false;
            given.push((point, Given::Falls));
        }
    }
    joints.wary = false;
    if ground.is_some() {
        // The ground under the lines that hang on others there. A line that is held at one end lies otherwise
        // at its other: where that takes it away from what it meets there, it stays on its own ground.
        joints.joined.clone_from(&joined);
        hang(&mut joints, &mut given);
        // and every joint that takes more away than it mends is taken back, as it is drawn then
        let mut worse = false;
        for &point in &table.raised {
            cancel.check()?;
            if joints.joined[point] && joints.verdict(point).is_some_and(|told| told.harms()) {
                joints.joined[point] = false;
                given.push((point, Given::Judged));
                worse = true;
            }
        }
        if worse {
            hang(&mut joints, &mut given);
        }
        joined = joints.joined;
    }
    table.raised.retain(|&point| joined[point]);
    table.joined = joined;
    Ok((table, given))
}

/// Gives up points until no line that is held by another one stands farther from what it meets elsewhere than
/// by itself.
fn hang(joints: &mut Joints, given: &mut Vec<(usize, Given)>) {
    for pass in 0..4 {
        let apart = hanging(joints);
        let mut off = 0;
        for point in apart.into_iter().filter(|_| pass < 3) {
            if std::mem::take(&mut joints.joined[point]) {
                given.push((point, Given::Apart));
                off += 1;
            }
        }
        if off == 0 {
            break;
        }
    }
}

/// The points where lines are held that come to stand farther from another one than by themselves at some
/// point off the ground.
fn hanging(joints: &mut Joints) -> BTreeSet<usize> {
    let table = joints.table;
    let points = &table.points;
    joints.hang();
    let mut there = vec![false; joints.net.lines.len()];
    for &point in table.raised.iter().filter(|&&point| joints.joined[point]) {
        for m in points.of(point) {
            there[points.members[m].line] = true;
        }
    }
    let mut held = vec![false; there.len()];
    for line in (0..there.len()).filter(|&line| there[line]) {
        held[line] = !joints.held_of(line).is_empty();
    }
    let mut out = BTreeSet::new();
    for point in 0..points.len() {
        let mut lines = points.of(point).map(|m| points.members[m].line);
        if !lines.clone().any(|line| held[line]) {
            continue;
        }
        let farther = spread(joints, point, true) > spread(joints, point, false) + APART_LEAST_M;
        if !farther {
            continue;
        }
        for line in lines.by_ref().filter(|&line| held[line]) {
            for (v, _) in joints.held_of(line).iter() {
                out.extend(joints.point_at(*v));
            }
        }
    }
    out
}

/// How far the lines off the ground at a point stand from each other, held by others or each by itself.
fn spread(joints: &mut Joints, point: usize, held: bool) -> f64 {
    let (net, points) = (joints.net, &joints.table.points);
    let (mut low, mut high) = (f64::INFINITY, f64::NEG_INFINITY);
    for m in points.of(point) {
        let member = &points.members[m];
        let vertices = net.lines[member.line].vertices.clone();
        let (v, t) = (member.vertex, f64::from(member.along));
        let here = &net.edges[v.min(vertices.end - 2)];
        let before = &net.edges[vertices.start.max(v.saturating_sub(1))];
        if here.hidden() && before.hidden() {
            continue;
        }
        let at = |list: &[f64], v: usize| {
            if t == 0. {
                list[v]
            } else {
                between(list[v], list[v + 1], t)
            }
        };
        let own = at(&net.heights, v);
        if own.abs() < APART_LEAST_M {
            continue;
        }
        let base = if held {
            joints.base_held(member.line)
        } else {
            joints.base_alone(member.line)
        };
        let z = own + base.map_or(0., |base| at(&base, v - vertices.start));
        (low, high) = (low.min(z), high.max(z));
    }
    high - low
}
