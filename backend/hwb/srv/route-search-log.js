const cds = require('@sap/cds');

// The server log never contains the position a route starts from. That includes rejected input and
// the former GET calls of older app versions, which now end with 404.
const FORMER_SEARCH = /^(.*?\bcalculate(?:Guest)?HikingRoute)\b.*$/s;
const START = /^(?:latitude|longitude)(?:Start)?$/;

function redact(arg) {
  if (typeof arg === 'string') return arg.replace(FORMER_SEARCH, '$1');
  if (!(arg instanceof Error)) return arg;
  if (FORMER_SEARCH.test(arg.message)) return arg.message.replace(FORMER_SEARCH, '$1');
  const rejected = [arg, ...(arg.details ?? [])].find(({ target }) => START.test(target));
  return rejected ? `${rejected.code} ${rejected.target}` : arg;
}

function keepRouteStartsOutOfLogs() {
  const log = cds.log('odata');
  for (const level of ['info', 'warn']) {
    const write = log[level];
    log[level] = (...args) => write(...args.map(redact));
  }
}

module.exports = { keepRouteStartsOutOfLogs };
