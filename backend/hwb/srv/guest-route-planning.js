const tourAutomation = require('./tour-automation');

// Guests plan a solo walking round without friends, stampings or car legs.
// The route search is CPU-bound and unauthenticated, so the service caps the
// parameters, the parallel searches and the searches per minute for all guests.
// Matches the planner's own input limits (12 hours, 20 stamps).
const GUEST_LIMITS = { maxDuration: 12 * 60 * 60, minStampCount: 20 };
const MAX_PARALLEL_SEARCHES = 2;
const MAX_SEARCHES_PER_MINUTE = 30;

function createGuestRouteLimiter({
  maxParallel = MAX_PARALLEL_SEARCHES,
  maxPerMinute = MAX_SEARCHES_PER_MINUTE,
  now = Date.now,
} = {}) {
  let running = 0;
  let started = [];
  return async function run(task) {
    const time = now();
    started = started.filter(at => time - at < 60000);
    if (running >= maxParallel || started.length >= maxPerMinute) return { limited: true };
    running += 1;
    started.push(time);
    try {
      return { limited: false, value: await task() };
    } finally {
      running -= 1;
    }
  };
}

function validateGuestParameters(data) {
  const params = tourAutomation.validateParameters({
    maxDepth: 12,
    maxDuration: data.maxDuration,
    maxDistance: data.maxDistance,
    minStampCount: data.minStampCount,
    allowDriveInRoute: false,
    latitudeStart: data.latitudeStart,
    longitudeStart: data.longitudeStart,
    groupMode: 'missing_any',
    ensureResult: data.ensureResult,
  });
  for (const [key, max] of Object.entries(GUEST_LIMITS)) {
    if (params[key] > max) throw new Error(`${key} must be at most ${max} when planning as a guest.`);
  }
  return params;
}

module.exports = { createGuestRouteLimiter, validateGuestParameters, GUEST_LIMITS };
