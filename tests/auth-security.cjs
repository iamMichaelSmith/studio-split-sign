const assert = require('node:assert/strict');
const test = require('node:test');
const Database = require('better-sqlite3');
const { createAuthService } = require('../services/auth-service');
const { PLAN_DEFINITIONS, buildUsageSummary, planForUser } = require('../services/plan-service');
const { validateProductionRuntime } = require('../services/runtime-config');

function fixture(options = {}) {
  const db = new Database(':memory:');
  const config = { db, tokenSecret: 'isolated-auth-regression-secret', requireEmailVerification: true, ...options };
  const auth = createAuthService(config);
  return { db, config, auth };
}

const account = { email: 'avery@example.test', password: 'Isolated-test-password-123', displayName: 'Avery Stone' };

function productionEnvironment(overrides = {}) {
  return {
    NODE_ENV: 'production',
    SESSION_SECRET: 'production-session-secret-with-enough-length',
    API_TOKEN_SECRET: 'production-api-token-secret-with-enough-length',
    PDF_LINK_SECRET: 'production-pdf-link-secret-with-enough-length',
    ADMIN_USER: 'release-admin',
    ADMIN_PASS: 'Release-admin-password-123',
    REQUIRE_EMAIL_VERIFICATION: 'true',
    AUTH_DEBUG_TOKENS: 'false',
    FROM_EMAIL: 'no-reply@example.test',
    SUPPORT_EMAIL: 'support@example.test',
    REDIS_URL: 'redis://localhost:6379',
    S3_BUCKET: 'private-artifacts',
    PGSSLMODE: 'verify-full',
    PG_SSL_REJECT_UNAUTHORIZED: 'true',
    PG_SSL_CA_PATH: __filename,
    STRIPE_SECRET_KEY: 'disabled',
    STRIPE_WEBHOOK_SECRET: 'disabled',
    ...overrides
  };
}

async function verifiedSession(auth) {
  const registered = await auth.registerUser(account);
  await auth.verifyEmailToken(registered.verificationToken);
  return auth.createSession(account);
}

test('unverified signup does not issue API credentials', async () => {
  const { db, auth } = fixture();
  try {
    const result = await auth.registerUser(account);
    assert.ok(result.verificationToken);
    assert.equal(result.accessToken, undefined);
    assert.equal(result.refreshToken, undefined);
    await assert.rejects(auth.createSession(account), { statusCode: 403 });
  } finally { db.close(); }
});

test('server restart never verifies an unverified account', async () => {
  const { db, auth, config } = fixture();
  try {
    const result = await auth.registerUser(account);
    const restarted = createAuthService(config);
    assert.equal((await restarted.getUserById(result.user.id)).emailVerifiedAt, null);
    await assert.rejects(restarted.createSession(account), { statusCode: 403 });
    await restarted.verifyEmailToken(result.verificationToken);
    assert.ok((await restarted.createSession(account)).accessToken);
  } finally { db.close(); }
});

test('previously issued unverified tokens cannot bypass verification enforcement', async () => {
  const { db, auth, config } = fixture({ requireEmailVerification: false });
  try {
    const registered = await auth.registerUser(account);
    assert.ok(registered.accessToken);
    const enforced = createAuthService({ ...config, requireEmailVerification: true });
    await assert.rejects(enforced.getSessionByAccessToken(registered.accessToken), { statusCode: 403 });
    await assert.rejects(enforced.refreshSession({ refreshToken: registered.refreshToken }), { statusCode: 403 });
  } finally { db.close(); }
});

test('inactive accounts cannot use existing access or refresh tokens', async () => {
  const { db, auth } = fixture();
  try {
    const session = await verifiedSession(auth);
    db.prepare('UPDATE users SET status = ? WHERE id = ?').run('disabled', session.user.id);
    await assert.rejects(auth.getSessionByAccessToken(session.accessToken), { statusCode: 401 });
    await assert.rejects(auth.refreshSession({ refreshToken: session.refreshToken }), { statusCode: 401 });
  } finally { db.close(); }
});

test('password reset revokes API credentials and consumes its token', async () => {
  const { db, auth } = fixture();
  try {
    const session = await verifiedSession(auth);
    const reset = await auth.createPasswordResetRequest({ email: account.email });
    await auth.resetPasswordWithToken({ token: reset.token, password: 'Replacement-test-password-456' });
    await assert.rejects(auth.getSessionByAccessToken(session.accessToken), { statusCode: 401 });
    await assert.rejects(auth.refreshSession({ refreshToken: session.refreshToken }), { statusCode: 401 });
    await assert.rejects(auth.resetPasswordWithToken({ token: reset.token, password: account.password }), { statusCode: 400 });
    await assert.rejects(auth.createSession(account), { statusCode: 401 });
    assert.ok((await auth.createSession({ ...account, password: 'Replacement-test-password-456' })).accessToken);
  } finally { db.close(); }
});

test('expired verification and reset tokens are rejected', async () => {
  const { db, auth } = fixture();
  try {
    const registered = await auth.registerUser(account);
    db.prepare('UPDATE email_verification_tokens SET expires_at = ?').run('2000-01-01T00:00:00.000Z');
    await assert.rejects(auth.verifyEmailToken(registered.verificationToken), { statusCode: 400 });
    const reset = await auth.createPasswordResetRequest({ email: account.email });
    db.prepare('UPDATE password_reset_tokens SET expires_at = ?').run('2000-01-01T00:00:00.000Z');
    await assert.rejects(auth.resetPasswordWithToken({ token: reset.token, password: account.password }), { statusCode: 400 });
  } finally { db.close(); }
});

test('refresh rotation and logout revoke superseded credentials', async () => {
  const { db, auth } = fixture();
  try {
    const session = await verifiedSession(auth);
    const next = await auth.refreshSession({ refreshToken: session.refreshToken });
    await assert.rejects(auth.getSessionByAccessToken(session.accessToken), { statusCode: 401 });
    await assert.rejects(auth.refreshSession({ refreshToken: session.refreshToken }), { statusCode: 401 });
    assert.equal(await auth.revokeSessionByRefreshToken(next.refreshToken), true);
    await assert.rejects(auth.getSessionByAccessToken(next.accessToken), { statusCode: 401 });
  } finally { db.close(); }
});

test('social sign-in creates verified accounts and keeps inactive users blocked', async () => {
  const { db, auth } = fixture();
  try {
    const user = await auth.findOrCreateProviderUser({
      email: 'social@example.test',
      displayName: 'Social User',
      emailVerifiedAt: '2026-09-13T00:00:00.000Z'
    });
    assert.equal(user.email, 'social@example.test');
    assert.equal(user.displayName, 'Social User');
    assert.equal(user.emailVerifiedAt, '2026-09-13T00:00:00.000Z');

    const same = await auth.findOrCreateProviderUser({
      email: 'SOCIAL@example.test',
      displayName: 'Ignored New Name',
      emailVerifiedAt: '2026-09-14T00:00:00.000Z'
    });
    assert.equal(same.id, user.id);
    assert.equal(same.displayName, 'Social User');

    db.prepare('UPDATE users SET status = ? WHERE id = ?').run('disabled', user.id);
    await assert.rejects(auth.findOrCreateProviderUser({
      email: 'social@example.test',
      displayName: 'Social User'
    }), { statusCode: 401 });
  } finally { db.close(); }
});

test('signup attribution is stored for admin source reporting', async () => {
  const { db, auth } = fixture({ requireEmailVerification: false });
  try {
    const registered = await auth.registerUser({
      email: 'source@example.test',
      password: 'Attribution-test-password-123',
      displayName: 'Source Test',
      attribution: {
        signupProvider: 'email_web',
        firstSource: 'reddit',
        firstMedium: 'social',
        firstCampaign: 'sync-license-paperwork',
        firstLandingPath: '/pricing?utm_source=reddit&utm_campaign=sync-license-paperwork',
        firstReferrer: 'reddit.com',
        firstCapturedAt: '2026-10-01T00:00:00.000Z',
        lastSource: 'reddit',
        lastMedium: 'social',
        lastCampaign: 'sync-license-paperwork',
        lastLandingPath: '/signup',
        lastReferrer: 'reddit.com',
        lastCapturedAt: '2026-10-01T00:02:00.000Z'
      }
    });
    assert.equal(registered.user.attribution.signupProvider, 'email_web');
    assert.equal(registered.user.attribution.firstSource, 'reddit');
    assert.equal(registered.user.attribution.firstCampaign, 'sync-license-paperwork');

    const users = await auth.listUsers();
    const stored = users.find((user) => user.email === 'source@example.test');
    assert.equal(stored.attribution.firstReferrer, 'reddit.com');
    assert.equal(stored.attribution.lastLandingPath, '/signup');

    const social = await auth.findOrCreateProviderUser({
      email: 'google-source@example.test',
      displayName: 'Google Source',
      signupProvider: 'google',
      attribution: {
        firstSource: 'google',
        firstMedium: 'organic',
        firstLandingPath: '/blog/what-is-a-split-sheet-in-music',
        firstCapturedAt: '2026-10-02T00:00:00.000Z'
      }
    });
    assert.equal(social.attribution.signupProvider, 'google');
    assert.equal(social.attribution.firstSource, 'google');
  } finally { db.close(); }
});

test('admin complimentary access upgrades existing and future accounts without Stripe', async () => {
  const { db, auth } = fixture({ requireEmailVerification: false });
  try {
    const existing = await auth.registerUser(account);
    assert.equal(planForUser(existing.user).key, 'free');

    const existingGrant = await auth.grantComplimentaryAccess({
      email: account.email,
      planKey: 'studio_pro',
      reason: 'plugin_review',
      note: 'YouTube review campaign',
      grantedBy: 'admin-test'
    });
    assert.equal(existingGrant.user.email, account.email);
    assert.equal(existingGrant.user.complimentaryActive, true);
    assert.equal(planForUser(existingGrant.user).key, 'studio_pro');

    const session = await auth.createSession(account);
    assert.equal(session.user.complimentaryReason, 'plugin_review');
    assert.equal(planForUser(session.user).key, 'studio_pro');

    await auth.grantComplimentaryAccess({
      email: 'future-reviewer@example.test',
      planKey: 'studio_pro',
      reason: 'sponsorship',
      note: 'Sponsored beat maker',
      grantedBy: 'admin-test'
    });
    const future = await auth.findOrCreateProviderUser({
      email: 'future-reviewer@example.test',
      displayName: 'Future Reviewer'
    });
    assert.equal(future.complimentaryActive, true);
    assert.equal(future.complimentaryReason, 'sponsorship');
    assert.equal(planForUser(future).key, 'studio_pro');

    const grants = await auth.listComplimentaryGrants();
    assert.equal(grants.filter((grant) => grant.status === 'active').length, 2);

    const revoked = await auth.revokeComplimentaryAccess({ email: account.email });
    assert.equal(revoked.complimentaryActive, false);
    assert.equal(planForUser(revoked).key, 'free');
  } finally { db.close(); }
});

test('production Stripe configuration requires a webhook signing secret', () => {
  assert.doesNotThrow(() => validateProductionRuntime({
    environment: productionEnvironment(),
    baseUrl: 'https://app.example.test',
    dbProvider: 'postgres',
    sessionStoreMode: 'redis',
    cookieSecure: true,
    pdfStorageMode: 's3'
  }));

  assert.throws(() => validateProductionRuntime({
    environment: productionEnvironment({
      STRIPE_SECRET_KEY: 'sk_live_testvalue',
      STRIPE_WEBHOOK_SECRET: ''
    }),
    baseUrl: 'https://app.example.test',
    dbProvider: 'postgres',
    sessionStoreMode: 'redis',
    cookieSecure: true,
    pdfStorageMode: 's3'
  }), /STRIPE_WEBHOOK_SECRET is required/);
});

test('production may use memory sessions without Redis', () => {
  assert.doesNotThrow(() => validateProductionRuntime({
    environment: productionEnvironment({ REDIS_URL: '' }),
    baseUrl: 'https://app.example.test',
    dbProvider: 'postgres',
    sessionStoreMode: 'memory',
    cookieSecure: true,
    pdfStorageMode: 's3'
  }));
});

test('production contact export token must be strong when configured', () => {
  assert.throws(() => validateProductionRuntime({
    environment: productionEnvironment({
      CONTACT_EXPORT_TOKEN: 'short'
    }),
    baseUrl: 'https://app.example.test',
    dbProvider: 'postgres',
    sessionStoreMode: 'redis',
    cookieSecure: true,
    pdfStorageMode: 's3'
  }), /CONTACT_EXPORT_TOKEN must be at least 32 characters/);
});

function sheetsInNovember(count, status = 'submitted') {
  return Array.from({ length: count }, () => ({
    type: 'split-sheet',
    status,
    createdAt: '2026-11-02T00:00:00.000Z'
  }));
}

test('launch pricing model is wired into plan definitions', () => {
  assert.equal(PLAN_DEFINITIONS.free.monthlySheetLimit, 3);
  assert.equal(PLAN_DEFINITIONS.free.monthlySheetLimitLabel, '3');
  assert.equal(PLAN_DEFINITIONS.creator.monthlyPriceUsdCents, 700);
  assert.equal(PLAN_DEFINITIONS.creator.annualPriceUsdCents, 7000);
  assert.equal(PLAN_DEFINITIONS.creator.priceLabel, '$7/mo');
  assert.equal(PLAN_DEFINITIONS.creator.annualPriceLabel, '$70/yr');
  assert.equal(PLAN_DEFINITIONS.creator.compareAtPriceLabel, '$10/mo');
  assert.equal(PLAN_DEFINITIONS.creator.annualCompareAtPriceLabel, '$100/yr');
  assert.equal(PLAN_DEFINITIONS.creator.stripePriceEnv, 'STRIPE_CREATOR_PRICE_ID');
  assert.equal(PLAN_DEFINITIONS.creator.annualStripePriceEnv, 'STRIPE_CREATOR_ANNUAL_PRICE_ID');
  assert.equal(PLAN_DEFINITIONS.creator.monthlySheetLimit, 50);
  assert.equal(PLAN_DEFINITIONS.creator.monthlySheetLimitLabel, '50');
  assert.equal(PLAN_DEFINITIONS.studio_pro.name, 'Studio');
  assert.equal(PLAN_DEFINITIONS.studio_pro.monthlyPriceUsdCents, 1900);
  assert.equal(PLAN_DEFINITIONS.studio_pro.annualPriceUsdCents, 19000);
  assert.equal(PLAN_DEFINITIONS.studio_pro.priceLabel, '$19/mo');
  assert.equal(PLAN_DEFINITIONS.studio_pro.annualPriceLabel, '$190/yr');
  assert.equal(PLAN_DEFINITIONS.studio_pro.compareAtPriceLabel, '$30/mo');
  assert.equal(PLAN_DEFINITIONS.studio_pro.annualCompareAtPriceLabel, '$300/yr');
  assert.equal(PLAN_DEFINITIONS.studio_pro.stripePriceEnv, 'STRIPE_STUDIO_PRO_PRICE_ID');
  assert.equal(PLAN_DEFINITIONS.studio_pro.annualStripePriceEnv, 'STRIPE_STUDIO_ANNUAL_PRICE_ID');
  assert.equal(PLAN_DEFINITIONS.studio_pro.monthlySheetLimit, null);
  assert.equal(PLAN_DEFINITIONS.studio_pro.monthlySheetLimitLabel, 'Unlimited');
});

test('monthly allowances cap Free at 3 and Creator at 50, and leave Studio unlimited', () => {
  const now = new Date('2026-11-15T12:00:00.000Z');
  const free = buildUsageSummary({ planKey: 'free' }, sheetsInNovember(3), now);
  assert.equal(free.limit, 3);
  assert.equal(free.remaining, 0);
  assert.equal(free.percentUsed, 100);
  assert.equal(free.canCreate, false);
  assert.equal(free.unlimited, false);
  assert.equal(free.limitLabel, '3');

  const creatorUnder = buildUsageSummary({ planKey: 'creator' }, sheetsInNovember(49), now);
  assert.equal(creatorUnder.limit, 50);
  assert.equal(creatorUnder.remaining, 1);
  assert.equal(creatorUnder.canCreate, true);
  assert.equal(creatorUnder.percentUsed, 98);

  const creatorAtCap = buildUsageSummary({ planKey: 'creator' }, [
    ...sheetsInNovember(50),
    { type: 'split-sheet', status: 'draft', createdAt: '2026-11-03T00:00:00.000Z' },
    { type: 'split-sheet', status: 'submitted', createdAt: '2026-10-03T00:00:00.000Z' }
  ], now);
  assert.equal(creatorAtCap.used, 50);
  assert.equal(creatorAtCap.remaining, 0);
  assert.equal(creatorAtCap.canCreate, false);
  assert.equal(creatorAtCap.percentUsed, 100);

  const studio = buildUsageSummary({ planKey: 'studio_pro' }, sheetsInNovember(500), now);
  assert.equal(studio.plan.key, 'studio_pro');
  assert.equal(studio.used, 500);
  assert.equal(studio.limit, null);
  assert.equal(studio.remaining, null);
  assert.equal(studio.percentUsed, 0);
  assert.equal(studio.unlimited, true);
  assert.equal(studio.canCreate, true);
  assert.equal(studio.limitLabel, 'Unlimited');
  const serialized = JSON.stringify(studio);
  assert.equal(serialized.includes('Infinity'), false);
  assert.match(serialized, /"limit":null/);
  assert.match(serialized, /"unlimited":true/);
  assert.doesNotMatch(serialized, /of null/);
});

test('unlimited usage preserves the account plan while removing the monthly cap', () => {
  const usage = buildUsageSummary(
    { planKey: 'creator' },
    sheetsInNovember(80),
    new Date('2026-11-15T12:00:00.000Z'),
    { unlimited: true }
  );
  assert.equal(usage.plan.key, 'creator');
  assert.equal(usage.limit, null);
  assert.equal(usage.remaining, null);
  assert.equal(usage.percentUsed, 0);
  assert.equal(usage.limitLabel, 'Unlimited');
  assert.equal(usage.unlimited, true);
  assert.equal(usage.canCreate, true);
});

test('the higher monthly allowance wins when complimentary access and billing differ', () => {
  assert.equal(planForUser({
    planKey: 'creator',
    complimentaryActive: true,
    complimentaryPlanKey: 'studio_pro'
  }).key, 'studio_pro');
  assert.equal(planForUser({
    planKey: 'studio_pro',
    complimentaryActive: true,
    complimentaryPlanKey: 'creator'
  }).key, 'studio_pro');
  assert.equal(planForUser({
    planKey: 'studio_pro',
    complimentaryActive: true,
    complimentaryPlanKey: 'free'
  }).key, 'studio_pro');
  assert.equal(planForUser({ planKey: 'creator' }).monthlySheetLimit, 50);
});
