const { createServer } = require('node:http');

async function fakeBRouter(t, respond) {
  const requests = [];
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    // Like BRouter: only the values are decoded.
    const params = Object.fromEntries(body.split('&').map(pair => pair.split('=')).map(([name, value]) =>
      [name, decodeURIComponent(value)]));
    requests.push({ method: request.method, url: request.url, params });
    respond(requests.length, response);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const previous = process.env.BROUTER_URL;
  process.env.BROUTER_URL = `http://127.0.0.1:${server.address().port}`;
  t.after(() => {
    if (previous === undefined) delete process.env.BROUTER_URL;
    else process.env.BROUTER_URL = previous;
  });
  return requests;
}

function sendRoute(response, coordinates, distance = 5400, seconds = 123) {
  response.setHeader('content-type', 'application/json');
  response.end(JSON.stringify({
    features: [{
      properties: { 'track-length': String(distance), 'total-time': String(seconds) },
      geometry: { type: 'LineString', coordinates },
    }],
  }));
}

module.exports = { fakeBRouter, sendRoute };
