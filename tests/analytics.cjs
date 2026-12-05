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

test('email signup queues sign_up and the redirected split-sheet page emits it', async (t) => {
  const app = await startApp({ GA_MEASUREMENT_ID: 'G-TEST123456' });
  t.after(() => app.stop());
  const signup = await fetch(app.baseUrl + '/signup', {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: app.baseUrl },
    body: new URLSearchParams({
      email: 'ga-signup@example.test',
      password: 'Isolated-release-password-123',
      displayName: 'GA Signup',
      next: '/split-sheet'
    })
  });
  assert.equal(signup.status, 303);
  assert.equal(signup.headers.get('location'), '/split-sheet');
  const cookie = String(signup.headers.get('set-cookie') || '').split(';')[0];
  assert.ok(cookie, 'session cookie is set');
  const tool = await fetch(app.baseUrl + '/split-sheet', { headers: { cookie } });
  assert.equal(tool.status, 200);
  const html = await tool.text();
  assert.match(html, /"name":"sign_up"/);
  assert.match(html, /"method":"email"/);
});

test('privacy policy names Analytics, links Google policies, and shows December 4, 2026', async (t) => {
  const app = await startApp({ GA_MEASUREMENT_ID: 'G-TEST123456' });
  t.after(() => app.stop());
  const privacy = await get(app.baseUrl, '/legal/privacy');
  assert.equal(privacy.status, 200);
  assert.match(privacy.body, /Last updated: December 4, 2026/);
  assert.match(privacy.body, /We use Google Analytics 4 to understand how people find and use Split Sheet Studio/);
  assert.match(privacy.body, /href="https:\/\/policies\.google\.com\/privacy"/);
  assert.match(privacy.body, /href="https:\/\/tools\.google\.com\/dlpage\/gaoptout"/);
  assert.match(privacy.body, /We do not use Google Analytics data for advertising personalization/);
  const terms = await get(app.baseUrl, '/legal/terms');
  assert.equal(terms.status, 200);
  assert.match(terms.body, /Last updated: September 13, 2026/);
  assert.doesNotMatch(terms.body, /Google Analytics 4/);
});
