const assert = require('node:assert/strict');
const { test } = require('node:test');
const cds = require('@sap/cds/lib');

cds.env.requires.auth = { kind: 'mocked' };
const server = cds.test('serve', 'all', '--in-memory');

test('framing protection covers static files, SPA fallback, CAP and errors', async () => {
  const requests = [
    ['/', 'GET'],
    ['/app/pbc/einladung/', 'GET'],
    ['/legal/impressum', 'GET'],
    ['/legal/datenschutz', 'GET'],
    ['/legal/konto-loeschen', 'GET'],
    ['/legal/content', 'GET'],
    // Public static files are served before authentication.
    ['/app/pbc/manifest.json', 'GET'],
    // Exercise both direct static paths and the extensionless SPA fallback.
    ['/app/rnweb/index.html', 'GET'],
    ['/app/rnweb/stamps/frame-protection-test', 'GET'],
    ['/app/rnweb/stamps/frame-protection-test', 'HEAD'],
    ['/odata/v4/public/$metadata', 'GET'],
    ['/does-not-exist.html', 'GET'],
  ];

  for (const [path, method] of requests) {
    const response = await fetch(`${server.url}${path}`, {
      method,
      headers: { accept: 'text/html' },
    });

    assert.equal(response.headers.get('x-frame-options'), 'SAMEORIGIN', path);
    if (response.status < 400) {
      const policy = response.headers.get('content-security-policy');
      assert.match(policy, /frame-ancestors 'self'/, path);
      assert.match(policy, /script-src 'self' 'sha256-[^']+';/, path);
      assert.match(policy, /object-src 'none'/, path);
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff', path);
    }
    // Release web assets are optional in a source-only checkout; error responses
    // must retain X-Frame-Options too (Express owns the CSP on error pages).
    if (!path.startsWith('/app/rnweb/') && path !== '/does-not-exist.html') {
      assert.equal(response.status, 200, path);
    }
    if (path === '/' || path === '/app/pbc/einladung/') {
      const html = await response.text();
      assert.match(html, /http-equiv="refresh"/);
      assert.doesNotMatch(html, /<script/);
    } else await response.arrayBuffer();
  }
});

test('old UI5 addresses redirect to the web app start page', async () => {
  for (const path of ['/app/frontendhwb', '/app/frontendhwb/webapp/index.html?x=1', '/app/frontendhwb/dist/index.html', '/frontendhwb/webapp/index.html']) {
    const response = await fetch(`${server.url}${path}`, { redirect: 'manual' });
    assert.equal(response.status, 302, path);
    assert.equal(response.headers.get('location'), '/app/rnweb/', path);
    assert.equal(response.headers.get('x-frame-options'), 'SAMEORIGIN', path);
  }
});
