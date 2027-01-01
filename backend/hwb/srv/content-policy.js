// Only the Expo Router hydration flag may run inline.
const hydrationHash = require("node:crypto").createHash("sha256")
  .update("globalThis.__EXPO_ROUTER_HYDRATE__=true;").digest("base64");

/** The web app calls the Wander-Assistent directly, so its origin has to be allowed (docs/wander-assistent.md). */
function contentPolicy(assistantUrl) {
  const assistant = assistantUrl?.trim() ? ` ${new URL(assistantUrl.trim()).origin}` : "";
  return [
    "default-src 'self'", "frame-ancestors 'self'", "base-uri 'none'", "object-src 'none'",
    "form-action 'self'", "frame-src 'none'",
    `script-src 'self' 'sha256-${hydrationHash}'`, "style-src 'self' 'unsafe-inline'",
    "worker-src 'self' blob:", "font-src 'self' data:", "img-src 'self' https: blob: data:",
    "media-src 'self' blob: data:", `connect-src 'self' https://*.supabase.co https://*.openfreemap.org https://*.openstreetmap.org${assistant} blob: data:`,
  ].join("; ");
}

module.exports = { contentPolicy };
