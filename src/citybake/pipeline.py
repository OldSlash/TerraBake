"""The bake of one chunk of tiles: raw layers in, tiles with their headers, credits, ids and
the chunk's accounting out.

Every feature passes the steps in one fixed order: decode, densify long edges, project,
place span boundaries and set heights (segments, on the whole network the chunk was given),
filter by metric rules, finish whole (lines simplified, rounded and cleaned; polygons
repaired and rounded; buildings and points finished), cut into tiles by the rules of
`citybake.tiles` (lines cut at every border, polygons clipped, merged and simplified in each
tile, buildings and points to the tile that owns them, each tile's features sorted), and
encode, which the command line does. No feature is clipped to the area: a tile depends on its
square, the raw rows and the settings alone. The library reads no file: the command line
passes the raw arrays, the settings and the attribution table.

Each raw row a layer is given gets an outcome in the chunk: written (a tile of the chunk holds
it or a piece of it), dropped with the layer's reason, "outside the tiles" (no tile of the
chunk holds any of it), or skipped (the layer does not take such rows). Rows are known by
their key (`citybake.tiles.line_key` of the Overture id), so that the outcomes of the chunks
of a set can be put together, a row counting once however many chunks read it.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from citybake.errors import CitybakeError
from citybake.figures import Area, combine
from citybake.geometry import FlatGeometry, take_features
from citybake.graph import NODE, NODE_KEY, check_nodes, tile_graph_figures
from citybake.layers import LAYERS, default_layers
from citybake.layers.base import KEPT, LayerOutput, RawLayer
from citybake.layers.whole import polygon_tile_figures
from citybake.projection import AreaProjection
from citybake.settings import BakeSettings
from citybake.tiles import AreaLayer, TileGrid, TileResult, cut_area, line_key, tile_header
from citybake.tiles.seams import Piece, TileId, header_changes, pieces_of, resolve, tile_fields
from citybake.tiles.tiling import BUILDING_LAYERS, LINE_LAYERS, POINT_LAYERS, POLYGON_LAYERS
from citybake.timing import StepTimer
from citymap import LayerArrays

SEGMENT_CODE = 2

STEP_ORDER = (
    "decode",
    "densify",
    "project",
    "spans",
    "heights",
    "filter",
    "repair",
    "simplify",
    "round",
    "clean",
    "validate",
    "wind",
    "cut",
    "seams",
    "encode",
    "seams_after",
)

LICENSE = "ODbL-1.0"
OUTSIDE = "outside the tiles"
# outcome codes of a raw row in a chunk; drop reasons are 1 and up
WRITTEN = 0
OUTSIDE_CODE = 254
SKIPPED = 255

Tile = tuple[int, int]


@dataclass(frozen=True)
class Credit:
    """One dataset of the attribution table: how it is credited and under what licence."""

    credit: str
    licence: str
    url: str = ""


def attribution_line(release: str, overture: str, credits: Sequence[Credit]) -> str:
    """The credit line: Overture with its release first, then each dataset's credit."""
    parts = [f"{overture} (release {release})", *(c.credit for c in credits)]
    return "; ".join(parts)


def credited(datasets: set[str], table: Mapping[str, Credit]) -> list[str]:
    """The datasets in the attribution table's order, then those it lacks by name. A missing
    entry never stops the bake: such a dataset is credited by its name (`credit_of`)."""
    return [name for name in table if name in datasets] + sorted(
        d for d in datasets if d not in table
    )


def credit_of(dataset: str, table: Mapping[str, Credit]) -> Credit:
    """A dataset's credit: the table's, or for one the table lacks its name as the data gives
    it, credited through Overture."""
    found = table.get(dataset)
    if found is not None:
        return found
    return Credit(
        f"{dataset} (through Overture Maps)",
        "as Overture's attribution page gives it; not in the attribution table",
    )


@dataclass
class ChunkInput:
    """The raw layers of one chunk: the tile grid, the chunk's tiles, per layer the raw rows
    read for it (segments over the tiles widened by the margin, every other type over the
    tiles), and the release."""

    grid: TileGrid
    tiles: Sequence[Tile]
    layers: dict[str, RawLayer]
    release: str

    def extent_m(self) -> tuple[float, float, float, float]:
        """The rectangle of the chunk's tiles in metres of the grid's system."""
        n = float(self.grid.size_m)
        i0 = min(i for i, _ in self.tiles)
        i1 = max(i for i, _ in self.tiles)
        j0 = min(j for _, j in self.tiles)
        j1 = max(j for _, j in self.tiles)
        return (i0 * n, j0 * n, (i1 + 1) * n, (j1 + 1) * n)


@dataclass(frozen=True)
class TileSource:
    """One feature of a tile, as its side file lists it: the layer code, its index in the
    layer, the dataset of its first source (for a merged polygon, of its input of smallest
    Overture id) and every dataset its credited rows name."""

    layer: int
    index: int
    first_dataset: str | None
    datasets: tuple[str, ...]


@dataclass
class TileOutput:
    """One tile ready for the writer: its header, its layers, per layer the Overture id
    standing for each row, its sources in file order, the datasets it credits (in the
    table's order), the largest building overhang in units and, when the bake has an
    infrastructure layer, the largest infrastructure overhang."""

    i: int
    j: int
    header: dict[str, Any]
    layers: list[LayerArrays]
    ids: dict[str, list[str]]
    sources: list[TileSource]
    datasets: list[str]
    overhang: int
    infrastructure_overhang: int | None = None  # None: the bake has no infrastructure layer

    @property
    def features(self) -> dict[str, int]:
        return {name: len(rows) for name, rows in self.ids.items()}


@dataclass
class ChunkLayer:
    """One layer of one chunk. Per raw row: its key, its outcome code (WRITTEN, a drop
    reason numbered from 1 in `reasons`, OUTSIDE_CODE or SKIPPED) and its labels and tallies.
    Per whole feature: its key and whether a tile of the chunk holds it, and `summarise`, its
    figures for any subset of the features. `tiles` holds the figures of the layer's rows in
    the chunk's tiles, `rows` the rows written into them, `network` the layer's figures of
    everything it was given."""

    name: str
    keys: np.ndarray
    codes: np.ndarray
    reasons: list[str]
    labels: dict[str, np.ndarray]
    tallies: dict[str, np.ndarray]
    feature_keys: np.ndarray
    written: np.ndarray
    summarise: Callable[[np.ndarray], dict[str, Any]]
    tiles: dict[str, Any] = field(default_factory=dict)
    rows: int = 0
    network: dict[str, Any] = field(default_factory=dict)
    last_reader: np.ndarray | None = None  # per raw row, when the reader gives it
    feature_last_reader: np.ndarray | None = None  # per whole feature, its row's


@dataclass
class ChunkResult:
    """A chunk's tiles, its layers' accounting, and the pieces of its tiles with a cut end
    off the ground, for the seams after the last chunk."""

    tiles: list[TileOutput]
    layers: dict[str, ChunkLayer]
    timer: StepTimer
    seams: list[Piece] = field(default_factory=list)


def tile_id(grid: TileGrid, i: int, j: int) -> TileId:
    """A tile among the tiles of an output folder: its strip in grid mode, and its i and j."""
    return (grid.strip if grid.mode == "grid" else None, i, j)


def keys_of(ids: np.ndarray, cache: dict[str, int] | None = None) -> np.ndarray:
    """The 64-bit key of every Overture id, as an unsigned array."""
    out = np.zeros(len(ids), dtype=np.uint64)
    for n, identifier in enumerate(ids.tolist()):
        text = str(identifier)
        if cache is not None:
            key = cache.get(text)
            if key is None:
                key = cache[text] = line_key(text)
        else:
            key = line_key(text)
        out[n] = key
    return out


def _bounds(geometry: FlatGeometry) -> tuple[np.ndarray, ...]:
    starts = geometry.vertex_offsets[geometry.part_offsets[:-1]]
    return (
        np.minimum.reduceat(geometry.x, starts),
        np.minimum.reduceat(geometry.y, starts),
        np.maximum.reduceat(geometry.x, starts),
        np.maximum.reduceat(geometry.y, starts),
    )


def area_layer(
    out: LayerOutput, raw: RawLayer, region: tuple[int, int, int, int] | None = None
) -> tuple[AreaLayer, np.ndarray]:
    """A layer's whole features as the tile rules take them, only those whose box meets the
    region in units (west, south, east, north; edges included) when one is given; and the
    number of each feature taken among the layer's features."""
    geometry = out.geometry
    numbers = np.arange(geometry.feature_count, dtype=np.int64)
    if region is not None and geometry.feature_count:
        west, south, east, north = region
        xmin, ymin, xmax, ymax = _bounds(geometry)
        numbers = np.flatnonzero(
            (xmax >= west) & (xmin <= east) & (ymax >= south) & (ymin <= north)
        )
    taken = take_features(geometry, numbers)
    layer = LayerArrays(
        code=out.code,
        block=np.zeros(len(numbers), dtype=np.int64),
        kind=np.asarray(out.kind, dtype=np.int64)[numbers],
        part_offsets=taken.part_offsets,
        vertex_offsets=taken.vertex_offsets,
        x=taken.x,
        y=taken.y,
        roles=taken.roles,
        columns={name: np.asarray(values)[numbers] for name, values in out.columns.items()},
        lists={name: values.take(numbers) for name, values in out.lists.items()},
    )
    ids = [str(v) for v in raw.column("id")[geometry.source_index[numbers]].tolist()]
    return AreaLayer(layer, ids, out.tolerance_m, taken.along), numbers


def _region_units(data: ChunkInput) -> tuple[int, int, int, int]:
    grid = data.grid
    i0 = min(i for i, _ in data.tiles)
    i1 = max(i for i, _ in data.tiles)
    j0 = min(j for _, j in data.tiles)
    j1 = max(j for _, j in data.tiles)
    west, south = grid.corner(i0, j0)
    east, north = grid.corner(i1 + 1, j1 + 1)
    return west, south, east, north


def _tile_figures(
    name: str, layer: LayerArrays, result: TileResult, grid: TileGrid
) -> dict[str, Any]:
    """The figures of one layer of one tile: rows and pieces of lines; for polygons what
    the merge and the polygon steps did and what the polygons cover."""
    code = layer.code
    if code in LINE_LAYERS:
        cut = layer.nulls.get("line_key")
        pieces = int((~cut).sum()) if cut is not None else 0
        figures = {"rows": layer.feature_count, "pieces": pieces}
        if NODE in layer.lists:
            figures["graph"] = tile_graph_figures(layer, grid.edge)
        return figures
    if code in POLYGON_LAYERS:
        module = LAYERS[name]
        counts = result.polygons.get(name, {})
        figures: dict[str, Any] = {
            "polygons_into_merge": sum(len(s) for s in result.sources.get(name, [])),
            **polygon_tile_figures(layer, grid.unit_m, getattr(module, "KINDS", None)),
            "kept_unsimplified": int(counts.get("fallbacks", 0)),
            "dropped_invalid": int(counts.get("dropped", 0)),
            "kinds_unmerged": int(counts.get("unmerged", 0)),
        }
        extra = getattr(module, "tile_figures", None)
        if extra is not None:
            figures.update(extra(layer, grid.unit_m))
        return figures
    return {"rows": layer.feature_count}


def bake_chunk(
    data: ChunkInput,
    settings: BakeSettings,
    table: Mapping[str, Credit],
    overture_credit: str,
    tool: Mapping[str, str],
    layers: Sequence[str] | None = None,
    timer: StepTimer | None = None,
) -> ChunkResult:
    """Bake the given layers of one chunk into its tiles."""
    timer = timer or StepTimer()
    wanted = default_layers(settings) if layers is None else list(layers)
    unknown = [name for name in wanted if name not in LAYERS]
    if unknown:
        raise CitybakeError(f"no layer named {', '.join(unknown)}; layers: {', '.join(LAYERS)}")
    if not data.tiles:
        raise CitybakeError("a chunk needs at least one tile")
    grid = data.grid
    projection = AreaProjection(grid.tm, data.extent_m())
    region = _region_units(data)
    key_cache: dict[str, int] = {}
    outputs: dict[str, LayerOutput] = {}
    taken: dict[str, np.ndarray] = {}
    area_layers: list[AreaLayer] = []
    for name in LAYERS:
        if name not in wanted:
            continue
        if name not in data.layers:
            raise CitybakeError(f"no raw data given for layer {name}")
        raw = data.layers[name]
        out: LayerOutput = LAYERS[name].bake(raw, projection, settings, timer)
        outputs[name] = out
        with timer.step("cut"):
            whole, numbers = area_layer(out, raw, region)
            if NODE_KEY in whole.layer.lists:
                check_nodes(whole.layer, grid.edge, out.node_ids, grid.unit_m)
        taken[name] = numbers
        if whole.layer.feature_count:
            area_layers.append(whole)
    with timer.step("cut"):
        results = cut_area(grid, area_layers, data.tiles)
    with timer.step("seams"):
        # the anchors of the cut ends off the ground on the lines through the chunk's tiles;
        # the seams after the last chunk complete those whose line leaves the chunk
        seams: list[Piece] = []
        by_tile: dict[TileId, list[Piece]] = {}
        for result in results:
            segments = next((a for a in result.layers if a.code == SEGMENT_CODE), None)
            if segments is not None:
                found = pieces_of(segments, tile_id(grid, result.i, result.j), grid.unit_m)
                by_tile[tile_id(grid, result.i, result.j)] = found
                seams += found
        chunk_seams = resolve(seams)
    datasets_of: dict[str, list[tuple[str, ...]]] = {}
    first_of: dict[str, np.ndarray] = {}
    written: dict[str, np.ndarray] = {
        name: np.zeros(out.geometry.feature_count, dtype=bool) for name, out in outputs.items()
    }
    tile_trees: dict[str, Any] = {name: None for name in outputs}
    rows_in_tiles: dict[str, int] = dict.fromkeys(outputs, 0)
    tiles: list[TileOutput] = []
    header_settings = settings.header_dict()
    for result in results:
        sources: list[TileSource] = []
        named: set[str] = set()
        for layer in sorted(result.layers, key=lambda arrays: arrays.code):
            name = next(n for n, out in outputs.items() if out.code == layer.code)
            out, raw = outputs[name], data.layers[name]
            if name not in datasets_of:
                datasets_of[name] = raw.datasets_of_rows()
                first_of[name] = raw.first_dataset()
            ids = result.ids[name]
            for index, inputs in enumerate(result.sources[name]):
                features = taken[name][np.asarray(inputs, dtype=np.int64)]
                written[name][features] = True
                rows = out.geometry.source_index[features]
                if len(rows) == 1:
                    standing = int(rows[0])
                else:
                    standing = next(
                        int(r) for r in rows.tolist() if str(raw.column("id")[r]) == ids[index]
                    )
                found = sorted({d for r in rows.tolist() for d in datasets_of[name][int(r)]})
                first = first_of[name][standing]
                sources.append(
                    TileSource(
                        layer.code, index, None if first is None else str(first), tuple(found)
                    )
                )
                named.update(found)
                if first is not None:
                    named.add(str(first))
            rows_in_tiles[name] += layer.feature_count
            tile_trees[name] = combine(tile_trees[name], _tile_figures(name, layer, result, grid))
        for name, out in outputs.items():
            if out.code in POLYGON_LAYERS:
                tile_trees[name] = combine(
                    tile_trees[name], {"tiles_km2": Area(2 * grid.edge * grid.edge, grid.unit_m)}
                )
        datasets = credited(named, table)
        line = attribution_line(
            data.release, overture_credit, [credit_of(d, table) for d in datasets]
        )
        header = tile_header(
            grid,
            result.i,
            result.j,
            release=data.release,
            license=LICENSE,
            attribution=line,
            tool=tool,
            settings=header_settings,
        )
        here = tile_id(grid, result.i, result.j)
        anchors, rows = tile_fields(by_tile.get(here, []), chunk_seams, here)
        for name, value in header_changes(anchors, rows).items():
            if value is not None:
                header[name] = value
        tiles.append(
            TileOutput(
                result.i,
                result.j,
                header,
                sorted(result.layers, key=lambda arrays: arrays.code),
                {name: result.ids[name] for name in outputs if name in result.ids},
                sources,
                datasets,
                result.overhang,
                result.infrastructure_overhang,
            )
        )
    chunk_layers: dict[str, ChunkLayer] = {}
    for name, out in outputs.items():
        raw = data.layers[name]
        keys = keys_of(raw.column("id"), key_cache)
        reasons = list(out.drop_reasons)
        codes = np.full(raw.rows, SKIPPED, dtype=np.uint8)
        for n, reason in enumerate(out.reasons.tolist()):
            if reason is None:
                continue
            if reason == KEPT:
                codes[n] = OUTSIDE_CODE
                continue
            if reason not in reasons:
                reasons.append(reason)
            codes[n] = reasons.index(reason) + 1
        codes[out.geometry.source_index[written[name]]] = WRITTEN
        chunk_layers[name] = ChunkLayer(
            name=name,
            keys=keys,
            codes=codes,
            reasons=reasons,
            labels=out.labels,
            tallies=out.tallies,
            feature_keys=keys[out.geometry.source_index],
            written=written[name],
            summarise=out.summarise,
            tiles=tile_trees[name] or {},
            rows=rows_in_tiles[name],
            network=out.network,
            last_reader=raw.last_reader,
            feature_last_reader=None
            if raw.last_reader is None
            else raw.last_reader[out.geometry.source_index],
        )
    return ChunkResult(tiles, chunk_layers, timer, seams)


def deduplicated(name: str) -> bool:
    """Whether a layer's whole features may be written by more than one chunk (lines cut at
    chunk borders, polygons clipped to tiles of several chunks); buildings and points lie in
    one tile."""
    code = LAYERS[name].CODE
    return code not in (*BUILDING_LAYERS, *POINT_LAYERS)


def finish_polygon_figures(figures: dict[str, Any], tolerance_m: float) -> dict[str, Any]:
    """A finished polygon layer's figures with the check of its areas: the area its tiles
    hold is not larger than the area of its inputs, give or take what the simplification may
    add along the polygons' outlines (their perimeter times the tolerance), and not larger
    than the tiles."""
    tiles = figures.get("in_tiles", {})
    inputs = float(figures.get("area_km2_inputs", 0.0))
    held = float(tiles.get("area_km2_in_tiles", 0.0))
    allowance = float(tiles.get("perimeter_km_in_tiles", 0.0)) * tolerance_m / 1000.0
    out = dict(figures)
    out["areas_consistent"] = (
        held <= inputs + allowance + 1e-6 and held <= float(tiles.get("tiles_km2", 0.0)) + 1e-6
    )
    return out
