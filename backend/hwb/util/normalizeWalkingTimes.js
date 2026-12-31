// Match Math.round(meters * 0.9) on both engines. In particular, keep the
// binary64 product and compare its fractional part without first adding 0.5.
const walkingTimesSql = `
WITH products AS (
  SELECT ID, distanceMeters * CAST(0.9 AS DOUBLE PRECISION) AS seconds
  FROM hwb_db_TravelTimes
  WHERE travelMode = 'walk' AND distanceMeters > 0
), rounded AS (
  SELECT ID, CAST(CASE WHEN seconds < 60 THEN 60
    ELSE floor(seconds) + CASE WHEN seconds - floor(seconds) >= 0.5 THEN 1 ELSE 0 END
    END AS BIGINT) AS seconds
  FROM products
)
UPDATE hwb_db_TravelTimes
SET durationSeconds = rounded.seconds
FROM rounded
WHERE hwb_db_TravelTimes.ID = rounded.ID
  AND hwb_db_TravelTimes.durationSeconds IS DISTINCT FROM rounded.seconds`;

const tourTimesSql = `
WITH totals AS (
  SELECT tour.ID, sum(segment.durationSeconds) AS seconds
  FROM hwb_db_Tours AS tour
  JOIN hwb_db_Tour2TravelTime AS link ON link.tour_ID = tour.ID
  LEFT JOIN hwb_db_TravelTimes AS segment ON segment.ID = link.travelTime_ID
  GROUP BY tour.ID, tour.idListTravelTimes
  HAVING count(*) = count(segment.durationSeconds)
    AND (coalesce(tour.idListTravelTimes, '') = ''
      OR (length(replace(tour.idListTravelTimes, ';', '')) = sum(length(CAST(link.travelTime_ID AS TEXT)))
        AND count(*) = sum(CASE WHEN (';' || tour.idListTravelTimes || ';')
          LIKE ('%;' || CAST(link.travelTime_ID AS TEXT) || ';%') THEN 1 ELSE 0 END)))
)
UPDATE hwb_db_Tours
SET duration = totals.seconds
FROM totals
WHERE hwb_db_Tours.ID = totals.ID
  AND hwb_db_Tours.duration IS DISTINCT FROM totals.seconds`;

module.exports = { walkingTimesSql, tourTimesSql };
