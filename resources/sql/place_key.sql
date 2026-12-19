-- The place key of a feature, `place_key(bbox)`: the Morton code of the centre of its
-- bounding box on a fixed grid of 2^24 x 2^24 cells over the whole world, longitudes -180
-- to 180 and latitudes -90 to 90 (a cell is about 2.4 m of longitude at the equator and
-- 1.2 m of latitude). A centre's column is floor((x + 180) * 2^24 / 360) and its row
-- floor((y + 90) * 2^24 / 180), kept within 0 to 2^24 - 1; the column's bits go to the even
-- places of the code and the row's to the odd places, spread with integer shifts and masks
-- (0x0000FFFF0000FFFF, 0x00FF00FF00FF00FF, 0x0F0F0F0F0F0F0F0F, 0x3333333333333333 and
-- 0x5555555555555555, written in decimal). The grid does not depend on the fetch, so any
-- two fetches order the rows they share alike. The fetch runs this once per connection.
CREATE OR REPLACE TEMP MACRO place_cell(value, low, span) AS
    least(greatest(CAST(floor((value - low) * 16777216 / span) AS BIGINT), 0), 16777215);
CREATE OR REPLACE TEMP MACRO place_spread_16(v) AS (v | (v << 16)) & 281470681808895;
CREATE OR REPLACE TEMP MACRO place_spread_8(v) AS (v | (v << 8)) & 71777214294589695;
CREATE OR REPLACE TEMP MACRO place_spread_4(v) AS (v | (v << 4)) & 1085102592571150095;
CREATE OR REPLACE TEMP MACRO place_spread_2(v) AS (v | (v << 2)) & 3689348814741910323;
CREATE OR REPLACE TEMP MACRO place_spread_1(v) AS (v | (v << 1)) & 6148914691236517205;
CREATE OR REPLACE TEMP MACRO place_spread(v) AS
    place_spread_1(place_spread_2(place_spread_4(place_spread_8(place_spread_16(v)))));
CREATE OR REPLACE TEMP MACRO place_key(b) AS
    place_spread(place_cell((b.xmin + b.xmax) / 2, -180, 360))
    | (place_spread(place_cell((b.ymin + b.ymax) / 2, -90, 180)) << 1);
