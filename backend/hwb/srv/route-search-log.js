const cds = require('@sap/cds');

// The server log names a route search but never its parameters: the rest of the line is cut
// and decimals in rejections are masked.
const SEARCH = /^(.*?\b(?:calculate(?:Guest)?HikingRoute|search(?:Guest)?HikingRoutes)\b).*$/s;
const START = /^(?:latitude|longitude)Start$/;

const cut = arg => typeof arg === 'string' ? arg.replace(SEARCH, '$1') : arg;

function redactRequest(args) {
  const isSearch = args.some(arg => typeof arg === 'string' && SEARCH.test(arg));
  // The logged query options may hold the parameters as well.
  return isSearch ? args.filter(arg => typeof arg !== 'object').map(cut) : args;
}

// A batch hides the search from the request URL, so the rejection itself is checked too.
const isSearchRejection = error => SEARCH.test(cds.context?.http?.req?.originalUrl) || SEARCH.test(error.message)
  || [error, ...(error.details ?? [])].some(({ target }) => START.test(target));

function redactRejection(args) {
  return args.map(arg => arg instanceof Error && arg.status < 500 && isSearchRejection(arg)
    ? cut(arg.message).replace(/\d+[.,]\d+/g, '…')
    : arg);
}

function keepRouteStartsOutOfLogs() {
  const odata = cds.log('odata');
  const proxy = cds.log('cov2ap/hpm');
  for (const [log, level, redact] of [
    [odata, 'info', redactRequest], [odata, 'warn', redactRejection],
    [proxy, 'info', redactRequest], [proxy, 'error', redactRequest],
  ]) {
    const write = log[level];
    log[level] = (...args) => write(...redact(args));
  }
}

module.exports = { keepRouteStartsOutOfLogs };
