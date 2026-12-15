const cds = require("@sap/cds");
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
    return super.init();
  }
};
