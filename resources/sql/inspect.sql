-- Inspection queries over the fetched files of one area. The inspection creates one view per
-- type (building, building_part, segment, connector, water, place, land, land_cover,
-- land_use, infrastructure) over that area's Parquet files, then runs each query below. Each query starts
-- with a line `-- name: <key>` and returns rows of (key, count) unless its comment says
-- otherwise. Counts are over everything fetched, which includes features that cross the
-- box edge. A fetch may hold no building_part, connector or place: a line of a query that
-- begins with UNION ALL and reads such a type is then left out, and so is a whole query
-- with another line that reads it.

-- name: building_total
SELECT 'buildings', count(*) FROM building;

-- name: building_height_source
-- Height source as the bake will read it: height, else floors, else neither.
SELECT
    CASE
        WHEN height IS NOT NULL THEN 'height'
        WHEN num_floors IS NOT NULL THEN 'floors only'
        ELSE 'neither'
    END AS source,
    count(*)
FROM building
GROUP BY ALL
ORDER BY ALL;

-- name: building_dataset
-- The dataset of the first entry of `sources`.
SELECT coalesce(sources[1].dataset, '(none)'), count(*) FROM building GROUP BY ALL ORDER BY 2 DESC;

-- name: building_height_source_by_dataset
-- (dataset, height source, count)
SELECT
    coalesce(sources[1].dataset, '(none)'),
    CASE
        WHEN height IS NOT NULL THEN 'height'
        WHEN num_floors IS NOT NULL THEN 'floors only'
        ELSE 'neither'
    END,
    count(*)
FROM building
GROUP BY ALL
ORDER BY ALL;

-- name: building_flags
SELECT 'has_parts', count(*) FILTER (WHERE has_parts) FROM building
UNION ALL SELECT 'is_underground', count(*) FILTER (WHERE is_underground) FROM building
UNION ALL SELECT 'min_height above 0', count(*) FILTER (WHERE min_height > 0) FROM building
UNION ALL SELECT 'height and num_floors both set', count(*) FILTER (WHERE height IS NOT NULL AND num_floors IS NOT NULL) FROM building
UNION ALL SELECT 'height 0 or less', count(*) FILTER (WHERE height <= 0) FROM building
UNION ALL SELECT 'more than one source', count(*) FILTER (WHERE len(sources) > 1) FROM building;

-- name: building_roof_shape
SELECT coalesce(roof_shape, '(none)'), count(*) FROM building GROUP BY ALL ORDER BY 2 DESC;

-- name: building_class
SELECT coalesce(class, '(none)'), count(*) FROM building GROUP BY ALL ORDER BY 2 DESC LIMIT 25;

-- name: building_subtype
SELECT coalesce(subtype, '(none)'), count(*) FROM building GROUP BY ALL ORDER BY 2 DESC;

-- name: building_part_counts
SELECT 'parts', count(*) FROM building_part
UNION ALL SELECT 'distinct parent ids', count(DISTINCT building_id) FROM building_part
UNION ALL SELECT 'parents fetched with this area', count(DISTINCT p.building_id) FROM building_part AS p JOIN building AS b ON p.building_id = b.id;

-- name: source_licence
-- (type, licence field of every source entry, count): how often the licence is empty.
SELECT t, coalesce(nullif(s.license, ''), '(empty)'), count(*)
FROM (
    SELECT 'building' AS t, unnest(sources) AS s FROM building
    UNION ALL SELECT 'segment', unnest(sources) FROM segment
    UNION ALL SELECT 'water', unnest(sources) FROM water
    UNION ALL SELECT 'land', unnest(sources) FROM land
    UNION ALL SELECT 'land_cover', unnest(sources) FROM land_cover
    UNION ALL SELECT 'land_use', unnest(sources) FROM land_use
    UNION ALL SELECT 'infrastructure', unnest(sources) FROM infrastructure
    UNION ALL SELECT 'place', unnest(sources) FROM place
)
GROUP BY ALL
ORDER BY ALL;

-- name: source_dataset
-- (type, dataset of every source entry, count)
SELECT t, coalesce(s.dataset, '(none)'), count(*)
FROM (
    SELECT 'building' AS t, unnest(sources) AS s FROM building
    UNION ALL SELECT 'building_part', unnest(sources) FROM building_part
    UNION ALL SELECT 'segment', unnest(sources) FROM segment
    UNION ALL SELECT 'connector', unnest(sources) FROM connector
    UNION ALL SELECT 'water', unnest(sources) FROM water
    UNION ALL SELECT 'land', unnest(sources) FROM land
    UNION ALL SELECT 'land_cover', unnest(sources) FROM land_cover
    UNION ALL SELECT 'land_use', unnest(sources) FROM land_use
    UNION ALL SELECT 'infrastructure', unnest(sources) FROM infrastructure
    UNION ALL SELECT 'place', unnest(sources) FROM place
)
GROUP BY ALL
ORDER BY ALL;

-- name: segment_subtype_class
-- (subtype, class, count); a missing class shows as (null).
SELECT coalesce(subtype, '(null)'), coalesce(class, '(null)'), count(*)
FROM segment
GROUP BY ALL
ORDER BY ALL;

-- name: segment_subclass
-- (subtype, subclass, count)
SELECT coalesce(subtype, '(null)'), coalesce(subclass, '(null)'), count(*)
FROM segment
GROUP BY ALL
ORDER BY ALL;

-- name: segment_flags_by_list
-- (subtype, list, flag, segments): in which list each flag value sits.
SELECT subtype, 'road_flags', v, count(DISTINCT id)
FROM (SELECT id, subtype, unnest(f."values") AS v FROM (SELECT id, subtype, unnest(road_flags) AS f FROM segment))
GROUP BY ALL
UNION ALL
SELECT subtype, 'rail_flags', v, count(DISTINCT id)
FROM (SELECT id, subtype, unnest(f."values") AS v FROM (SELECT id, subtype, unnest(rail_flags) AS f FROM segment))
GROUP BY ALL
ORDER BY ALL;

-- name: segment_rules
-- (rule list, with range or whole segment, rules)
SELECT 'road_flags', CASE WHEN r."between" IS NULL THEN 'whole' ELSE 'range' END, count(*)
FROM (SELECT unnest(road_flags) AS r FROM segment) GROUP BY ALL
UNION ALL
SELECT 'rail_flags', CASE WHEN r."between" IS NULL THEN 'whole' ELSE 'range' END, count(*)
FROM (SELECT unnest(rail_flags) AS r FROM segment) GROUP BY ALL
UNION ALL
SELECT 'level_rules', CASE WHEN r."between" IS NULL THEN 'whole' ELSE 'range' END, count(*)
FROM (SELECT unnest(level_rules) AS r FROM segment) GROUP BY ALL
UNION ALL
SELECT 'width_rules', CASE WHEN r."between" IS NULL THEN 'whole' ELSE 'range' END, count(*)
FROM (SELECT unnest(width_rules) AS r FROM segment) GROUP BY ALL
UNION ALL
SELECT 'subclass_rules', CASE WHEN r."between" IS NULL THEN 'whole' ELSE 'range' END, count(*)
FROM (SELECT unnest(subclass_rules) AS r FROM segment) GROUP BY ALL
ORDER BY ALL;

-- name: segment_rule_segments
-- (what, segments)
SELECT 'with road_flags', count(*) FILTER (WHERE len(road_flags) > 0) FROM segment
UNION ALL SELECT 'with rail_flags', count(*) FILTER (WHERE len(rail_flags) > 0) FROM segment
UNION ALL SELECT 'with level_rules', count(*) FILTER (WHERE len(level_rules) > 0) FROM segment
UNION ALL SELECT 'with width_rules', count(*) FILTER (WHERE len(width_rules) > 0) FROM segment
UNION ALL SELECT 'with subclass_rules', count(*) FILTER (WHERE len(subclass_rules) > 0) FROM segment
UNION ALL SELECT 'with several flag rules', count(*) FILTER (WHERE coalesce(len(road_flags), 0) + coalesce(len(rail_flags), 0) > 1) FROM segment
UNION ALL SELECT 'with connectors', count(*) FILTER (WHERE len(connectors) > 0) FROM segment;

-- name: segment_level_values
-- (level value, rules)
SELECT CAST(r."value" AS VARCHAR), count(*) FROM (SELECT unnest(level_rules) AS r FROM segment) GROUP BY ALL ORDER BY ALL;

-- name: segment_width_values
-- (statistic, metres) over width rule values
SELECT 'min', min(r."value") FROM (SELECT unnest(width_rules) AS r FROM segment)
UNION ALL SELECT 'median', median(r."value") FROM (SELECT unnest(width_rules) AS r FROM segment)
UNION ALL SELECT 'max', max(r."value") FROM (SELECT unnest(width_rules) AS r FROM segment);

-- name: water_subtype_class
-- (subtype, class, count)
SELECT coalesce(subtype, '(null)'), coalesce(class, '(null)'), count(*) FROM water GROUP BY ALL ORDER BY ALL;

-- name: land_subtype_class
-- (subtype, class, count)
SELECT coalesce(subtype, '(null)'), coalesce(class, '(null)'), count(*) FROM land GROUP BY ALL ORDER BY ALL;

-- name: land_use_subtype_class
-- (subtype, class, count)
SELECT coalesce(subtype, '(null)'), coalesce(class, '(null)'), count(*) FROM land_use GROUP BY ALL ORDER BY ALL;

-- name: land_cover_levels
-- (subtype, min_zoom, max_zoom, count)
SELECT coalesce(subtype, '(null)'), cartography.min_zoom, cartography.max_zoom, count(*)
FROM land_cover
GROUP BY ALL
ORDER BY ALL;

-- name: place_category
-- The first element of the category path, else the basic category.
SELECT coalesce(taxonomy.hierarchy[1], basic_category, '(none)'), count(*) FROM place GROUP BY ALL ORDER BY 2 DESC;

-- name: infrastructure_subtype_class
-- (subtype, class, count)
SELECT coalesce(subtype, '(null)'), coalesce(class, '(null)'), count(*)
FROM infrastructure
GROUP BY ALL
ORDER BY ALL;

-- name: road_one_way_by_class
-- (class, one-way road segments, all road segments). One-way: access denied heading
-- backward with no condition of mode, vehicle, time, use, recognition or range.
SELECT
    coalesce(class, '(null)'),
    count(*) FILTER (
        WHERE len(list_filter(
            coalesce(access_restrictions, []),
            lambda a: a.access_type = 'denied'
                AND a."when".heading = 'backward'
                AND a."when"."mode" IS NULL
                AND a."when".vehicle IS NULL
                AND a."when".during IS NULL
                AND a."when"."using" IS NULL
                AND a."when".recognized IS NULL
                AND a."between" IS NULL
        )) > 0
    ),
    count(*)
FROM segment
WHERE subtype = 'road'
GROUP BY ALL
ORDER BY ALL;

-- name: segment_indoor_covered
-- (subtype, flag, also a bridge or tunnel flag, segments). Flags of roads from road_flags,
-- of rail from rail_flags.
SELECT subtype, flag, list_has_any(all_flags, ['is_bridge', 'is_tunnel']), count(*)
FROM (
    SELECT
        subtype,
        unnest(['is_indoor', 'is_covered']) AS flag,
        flatten(list_transform(
            coalesce(CASE WHEN subtype = 'rail' THEN rail_flags ELSE road_flags END, []),
            lambda r: r."values"
        )) AS all_flags
    FROM segment
)
WHERE list_contains(all_flags, flag)
GROUP BY ALL
ORDER BY ALL;
