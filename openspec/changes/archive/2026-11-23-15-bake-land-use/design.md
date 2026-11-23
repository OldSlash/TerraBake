# Design

## Context

See proposal.md for why. The green layer reads `land_use`, `land` and `land_cover`, keeps
parks (subtype park), grass (class grass, and `land` subtype grass) and forest, merges each
kind on its own through the water path (repair, clip, merge, split) and skips other rows
without counting them (`docs/ARCHITECTURE.md`, Bake, Green). Template trees are placed by
the format's rule inside forest polygons and left out on roads, water and buildings by
clearance tests in the viewer. After change 11 the raw files hold `infrastructure`.

Read in the release `2026-11-18.0` on 2026-11-23: Tokyo's land use has 42 subtype and class
pairs and Osaka's 42; every land use row of both areas falls into one of the twenty kinds
or into the green layer, none into kind 0. The Overture land use subtypes not seen in these
boxes (aquaculture, campground, landfill, protected, resource_extraction, winter_sports)
are given kinds by their meaning; `protected` gets kind 0.

## Goals / Non-Goals

**Goals:**
- Every land use feature in the file under a kind of its own, the green layer unchanged.
- The ground's uses readable at the overview and the named views.

**Non-Goals:**
- Objects standing on land use (graves, goals, cars); land cover classes other than forest.

## Decisions

### A layer of its own

The owner decided on 2026-11-23 that land use is a layer apart from the green layer.
Measured on an emulation (the city files of change 10 written again by the project's
writer, every kind merged at 2 m): +281.8 KB for Tokyo and +312.2 KB for Osaka as a layer
of its own. For eleven of the kinds and parking, the same polygons cost +264.8 KB in Tokyo
as a layer of their own and +201.5 KB as more kinds of the green layer, which writes no new
row groups. The owner's choice keeps the green layer's meaning (what the trees and the
forest rules work on) for about 63 KB in Tokyo.

### Twenty kinds, three of them drawn alike

Kinds follow the Overture subtypes, split where a class has a use of its own (playground
from other recreation, brownfield to construction). Residential, commercial and industrial
stay three kinds in the data and share one colour in the viewer, as the owner asked.
Parking comes from `infrastructure` (transit, parking polygons: 4 412 in Tokyo, 7 548 in
Osaka), since land use holds no parking lots beyond `residential/garages` (14 in Tokyo),
which stay residential. Shrub, sand and rock, and wetland come from `land`; they are
small (shrub 0.06 km² in Tokyo, 0.36 km² in Osaka) but are ground the map otherwise leaves
blank.

### Merged per kind, as green and water

The same path as the green layer: repair, clip, merge with `union_all`, split, then the
polygon steps with a land use tolerance of 2.0 m (the green tolerance; the emulation's
sizes were measured with it). Kinds are not merged with each other, so a pitch inside a
school is two features and the drawing order decides what shows.

### Two drawing groups

Base kinds lie under the green layer: school grounds, residential blocks and cemeteries
often contain parks and gardens, which should show over them. Surface kinds (sport,
playground, plaza, parking) are specific mapped surfaces that land cover forest may cover
as tree canopy; they are drawn over the forest, and the viewer leaves template trees off
them with the polygon clearance test it already uses for water and buildings. Two meshes,
so two draw calls.

## Risks / Trade-offs

- [Residential land use covers most of Tokyo's palace grounds] → it is a base kind under
  the green layer and the land cover forest, so the grounds stay green as now.
- [Overlapping kinds within the same group] → the order inside a group is by kind code;
  the pictures show whether a kind needs to move.
- [Parking polygons are many and small, 46 934 raw vertices in Osaka] → measured in the
  emulation's sizes above; their share is listed in the report's size figures.
