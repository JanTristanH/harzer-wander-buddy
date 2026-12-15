const cds = require("@sap/cds");
const { compactCoordinatesResult } = require("./route-geometry");

module.exports = class extends cds.ApplicationService {
  init() {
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
