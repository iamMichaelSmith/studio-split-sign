const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const ejs = require('ejs');
const path = require('node:path');
const { startApp } = require('./helpers/isolated-app.cjs');
const {
  measurementIdFromEnv,
  sanitizeGaEvent,
  purchaseParamsFromStripeSession,
  claimPurchaseOnce
} = require('../services/analytics');
const { install } = require('../public/analytics-events.js');

const password = 'Isolated-release-password-123';

function get(baseUrl, pathname, host) {
  return new Promise((resolve, reject) => {
    const url = new URL(pathname, baseUrl);
    const request = http.get({
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      headers: host ? { host } : {}
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({
        status: response.statusCode,
        body: Buffer.concat(chunks).toString('utf8'),
        headers: response.headers
      }));
    });
    request.on('error', reject);
  });
}

function pendingEvents(html) {
  const match = html.match(/var pending = (\[[\s\S]*?\]);/);
  assert.ok(match, 'page renders the pending analytics queue');
  return JSON.parse(match[1]);
}

function pushPending(events) {
  const dataLayer = [];
  const debug = [];
  const gtag = (...args) => {
    dataLayer.push(args);
    if (args[0] === 'event') debug.push(['[analytics]', args[1], args[2]]);
  };
  events.forEach((item) => {
    gtag('event', item.name, item.params || {});
  });
  return { dataLayer, debug };
}

function sessionCookie(response) {
  const cookies = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : [response.headers.get('set-cookie') || ''];
  return cookies.map((cookie) => String(cookie).split(';')[0]).filter((part) => part.startsWith('sss.sid=')).join('; ');
}

function memoryStore() {
  const data = new Map();
  const queues = new Map();
  return {
    async get(id) { return data.has(id) ? data.get(id) : null; },
    async set(id, value) { data.set(id, value); },
    async withLock(key, work) {
      const previous = queues.get(key) || Promise.resolve();
      const current = previous.catch(() => {}).then(work);
      queues.set(key, current);
      try { return await current; }
      finally { if (queues.get(key) === current) queues.delete(key); }
    }
  };
}

function fakeWindow() {
  const dataLayer = [];
  const debug = [];
  const listeners = {};
  const doc = {
    __sssAnalyticsBound: false,
    addEventListener(type, fn) { listeners[type] = fn; }
  };
  const win = {
    document: doc,
    dataLayer,
    location: { origin: 'https://app.splitsheetstudio.com' },
    __SSS_ANALYTICS_DEBUG: true,
    console: { log: (...args) => debug.push(args) },
    gtag(command, name, params) { dataLayer.push([command, name, params]); }
  };
  install(win);
  return { win, listeners, dataLayer, debug };
}

function element(tag, attributes, closestMatch) {
  return {
    nodeType: 1,
    attributes,
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(attributes, name) ? attributes[name] : null; },
    closest(selector) { return selector === closestMatch ? this : null; }
  };
}

test('measurement id accepts the production stream and rejects placeholders', () => {
  assert.equal(measurementIdFromEnv('G-CZ4VX4CDFS'), 'G-CZ4VX4CDFS');
  assert.equal(measurementIdFromEnv('  G-TEST123456  '), 'G-TEST123456');
  assert.equal(measurementIdFromEnv(''), '');
  assert.equal(measurementIdFromEnv('REPLACE_WITH_GA4_MEASUREMENT_ID'), '');
  assert.equal(measurementIdFromEnv("G-TEST');alert(1)"), '');
});

test('purchase params require a paid session and fire once per transaction', async () => {
  const plans = {
    creator: { name: 'Creator', monthlyPriceUsdCents: 700, annualPriceUsdCents: 7000 }
  };
  assert.equal(purchaseParamsFromStripeSession({ id: 'cs_open', payment_status: 'unpaid', amount_total: 700, currency: 'usd' }), null);
  const plugin = purchaseParamsFromStripeSession({
    id: 'cs_plugin_1',
    payment_status: 'paid',
    payment_intent: 'pi_plugin_1',
    amount_total: 1900,
    currency: 'usd',
    customer_email: 'buyer@example.com',
    customer_details: { email: 'buyer@example.com', name: 'Buyer' }
  });
  assert.equal(plugin.name, 'purchase');
  assert.deepEqual(plugin.params.transaction_id, 'pi_plugin_1');
  assert.equal(plugin.params.value, 19);
  assert.equal(plugin.params.currency, 'USD');
  assert.equal(JSON.stringify(plugin).includes('@'), false);
  assert.equal(JSON.stringify(plugin).includes('Buyer'), false);

  const foreign = purchaseParamsFromStripeSession({
    id: 'cs_sub_other',
    payment_status: 'paid',
    amount_total: 700,
    currency: 'usd',
    client_reference_id: 'user-other',
    metadata: { checkoutType: 'subscription_plan', userId: 'user-other', planKey: 'creator', billingInterval: 'month' }
  }, { expectedUserId: 'user-owner', plans });
  assert.equal(foreign, null);

  const subscription = purchaseParamsFromStripeSession({
    id: 'cs_sub_1',
    payment_status: 'paid',
    amount_total: 0,
    currency: 'usd',
    client_reference_id: 'user-owner',
    metadata: { checkoutType: 'subscription_plan', userId: 'user-owner', planKey: 'creator', billingInterval: 'year' }
  }, { expectedUserId: 'user-owner', plans });
  assert.equal(subscription.params.transaction_id, 'cs_sub_1');
  assert.equal(subscription.params.value, 70);
  assert.equal(subscription.params.currency, 'USD');
  assert.equal(subscription.params.items[0].item_name, 'Creator');

  const store = memoryStore();
  const [first, second] = await Promise.all([
    claimPurchaseOnce(store, 'cs_sub_1'),
    claimPurchaseOnce(store, 'cs_sub_1')
  ]);
  assert.equal(first !== second, true);
  assert.equal(await claimPurchaseOnce(store, 'cs_sub_1'), false);
  assert.equal(sanitizeGaEvent('sign_up', { method: 'email', email: 'person@example.com' }).params.email, undefined);
});

test('click and checkout handlers push contact, plugin_download, and begin_checkout onto dataLayer', () => {
  const { listeners, dataLayer, debug } = fakeWindow();
  const mailto = element('a', { href: 'mailto:support@example.com?subject=Help' }, 'a[href]');
  listeners.click({ target: mailto });
  const download = element('a', { href: 'https://app.splitsheetstudio.com/downloads/plugin/purchase123?token=secret' }, 'a[href]');
  listeners.click({ target: download });
  const contactPage = element('a', { href: '/contact' }, 'a[href]');
  listeners.click({ target: contactPage });
  const mac = element('a', { href: '/downloads/plugin/mac/latest' }, 'a[href]');
  listeners.click({ target: mac });
  const form = element('form', {
    action: '/account/billing/checkout',
    'data-analytics-currency': 'USD',
    'data-analytics-value': '7.00',
    'data-analytics-item': 'creator'
  });
  listeners.submit({ target: form });

  assert.deepEqual(dataLayer.map((entry) => entry.slice(0, 2)), [
    ['event', 'contact'],
    ['event', 'plugin_download'],
    ['event', 'plugin_download'],
    ['event', 'begin_checkout']
  ]);
  assert.deepEqual(dataLayer[0][2].method, 'mailto');
  assert.equal(JSON.stringify(dataLayer[0][2]).includes('support@'), false);
  assert.equal(dataLayer[1][2].platform, 'windows');
  assert.equal(JSON.stringify(dataLayer[1][2]).includes('secret'), false);
  assert.equal(dataLayer[2][2].platform, 'mac');
  assert.equal(dataLayer[3][2].value, 7);
  assert.equal(dataLayer[3][2].currency, 'USD');
  assert.equal(dataLayer[3][2].item_id, 'creator');
  assert.equal(dataLayer[3][2].transport_type, 'beacon');
  assert.deepEqual(debug.map((entry) => entry[1]), ['contact', 'plugin_download', 'plugin_download', 'begin_checkout']);
});

test('checkout success renders one purchase event without customer details', async () => {
  const html = await ejs.renderFile(path.join(__dirname, '../views/checkout-success.ejs'), {
    gaMeasurementId: 'G-TEST123456',
    gaDebug: true,
    cspNonce: 'test-nonce',
    analyticsLinkerDomains: ['splitsheetstudio.com', 'app.splitsheetstudio.com'],
    consumeGaEvents: () => [{
      name: 'purchase',
      params: { transaction_id: 'pi_confirmed_1', value: 19, currency: 'USD', item_id: 'plugin' }
    }],
    purchase: { customerEmail: 'buyer@example.com', customerName: 'Buyer' },
    pluginName: 'Split Sheet Studio VST3 Plugin',
    pluginVersionLabel: '0.1.4',
    priceLabel: '$19.00',
    downloadHref: 'https://app.splitsheetstudio.com/downloads/plugin/abc?token=secret-token',
    pricingUrl: '/pricing',
    appUrl: 'https://app.splitsheetstudio.com'
  });
  const pending = pendingEvents(html);
  const fired = pushPending(pending);
  assert.equal(pending.length, 1);
  assert.equal(fired.dataLayer[0][1], 'purchase');
  assert.deepEqual(fired.dataLayer[0][2], {
    transaction_id: 'pi_confirmed_1',
    value: 19,
    currency: 'USD',
    item_id: 'plugin'
  });
  assert.equal(JSON.stringify(pending).includes('buyer@example.com'), false);
  assert.equal(JSON.stringify(pending).includes('secret-token'), false);
  assert.match(html, /googletagmanager\.com\/gtag\/js\?id=G-TEST123456/);
  assert.match(html, /send_page_view: false/);
});

test('GA4 tag loads on public and app pages and stays off when unset or on staging', async (t) => {
  const app = await startApp({
    GA_MEASUREMENT_ID: 'G-TEST123456',
    GA_DEBUG: 'true',
    STRIPE_SECRET_KEY: 'sk_test_analytics_invalid'
  });
  const blank = await startApp({ GA_MEASUREMENT_ID: '' });
  t.after(async () => {
    await app.stop();
    await blank.stop();
  });

  for (const pathname of ['/', '/signup', '/login', '/forgot-password', '/pricing', '/support', '/contact', '/checkout/cancel']) {
    const page = await get(app.baseUrl, pathname);
    assert.equal(page.status, 200, pathname);
    assert.match(page.body, /googletagmanager\.com\/gtag\/js\?id=G-TEST123456/, `${pathname} loads gtag`);
    assert.match(page.body, /\/analytics-events\.js/, `${pathname} loads event handlers`);
    const nonce = /nonce-([^';]+)/.exec(page.headers['content-security-policy'])[1];
    assert.ok(page.body.includes(`nonce="${nonce}"`), `${pathname} uses the CSP nonce`);
    assert.match(page.body, /send_page_view: false/);
    assert.match(page.body, /:id\/:token/);
  }

  const staging = await get(app.baseUrl, '/signup', 'staging.splitsheetstudio.test');
  assert.equal(staging.status, 200);
  assert.doesNotMatch(staging.body, /googletagmanager|gtag\(/);

  const unset = await get(blank.baseUrl, '/login');
  assert.equal(unset.status, 200);
  assert.doesNotMatch(unset.body, /googletagmanager|gtag\(/);

  const signup = await fetch(app.baseUrl + '/signup', {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: app.baseUrl },
    body: new URLSearchParams({
      email: 'ga-signup@example.test',
      password,
      displayName: 'GA Signup',
      next: '/split-sheet'
    })
  });
  assert.equal(signup.status, 303, await signup.text());
  const cookie = sessionCookie(signup);
  assert.ok(cookie);
  assert.match(app.getOutput(), /"event":"analytics_event","name":"sign_up"/);

  const tool = await fetch(app.baseUrl + '/split-sheet', { headers: { cookie } });
  const toolHtml = await tool.text();
  assert.equal(tool.status, 200);
  const signUp = pendingEvents(toolHtml);
  const signUpLayer = pushPending(signUp);
  assert.equal(signUpLayer.dataLayer.some((entry) => entry[1] === 'sign_up' && entry[2].method === 'email'), true);
  assert.equal(JSON.stringify(signUp).includes('ga-signup@example.test'), false);

  const repeat = await fetch(app.baseUrl + '/split-sheet', { headers: { cookie } });
  assert.deepEqual(pendingEvents(await repeat.text()), []);

  const plans = await fetch(app.baseUrl + '/account?tab=plans', { headers: { cookie } });
  const plansHtml = await plans.text();
  assert.equal(plans.status, 200);
  assert.match(plansHtml, /data-analytics-value="7\.00"/);
  assert.match(plansHtml, /data-analytics-value="70\.00"/);
  assert.match(plansHtml, /data-analytics-value="19\.00"/);
  assert.match(plansHtml, /data-analytics-value="190\.00"/);
  assert.match(plansHtml, /data-analytics-item="creator"/);

  const unpaid = await fetch(app.baseUrl + '/account?tab=plans&billing=success&session_id=cs_not_a_real_payment', { headers: { cookie } });
  const unpaidHtml = await unpaid.text();
  assert.equal(unpaid.status, 200);
  assert.equal(pendingEvents(unpaidHtml).some((event) => event.name === 'purchase'), false);
  assert.equal(unpaidHtml.includes('ga-signup@example.test') && JSON.stringify(pendingEvents(unpaidHtml)).includes('@'), false);

  const body = new URLSearchParams();
  body.append('songTitle', 'Analytics Song');
  body.append('date', '2026-12-07');
  body.append('rightsScope', 'composition');
  body.append('allPartiesAgree', 'yes');
  body.append('collectSignaturesByInvite', 'yes');
  for (const contributor of [
    ['Avery Stone', 'Writer', 'avery-analytics@example.test', '50', '50'],
    ['Jordan Reed', 'Producer', 'jordan-analytics@example.test', '50', '50']
  ]) {
    body.append('legalName', contributor[0]);
    body.append('role', contributor[1]);
    body.append('email', contributor[2]);
    body.append('writerShare', contributor[3]);
    body.append('publisherShare', contributor[4]);
  }
  const sent = await fetch(app.baseUrl + '/split-sheet', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: app.baseUrl, cookie },
    body
  });
  const sentHtml = await sent.text();
  assert.equal(sent.status, 200, sentHtml.slice(0, 500));
  const sentEvents = pendingEvents(sentHtml);
  const sentLayer = pushPending(sentEvents);
  assert.equal(sentLayer.dataLayer.some((entry) => entry[1] === 'split_sheet_sent' && entry[2].method === 'invite'), true);
  assert.equal(JSON.stringify(sentEvents).includes('avery-analytics@example.test'), false);
  assert.equal(JSON.stringify(sentEvents).includes('Analytics Song'), false);
  assert.match(app.getOutput(), /"event":"analytics_event","name":"split_sheet_sent"/);

  const template = require('node:fs').readFileSync(path.join(__dirname, '../deploy/aws/task-definition.template.json'), 'utf8');
  const stagingTask = require('node:fs').readFileSync(path.join(__dirname, '../deploy/aws/task-definition.staging.json'), 'utf8');
  assert.match(template, /"name": "GA_MEASUREMENT_ID", "value": "G-CZ4VX4CDFS"/);
  assert.match(stagingTask, /"name": "GA_MEASUREMENT_ID"/);
  assert.match(stagingTask, /G-CZ4VX4CDFS/);
});
