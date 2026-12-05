const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { startApp } = require('./helpers/isolated-app.cjs');

function get(baseUrl, pathname, host) {
  return new Promise((resolve, reject) => {
    const url = new URL(pathname, baseUrl);
    const request = http.get({ hostname: url.hostname, port: url.port, path: url.pathname + url.search, headers: host ? { Host: host } : {} }, (response) => {
      let body = '';
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, body, headers: response.headers }));
    });
    request.on('error', reject);
  });
}

test('GA4 tag loads on public and auth pages with the CSP nonce, and never on staging hosts', async (t) => {
  const app = await startApp({ GA_MEASUREMENT_ID: 'G-TEST123456' });
  t.after(() => app.stop());
  for (const pathname of ['/signup', '/login', '/forgot-password', '/pricing', '/support']) {
    const page = await get(app.baseUrl, pathname);
    assert.equal(page.status, 200, pathname);
    assert.match(page.body, /googletagmanager\.com\/gtag\/js\?id=G-TEST123456/, `${pathname} loads gtag`);
    const nonce = /nonce-([^';]+)/.exec(page.headers['content-security-policy'])[1];
    assert.ok(page.body.includes(`nonce="${nonce}"`), `${pathname} uses the CSP nonce`);
    assert.match(page.body, /send_page_view: false/);
    assert.match(page.body, /:id\/:token/, 'signer token sanitizer present');
  }
  const staging = await get(app.baseUrl, '/signup', 'staging.splitsheetstudio.test');
  assert.equal(staging.status, 200);
  assert.doesNotMatch(staging.body, /googletagmanager|gtag\(/, 'no GA4 on staging hosts');
});

test('GA4 tag stays off when GA_MEASUREMENT_ID is blank', async (t) => {
  const app = await startApp({ GA_MEASUREMENT_ID: '' });
  t.after(() => app.stop());
  const page = await get(app.baseUrl, '/signup');
  assert.equal(page.status, 200);
  assert.doesNotMatch(page.body, /googletagmanager|gtag\(/);
});
