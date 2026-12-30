//! How strips and decks are cut where their lines meet.
//!
//! At every meeting point two ways are the ones that go on: a line that has no end there, or two ends
//! that make the straightest way of the highest class. Two ends are cut along the line that halves
//! the angle between them, and the narrower begins as wide as the wider. Every other way is cut where
//! it leaves these two: a little under their edge on the ground, along it up on decks, whose parapets
//! are left out there. So no strip has a notch, and no deck lies twice.
//!
//! The rules and their numbers are the viewer's (`joints.js`), and so is the order of the
//! arithmetic: a decision at a limit falls as it does there.
use crate::{
    drape::Ground,
    goes_on::{BROKEN, HAIRPIN, NONE, NOTCH_M, Out, heading, onward},
    judge::{Judged, Laying, judge},
    lines,
    meets::{Does, Member, Points},
    net::{Mode, Net, P, State, between, half_width, hypot, midway},
    rules,
};
use std::{
    collections::{HashMap, HashSet},
    rc::Rc,
};
use way::{Quad, Way, miter, round_end, vertex};

mod cuts;
pub(crate) mod way;

/// A step one sees, in metres.
const SEEN_M: f64 = 0.15;
/// Metres in one that a line may climb more to meet another.
const CLIMB: f64 = 0.04;
/// And at once, where it leaves the edge of the other.
const RISE_M: f64 = 0.3;
/// Two ends between which a turn opens no wider gap at their edges need no cut: a centimetre shows.
const EVEN_M: f64 = 0.001;
/// So far a strip on the ground reaches in under the one it ends on.
const UNDER_M: f64 = 0.5;
/// Metres in which a wider way comes down by one metre on either side, and the most it takes: farther
/// on it would lie over what stands beside it.
const FLARE: f64 = 2.;
const FLARE_M: f64 = 12.;
/// The same where the width of a road changes on its way, and that of a deck, whose edge stands out in the open.
const EASE: f64 = 4.;
const EASE_M: f64 = 20.;
const DECK_EASE: f64 = 12.;
const DECK_EASE_M: f64 = 40.;
/// A way that comes down by more on either side keeps its ledge, on the ground too.
const DROP_M: f64 = 9.;
/// Half widths an end is cut slanted at the most.
const SLANTS: f64 = 2.5;
/// Half widths an end reaches back behind its point to close the corner beside it; one is enough up to
/// a right angle.
const BEHIND: f64 = 1.2;
/// Widths that differ by less are the same.
pub(crate) const LEAST_M: f64 = 0.05;
/// An end drawn so far over or under what it should meet does not meet it.
const APART_M: f64 = 3.;
/// Two decks so far one over the other are two again.
const STEP_M: f64 = 0.5;
/// A stair that falls by more along a slanted end is not cut so.
const FALL_M: f64 = 0.6;
/// So far from a point where two lines meet the deck of the one is looked for under the edge of the other, and an
/// edge that lies in it by less runs beside it.
const NEAR_M: f64 = 60.;
const INSIDE_M: f64 = 0.3;
/// A railing shorter than this between two stretches without one is none.
const STUB_M: f64 = 2.;
/// So near a joint a line whose width changes is drawn up to what leaves it there.
const FORK_M: f64 = 20.;
/// So far a bend may lie beside the straight side of an end that leaves it out.
const BEND_M: f64 = 0.15;
/// The most a line is followed from its meeting point, on the ground and off it.
const FAR_GROUND_M: f64 = 60.;
const FAR_DECK_M: f64 = 160.;
/// An end cut so much longer than its strip is wide is slanted.
const SLANT: f64 = 1.1;
/// From a slanted end to the first cross-section that is square to the way.
const GUARD_M: f64 = 0.3;
/// And from the inner corner of an end that goes round a turn, which has the height of the middle of the
/// turn: on a slope a cross-section right beside it would stand like a wall.
const ROUND_GUARD_M: f64 = 2.5;
/// Where the outer corner of a turn would stand out beyond half the width of a strip by more, the strip goes
/// round it.
const ROUND_M: f64 = 0.5;
/// The least sine between a street and the road it meets, by which the way under that is reckoned.
const HOLD_SINE: f64 = 0.35;
/// The parts of an end that are looked at between its corners.
const PARTS: [f64; 4] = [0.1, 0.25, 0.5, 0.75];

/// The natural look draws the ballast so far beside a railway.
const BALLAST_M: f64 = 0.9;
/// The model look draws the bed of a railway so much wider than its class, and no road on a mountain
/// narrower than this in metres.
const RAIL_BED: f64 = 1.15;
const TRAIL_M: f64 = 3.;

/// Metres in which a way comes down by `more` on either side.
pub(crate) fn taper(more: f64) -> f64 {
    (FLARE * more).min(FLARE_M)
}
fn ease(more: f64, bridge: bool) -> f64 {
    let [by, most] = if bridge {
        [DECK_EASE, DECK_EASE_M]
    } else {
        [EASE, EASE_M]
    };
    (by * more).min(most)
}

/// The same where one line goes on in another: a deck with nothing else at that point (`alone`) takes longer as far as its
/// first edge goes, up to a bend.
fn comes_down(arm: &Arm, more: f64, alone: bool) -> f64 {
    if alone && arm.mode != Mode::Ground && arm.state.bridge {
        taper(more).max(ease(more, true).min(arm.long))
    } else {
        taper(more)
    }
}

/// More than 0 where two ways go the same way.
fn dot(a: P, b: P) -> f64 {
    a[0] * b[0] + a[1] * b[1]
}

/// More than 0 where `b` turns to the left of `a`.
fn cross(a: P, b: P) -> f64 {
    a[0] * b[1] - a[1] * b[0]
}

/// Whether a strip goes round a turn whose miter is `scale` half widths long.
pub(crate) fn is_round(scale: f64, half: f64) -> bool {
    half * (scale - 1.) > ROUND_M
}

/// Whether two ends on the ground that go on into one another from the direction `p` to `q` go round the
/// turn, as wide as the wider one; `halves`: half the width of either in the looks.
fn goes_round(p: P, q: P, halves: &[P]) -> bool {
    let cosine = dot(p, q);
    let scale = 1. / f64::midpoint(1., cosine).max(1e-6).sqrt();
    cosine < std::f64::consts::FRAC_1_SQRT_2
        && cosine > -HAIRPIN
        && halves.iter().any(|[a, b]| is_round(scale, a.max(*b)))
        && halves.iter().all(|[a, b]| (a - b).abs() <= DROP_M)
}

/// The two corners `w` metres from a place along `m`.
fn corners(at: P, m: P, w: f64) -> [P; 2] {
    [
        [at[0] + w * m[0], at[1] + w * m[1]],
        [at[0] - w * m[0], at[1] - w * m[1]],
    ]
}

/// How wide the viewer's looks draw a line, and where. A point is joined in all of them or in none.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Look {
    /// The plain look: the lines as wide as the net has them.
    Stated,
    /// The natural look, whose beds of rails are wider.
    Natural,
    /// The model look, which draws the trails of a mountain wider.
    Model { mountain: bool },
}
/// The stretches of an edge, those that lie nearer to one another than `STUB_M` made one.
pub(crate) fn without_stubs(mut stretches: Vec<[f64; 2]>) -> Vec<[f64; 2]> {
    stretches.sort_by(|p, q| p[0].total_cmp(&q[0]).then(p[1].total_cmp(&q[1])));
    let mut out: Vec<[f64; 2]> = vec![];
    for [a, b] in stretches {
        match out.last_mut() {
            Some(last) if a <= last[1] + STUB_M => last[1] = last[1].max(b),
            _ => out.push([a, b]),
        }
    }
    out
}

impl Look {
    /// Half the width of an edge of a line.
    pub(crate) fn half(self, net: &Net, line: usize, edge: usize) -> f64 {
        let own = &net.lines[line];
        let state = &net.edges[edge];
        match self {
            Look::Stated => own.half(state),
            Look::Natural if own.rail() => own.half(state) + BALLAST_M,
            Look::Natural => own.half(state),
            Look::Model { mountain } => {
                let width = match own.way.width {
                    width if own.rail() => width * RAIL_BED,
                    width if mountain => width.max(TRAIL_M),
                    width => width,
                };
                half_width(width, state, own.oneway)
            }
        }
    }
}

/// The meeting points with what is decided at them.
#[derive(Clone, Debug, Default)]
pub struct Table {
    pub points: Points,
    /// Of every point the ways that go on.
    pub main: Vec<[Out; 2]>,
    /// Of every member what its ways do there: the bits of `goes_on`, and 8 and 16 where another way
    /// leaves with it on the left and on the right along its line, 32 and 64 against it.
    pub roles: Vec<u8>,
    /// Of every way whether its end stays square.
    pub square: Vec<bool>,
    /// Whether the lines at a point are drawn as joined there.
    pub joined: Vec<bool>,
    /// The joined points off the ground.
    pub raised: Vec<usize>,
}

/// The place and the height of the edge that an end follows (`Corners::border`), so far along its line.
pub(crate) fn on_border(border: &[[f64; 4]], s: f64) -> [f64; 3] {
    let beyond = border.iter().position(|place| place[0] >= s - 1e-6);
    let n = beyond.map_or(border.len() - 1, |n| n.max(1));
    let (a, b) = (border[n - 1], border[n]);
    let long = match b[0] - a[0] {
        0. => 1.,
        long => long,
    };
    let t = ((s - a[0]) / long).clamp(0., 1.);
    [1, 2, 3].map(|k| between(a[k], b[k], t))
}

/// The corners of an end in one look, the left and the right one as one sees them from the point.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Corners {
    pub at: [P; 2],
    /// Those of the way's own width where it begins as wide as the one before.
    pub own: Option<[P; 2]>,
    /// Those of the second cross-section in the same place where it goes round a sharp turn.
    pub turn: Option<[P; 2]>,
    /// Those of the narrow way that goes on from a wide deck.
    pub narrow: Option<[P; 2]>,
    /// How far along the line the corners of an end cut by others lie, and its edges leave them.
    pub s: [f64; 2],
    pub leaves: [f64; 2],
    /// The edge its far side follows: metres along the line, place and height.
    pub border: Vec<[f64; 4]>,
    /// The corners between a bent edge and the end that meets it.
    pub lip: Vec<P>,
}

/// How thick what an end meets is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Cover {
    Slab,
    Light,
    /// Down to the ground.
    Solid,
}

/// How much higher or lower an end lies than its own way, and over which metres it comes to it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Climb {
    pub by: f64,
    pub from: f64,
    pub to: f64,
}

/// How a line is cut at an end.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Cut {
    /// Of every look; those alike share one, by its number in `of`.
    pub looks: Vec<Corners>,
    pub of: Vec<usize>,
    /// Where on its line the end lies, in metres from the point.
    pub from: f64,
    /// Up to where the line's own vertices are left out, but of a deck cut by others (`keep`).
    pub clear: f64,
    pub keep: bool,
    /// A cross-section square to the way stands there.
    pub guard: bool,
    /// The end is not square to the way.
    pub slant: bool,
    /// The heights of a deck's end, with its base.
    pub heights: Option<[f64; 2]>,
    /// The place whose ground the end of a strip takes, and those of its two corners.
    pub rest: Option<P>,
    pub sides: Option<[P; 2]>,
    /// What lies under the way it meets.
    pub cover: Option<Cover>,
    /// It ends over the other as if alone.
    pub closed: bool,
    /// An edge has left the others far behind the point.
    pub short: bool,
    pub climb: Option<Climb>,
    /// Of a deck cut far more slanted than it is wide the side that follows the edge it meets, and the
    /// cross-sections there.
    pub far: Option<usize>,
    pub stops: Option<Vec<f64>>,
    /// The heights of the corners between a bent edge and the end.
    pub lip: Vec<f64>,
    /// Its stretch begins behind the cut.
    pub begun: bool,
}
impl Cut {
    pub fn look(&self, look: usize) -> &Corners {
        &self.looks[self.of[look]]
    }
}

/// Where an edge of what goes on is open for others that come in: from where to where along its way.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Mouth {
    pub out: Out,
    pub side: usize,
    pub from: f64,
    pub to: f64,
}

/// An edge of a line as a strip under others: where it begins, its direction and length, half its width, the heights at its
/// ends, and from where to where it is drawn.
struct Deck {
    from: P,
    way: P,
    long: f64,
    half: f64,
    tops: [f64; 2],
    drawn: [f64; 2],
}
impl Deck {
    /// From where to where, as shares of it, the edge of another line with these ends and heights lies over it and at its height.
    fn over(&self, ends: [P; 2], tops: [f64; 2]) -> Option<[f64; 2]> {
        let [dx, dy] = self.way;
        let [p, q] = ends.map(|[x, y]| {
            let [x, y] = [x - self.from[0], y - self.from[1]];
            [x * dx + y * dy, y * dx - x * dy]
        });
        let [mut t0, mut t1] = [0f64, 1f64];
        for (a, b, [least, most]) in [
            (p[0], q[0], self.drawn),
            (p[1], q[1], [-self.half, self.half]),
        ] {
            let d = b - a;
            if d.abs() < 1e-9 {
                if a < least || a > most {
                    return None;
                }
                continue;
            }
            let [u, v] = [(least - a) / d, (most - a) / d];
            t0 = t0.max(u.min(v));
            t1 = t1.min(u.max(v));
        }
        if t1 - t0 < 1e-6 {
            return None;
        }
        let t = (t0 + t1) / 2.;
        let own =
            self.tops[0] + (p[0] + t * (q[0] - p[0])) / self.long * (self.tops[1] - self.tops[0]);
        let high = tops[0] + t * (tops[1] - tops[0]);
        ((high - own).abs() <= STEP_M).then_some([t0, t1])
    }
}

/// Where the edges of a part, the left and the right one, run within others, and where these are roads or railways.
pub struct Within {
    pub edges: [Vec<[f64; 2]>; 2],
    pub under: [Vec<[f64; 2]>; 2],
}

/// A way out of a point.
#[derive(Clone, Debug)]
pub(crate) struct Arm {
    pub out: Out,
    pub line: usize,
    part: usize,
    back: bool,
    v: usize,
    t: f64,
    edge: usize,
    /// Its line ends here.
    ends: bool,
    pub mode: Mode,
    pub state: State,
    /// Off the ground it is a deck, open below, not a body down to the ground.
    slab: bool,
    from: P,
    pub to: P,
    long: f64,
    /// Half its width in the first look, and whether the others have it as this one does.
    half: f64,
    same: bool,
    cut: Option<Rc<Cut>>,
}
impl Arm {
    fn inside(&self) -> bool {
        self.t != 0.
    }
}

/// The ways out of a point, those that go on and the others, by their numbers in the list.
struct Group {
    arms: Vec<Arm>,
    main: Vec<usize>,
}
impl Group {
    fn sides(&self) -> impl Iterator<Item = usize> + '_ {
        (0..self.arms.len()).filter(|n| !self.main.contains(n))
    }
    fn mains(&self) -> Vec<&Arm> {
        self.main.iter().map(|&n| &self.arms[n]).collect()
    }
}

/// What each look has, those alike once.
struct Looked<T> {
    own: Vec<T>,
    of: Vec<usize>,
}

/// Which lines are asked for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Only {
    All,
    Lying,
    Standing,
}

/// What a line off the ground stands on.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Stands {
    /// A plane at height 0.
    Flat,
    /// The ground under itself.
    Alone,
    /// The same, but where it lies on another line, that one.
    Held,
}

/// The two ends of a line that go on into one another, in one look.
struct Turn {
    /// Half the way between the two, where a look has moved them to the middle of their room.
    apart: f64,
    half: P,
    scale: f64,
    ends: [[P; 2]; 2],
    wide: [P; 2],
    /// The way turns too much for the narrower one to widen.
    sharp: bool,
    /// How far along its way the corners of either lie from the point, its own and those of the wider
    /// one.
    back: Option<[P; 2]>,
}

/// The cuts at the meeting points of a net, worked out when they are asked for.
pub(crate) struct Joints<'a> {
    pub net: &'a Net,
    pub table: &'a Table,
    /// How wide and where each look draws a line; the first is the one the others are carried from.
    looks: Vec<Look>,
    ground: Option<&'a Ground>,
    pub stands: Stands,
    only: Only,
    /// Of `table.joined`, as it is now.
    pub joined: Vec<bool>,
    done: Vec<bool>,
    pub ends: HashMap<Out, Rc<Cut>>,
    open: HashMap<usize, Vec<Mouth>>,
    /// The members on the edge after a vertex.
    on_edge: Option<HashMap<usize, Vec<usize>>>,
    alone: HashMap<usize, Rc<[f64]>>,
    bases: HashMap<usize, Rc<[f64]>>,
    held: HashMap<usize, Rc<[(usize, f64)]>>,
    /// On trial (`better`): a line drawn up to what it meets by so much, from a vertex on by less and
    /// less over its length.
    raise: Option<(usize, f64, usize, f64)>,
    /// While it is judged whether a joint is laid.
    pub wary: bool,
    /// Ways are looked at as far as they are asked for, whatever others do there.
    whole: bool,
    /// The ways out that lie under the surface of a junction (`junctions::paved`), which are not cut to one another.
    pub paved: Option<&'a HashSet<Out>>,
}

const NO_DECK: [bool; 2] = [false; 2];

/// Whether the deck goes on beyond the left and the right edge of an edge of a line, as one goes along it.
fn beyond(state: &State, back: bool) -> [bool; 2] {
    let sides = [state.joined & 5 > 0, state.joined & 10 > 0];
    if back { [sides[1], sides[0]] } else { sides }
}

/// Two ends on the ground so straight and alike that they need no cut.
fn even(a: &Arm, b: &Arm) -> bool {
    a.mode == Mode::Ground
        && b.mode == Mode::Ground
        && a.same
        && b.same
        && (a.half - b.half).abs() <= LEAST_M
        && dot(a.to, b.to) < 0.
        && a.half * cross(a.to, b.to).abs() < EVEN_M
}

/// Whether the square end of a strip lies under a way that is drawn after it, in every look.
fn covered(net: &Net, arm: &Arm, main: &[&Arm]) -> bool {
    let rank = |arm: &Arm| net.lines[arm.line].way.rank;
    arm.same
        && main.iter().all(|by| {
            let after = (by.state.order, rank(by)) > (arm.state.order, rank(arm));
            let wide = arm.half * dot(arm.to, by.to).abs() > by.half - 0.1;
            by.same && by.mode == Mode::Ground && after && !wide
        })
}

/// What lies under an arm; none on the ground.
fn thick(net: &Net, arm: &Arm) -> Option<Cover> {
    if arm.mode != Mode::Raised {
        return None;
    }
    Some(match (arm.slab, net.lines[arm.line].way.light) {
        (false, _) => Cover::Solid,
        (true, false) => Cover::Slab,
        (true, true) => Cover::Light,
    })
}

/// How far a carriageway lies below the walks and rails beside it on one deck.
fn sunk(net: &Net, arm: &Arm) -> f64 {
    sunk_by(&arm.state, &net.lines[arm.line])
}
/// The same of an edge of a line.
pub(crate) fn sunk_by(state: &State, line: &crate::net::Line) -> f64 {
    let road = !line.way.light && !line.rail();
    if state.joined != 0 && state.bridge && road {
        rules::SUNK_M
    } else {
        0.
    }
}

/// Two ends of unequal width that go on into one another at a place, one coming along `from`, one
/// leaving along `to`: the line they are cut on is slanted against the wider one by no more than the
/// narrower one asks for, so that a turn neither throws a corner of the wider one far out nor takes
/// one away.
///
/// Angles are vectors here, their cosine and sine: the functions of angles differ by system.
fn unequal(at: P, from: P, to: P, [wa, wb]: [f64; 2]) -> Turn {
    let (wide, narrow) = (wa.max(wb), wa.min(wb));
    let (cos, sin) = (dot(from, to), cross(from, to));
    let long = hypot(cos, sin);
    let left = sin >= 0.;
    let turn = [cos / long, sin.abs() / long];
    // the tangent of half the turn, limited as a miter is
    let half = if turn[0] >= 0. {
        turn[1] / (1. + turn[0])
    } else {
        (1. - turn[0]) / turn[1]
    };
    let most = (rules::MITER_LIMIT * rules::MITER_LIMIT - 1.).sqrt();
    let reach = narrow * half.min(most);
    // from one angle to a greater one
    let less = |a: P, b: P| [dot(a, b), cross(b, a)];
    // of the line against the wider way's cross-section: only so far that the narrower one, as it comes
    // to it, does not stand out beside it, or the wider one would lose a corner that nothing else
    // covers
    let share = narrow / wide;
    let need = match less(turn, [share, (1. - share * share).sqrt()]) {
        need if need[1] > 0. => need,
        _ => [1., 0.],
    };
    let tilt = {
        let long = hypot(wide, reach);
        [wide / long, reach / long]
    };
    let lean = if cross(tilt, need) > 0. { tilt } else { need };
    let [dx, dy] = if wa > wb { from } else { to };
    let sine = if left == (wa > wb) { lean[1] } else { -lean[1] };
    let along = [dx * lean[0] - dy * sine, dx * sine + dy * lean[0]];
    let pair = |[x, y]: P, w: f64| {
        [
            [at[0] - w * y, at[1] + w * x],
            [at[0] + w * y, at[1] - w * x],
        ]
    };
    // between the line and the narrower way's cross-section
    let rest = less(turn, lean);
    let outer = pair(along, wide / lean[0]);
    // nearly along the line the narrower one just begins, half of it on the wider one; not where it is
    // `SLANTS` times as narrow, as a walk beside a lane is, for which the two are equal but for the last bit
    let beside = rest[0] < 1. / SLANTS - 1e-12;
    let inner = if beside {
        pair(if wa > wb { to } else { from }, narrow)
    } else {
        pair(along, narrow / rest[0])
    };
    let own = if beside {
        0.
    } else {
        narrow * (rest[1] / rest[0])
    };
    let behind = wide * (lean[1] / lean[0]);
    let across = if rest[0] > 0. { rest[1] } else { 1. };
    let (big, small) = ([behind, behind], [own, wide / lean[0] * across]);
    let order = |a, b| if wa > wb { [a, b] } else { [b, a] };
    Turn {
        apart: 0.,
        half: [wa, wb],
        scale: 1.,
        ends: if wa > wb {
            [outer, inner]
        } else {
            [inner, outer]
        },
        wide: outer,
        sharp: rest[0] < std::f64::consts::FRAC_1_SQRT_2,
        back: Some(order(big, small)),
    }
}

/// How far along it the edge of an arm, `side` metres to its left, crosses that of another one, `wide`
/// metres from its middle on this side; how far along the other, and the sine between them. None where
/// they run nearly along one another.
fn across(arm: &Arm, by: &Arm, side: f64, wide: f64) -> Option<(f64, f64, f64)> {
    let sine = by.to[0] * arm.to[1] - by.to[1] * arm.to[0];
    if sine.abs() < 0.2 {
        return None;
    }
    let cosine = by.to[0] * arm.to[0] + by.to[1] * arm.to[1];
    let (x, y) = (arm.from[0] - by.from[0], arm.from[1] - by.from[1]);
    let s = (sine.signum() * wide - (by.to[0] * y - by.to[1] * x) - side * cosine) / sine;
    let u = by.to[0] * x + by.to[1] * y - side * sine + s * cosine;
    Some((s, u, sine.abs()))
}

/// An end that goes round a turn at a place, where the direction `p` turns into its own `q`; `pairs`: half its own
/// width and that of the other end in the looks; `room`: how much of so long a way it may take to come to its
/// own width.
fn rounded(at: P, p: P, q: P, pairs: &[P], room: impl Fn(f64) -> f64) -> Option<Cut> {
    let m = miter(p, q);
    let most = pairs.iter().flatten().fold(0f64, |a, b| a.max(*b));
    let lean = most * (m[0] * m[0] + m[1] * m[1] - 1.).max(0.).sqrt();
    let more = pairs.iter().map(|[own, other]| other - own);
    let more = more.fold(f64::NEG_INFINITY, f64::max);
    let down = if more > LEAST_M { taper(more) } else { 0. };
    let clear = room(lean + down.max(ROUND_GUARD_M));
    if clear < lean + GUARD_M - LEAST_M {
        return None;
    }
    let looks = pairs.iter().map(|[own, other]| {
        let (corners, beside) = round_end(at, p, q, own.max(*other));
        Corners {
            at: corners,
            turn: Some(beside),
            ..Corners::default()
        }
    });
    Some(Cut {
        looks: looks.collect(),
        of: (0..pairs.len()).collect(),
        clear,
        guard: true,
        slant: true,
        ..Cut::default()
    })
}

/// An end on the ground where the stretch before is as wide or narrower: along the line that halves the turn,
/// as the other one has it, or a slit opens on its outer side; none where it hardly turns.
fn seam(at: P, p: P, q: P, pairs: &[P]) -> Option<Cut> {
    let most = pairs.iter().fold(0f64, |most, [own, _]| most.max(*own));
    if most * cross(p, q).abs() < EVEN_M {
        return None;
    }
    let m = miter(p, q);
    let looks = pairs.iter().map(|[own, _]| Corners {
        at: corners(at, m, *own),
        ..Corners::default()
    });
    Some(Cut {
        looks: looks.collect(),
        of: (0..pairs.len()).collect(),
        ..Cut::default()
    })
}

impl<'a> Joints<'a> {
    pub fn new(
        net: &'a Net,
        table: &'a Table,
        looks: &[Look],
        ground: Option<&'a Ground>,
        only: Only,
    ) -> Joints<'a> {
        Joints {
            net,
            table,
            looks: looks.to_vec(),
            ground,
            stands: if ground.is_some() {
                Stands::Alone
            } else {
                Stands::Flat
            },
            only,
            joined: table.joined.clone(),
            done: vec![false; table.points.len()],
            ends: HashMap::new(),
            open: HashMap::new(),
            on_edge: None,
            alone: HashMap::new(),
            bases: HashMap::new(),
            held: HashMap::new(),
            raise: None,
            wary: false,
            whole: false,
            paved: None,
        }
    }

    /// Whether the end of an arm on the ground lies under the surface of a junction.
    fn lies_under(&self, arm: &Arm) -> bool {
        arm.mode == Mode::Ground && self.paved.is_some_and(|paved| paved.contains(&arm.out))
    }

    fn member(&self, m: usize) -> &'a Member {
        &self.table.points.members[m]
    }

    /// The member that lies at a vertex.
    fn member_at(&self, v: usize) -> Option<usize> {
        self.table.points.member_at(v)
    }

    /// The point of a member.
    fn point_of(&self, m: usize) -> usize {
        self.table.points.point_of(m)
    }

    /// The point a vertex lies at.
    pub fn point_at(&self, v: usize) -> Option<usize> {
        self.member_at(v).map(|m| self.point_of(m))
    }

    fn role(&self, m: usize) -> u8 {
        self.table.roles[m]
    }

    /// Whether a line off the ground that has no end at this vertex is cut there by another one that
    /// goes on.
    pub fn broken_at(&self, v: usize) -> bool {
        self.member_at(v)
            .is_some_and(|m| self.joined[self.point_of(m)] && self.role(m) & BROKEN != 0)
    }

    // ---- what is asked for

    /// The cut of the line that leaves the vertex with its own direction or against it: none where its
    /// end is square, as it is where nothing meets it.
    pub fn cut(&mut self, v: usize, back: bool) -> Option<Rc<Cut>> {
        let m = self.member_at(v)?;
        self.cut_at(self.point_of(m));
        self.ends.get(&(2 * m + usize::from(back))).cloned()
    }

    /// Of an end that begins square under the ways that go on, on terrain: the places on these that its two
    /// corners lie by, as those of a cut end, and how far along it these reach; none of one that goes on
    /// itself.
    pub fn leans_on(&self, v: usize, back: bool) -> Option<([P; 2], f64)> {
        let m = self.member_at(v)?;
        let out = 2 * m + usize::from(back);
        let group = self.group(self.point_of(m))?;
        let main = group.mains();
        let arm = group.arms.iter().find(|arm| arm.out == out)?;
        let first = main.first()?;
        let ground = |arm: &&Arm| arm.mode == Mode::Ground;
        if !arm.ends || !ground(&arm) || !main.iter().all(ground) {
            return None;
        }
        if main.iter().any(|by| by.out == out) {
            return None;
        }
        let stated = |arm: &Arm| Look::Stated.half(self.net, arm.line, arm.edge);
        let w = stated(arm);
        let sides = [w, -w].map(|side| {
            let off = [-side * arm.to[1], side * arm.to[0]];
            let on = main.iter().find(|by| dot(off, by.to) > 0.);
            on.map_or(arm.from, |by| {
                let s = dot(off, by.to).min(by.long);
                [0, 1].map(|k| arm.from[k] + s * by.to[k])
            })
        });
        let sine = cross(arm.to, first.to).abs().max(HOLD_SINE);
        Some((sides, (stated(first) / sine).min(FLARE_M)))
    }

    /// The end of a stretch at a vertex of its own line, `back` as one goes from there into it, where the
    /// stretch before is wider: it begins as wide, within `room` metres. None where it is not. `raised`: of a
    /// deck. Where the stretch before is a deck and this lies on the ground it begins as narrow as well: a deck is as wide
    /// as it is up to its end.
    pub fn inner(&self, line: usize, v: usize, back: bool, room: f64, raised: bool) -> Option<Cut> {
        let net = self.net;
        // where a deck begins a parapet does, which would stand slanted there, a stub that nothing goes
        // on from
        let (own, other) = if back { (v - 1, v) } else { (v, v - 1) };
        let decks = [own, other].map(|edge| net.edges[edge].bridge);
        if decks == [true, false] {
            return None;
        }
        let halves = |edge| {
            self.looks
                .iter()
                .map(move |look| look.half(net, line, edge))
        };
        let pairs: Vec<P> = halves(own)
            .zip(halves(other))
            .map(|(a, b)| [a, b])
            .collect();
        let more = pairs
            .iter()
            .map(|[w, other]| other - w)
            .fold(f64::NEG_INFINITY, f64::max);
        let mut at = [v - 1, v, v + 1].map(|v| net.places[v]);
        if back {
            at.reverse();
        }
        let [a, b, c] = at;
        let way = |a: P, b: P| {
            let way = [b[0] - a[0], b[1] - a[1]];
            let long = match hypot(way[0], way[1]) {
                0. => 1.,
                long => long,
            };
            way.map(|v| v / long)
        };
        let (p, q) = (way(a, b), way(b, c));
        if self.turns(v) {
            // on the ground both go round the turn as wide as the wider one
            if raised || more.abs() > DROP_M || !goes_round(p, q, &pairs) {
                return None;
            }
            let room = |long: f64| self.straight(line, v, back, long.min(room));
            return rounded(b, p, q, &pairs, room);
        }
        let less = if decks == [false, true] {
            pairs
                .iter()
                .map(|[w, other]| w - other)
                .fold(f64::NEG_INFINITY, f64::max)
        } else {
            0.
        };
        let narrows = more <= LEAST_M && less > LEAST_M && less <= DROP_M;
        if !narrows && (more <= LEAST_M || more > DROP_M) {
            return if raised { None } else { seam(b, p, q, &pairs) };
        }
        let beside = if narrows {
            NO_DECK
        } else {
            self.beside(line, v, back)
        };
        if beside == [true; 2] {
            return None;
        }
        let widest = pairs
            .iter()
            .flatten()
            .fold(f64::NEG_INFINITY, |a, b| a.max(*b));
        let lean = self.leans(v, widest);
        let over = ease(if narrows { less } else { more }, decks[0]);
        let clear = self.straight(line, v, back, over.max(lean).min(room));
        // no room for a square cross-section beyond the seam: the two would cross
        if clear < lean - LEAST_M {
            return None;
        }
        let ends = pairs.iter().map(|[own, other]| {
            let m = miter(p, q);
            if narrows {
                return Corners {
                    at: corners(b, m, own.min(*other)),
                    ..Corners::default()
                };
            }
            let (wide, own) = (corners(b, m, own.max(*other)), corners(b, m, *own));
            Corners {
                at: [0, 1].map(|k| if beside[k] { own[k] } else { wide[k] }),
                own: Some(own),
                ..Corners::default()
            }
        });
        Some(Cut {
            looks: ends.collect(),
            of: (0..self.looks.len()).collect(),
            clear,
            guard: true,
            ..Cut::default()
        })
    }

    /// The ways of a line before and after a vertex of its own, in units.
    fn turn_at(&self, v: usize) -> (P, P) {
        let [a, b, c] = [v - 1, v, v + 1].map(|v| self.net.units[v]);
        ([b[0] - a[0], b[1] - a[1]], [c[0] - b[0], c[1] - b[1]])
    }

    /// Whether a line turns so much at a vertex of its own that a wider beginning there would throw a
    /// corner out.
    fn turns(&self, v: usize) -> bool {
        let (a, b) = self.turn_at(v);
        dot(a, b) < std::f64::consts::FRAC_1_SQRT_2 * hypot(a[0], a[1]) * hypot(b[0], b[1])
    }

    /// How far along a line, `w` metres wide on either side, the seam at a vertex where it turns leans
    /// over it, and a little more: the first cross-section that is square to it stands beyond that.
    fn leans(&self, v: usize, w: f64) -> f64 {
        let (a, b) = self.turn_at(v);
        let long = match hypot(a[0], a[1]) * hypot(b[0], b[1]) {
            0. => 1.,
            long => long,
        };
        let cosine = dot(a, b) / long;
        let lean = w * ((1. - cosine).max(0.) / (1. + cosine).max(0.01)).sqrt();
        if lean > LEAST_M { lean + GUARD_M } else { 0. }
    }

    /// How far a line may be drawn straight on from a vertex, `long` metres at the most: to its first bend
    /// that would be left out.
    fn straight(&self, line: usize, v: usize, back: bool, long: f64) -> f64 {
        let net = self.net;
        let next = |n: usize| if back { n - 1 } else { n + 1 };
        let edge = |n: usize| {
            net.edge(line, if back { n.wrapping_sub(1) } else { n })
                .is_some()
        };
        let step = |n: usize| {
            let (a, b) = (net.units[n], net.units[next(n)]);
            hypot(b[0] - a[0], b[1] - a[1]) * net.unit
        };
        let mut passed = vec![v];
        let mut s = 0.;
        while edge(passed[passed.len() - 1]) {
            let to = passed[passed.len() - 1];
            let on = s + step(to);
            if on >= long - LEAST_M {
                break;
            }
            s = on;
            passed.push(next(to));
        }
        // back from the last vertex before that, until none lies beside the way there
        let mut end = long;
        while passed.len() > 1 {
            let to = passed[passed.len() - 1];
            let [ax, ay] = net.places[v];
            let on = if edge(to) {
                let long = match step(to) {
                    0. => 1.,
                    long => long,
                };
                ((end - s) / long).min(1.)
            } else {
                0.
            };
            let b = net.places[to];
            let c = if on != 0. { net.places[next(to)] } else { b };
            let dx = b[0] - ax + on * (c[0] - b[0]);
            let dy = b[1] - ay + on * (c[1] - b[1]);
            let long = match hypot(dx, dy) {
                0. => 1.,
                long => long,
            };
            let beside = passed[1..].iter().any(|&n| {
                let [x, y] = net.places[n];
                ((x - ax) * dy - (y - ay) * dx).abs() / long > BEND_M
            });
            if !beside {
                return end;
            }
            end = s;
            passed.pop();
            s -= step(passed[passed.len() - 1]);
        }
        long.min(step(v))
    }

    /// On which sides of a line that goes out from a joint another one leaves with it.
    fn leaves_at(&self, point: usize, line: usize, back: bool) -> [bool; 2] {
        let own = self.table.points.of(point);
        let bits = own
            .filter(|m| self.member(*m).line == line)
            .fold(0, |bits, m| bits | self.role(m));
        let bits = bits >> if back { 5 } else { 3 };
        [bits & 1 > 0, bits & 2 > 0]
    }

    /// The same of every member of a point as bits of its role.
    pub fn beside_bits(&self, point: usize) -> Vec<(usize, u8)> {
        let Some(group) = self.group(point) else {
            return vec![];
        };
        let mut out = vec![];
        for own in &group.arms {
            for arm in &group.arms {
                if arm.out != own.out && dot(arm.to, own.to) > 0.5 {
                    let bit = if own.back { 32 } else { 8 };
                    let right = u8::from(cross(own.to, arm.to) <= 0.);
                    out.push((own.out / 2, bit << right));
                }
            }
        }
        out
    }

    /// On which sides a stretch that begins at a vertex of its own line begins no wider than it is: where
    /// another deck goes on beside it, which is as near as the stretch is wide. By a joint it is wider all
    /// the same, up to what leaves the line there.
    fn beside(&self, line: usize, v: usize, back: bool) -> [bool; 2] {
        let net = self.net;
        let (own, before) = if back { (v - 1, v) } else { (v, v - 1) };
        // (on the ground before a deck what that has beside it is a walk or rails, over which the road would come)
        if !net.edges[own].bridge && net.edges[before].bridge {
            return beyond(&net.edges[before], back);
        }
        let sides = beyond(&net.edges[own], back);
        if sides == NO_DECK {
            return NO_DECK;
        }
        for against in [false, true] {
            let mut s = 0.;
            let mut n = v;
            while s <= FORK_M {
                if let Some(point) = self.point_at(n).filter(|k| self.joined[*k]) {
                    // what leaves it with the line on the way from there to here, or on from here
                    let out = if n == v { back } else { !against };
                    let leaves = self.leaves_at(point, line, out);
                    return [0, 1]
                        .map(|k| sides[k] && !leaves[if out == back { k } else { 1 - k }]);
                }
                let edge = if against { n.wrapping_sub(1) } else { n };
                if net.edge(line, edge).is_none() {
                    break; // the end of the line
                }
                let on = if against { n - 1 } else { n + 1 };
                let (a, b) = (net.units[n], net.units[on]);
                s += hypot(b[0] - a[0], b[1] - a[1]) * net.unit;
                n = on;
            }
        }
        sides
    }

    /// Whether nothing open goes on from a vertex, so that a trench which ends there runs into a tunnel.
    pub fn only_tunnel(&self, v: usize) -> bool {
        let point = self.point_at(v).filter(|k| self.joined[*k]);
        point.is_none_or(|k| self.group(k).is_none_or(|group| group.arms.len() < 2))
    }

    /// Where the edges of a part of a line are open on the left and on the right: from where to where in
    /// metres along it.
    pub fn mouths(&mut self, line: usize, part: usize) -> [Vec<[f64; 2]>; 2] {
        let net = self.net;
        let (first, last) = (net.parts[part].first(), net.parts[part].last());
        let mut out = [vec![], vec![]];
        let mut at = 0.;
        for v in first..=last {
            if let Some(point) = self.point_at(v) {
                self.mouths_of(point, line, at, &mut out);
            }
            if v == last {
                break;
            }
            let [a, b] = [v, v + 1].map(|v| net.places[v]);
            let long = hypot(b[0] - a[0], b[1] - a[1]);
            for m in self.members_on(v) {
                let along = f64::from(self.member(m).along);
                let point = self.point_of(m);
                self.mouths_of(point, line, at + along * long, &mut out);
            }
            at += long;
        }
        out
    }

    fn mouths_of(&mut self, point: usize, line: usize, at: f64, out: &mut [Vec<[f64; 2]>; 2]) {
        self.cut_at(point);
        for mouth in self.open.get(&point).into_iter().flatten() {
            if self.member(mouth.out / 2).line == line {
                let back = mouth.out % 2 == 1;
                let side = if back { 1 - mouth.side } else { mouth.side };
                out[side].push(if back {
                    [at - mouth.to, at - mouth.from]
                } else {
                    [at + mouth.from, at + mouth.to]
                });
            }
        }
    }

    /// Where the edges of a part run within another line that meets it, at its height: as `mouths`, no stub between two. A parapet there
    /// would stand across the way or in the middle of one deck. Only near the point where the two meet: two decks that
    /// run on side by side farther out are two bridges, however close they lie.
    pub fn within(&mut self, line: usize, part: usize) -> Within {
        let net = self.net;
        let (first, last) = (net.parts[part].first(), net.parts[part].last());
        let mut at = vec![0.];
        for ends in net.places[first..=last].windows(2) {
            let long = hypot(ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]);
            at.push(at[at.len() - 1] + long);
        }
        let mut meets = vec![];
        for v in first..=last {
            let here = at[v - first];
            if let Some(point) = self.point_at(v) {
                meets.push((point, here, v == first || v == last));
            }
            if v < last {
                for m in self.members_on(v) {
                    let along = f64::from(self.member(m).along);
                    let here = here + along * (at[v - first + 1] - here);
                    meets.push((self.point_of(m), here, false));
                }
            }
        }
        let mut out = [vec![], vec![]];
        let mut under = [vec![], vec![]];
        let mut own = None;
        for (point, here, end) in meets {
            let members = self.table.points.of(point);
            for m in members {
                let other = self.member(m);
                // (two ends that are cut into one another lie nowhere twice)
                if other.line == line || (end && other.does != Does::Through && self.joined[point])
                {
                    continue;
                }
                let strips = self.strips_from(other);
                if strips.is_empty() {
                    continue;
                }
                let (miters, base) = own.get_or_insert_with(|| {
                    let miters = lines::miters(&net.places[first..=last]);
                    (miters, self.base(line))
                });
                let start = net.lines[line].vertices.start;
                let high =
                    |v: usize| net.heights[v] + base.as_ref().map_or(0., |base| base[v - start]);
                for strip in &strips {
                    for i in 0..last - first {
                        let edge = first + i;
                        let ends = [at[i], at[i + 1]];
                        if ends[1] < here - NEAR_M
                            || ends[0] > here + NEAR_M
                            || ends[1] - ends[0] < 0.05
                            || !net.edges[edge].bridge
                        {
                            continue;
                        }
                        let wide = self.looks[0].half(net, line, edge);
                        for (side, by) in [wide, -wide].into_iter().enumerate() {
                            let corner = |n: usize| {
                                let (p, m) = (net.places[first + n], miters[n]);
                                [p[0] + m[0] * by, p[1] + m[1] * by]
                            };
                            let edges = [corner(i), corner(i + 1)];
                            if let Some([a, b]) = strip.over(edges, [high(edge), high(edge + 1)]) {
                                let long = ends[1] - ends[0];
                                let stretch = [ends[0] + a * long, ends[0] + b * long];
                                out[side].push(stretch);
                                if !net.lines[other.line].way.light {
                                    under[side].push(stretch);
                                }
                            }
                        }
                    }
                }
            }
        }
        Within {
            edges: out.map(without_stubs),
            under: under.map(without_stubs),
        }
    }

    /// The edges of a line on both sides of one of its meeting points as far as `NEAR_M`, less what of an end that is
    /// cut is not drawn as wide as the line is.
    fn strips_from(&mut self, member: &Member) -> Vec<Deck> {
        let net = self.net;
        let line = member.line;
        let (first, last) = (
            net.parts[member.part].first(),
            net.parts[member.part].last(),
        );
        let base = self.base(line);
        let start = net.lines[line].vertices.start;
        let high = |v: usize| net.heights[v] + base.as_ref().map_or(0., |base| base[v - start]);
        let mut out = vec![];
        for back in [false, true] {
            let whole = if member.along == 0. {
                self.whole_from(member.vertex, back)
            } else {
                0.
            };
            let mut s = 0.;
            let mut edge = if back && member.along == 0. {
                member.vertex.checked_sub(1)
            } else {
                Some(member.vertex)
            };
            while let Some(e) = edge.filter(|e| s < NEAR_M && (first..last).contains(e)) {
                edge = if back { e.checked_sub(1) } else { Some(e + 1) };
                let [a, b] = [net.places[e], net.places[e + 1]];
                let long = hypot(b[0] - a[0], b[1] - a[1]);
                let off = (whole - s).max(0.);
                s += long;
                let half = self.looks[0].half(net, line, e) - INSIDE_M;
                if long - off < 0.05 || net.edges[e].hidden() || half <= 0. {
                    continue;
                }
                out.push(Deck {
                    from: a,
                    way: [(b[0] - a[0]) / long, (b[1] - a[1]) / long],
                    long,
                    half,
                    tops: [high(e), high(e + 1)],
                    drawn: if back { [0., long - off] } else { [off, long] },
                });
            }
        }
        out
    }

    /// From where on a line that leaves a vertex with or against its own direction is drawn as wide as it is: 0 but at
    /// a cut end.
    fn whole_from(&mut self, v: usize, back: bool) -> f64 {
        if !self.point_at(v).is_some_and(|point| self.joined[point]) {
            return 0.;
        }
        let Some(cut) = self.cut(v, back) else {
            return 0.;
        };
        let look = cut.look(0);
        [
            cut.clear,
            look.s[0],
            look.s[1],
            look.leaves[0],
            look.leaves[1],
        ]
        .into_iter()
        .fold(cut.from.max(0.), f64::max)
    }

    /// The members on the edge after a vertex.
    fn members_on(&mut self, v: usize) -> Vec<usize> {
        let members = &self.table.points.members;
        let on = self.on_edge.get_or_insert_with(|| {
            let mut out: HashMap<usize, Vec<usize>> = HashMap::new();
            for (m, member) in members.iter().enumerate() {
                if member.along != 0. {
                    out.entry(member.vertex).or_default().push(m);
                }
            }
            out
        });
        on.get(&v).cloned().unwrap_or_default()
    }

    // ---- the ground under the lines

    /// The height of a strip on the ground whose middle lies there, from edge to edge.
    fn level_at(&self, p: P) -> Option<f64> {
        self.ground.map(|ground| ground.surface_at(p))
    }

    /// The ground's line under every vertex of a line; none on a flat map.
    pub fn base(&mut self, line: usize) -> Option<Rc<[f64]>> {
        match self.stands {
            Stands::Flat => None,
            Stands::Alone => self.base_alone(line),
            Stands::Held => self.base_held(line),
        }
    }

    pub fn base_alone(&mut self, line: usize) -> Option<Rc<[f64]>> {
        let ground = self.ground?;
        let own = || Rc::from(self.net.bases(line, ground, &[]));
        Some(self.alone.entry(line).or_insert_with(own).clone())
    }

    pub fn base_held(&mut self, line: usize) -> Option<Rc<[f64]>> {
        let ground = self.ground?;
        if let Some(own) = self.bases.get(&line) {
            return Some(own.clone());
        }
        let held = self.held_of(line);
        let own = if held.is_empty() {
            self.base_alone(line)?
        } else {
            Rc::from(self.net.bases(line, ground, &held))
        };
        self.bases.insert(line, own.clone());
        Some(own)
    }

    /// Forgets which lines hang on others: other points are joined now.
    pub fn hang(&mut self) {
        self.stands = Stands::Held;
        self.bases.clear();
        self.held.clear();
    }

    /// The base of a line's vertices that lie on another line off the ground, which goes on there and has
    /// its base from its own ends.
    pub fn held_of(&mut self, line: usize) -> Rc<[(usize, f64)]> {
        if let Some(held) = self.held.get(&line) {
            return held.clone();
        }
        // of a ring of lines that lie on one another the first stands by itself
        self.held.insert(line, Rc::from([]));
        let net = self.net;
        let mut held = vec![];
        for v in net.lines[line].vertices.clone() {
            if net.heights[v] == 0. {
                continue;
            }
            let Some(point) = self.point_at(v).filter(|k| self.joined[*k]) else {
                continue;
            };
            let Some(group) = self.group(point) else {
                continue;
            };
            let main = group.mains();
            if main.is_empty()
                || main.iter().any(|arm| arm.line == line)
                || !group.arms.iter().any(|arm| arm.line == line && arm.v == v)
            {
                continue;
            }
            let arm = main[0];
            let first = net.lines[arm.line].vertices.start;
            let other = if arm.ends {
                self.level_at(arm.from)
            } else {
                self.base(arm.line).map(|bases| {
                    let at = arm.v - first;
                    if arm.inside() {
                        between(bases[at], bases[at + 1], arm.t)
                    } else {
                        bases[at]
                    }
                })
            };
            let (Some(other), Some(own)) = (other, self.level_at(net.places[v])) else {
                continue;
            };
            // a line that is too short to climb there stays on its own ground, apart from the other
            if (other - own).abs() <= self.long_of(line) {
                held.push((v, other));
            }
        }
        let held: Rc<[_]> = held.into();
        self.held.insert(line, held.clone());
        held
    }

    /// How long the first part of a line is.
    fn long_of(&self, line: usize) -> f64 {
        let net = self.net;
        let vertices = net.parts[net.lines[line].parts.start].vertices.clone();
        let long = net.units[vertices].windows(2).fold(0., |sum, p| {
            sum + hypot(p[1][0] - p[0][0], p[1][1] - p[0][1])
        });
        long * net.unit
    }

    // ---- ways

    /// The way out of a point that has a number.
    fn arm(&self, out: Out) -> Arm {
        let net = self.net;
        let (m, back) = (out / 2, out % 2 == 1);
        let member = self.member(m);
        let (v, t) = (member.vertex, f64::from(member.along));
        let edge = if back && t == 0. { v - 1 } else { v };
        let state = net.edges[edge];
        let mode = net.mode(edge);
        let line = &net.lines[member.line];
        let half = self.looks[0].half(net, member.line, edge);
        let same = self.looks[1..]
            .iter()
            .all(|look| (look.half(net, member.line, edge) - half).abs() < 1e-6);
        let mut arm = Arm {
            out,
            line: member.line,
            part: member.part,
            back,
            v,
            t,
            edge,
            ends: member.does != Does::Through,
            mode,
            state,
            slab: mode == Mode::Raised && (state.bridge || line.way.light),
            from: [0.; 2],
            to: [1., 0.],
            long: 0.,
            half,
            same,
            cut: None,
        };
        (arm.from, arm.to, arm.long) = self.heading(&arm);
        arm
    }

    /// Where an arm begins, the direction it leaves in, and how far it goes on in it.
    fn heading(&self, arm: &Arm) -> (P, P, f64) {
        let net = self.net;
        let place = |v: usize| net.places[v];
        let mut from = place(arm.v);
        if arm.inside() {
            from = midway(from, place(arm.v + 1), arm.t);
        }
        let ahead = onward(net, arm.part, arm.v, arm.inside(), arm.back);
        let (to, long) = heading(from, ahead, place);
        (from, to, long)
    }

    /// The ways out of a point that are drawn, rails left out, and who goes on there; none where there is
    /// no way.
    fn group(&self, point: usize) -> Option<Group> {
        let mut arms = vec![];
        for m in self.table.points.of(point) {
            let member = self.member(m);
            if self.net.lines[member.line].rail() {
                continue;
            }
            for back in [false, true] {
                if member.does != if back { Does::Start } else { Does::End } {
                    let arm = self.arm(2 * m + usize::from(back));
                    if !arm.state.hidden() {
                        arms.push(arm);
                    }
                }
            }
        }
        if arms.is_empty() {
            return None;
        }
        let mut main = vec![];
        if arms.len() > 1 {
            let of = |out: &Out| arms.iter().position(|arm| arm.out == *out);
            main.extend(self.table.main[point].iter().filter_map(of));
        }
        Some(Group { arms, main })
    }

    /// An arm followed as far as `reach`, and as its line is drawn.
    fn walk(&self, arm: &Arm, reach: f64) -> Way {
        let net = self.net;
        let on = |edge: usize| {
            if arm.back {
                edge.wrapping_sub(1)
            } else {
                edge + 1
            }
        };
        let mut at = net.places[arm.v];
        if arm.inside() {
            at = midway(at, net.places[arm.v + 1], arm.t);
        }
        let mut way = Way::default();
        way.push(at, 0., if arm.inside() { NONE } else { arm.v }, arm.edge);
        let (mut s, mut edge) = (0., arm.edge);
        for v in onward(net, arm.part, arm.v, arm.inside(), arm.back) {
            if s > reach || (edge != arm.edge && net.edges[edge].hidden()) {
                break;
            }
            let to = net.places[v];
            let long = hypot(to[0] - at[0], to[1] - at[1]);
            if long > 0. {
                s += long;
                way.push(to, s, v, on(edge));
            } else if let Some(last) = way.0.last_mut() {
                (last.vertex, last.edge) = (v, on(edge));
            }
            at = to;
            edge = on(edge);
        }
        way
    }

    /// How far an arm's end may be moved in: along the stretch it begins with, or with `whole` as far as
    /// its line stays on the ground, above or below it.
    fn room(&self, arm: &Arm, whole: bool) -> f64 {
        let net = self.net;
        let same = |edge: usize| {
            let state = &net.edges[edge];
            let alike = |s: &State| (s.width, s.bridge, s.joined);
            net.mode(edge) == arm.mode && (whole || alike(state) == alike(&arm.state))
        };
        let reach = if whole { FAR_DECK_M } else { FAR_GROUND_M };
        let way = self.walk(arm, reach).0;
        let mut k = 1;
        while k + 1 < way.len() && same(way[k].edge) && !(whole && self.broken_at(way[k].vertex)) {
            k += 1;
        }
        let Some(own) = way.get(k) else {
            return 0.;
        };
        // the other end may be moved in as well
        let shared = self.member_at(own.vertex).is_some() || (!whole && k + 1 < way.len());
        (if shared { 0.45 } else { 0.9 }) * own.s
    }

    /// The height of a line at a vertex, with its base.
    fn high(&mut self, line: usize, v: usize) -> f64 {
        let net = self.net;
        let first = net.lines[line].vertices.start;
        let own = net.heights[v] + self.base(line).map_or(0., |bases| bases[v - first]);
        match self.raise {
            // drawn up to what it meets, by less and less along its line
            Some((raised, by, from, long)) if raised == line => {
                let far = (v.min(from)..v.max(from)).fold(0., |sum, n| {
                    let (a, b) = (net.units[n], net.units[n + 1]);
                    sum + hypot(b[0] - a[0], b[1] - a[1]) * net.unit
                });
                own + by * (1. - far / long).max(0.)
            }
            _ => own,
        }
    }

    /// The height of an arm's line at its point.
    fn high_at(&mut self, arm: &Arm) -> f64 {
        let own = self.high(arm.line, arm.v);
        if arm.inside() {
            between(own, self.high(arm.line, arm.v + 1), arm.t)
        } else {
            own
        }
    }

    /// The same at a station of its way, or `t` between it and the next.
    fn top(&mut self, arm: &Arm, way: &Way, (n, t): (usize, f64)) -> f64 {
        let at = match vertex(&way.0[n]) {
            Some(v) => self.high(arm.line, v),
            None => self.high_at(arm),
        };
        if t == 0. {
            return at;
        }
        between(at, self.top(arm, way, (n + 1, 0.)), t)
    }

    /// The height at which an arm is drawn at its point.
    fn height_of(&mut self, arm: &Arm) -> f64 {
        if arm.mode == Mode::Ground
            && let Some(level) = self.level_at(arm.from)
        {
            return level;
        }
        self.high_at(arm) - sunk(self.net, arm)
    }

    // ---- what is left as it is

    /// Whether an end that is drawn square at its point leaves a notch beside what goes on there, or lies
    /// over it as a wedge.
    fn gapes(&self, arm: &Arm, main: &[&Arm]) -> bool {
        let rank = |arm: &Arm| self.net.lines[arm.line].way.rank;
        let own = (arm.state.order, rank(arm));
        if main
            .iter()
            .all(|by| own >= (by.state.order, rank(by)) && dot(arm.to, by.to).abs() > 0.5)
        {
            return true;
        }
        // its two corners, with some room for looks that draw what goes on narrower
        [-arm.half, arm.half].iter().any(|side| {
            !main.iter().any(|by| {
                let px = arm.from[0] - side * arm.to[1] - by.from[0];
                let py = arm.from[1] + side * arm.to[0] - by.from[1];
                let along = px * by.to[0] + py * by.to[1];
                along >= -NOTCH_M
                    && along <= by.long
                    && (px * by.to[1] - py * by.to[0]).abs() <= 0.8 * by.half
            })
        })
    }

    /// Whether a point off the ground is better joined: the lines drawn by themselves have a fault there
    /// that one sees, a notch, a step, a parapet or the end of a trench across the way, and joined they
    /// have none of their own: every edge ends on one of what goes on, no line has to climb more for it,
    /// and no walk is drawn up into a roadway.
    pub fn better(&mut self, point: usize) -> bool {
        let Some(mut group) = self.group(point) else {
            return true;
        };
        if group.arms.len() < 2 {
            return false;
        }
        let net = self.net;
        let main: Vec<Arm> = group.mains().into_iter().cloned().collect();
        let sides: Vec<Arm> = group.sides().map(|n| group.arms[n].clone()).collect();
        let on: Vec<&Arm> = main.iter().collect();
        let light = |arm: &Arm| net.lines[arm.line].way.light;
        let railed = |arm: &Arm| arm.mode == Mode::Raised && arm.state.bridge;
        let deep = |arm: &Arm| arm.mode == Mode::Sunken && net.heights[arm.v] < -0.05;
        let raised = main.iter().any(|arm| arm.mode != Mode::Ground);
        let ends = main.len() == 2 && main[0].ends;
        let mut fault = false;
        if ends {
            let (a, b) = (&main[0], &main[1]);
            let cos = -dot(a.to, b.to);
            let notch = a.half.min(b.half) * ((1. - cos) / (1. + cos).max(1e-6)).sqrt();
            fault = notch > NOTCH_M || self.off(a, b).abs() > SEEN_M || (deep(a) && deep(b));
        }
        for arm in &sides {
            if fault {
                break;
            }
            fault = if arm.mode == Mode::Ground || !raised {
                // a walk or a stair that begins on the ground lies on it as it is
                !(arm.mode != Mode::Ground && light(arm)) && self.gapes(arm, &on)
            } else {
                self.off(&main[0], arm).abs() > SEEN_M
                    || railed(arm)
                    || main.iter().any(railed)
                    || (deep(arm) && main.iter().any(deep))
                    || self.gapes(arm, &on)
            };
        }
        // a line that goes on steeper than any stair has a fault of its own there
        let steep = |arm: &Arm| !arm.ends && self.steepness(arm) > 1.;
        if !fault || main.iter().chain(&sides).any(steep) {
            return false;
        }
        // a deck far wider than the one it goes on into would taper over what stands beside it
        if raised && main.len() == 2 && (main[0].half - main[1].half).abs() > DROP_M {
            return false;
        }
        if ends && !even(&main[0], &main[1]) {
            let cuts = self.halved(&main[0], &main[1]);
            for (n, cut) in group.main.clone().into_iter().zip(cuts) {
                group.arms[n].cut = Some(Rc::new(cut));
            }
        }
        let main = group.mains();
        sides.iter().all(|arm| {
            if arm.mode == Mode::Ground {
                return true;
            }
            let by = if raised { self.off(main[0], arm) } else { 0. };
            let long = self.long_of(arm.line);
            if by.abs() > SEEN_M
                && (by.abs() > APART_M
                    || by.abs() > CLIMB * long
                    || (light(arm) && !light(main[0]) && by.abs() > STEP_M))
            {
                return false;
            }
            let mut mouths = vec![];
            self.raise = Some((arm.line, by, arm.v, long));
            let cut = self.meeting(arm, &main, &mut mouths);
            self.raise = None;
            if !arm.ends && arm.inside() {
                return !mouths.is_empty();
            }
            // what a stair falls or climbs by itself on its way to the edge is no more than its line has
            cut.is_some_and(|cut| {
                let climb = cut.climb.map_or(0., |climb| climb.by.abs());
                !cut.closed && !cut.short && climb <= RISE_M + self.steepness(arm) * cut.from
            })
        })
    }

    /// How much higher one arm is drawn at the point than another one.
    fn off(&mut self, a: &Arm, b: &Arm) -> f64 {
        self.height_of(a) - self.height_of(b)
    }

    /// Whether of the two that go on at a point one is so steep that the slanted end which halves their
    /// turn would leave a step beside the other: it falls away along the cut by more than `FALL_M`.
    pub fn falls(&self, point: usize) -> bool {
        let Some(group) = self.group(point) else {
            return false;
        };
        let [a, b] = group.mains()[..] else {
            return false;
        };
        if !a.ends {
            return false;
        }
        let cosine = -dot(a.to, b.to);
        let lean = a.half.max(b.half) * ((1. - cosine).max(0.) / (1. + cosine).max(0.01)).sqrt();
        [a, b]
            .iter()
            .any(|arm| arm.mode != Mode::Ground && self.steepness(arm) * lean > FALL_M)
    }

    /// Whether an edge of an end at a point has left the others far behind it.
    pub fn short(&mut self, point: usize) -> bool {
        self.cut_at(point);
        let own = self.table.points.of(point);
        let short =
            (2 * own.start..2 * own.end).any(|out| self.ends.get(&out).is_some_and(|c| c.short));
        self.ends.clear();
        self.open.clear();
        short
    }

    /// Whether a line is as wide in all looks as the file has it at a member, and where: what it does was
    /// seen by `better` then.
    pub fn as_stated(&self, m: usize) -> bool {
        let net = self.net;
        let Member {
            line, vertex: v, ..
        } = *self.member(m);
        // a deck that was joined to what lies beside it has another width than the file's
        let vertices = net.lines[line].vertices.clone();
        let joined = net.edges[vertices].iter().any(|state| state.joined != 0);
        !joined
            && [v.wrapping_sub(1), v].iter().all(|&edge| {
                net.edge(line, edge).is_none_or(|state| {
                    let stated = net.lines[line].half(state);
                    let same = |look: &Look| (look.half(net, line, edge) - stated).abs() < 1e-9;
                    self.looks.iter().all(same)
                })
            })
    }

    /// Whether a line that goes on at a point turns sharply there where it gets wider or narrower.
    pub fn turns_and_changes(&self, point: usize) -> bool {
        let [a, b] = self.table.main[point];
        if a == NONE || a / 2 != b / 2 {
            return false;
        }
        let member = self.member(a / 2);
        let v = member.vertex;
        if member.does != Does::Through || member.along != 0. || !self.turns(v) {
            return false;
        }
        let half = |look: &Look, edge| look.half(self.net, member.line, edge);
        let even = |look: &Look| (half(look, v - 1) - half(look, v)).abs() <= LEAST_M;
        !self.looks.iter().all(even)
    }

    /// What the joint of a point changes there, beside its lines drawn by themselves, each on its own
    /// ground; none where nothing is cut.
    pub fn verdict(&mut self, point: usize) -> Option<Judged> {
        let mut group = self.group(point).filter(|group| group.arms.len() > 1)?;
        let net = self.net;
        let only = self.only;
        self.only = Only::All; // what lies on the ground as well
        self.done[point] = false;
        self.cut_at(point);
        self.only = only;
        let cuts: Vec<Option<Rc<Cut>>> = group
            .arms
            .iter()
            .map(|arm| self.ends.get(&arm.out).cloned())
            .collect();
        if cuts.iter().all(Option::is_none) {
            return None;
        }
        let mouths = self.open.get(&point).cloned().unwrap_or_default();
        let far = cuts.iter().flatten().map(|cut| cut.clear + 3.);
        let far = far.chain(mouths.iter().map(|mouth| mouth.to + 1.));
        let reach = far.fold(8., f64::max).min(36.);
        let railed =
            |arm: &Arm| arm.mode == Mode::Raised && arm.state.bridge && !net.lines[arm.line].rail();
        let main = group.main.clone();
        self.whole = true;
        let mut ways = vec![];
        for (n, cut) in cuts.iter().enumerate() {
            let goes = main.contains(&n);
            // the other one that goes on, whose cut is not asked for
            let other = match main[..] {
                [a, b] if goes => Some(group.arms[if n == a { b } else { a }].to),
                _ => None,
            };
            let arm = &mut group.arms[n];
            let quads = self.pieces(arm, reach, other, Stands::Alone);
            if goes {
                arm.cut = cut.clone();
            }
            let hangs = !self.held_of(arm.line).is_empty();
            let own =
                (cut.is_some() || hangs).then(|| self.pieces(arm, reach, other, Stands::Held));
            let mut open = vec![];
            let mut kerbs = NO_DECK;
            if railed(arm) {
                kerbs = beyond(&arm.state, arm.back);
                for mouth in mouths.iter().filter(|mouth| mouth.out == arm.out) {
                    if !kerbs[mouth.side] {
                        open.push((mouth.side, mouth.from, mouth.to));
                    }
                }
                if let Some(cut) = cut.as_ref().filter(|cut| cut.keep) {
                    for (side, s) in cut.look(0).leaves.into_iter().enumerate() {
                        if s > 0. && !kerbs[side] {
                            open.push((side, 0., s));
                        }
                    }
                }
            }
            ways.push(Laying {
                to: arm.to,
                lies: arm.mode == Mode::Ground,
                quads,
                own,
                cut: cut.clone().filter(|_| !goes),
                open,
                kerbs,
            });
        }
        self.whole = false;
        let ground = self.ground;
        Some(judge(&ways, group.arms[0].from, reach, |p| {
            ground.map_or(f64::NEG_INFINITY, |ground| ground.height_at(p))
        }))
    }

    /// The pieces of an arm for `verdict`, on its own ground or held by others.
    fn pieces(&mut self, arm: &Arm, reach: f64, other: Option<P>, stands: Stands) -> Vec<Quad> {
        let before = std::mem::replace(&mut self.stands, stands);
        let mut quads = vec![];
        self.quads(arm, self.looks[0], reach, other, true, &mut quads);
        self.stands = before;
        if arm.mode == Mode::Ground && self.ground.is_some() {
            for quad in &mut quads {
                let [a, b, c, d] = quad.corners;
                let level = |a: P, b: P| {
                    let middle = [(a[0] + b[0]) / 2., (a[1] + b[1]) / 2.];
                    self.level_at(middle).unwrap_or_default()
                };
                quad.z = [level(a, d), level(b, c)];
            }
        }
        quads
    }

    /// How many metres an arm climbs or falls in one, from the point to its next vertex.
    fn steepness(&self, arm: &Arm) -> f64 {
        let heights = &self.net.heights;
        let v = arm.v;
        let here = if arm.inside() {
            between(heights[v], heights[v + 1], arm.t)
        } else {
            heights[v]
        };
        let next = match (arm.back, arm.inside()) {
            (false, _) => v + 1,
            (true, true) => v,
            (true, false) => v - 1,
        };
        if arm.long == 0. {
            return 0.;
        }
        (heights[next] - here).abs() / arm.long
    }
}

/// The cuts of every way out of every point, as `Joints::cut` gives them.
type Cuts = Vec<Option<Rc<Cut>>>;

fn all(mut joints: Joints) -> Cuts {
    let members = &joints.table.points.members;
    let one = |out: Out| {
        let member = &members[out / 2];
        (member.along == 0.)
            .then(|| joints.cut(member.vertex, out % 2 == 1))
            .flatten()
    };
    (0..2 * members.len()).map(one).collect()
}

/// How the plain look cuts what stands off the ground, and the ground under every vertex, for tests.
#[doc(hidden)]
pub fn all_standing(net: &Net, table: &Table, ground: Option<&Ground>) -> (Cuts, Vec<f64>) {
    let mut joints = Joints::new(net, table, &[Look::Stated], ground, Only::Standing);
    if ground.is_some() {
        joints.hang();
    }
    let bases = (0..net.lines.len()).filter_map(|line| joints.base(line));
    let bases = bases.flat_map(|bases| bases.to_vec()).collect();
    (all(joints), bases)
}

/// How all looks cut what lies on the ground, for tests.
#[doc(hidden)]
pub fn all_lying(net: &Net, table: &Table, looks: &[Look]) -> Cuts {
    all(Joints::new(net, table, looks, None, Only::Lying))
}
