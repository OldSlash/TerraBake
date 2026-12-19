-- Road, rail and water segments: every column of the release file, the geometry as plain WKB, and a JSON
-- text copy of each nested column the bake reads. Features whose bbox overlaps the
-- fetch region's box on all four sides are kept whole, ordered by place (place_key.sql),
-- then by id. ${files}, ${west}, ${south}, ${east} and ${north} are filled in by the fetch.
SELECT
    *,
    ST_AsWKB(geometry) AS geometry_wkb,
    CAST(to_json(road_flags) AS VARCHAR) AS road_flags_json,
    CAST(to_json(rail_flags) AS VARCHAR) AS rail_flags_json,
    CAST(to_json(level_rules) AS VARCHAR) AS level_rules_json,
    CAST(to_json(subclass_rules) AS VARCHAR) AS subclass_rules_json,
    CAST(to_json(width_rules) AS VARCHAR) AS width_rules_json,
    CAST(to_json(connectors) AS VARCHAR) AS connectors_json,
    CAST(to_json(access_restrictions) AS VARCHAR) AS access_restrictions_json,
    CAST(to_json(sources) AS VARCHAR) AS sources_json
FROM read_parquet(${files}, hive_partitioning = false)
WHERE bbox.xmin <= ${east}
  AND bbox.xmax >= ${west}
  AND bbox.ymin <= ${north}
  AND bbox.ymax >= ${south}
ORDER BY place_key(bbox), id
