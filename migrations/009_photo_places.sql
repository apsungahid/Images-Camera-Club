-- Where a photo was taken. Members pick a place from MapTiler's search.
-- With precision 'town' only the town is kept (name and a point about 5 km wide), never the exact spot.
ALTER TABLE photos ADD COLUMN place_name TEXT;
ALTER TABLE photos ADD COLUMN place_town TEXT;
ALTER TABLE photos ADD COLUMN place_country TEXT;
ALTER TABLE photos ADD COLUMN place_lat REAL;
ALTER TABLE photos ADD COLUMN place_lng REAL;
ALTER TABLE photos ADD COLUMN place_precision TEXT CHECK (place_precision IN ('exact', 'town'));
CREATE INDEX photos_place ON photos(place_lat, place_lng) WHERE place_lat IS NOT NULL;
