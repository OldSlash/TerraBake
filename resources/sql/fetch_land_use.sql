-- Land use: every column of the release file, the geometry as plain WKB, and a JSON
-- text copy of each nested column the bake reads. Features whose bbox overlaps the
-- fetch region's box on all four sides are kept whole, ordered by place (place_key.sql),
-- then by id. ${files}, ${west}, ${south}, ${east} and ${north} are filled in by the fetch.
SELECT
    *,
    ST_AsWKB(geometry) AS geometry_wkb,
    CAST(to_json(source_tags) AS VARCHAR) AS source_tags_json,
    CAST(to_json(sources) AS VARCHAR) AS sources_json
FROM read_parquet(${files}, hive_partitioning = false)
WHERE bbox.xmin <= ${east}
  AND bbox.xmax >= ${west}
  AND bbox.ymin <= ${north}
  AND bbox.ymax >= ${south}
ORDER BY place_key(bbox), id
