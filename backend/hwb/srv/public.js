const cds = require("@sap/cds");
const { compactCoordinatesResult } = require("./route-geometry");
const { isPremiumEnabled } = require("./premium");
const { createGuestRouteLimiter, validateGuestParameters } = require("./guest-route-planning");

module.exports = class extends cds.ApplicationService {
  init() {
    const limitGuestRoutes = createGuestRouteLimiter();
    this.on("searchGuestHikingRoutes", async req => {
      // The answer depends on the guest's start: keep it out of shared caches.
      req.http?.res?.setHeader("Cache-Control", "no-store");
      let params;
      try {
        params = validateGuestParameters(req.data);
      } catch (error) {
        return req.reject(400, error.message);
      }
      // Required lazily: the api service module loads after this one.
      const { planHikingRoutes, GUEST_PLANNER_ID } = require("./hwb-service");
      const api = await cds.connect.to("api");
      const outcome = await limitGuestRoutes(() =>
        planHikingRoutes.call(api, params, [GUEST_PLANNER_ID], GUEST_PLANNER_ID, { withApproach: !isPremiumEnabled() }));
      if (outcome.limited) {
        req.http?.res?.setHeader("Retry-After", "60");
        return req.reject(429, "Too many guest route requests. Please try again in a minute.");
      }
      return outcome.value;
    });
    this.before("READ", ["AppAnnouncements", "AppUpdatePrompts"], req => {
      req.http?.res?.setHeader("Cache-Control", "no-store");
    });
    this.after(
      "READ",
      "Stampboxes",
      require("./stamp-notices").attachActiveNotices,
    );
    this.after("READ", "Stampboxes", compactCoordinatesResult);
    this.after("READ", "ParkingSpots", compactCoordinatesResult);
    return super.init();
  }
};
