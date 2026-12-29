-- A general area keeps no address and only a point to about a kilometre (0.01 degrees). The API now
-- enforces this; this cleans the locations saved before it did.
UPDATE "locations" SET
  "address" = NULL,
  "lat" = round("lat"::numeric, 2)::double precision,
  "lng" = round("lng"::numeric, 2)::double precision
WHERE "area_only";
