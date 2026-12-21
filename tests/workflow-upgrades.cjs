const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { startApp } = require("./helpers/isolated-app.cjs");
const {
  applyPresetToContributors,
  autoBalanceTo100,
  producerFiftySplitRest,
  sharesTotal,
  splitEvenly
} = require("../services/split-presets");
const { checksumForSubmission, publicVerificationView, verificationIdFor } = require("../services/verification-service");
const { ensureSessionSignToken, sessionSignUrl, redistributeWithJoin } = require("../services/session-qr");

test("split presets total exactly 100 with deterministic rounding", () => {
  assert.equal(sharesTotal(splitEvenly(3)), 100);
  assert.deepEqual(splitEvenly(3), [33.34, 33.33, 33.33]);

  const producerShares = producerFiftySplitRest([
    { role: "Writer" },
    { role: "Producer" },
    { role: "Artist" }
  ]);
  assert.deepEqual(producerShares, [25, 50, 25]);
  assert.equal(sharesTotal(producerShares), 100);

  const balanced = autoBalanceTo100([10, 20, 30]);
  assert.equal(sharesTotal(balanced), 100);
  assert.deepEqual(balanced, [16.67, 33.33, 50]);

  const zeroBalanced = autoBalanceTo100([0, 0, 0, 0]);
  assert.equal(sharesTotal(zeroBalanced), 100);

  const contributors = applyPresetToContributors(
    [{ role: "Writer" }, { role: "Producer" }, { role: "Artist" }],
    "producer50",
    ["writerShare", "publisherShare", "masterShare"]
  );
  assert.equal(sharesTotal(contributors.map((item) => item.writerShare)), 100);
  assert.equal(sharesTotal(contributors.map((item) => item.publisherShare)), 100);
  assert.equal(sharesTotal(contributors.map((item) => item.masterShare)), 100);
});

test("verification helpers expose public-safe record fields", () => {
  const doc = {
    id: "abc123",
    status: "completed",
    createdAt: "2026-03-01T00:00:00.000Z",
    payload: {
      songTitle: "Midnight Session",
      completedAt: "2026-03-01T01:00:00.000Z",
      contributors: [
        { legalName: "A", email: "a@example.com", signedAt: "2026-03-01T00:30:00.000Z" },
        { legalName: "B", email: "b@example.com", signedAt: "2026-03-01T01:00:00.000Z" }
      ]
    }
  };
  doc.payload.auditChecksum = checksumForSubmission(doc);
  const view = publicVerificationView(doc, { baseUrl: "https://app.splitsheetstudio.com" });
  assert.equal(view.songTitle, "Midnight Session");
  assert.equal(view.completed, true);
  assert.equal(view.contributorCount, 2);
  assert.equal(view.signedCount, 2);
  assert.match(view.documentHash, /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(view).includes("@example.com"));
  assert.equal(verificationIdFor(doc), `abc123-${doc.payload.auditChecksum.slice(0, 12)}`);
});

test("session QR helpers keep additive token + redistribute join to 100%", () => {
  const payload = ensureSessionSignToken({}, {
    hoursFromNow: (hours) => `+${hours}h`,
    ttlHours: 24
  });
  assert.ok(payload.sessionSignToken);
  assert.equal(payload.sessionSignTokenExpiresAt, "+24h");

  const doc = { id: "sheet1", payload };
  assert.equal(
    sessionSignUrl(doc, "https://app.splitsheetstudio.com"),
    `https://app.splitsheetstudio.com/split-sheet/qr/sheet1/${payload.sessionSignToken}`
  );

  const joined = redistributeWithJoin(
    [
      { legalName: "One", role: "Writer", writerShare: 50, publisherShare: 50, masterShare: 50 },
      { legalName: "Two", role: "Artist", writerShare: 50, publisherShare: 50, masterShare: 50 }
    ],
    { legalName: "Three", role: "Producer", writerShare: 0, publisherShare: 0, masterShare: 0 }
  );
  assert.equal(joined.length, 3);
  assert.equal(sharesTotal(joined.map((item) => item.writerShare)), 100);
});

test("workflow APIs: roster, last crew, QR sign, branding gate, verification page", async (t) => {
  const app = await startApp({
    OWNER_EMAIL: "owner@example.test",
    OWNER_PASSWORD: "Owner-test-password-123!",
    OWNER_PLAN_KEY: "studio_pro",
    REQUIRE_EMAIL_VERIFICATION: "false"
  });
  t.after(async () => app.stop());

  const login = await fetch(`${app.baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "owner@example.test", password: "Owner-test-password-123!" })
  });
  assert.equal(login.status, 200);
  const loginJson = await login.json();
  assert.equal(loginJson.ok, true);
  const token = loginJson.accessToken;

  const create = await fetch(`${app.baseUrl}/api/split-sheets`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      songTitle: "QR Workflow Track",
      date: "2026-03-21",
      allPartiesAgree: true,
      collectSignaturesByInvite: true,
      contributors: [
        {
          legalName: "Producer One",
          stageName: "P1",
          role: "Producer",
          email: "producer@example.test",
          address: "1 Studio Way",
          phone: "555-0100",
          pro: "ASCAP",
          ipi: "111",
          publisherName: "Pub One",
          publisherIpi: "222",
          writerShare: 50,
          publisherShare: 50,
          masterShare: 50
        },
        {
          legalName: "Writer Two",
          role: "Writer",
          email: "writer@example.test",
          address: "2 Studio Way",
          phone: "555-0101",
          pro: "BMI",
          ipi: "333",
          publisherName: "Pub Two",
          publisherIpi: "444",
          writerShare: 50,
          publisherShare: 50,
          masterShare: 50
        }
      ]
    })
  });
  const createBody = await create.text();
  assert.equal(create.status, 201, createBody);
  const created = JSON.parse(createBody);
  assert.equal(created.ok, true);
  assert.equal(created.splitSheet.status, "pending-signatures");
  assert.ok(created.qr?.url);
  assert.ok(created.qr?.qrDataUrl?.startsWith("data:image/"));

  const roster = await fetch(`${app.baseUrl}/api/collaborators`, {
    headers: { authorization: `Bearer ${token}` }
  });
  assert.equal(roster.status, 200);
  const rosterJson = await roster.json();
  assert.equal(rosterJson.ok, true);
  assert.equal(rosterJson.enabled, true);
  assert.ok(rosterJson.profiles.length >= 2);
  assert.ok(rosterJson.profiles.some((profile) => profile.stageName === "P1"));

  const rosterSearch = await fetch(`${app.baseUrl}/api/collaborators?q=P1`, {
    headers: { authorization: `Bearer ${token}` }
  });
  assert.equal(rosterSearch.status, 200);
  const rosterSearchJson = await rosterSearch.json();
  assert.equal(rosterSearchJson.profiles.length, 1);
  assert.equal(rosterSearchJson.profiles[0].stageName, "P1");

  const webLogin = await fetch(`${app.baseUrl}/login`, {
    method: "POST",
    redirect: "manual",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      origin: app.baseUrl
    },
    body: new URLSearchParams({
      email: "owner@example.test",
      password: "Owner-test-password-123!"
    }).toString()
  });
  const ownerCookie = String(webLogin.headers.get("set-cookie") || "").split(";")[0];
  assert.ok(ownerCookie);

  const splitSheetPage = await fetch(`${app.baseUrl}/split-sheet`, {
    headers: { cookie: ownerCookie }
  });
  assert.equal(splitSheetPage.status, 200);
  const splitSheetHtml = await splitSheetPage.text();
  assert.match(splitSheetHtml, /collaboratorRosterSearch/);
  assert.match(splitSheetHtml, /Copy Last Session's Crew/);

  const lastCrew = await fetch(`${app.baseUrl}/api/collaborators/last-crew`, {
    headers: { authorization: `Bearer ${token}` }
  });
  assert.equal(lastCrew.status, 200);
  const crewJson = await lastCrew.json();
  assert.equal(crewJson.ok, true);
  assert.equal(crewJson.contributors.length, 2);
  assert.equal(crewJson.songTitle, "QR Workflow Track");

  const qrApi = await fetch(`${app.baseUrl}/api/split-sheets/${created.splitSheet.id}/qr`, {
    headers: { authorization: `Bearer ${token}` }
  });
  assert.equal(qrApi.status, 200);
  const qrJson = await qrApi.json();
  assert.equal(qrJson.ok, true);
  assert.match(qrJson.url, /\/split-sheet\/qr\//);

  const qrPage = await fetch(qrJson.url);
  assert.equal(qrPage.status, 200);
  const qrHtml = await qrPage.text();
  assert.match(qrHtml, /Pick your spot and sign|Scan to sign/i);

  const slotPage = await fetch(`${qrJson.url}?slot=0`);
  assert.equal(slotPage.status, 200);
  assert.match(await slotPage.text(), /Confirm and sign/i);

  const tinyPng = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64"
  );
  const brandingSave = await fetch(`${app.baseUrl}/api/account/branding/logo`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      dataUrl: `data:image/png;base64,${tinyPng.toString("base64")}`,
      filename: "logo.png"
    })
  });
  const brandingBody = await brandingSave.text();
  assert.equal(brandingSave.status, 200, brandingBody);
  const brandingJson = JSON.parse(brandingBody);
  assert.equal(brandingJson.ok, true);
  assert.equal(brandingJson.branding.hasLogo, true);

  const svgLogo = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="#d4af37"/></svg>',
    "utf8"
  );
  const svgSave = await fetch(`${app.baseUrl}/api/account/branding/logo`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      dataUrl: `data:image/svg+xml;base64,${svgLogo.toString("base64")}`,
      filename: "logo.svg"
    })
  });
  const svgBody = await svgSave.text();
  assert.equal(svgSave.status, 200, svgBody);
  assert.equal(JSON.parse(svgBody).branding.hasLogo, true);

  // Creator/Free cannot upload logos.
  const freeApp = await startApp({
    OWNER_EMAIL: "free@example.test",
    OWNER_PASSWORD: "Free-test-password-123!",
    OWNER_PLAN_KEY: "free",
    REQUIRE_EMAIL_VERIFICATION: "false"
  });
  t.after(async () => freeApp.stop());
  const freeLogin = await fetch(`${freeApp.baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "free@example.test", password: "Free-test-password-123!" })
  });
  const freeToken = (await freeLogin.json()).accessToken;
  const freeBrand = await fetch(`${freeApp.baseUrl}/api/account/branding/logo`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${freeToken}`
    },
    body: JSON.stringify({
      dataUrl: `data:image/png;base64,${tinyPng.toString("base64")}`
    })
  });
  assert.equal(freeBrand.status, 402);

  // Complete via QR sign and verify public page.
  const formHeaders = {
    "content-type": "application/x-www-form-urlencoded",
    origin: app.baseUrl,
    referer: qrJson.url
  };
  const signResponse = await fetch(qrJson.url, {
    method: "POST",
    headers: formHeaders,
    body: new URLSearchParams({
      slotIndex: "0",
      legalName: "Producer One",
      stageName: "P1",
      role: "Producer",
      email: "producer@example.test",
      phone: "555-0100",
      address: "1 Studio Way",
      pro: "ASCAP",
      ipi: "111",
      publisherName: "Pub One",
      publisherIpi: "222",
      agreeToSplits: "yes",
      typedSignatureName: "Producer One",
      signatureData: `data:image/png;base64,${tinyPng.toString("base64")}`
    }).toString()
  });
  const signHtml = await signResponse.text();
  assert.equal(signResponse.status, 200, signHtml.slice(0, 300));
  assert.match(signHtml, /Submitted|signature|waiting|final/i);

  const signTwo = await fetch(qrJson.url, {
    method: "POST",
    headers: formHeaders,
    body: new URLSearchParams({
      slotIndex: "1",
      legalName: "Writer Two",
      role: "Writer",
      email: "writer@example.test",
      phone: "555-0101",
      address: "2 Studio Way",
      pro: "BMI",
      ipi: "333",
      publisherName: "Pub Two",
      publisherIpi: "444",
      agreeToSplits: "yes",
      typedSignatureName: "Writer Two",
      signatureData: `data:image/png;base64,${tinyPng.toString("base64")}`
    }).toString()
  });
  const signTwoHtml = await signTwo.text();
  assert.equal(signTwo.status, 200, signTwoHtml.slice(0, 300));
  assert.match(signTwoHtml, /final packet|Submitted|completed|finalized/i);

  const verify = await fetch(`${app.baseUrl}/verify/split-sheet/${created.splitSheet.id}`);
  assert.equal(verify.status, 200);
  const verifyHtml = await verify.text();
  assert.match(verifyHtml, /QR Workflow Track/);
  assert.match(verifyHtml, /SHA-256|Document hash/i);
  assert.doesNotMatch(verifyHtml, /producer@example\.test/);

  const pdf = await fetch(`${app.baseUrl}/split-sheet/pdf/${created.splitSheet.id}`, {
    headers: { cookie: ownerCookie }
  });
  assert.equal(pdf.status, 200);
  const pdfBytes = Buffer.from(await pdf.arrayBuffer());
  assert.equal(pdfBytes.subarray(0, 4).toString("utf8"), "%PDF");
  const storedPdf = path.join(app.directory, "pdfs", `split-sheet-${created.splitSheet.id}-final.pdf`);
  assert.equal(fs.existsSync(storedPdf) || pdfBytes.length > 100, true);

  // Browser public assets for presets.
  const presetsJs = await fetch(`${app.baseUrl}/js/split-presets.js`);
  assert.equal(presetsJs.status, 200);
  assert.match(await presetsJs.text(), /applyProducer50/);
});
