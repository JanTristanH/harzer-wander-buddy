// The freely chosen start of a tour. It can be a home address, while tours, their route segments and
// preview images are readable by others. So it never becomes part of those: the walks from and to the
// start are stored apart, only their owner can read them, and everybody else sees the tour from its
// first stop on.
const cds = require('@sap/cds/lib');

// Longer walks would fail or take a whole day, e.g. for a start in another city.
const MAX_START_DISTANCE_METERS = 20000;
// The route may begin at the nearest way. Farther off, the start is not connected to it.
const MAX_START_GAP_METERS = 300;
const UNREACHABLE = 'Von deiner Stecknadel führt kein Wanderweg zur Tour. Setze sie näher an einen Weg oder an die nächste Station.';
const LAST_RANK = 32767;

/** The start of a request, null without one. Error messages must not contain it. */
function readTourStart({ latitudeStart, longitudeStart, returnToStart }) {
  if (latitudeStart == null && longitudeStart == null) return null;
  const [latitude, longitude] = [latitudeStart, longitudeStart].map(value => value == null ? NaN : Number(value));
  if (!(Math.abs(latitude) <= 90) || !(Math.abs(longitude) <= 180)) {
    throw Object.assign(new Error('The start of the tour is invalid.'), { status: 400 });
  }
  return { latitude, longitude, returns: returnToStart === true };
}

const unreachable = () => Object.assign(new Error(UNREACHABLE), { status: 422, code: 'TOUR_START_UNREACHABLE' });

/** Walks from the start to the first stop and, for a round trip, from the last stop back. */
async function buildStartLegs({ tourId, start, first, last, stored, distanceBetween, calculateWalk }) {
  const known = stored && Number(stored.latitude) === start.latitude && Number(stored.longitude) === start.longitude
    ? JSON.parse(stored.legs) : [];
  const legs = [];
  const addLeg = async (stop, isReturn) => {
    const ends = isReturn ? { fromPoi: stop.ID, toPoi: tourId } : { fromPoi: tourId, toPoi: stop.ID };
    const same = known.find(({ travelTime }) => travelTime.fromPoi === ends.fromPoi && travelTime.toPoi === ends.toPoi);
    if (same) return legs.push(same);
    if (!(distanceBetween(start, stop) <= MAX_START_DISTANCE_METERS)) throw unreachable();
    const walk = await calculateWalk(...(isReturn ? [stop, start] : [start, stop]), coordinates => {
      const [longitude, latitude] = coordinates.at(isReturn ? -1 : 0);
      const gap = distanceBetween(start, { latitude, longitude });
      if (!(gap <= MAX_START_GAP_METERS)) return null;
      // Lead the line to the start itself, so that it also counts as distance.
      const own = [start.longitude, start.latitude];
      return { gap, coordinates: isReturn ? [...coordinates, own] : [own, ...coordinates] };
    });
    if (!walk) throw unreachable();
    const ID = cds.utils.uuid();
    return legs.push({ travelTime_ID: ID, tour_ID: tourId, rank: isReturn ? LAST_RANK : 0,
      travelTime: { ID, ...ends, travelMode: 'walk', ...walk } });
  };
  await addLeg(first, false);
  if (start.returns) await addLeg(last, true);
  return legs;
}

const sumOf = (legs, field) => legs.reduce((sum, { travelTime }) => sum + (Number(travelTime[field]) || 0), 0);
const elevationOf = (legs, field) => legs.some(({ travelTime }) => travelTime[field] == null) ? null : sumOf(legs, field);

function toStartRow(tourId, createdBy, { latitude, longitude }, legs, onlyStop = null) {
  return {
    tour_ID: tourId, createdBy, latitude, longitude, legs: JSON.stringify(legs),
    distance: sumOf(legs, 'distanceMeters'),
    duration: sumOf(legs, 'durationSeconds'),
    elevationGain: elevationOf(legs, 'elevationGain'),
    elevationLoss: elevationOf(legs, 'elevationLoss'),
    onlyStop,
  };
}

/** Adds the walks from and to the start to the totals of a tour, as far as they were selected. */
function addStartToTotals(tour, start) {
  for (const [total, field] of [['distance', 'distance'], ['duration', 'duration'],
    ['totalElevationGain', 'elevationGain'], ['totalElevationLoss', 'elevationLoss']]) {
    if (!(total in tour)) continue;
    if (field.startsWith('elevation') && (tour[total] == null || start[field] == null)) tour.elevationIncomplete = true;
    if (tour[total] != null || start[field] != null) tour[total] = (Number(tour[total]) || 0) + (Number(start[field]) || 0);
  }
  return tour;
}

/** Only the owner gets totals that include the start; for everybody else the tour begins at its first stop. */
async function addOwnStarts(tours, userId) {
  const ids = tours.map(tour => tour.ID).filter(Boolean);
  if (!ids.length) return;
  const starts = await cds.ql.SELECT.from('hwb.db.TourStarts')
    .columns('tour_ID', 'distance', 'duration', 'elevationGain', 'elevationLoss').where({ createdBy: userId });
  const byTour = new Map(starts.map(start => [start.tour_ID, start]));
  for (const tour of tours) if (byTour.has(tour.ID)) addStartToTotals(tour, byTour.get(tour.ID));
}

/** The stop of tours that lead from the start to a single stop, so that no shared segment knows it. */
async function readOnlyStops(tourIds) {
  const starts = tourIds.length ? await cds.ql.SELECT.from('hwb.db.TourStarts').columns('tour_ID', 'onlyStop')
    .where({ onlyStop: { '!=': null }, tour_ID: { in: tourIds } }) : [];
  return new Map(starts.map(({ tour_ID, onlyStop }) => [tour_ID, [onlyStop]]));
}

const deleteTourStart = tourId => cds.ql.DELETE.from('hwb.db.TourStarts').where({ tour_ID: tourId });

module.exports = { readTourStart, buildStartLegs, toStartRow, addStartToTotals, addOwnStarts, readOnlyStops, deleteTourStart };
