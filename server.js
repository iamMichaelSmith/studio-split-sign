try {
  require("dotenv").config();
} catch {}
const express = require("express");
const compression = require("compression");
const { rateLimit } = require("express-rate-limit");
const session = require("express-session");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const Stripe = require("stripe");
const nodemailer = require("nodemailer");
const PDFDocument = require("pdfkit");
const SVGtoPDF = require("svg-to-pdfkit");
const { S3Client, PutObjectCommand, GetObjectCommand, HeadBucketCommand } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
const { SESv2Client, SendEmailCommand, ListEmailIdentitiesCommand } = require("@aws-sdk/client-sesv2");
const { RedisStore } = require("connect-redis");
const { RedisStore: RateLimitRedisStore } = require("rate-limit-redis");
const { createClient } = require("redis");
const { nanoid } = require("nanoid");
const { createRemoteJWKSet, SignJWT, importPKCS8, jwtVerify } = require("jose");
const { createAuthService, ApiAuthError } = require("./services/auth-service");
const { createDatabaseService } = require("./services/database-service");
const { createContactService } = require("./services/contact-service");
const { createEmailJourneyService, journeyEmail, JOURNEYS } = require("./services/email-journey-service");
const { createCollaboratorService } = require("./services/collaborator-service");
const { createBrandingService } = require("./services/branding-service");
const {
  buildQrDataUrl,
  buildQrPngBuffer,
  ensureSessionSignToken,
  publicQrSlots,
  redistributeWithJoin,
  sessionSignUrl,
  sessionTokensEqual
} = require("./services/session-qr");
const {
  checksumForSubmission,
  publicVerificationView,
  verificationIdFor,
  verificationUrlFor
} = require("./services/verification-service");
const {
  applyPresetToContributors,
  autoBalanceTo100,
  producerFiftySplitRest,
  splitEvenly
} = require("./services/split-presets");
const { validateProductionRuntime } = require("./services/runtime-config");
const { createStorefrontService } = require("./services/storefront-service");
const { createSubmissionService } = require("./services/submission-service");
const { createLaunchStore } = require("./services/launch-store");
const { createBillingService } = require("./services/billing-service");
const {
  measurementIdFromEnv,
  sanitizeGaEvent,
  purchaseParamsFromStripeSession,
  claimPurchaseOnce
} = require("./services/analytics");
const {
  PLAN_DEFINITIONS,
  buildUsageSummary,
  normalizePlanKey,
  planForUser
} = require("./services/plan-service");
const { listPosts, getPostBySlug } = require("./content/blog-posts");
const { commonNotice, getLegalPage, listLegalPages, updatedLabel: legalUpdatedLabel } = require("./content/legal-pages");
const {
  SplitSheetValidationError,
  buildSplitSheetDraftPayload,
  buildSplitSheetPayload,
  detailSplitSheet,
  includesCompositionRights,
  includesMasterRights,
  normalizeRightsScope,
  splitTotals,
  summarizeSplitSheet
} = require("./services/split-sheet-service");
const { getFreeSplitSheetTemplatePdfBuffer } = require("./services/free-template-pdf");

const app = express();
const PORT = process.env.PORT || 5050;
const HOST = process.env.HOST || "0.0.0.0";
const baseUrl = process.env.PUBLIC_BASE_URL || `http://localhost:${PORT}`;
const baseOrigin = new URL(baseUrl);
const appHost = baseOrigin.hostname.toLowerCase();
const rootDomain = String(process.env.ROOT_DOMAIN || appHost.replace(/^app\./, "")).toLowerCase();
const marketingHosts = new Set([rootDomain, `www.${rootDomain}`].filter(Boolean));
const trustProxy = String(process.env.TRUST_PROXY || "false").toLowerCase() === "true";
const dbProvider = process.env.DB_PROVIDER || "sqlite";
const sessionStoreMode = String(process.env.SESSION_STORE || (process.env.REDIS_URL ? "redis" : "memory")).toLowerCase();
const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, "data");
const submissionsDir = path.join(dataDir, "submissions");
const pdfDir = path.join(dataDir, "pdfs");
const authDbPath = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(dataDir, "app.db");
const pdfLogoMarkPath = path.join(__dirname, "public", "pdf-logo-mark.png");
const cookieSecure = String(process.env.COOKIE_SECURE || "false") === "true";
const productionRuntime = String(process.env.NODE_ENV || "").toLowerCase() === "production";
const csrfProtectionEnabled = String(process.env.CSRF_PROTECTION_ENABLED || (productionRuntime ? "true" : "false")).toLowerCase() === "true";
const cookieMaxAgeMs = 1000 * 60 * 60 * 8;
const sessionTtlSeconds = Math.max(60, Math.floor(cookieMaxAgeMs / 1000));
const redisPrefix = process.env.REDIS_PREFIX || "splitsheet:sess:";
const pdfStorageMode = String(process.env.PDF_STORAGE || (process.env.S3_BUCKET ? "s3" : "local")).toLowerCase();
const s3Bucket = process.env.S3_BUCKET || "";
const s3Region = process.env.S3_REGION || process.env.AWS_REGION || "us-east-1";
const s3Prefix = String(process.env.S3_PREFIX || "final-pdfs/").replace(/^\/+/, "").replace(/\/+$/, "");
const authDebugTokens = String(process.env.AUTH_DEBUG_TOKENS || "false").toLowerCase() === "true";
const requireEmailVerification = String(process.env.REQUIRE_EMAIL_VERIFICATION || "false").toLowerCase() === "true";
const supportEmail = process.env.SUPPORT_EMAIL || "Contact@blakmarigold.com";
const ownerUsageEmail = String(process.env.OWNER_EMAIL || "").trim().toLowerCase();
const rawStripeSecretKey = String(process.env.STRIPE_SECRET_KEY || "").trim();
const rawStripeWebhookSecret = String(process.env.STRIPE_WEBHOOK_SECRET || "").trim();
const stripeSecretKey = /^(disabled|unset|none|null)$/i.test(rawStripeSecretKey) ? "" : rawStripeSecretKey;
const stripeWebhookSecret = /^(disabled|unset|none|null)$/i.test(rawStripeWebhookSecret) ? "" : rawStripeWebhookSecret;
const stripePluginPriceUsdCents = Number(process.env.STRIPE_PLUGIN_PRICE_USD_CENTS || 2900);
const stripePluginProductSku = process.env.STRIPE_PLUGIN_PRODUCT_SKU || "splitsheet-studio-vst3";
const stripePluginProductName = process.env.STRIPE_PLUGIN_PRODUCT_NAME || "Split Sheet Studio VST3 Plugin";
const stripePluginProductDescription = process.env.STRIPE_PLUGIN_PRODUCT_DESCRIPTION || "Compact split-sheet workflow inside your DAW with hosted account, email delivery, and signed session records.";
const standalonePluginCheckoutEnabled = String(process.env.STANDALONE_PLUGIN_CHECKOUT_ENABLED || "false").toLowerCase() === "true";
const pluginVersionLabel = process.env.PLUGIN_VERSION_LABEL || "0.1.2";
const pluginLatestVersionLabel = process.env.PLUGIN_LATEST_VERSION_LABEL || pluginVersionLabel;
const pluginMinimumSupportedVersion = process.env.PLUGIN_MINIMUM_SUPPORTED_VERSION || "";
const pluginReleaseNotesUrl = process.env.PLUGIN_RELEASE_NOTES_URL || `${baseUrl}/pricing`;
const pluginDownloadUrl = process.env.PLUGIN_DOWNLOAD_URL || "";
const pluginDownloadBucket = process.env.PLUGIN_DOWNLOAD_BUCKET || s3Bucket;
const pluginDownloadKey = process.env.PLUGIN_DOWNLOAD_KEY || `downloads/SplitSheetStudio-Setup-${pluginVersionLabel}.exe`;
const pluginDownloadPath = process.env.PLUGIN_DOWNLOAD_PATH ? path.resolve(process.env.PLUGIN_DOWNLOAD_PATH) : "";
const macPluginDownloadUrl = process.env.MAC_PLUGIN_DOWNLOAD_URL || "";
const macPluginDownloadBucket = process.env.MAC_PLUGIN_DOWNLOAD_BUCKET || pluginDownloadBucket;
const macPluginDownloadKey = process.env.MAC_PLUGIN_DOWNLOAD_KEY || `downloads/SplitSheetStudio-${pluginVersionLabel}-macOS.pkg`;
const macPluginDownloadPath = process.env.MAC_PLUGIN_DOWNLOAD_PATH ? path.resolve(process.env.MAC_PLUGIN_DOWNLOAD_PATH) : "";
const macPluginDownloadEnabled = String(process.env.MAC_PLUGIN_DOWNLOAD_ENABLED || "false").toLowerCase() === "true"
  || Boolean(macPluginDownloadUrl || macPluginDownloadPath);
const signerLinkTtlHours = Math.max(1, Number(process.env.SIGNER_LINK_TTL_HOURS || 168));
const signerReminderAfterHours = Math.max(1, Number(process.env.SIGNER_REMINDER_AFTER_HOURS || 24));
const signerReminderIntervalMinutes = Math.max(5, Number(process.env.SIGNER_REMINDER_INTERVAL_MINUTES || 60));
const automaticSignerReminders = String(process.env.AUTO_SIGNER_REMINDERS || "false").toLowerCase() === "true";
const analyticsMeasurementId = measurementIdFromEnv(process.env.GA_MEASUREMENT_ID);
const analyticsLinkerDomains = [...new Set([rootDomain, `www.${rootDomain}`, appHost].filter(Boolean))];
const analyticsDebug = String(process.env.GA_DEBUG || "").toLowerCase() === "true";
const contactExportToken = String(process.env.CONTACT_EXPORT_TOKEN || "").trim();
const onboardingAutomationToken = String(process.env.ONBOARDING_AUTOMATION_TOKEN || "").trim();
const emailJourneysEnabled = process.env.EMAIL_JOURNEYS_ENABLED === "true";
const emailJourneyMode = process.env.EMAIL_JOURNEYS_MODE || "beta";
const emailJourneyBetaRecipients = String(process.env.EMAIL_JOURNEY_BETA_RECIPIENTS || "").split(",").map(email => email.trim().toLowerCase()).filter(Boolean);
const emailJourneyDayMinutes = emailJourneyMode === "beta" ? Math.max(1, Number(process.env.EMAIL_JOURNEY_DAY_MINUTES || 1440)) : 1440;
if (!["beta", "production"].includes(emailJourneyMode)) throw new Error("EMAIL_JOURNEYS_MODE must be beta or production");
if (emailJourneysEnabled && emailJourneyMode === "beta" && !emailJourneyBetaRecipients.length) throw new Error("Beta email journeys require an explicit recipient allowlist");
if (onboardingAutomationToken && onboardingAutomationToken.length < 32) throw new Error("ONBOARDING_AUTOMATION_TOKEN must contain at least 32 characters");
if (emailJourneysEnabled && !onboardingAutomationToken) throw new Error("EMAIL_JOURNEYS_ENABLED requires ONBOARDING_AUTOMATION_TOKEN");
const oauthProviderConfigs = {
  google: {
    label: "Google",
    clientId: String(process.env.GOOGLE_CLIENT_ID || "").trim(),
    clientSecret: String(process.env.GOOGLE_CLIENT_SECRET || "").trim(),
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    jwksUrl: "https://www.googleapis.com/oauth2/v3/certs",
    issuer: "https://accounts.google.com",
    scope: "openid email profile"
  },
  apple: {
    label: "Apple",
    clientId: String(process.env.APPLE_CLIENT_ID || "").trim(),
    clientSecret: String(process.env.APPLE_CLIENT_SECRET || "").trim(),
    teamId: String(process.env.APPLE_TEAM_ID || "").trim(),
    keyId: String(process.env.APPLE_KEY_ID || "").trim(),
    privateKey: String(process.env.APPLE_PRIVATE_KEY || "").trim(),
    privateKeyPath: String(process.env.APPLE_PRIVATE_KEY_PATH || "").trim(),
    authUrl: "https://appleid.apple.com/auth/authorize",
    tokenUrl: "https://appleid.apple.com/auth/token",
    jwksUrl: "https://appleid.apple.com/auth/keys",
    issuer: "https://appleid.apple.com",
    scope: "openid email name",
    responseMode: "form_post"
  }
};
const oauthJwks = {};

validateProductionRuntime({
  environment: process.env,
  baseUrl,
  dbProvider,
  sessionStoreMode,
  cookieSecure,
  pdfStorageMode
});

fs.mkdirSync(submissionsDir, { recursive: true });
fs.mkdirSync(pdfDir, { recursive: true });

let redisClient = null;
let s3Client = null;
let redisStore = null;
let redisReady = Promise.resolve();

if (sessionStoreMode === "redis") {
  if (!process.env.REDIS_URL) {
    throw new Error("SESSION_STORE=redis requires REDIS_URL");
  }
  redisClient = createClient({ url: process.env.REDIS_URL });
  redisClient.on("error", (err) => {
    console.error("Redis session store error:", err.message || err);
  });
  redisStore = new RedisStore({
    client: redisClient,
    prefix: redisPrefix,
    ttl: sessionTtlSeconds
  });
  redisReady = redisClient.connect().then(() => {
    console.log(`Redis session store connected (${redisPrefix})`);
  });
}

const s3Needed = pdfStorageMode === "s3"
  || Boolean(pluginDownloadBucket && pluginDownloadKey)
  || Boolean(macPluginDownloadBucket && macPluginDownloadKey);
if (pdfStorageMode === "s3" && !s3Bucket) {
  throw new Error("PDF_STORAGE=s3 requires S3_BUCKET");
}
if (s3Needed) {
  s3Client = new S3Client({ region: s3Region });
}
if (sessionStoreMode === "memory" && productionRuntime) {
  console.warn("SESSION_STORE=memory in production: web sessions stay on each ECS task. Use ALB sticky sessions or keep a single task, or set SESSION_STORE=redis.");
}

const stripeClient = stripeSecretKey ? new Stripe(stripeSecretKey) : null;
const stripeEnabled = Boolean(stripeClient);

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.locals.siteSchema = require("./content/site-schema");
if (trustProxy) {
  app.set("trust proxy", 1);
}
app.use("/api/stripe/webhook", express.raw({ type: "application/json", limit: "2mb" }));
app.use(compression({
  threshold: 1024,
  brotli: { enabled: true, zlib: {} }
}));
app.use(express.urlencoded({ limit: "10mb", extended: true }));
app.use(express.json({ limit: "10mb" }));
app.use((req, res, next) => {
  const requestId = String(req.headers["x-request-id"] || crypto.randomUUID());
  const startedAt = Date.now();
  req.requestId = requestId;
  res.setHeader("X-Request-ID", requestId);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-DNS-Prefetch-Control", "off");
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  res.setHeader("Origin-Agent-Cluster", "?1");
  res.locals.cspNonce = crypto.randomBytes(18).toString('base64');
  res.setHeader("Content-Security-Policy", [
    "default-src 'self'",
    "base-uri 'self'",
    "connect-src 'self' https://www.google-analytics.com https://*.google-analytics.com https://analytics.google.com https://*.analytics.google.com https://www.google.com https://www.googletagmanager.com https://*.g.doubleclick.net",
    "font-src 'self' data:",
    "form-action 'self' https://checkout.stripe.com https://billing.stripe.com",
    "frame-ancestors 'none'",
    "img-src 'self' data: blob: https://www.google-analytics.com https://analytics.google.com https://www.google.com https://www.googletagmanager.com",
    "media-src 'self'",
    "object-src 'none'",
    `script-src 'self' 'nonce-${res.locals.cspNonce}' https://www.googletagmanager.com`,
    "style-src 'self' 'unsafe-inline'"
  ].join("; "));
  if (req.secure || trustProxy) {
    res.setHeader("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
  }
  // Exact private app routes only — do not match public assets like /split-sheet-studio-logo.png
  if (
    req.path === "/account" || req.path.startsWith("/account/")
    || req.path === "/admin" || req.path.startsWith("/admin/")
    || req.path === "/split-sheet" || req.path.startsWith("/split-sheet/")
    || req.path.startsWith("/api/")
  ) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
  }
  res.on("finish", () => {
    if (req.path.startsWith("/style") || req.path.startsWith("/premium") || req.path.match(/\.(png|jpe?g|gif|webp|avif|svg|ico|woff2?|css|js|mp4)$/i)) return;
    console.log(JSON.stringify({
      event: "http_request",
      requestId,
      method: req.method,
      path: req.route?.path || '[unmatched]',
      statusCode: res.statusCode,
      durationMs: Date.now() - startedAt,
      at: nowIso()
    }));
  });
  next();
});
app.use(preferNonWwwHost);
const staticAssetMaxAgeMs = productionRuntime ? 1000 * 60 * 60 * 24 * 30 : 0;
app.use(express.static(path.join(__dirname, "public"), {
  etag: true,
  lastModified: true,
  maxAge: staticAssetMaxAgeMs,
  setHeaders(res, filePath) {
    if (/\.(?:avif|webp|png|jpe?g|gif|svg|ico|woff2?|mp4)$/i.test(filePath)) {
      res.setHeader("Cache-Control", productionRuntime
        ? "public, max-age=31536000, immutable"
        : "public, max-age=0");
      return;
    }
    if (/\.(?:css|js)$/i.test(filePath)) {
      res.setHeader("Cache-Control", productionRuntime
        ? "public, max-age=86400, must-revalidate"
        : "public, max-age=0");
    }
  }
}));
app.use("/vendor/signature_pad", express.static(path.join(__dirname, "node_modules", "signature_pad", "dist"), {
  maxAge: staticAssetMaxAgeMs
}));
app.use(session({
  name: "sss.sid",
  store: redisStore || undefined,
  secret: process.env.SESSION_SECRET || crypto.randomBytes(48).toString("hex"),
  resave: false,
  saveUninitialized: false,
  rolling: true,
  proxy: trustProxy,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieSecure,
    maxAge: cookieMaxAgeMs
  }
}));
app.use((req, res, next) => {
  rememberAttribution(req);
  res.locals.attribution = req.session?.attribution || null;
  next();
});
const allowedWebOrigins = new Set([
  baseOrigin.origin,
  `${baseOrigin.protocol}//${rootDomain}`,
  `${baseOrigin.protocol}//www.${rootDomain}`
]);
app.use((req, res, next) => {
  res.locals.gaMeasurementId = isStagingHost(req) ? "" : analyticsMeasurementId;
  res.locals.analyticsLinkerDomains = analyticsLinkerDomains;
  res.locals.gaDebug = analyticsDebug;
  res.locals.consumeGaEvents = () => {
    const pending = Array.isArray(req.session?.gaEvents) ? req.session.gaEvents : [];
    if (req.session && pending.length) req.session.gaEvents = [];
    return pending;
  };
  if (!csrfProtectionEnabled || ["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  if (req.path.startsWith("/api/") || req.path === "/auth/apple/callback") return next();

  const originHeader = String(req.headers.origin || "").trim();
  const refererHeader = String(req.headers.referer || "").trim();
  let requestOrigin = originHeader;
  if (!requestOrigin && refererHeader) {
    try { requestOrigin = new URL(refererHeader).origin; } catch {}
  }
  if (requestOrigin && allowedWebOrigins.has(requestOrigin)) return next();

  if (req.path.startsWith("/api/")) return apiError(res, 403, "Cross-site request blocked.");
  return res.status(403).render("auth-message", {
    title: "Request blocked",
    message: "This form request could not be verified.",
    details: "Reload the page and try again. If the problem continues, contact support.",
    actionHref: safeRedirectPath(req.get("referer"), "/"),
    actionLabel: "Return to the app",
    debugLink: null,
    supportEmail
  });
});

function nowIso() { return new Date().toISOString(); }
function randomToken(size = 32) { return crypto.randomBytes(size).toString("hex"); }
function uniq(arr) { return [...new Set(arr.filter(Boolean))]; }
function isAffirmative(value) { return ["yes", "true", "1", "on"].includes(String(value || "").trim().toLowerCase()); }
function hoursFromNow(hours) { return new Date(Date.now() + (hours * 60 * 60 * 1000)).toISOString(); }
function isPast(value) { const time = new Date(value || 0).getTime(); return Number.isFinite(time) && time > 0 && time <= Date.now(); }
function constantTimeEqual(leftValue, rightValue) {
  const left = Buffer.from(String(leftValue || ""));
  const right = Buffer.from(String(rightValue || ""));
  if (!left.length || left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}
function rightsScopeLabel(value) {
  const scope = normalizeRightsScope(value);
  if (scope === "master") return "Master recording ownership";
  if (scope === "composition-and-master") return "Songwriting/publishing and master recording ownership";
  return "Songwriting and publishing";
}
function appendAuditEvent(doc, event) {
  doc.payload = doc.payload || {};
  doc.payload.auditTrail = Array.isArray(doc.payload.auditTrail) ? doc.payload.auditTrail : [];
  doc.payload.auditTrail.push({ ...event, at: event.at || nowIso() });
}
function pdfDownloadFilename(id, kind = "final") { return `split-sheet-${id}-${kind}.pdf`; }
function fallbackPdfAccessToken(doc) {
  const secret = process.env.PDF_LINK_SECRET || process.env.API_TOKEN_SECRET || process.env.SESSION_SECRET || "split-sheet-studio-local-pdf-links";
  return crypto
    .createHmac("sha256", secret)
    .update(`${doc.id}:${doc.createdAt || ""}`)
    .digest("hex");
}
function ensurePdfAccessToken(doc) {
  doc.payload = doc.payload || {};
  if (!doc.payload.pdfAccessToken) {
    doc.payload.pdfAccessToken = fallbackPdfAccessToken(doc);
  }
  return doc.payload.pdfAccessToken;
}
function pdfDownloadUrl(doc) {
  return `${baseUrl}/split-sheet/pdf/${doc.id}?token=${encodeURIComponent(ensurePdfAccessToken(doc))}`;
}
function pdfDownloadPath(doc) {
  return `/split-sheet/pdf/${doc.id}?token=${encodeURIComponent(ensurePdfAccessToken(doc))}`;
}
function pdfViewPath(doc) {
  return `${pdfDownloadPath(doc)}&view=1`;
}
function wantsInlinePdf(req) {
  return String(req.query.view || req.query.disposition || "").toLowerCase() === "1"
    || String(req.query.view || req.query.disposition || "").toLowerCase() === "inline";
}
function pdfContentDisposition(id, kind = "final", inline = false) {
  return `${inline ? "inline" : "attachment"}; filename="${pdfDownloadFilename(id, kind)}"`;
}
function splitPdfS3Key(id) {
  return s3Prefix ? `${s3Prefix}/${pdfDownloadFilename(id)}` : pdfDownloadFilename(id);
}
let sesIdentityCache = null;
const allowPublicRegistration = String(process.env.ALLOW_PUBLIC_REGISTRATION || "false").toLowerCase() === "true";
const databaseService = createDatabaseService({
  provider: dbProvider,
  dbPath: authDbPath,
  databaseUrl: process.env.DATABASE_URL
});
const storefrontService = createStorefrontService({
  db: databaseService.client,
  provider: databaseService.provider
});
const submissionStore = createSubmissionService({
  db: databaseService.client,
  legacySubmissionsDir: submissionsDir,
  provider: databaseService.provider
});
const authService = createAuthService({
  db: databaseService.client,
  tokenSecret: process.env.API_TOKEN_SECRET || process.env.SESSION_SECRET || crypto.randomBytes(48).toString("hex"),
  accessTokenTtlMinutes: Number(process.env.API_ACCESS_TOKEN_TTL_MINUTES || 15),
  refreshTokenTtlDays: Number(process.env.API_REFRESH_TOKEN_TTL_DAYS || 30),
  verificationTokenTtlHours: Number(process.env.EMAIL_VERIFICATION_TOKEN_TTL_HOURS || 48),
  passwordResetTokenTtlHours: Number(process.env.PASSWORD_RESET_TOKEN_TTL_HOURS || 2),
  provider: databaseService.provider,
  requireEmailVerification,
  bootstrapOwner: {
    email: process.env.OWNER_EMAIL || "",
    password: process.env.OWNER_PASSWORD || "",
    displayName: process.env.OWNER_DISPLAY_NAME || "Owner",
    planKey: process.env.OWNER_PLAN_KEY || "studio_pro"
  }
});
const contactService = createContactService({
  db: databaseService.client,
  provider: databaseService.provider
});
const collaboratorService = createCollaboratorService({
  db: databaseService.client,
  provider: databaseService.provider
});
const brandingService = createBrandingService({
  dataDir,
  authService
});
const launchStore = createLaunchStore({db:databaseService.client,provider:databaseService.provider,submissions:submissionStore});
const billingService = createBillingService({stripe:stripeClient,auth:authService,store:launchStore,plans:PLAN_DEFINITIONS,priceId:stripePriceIdForPlan,baseUrl});
const emailJourneyService = createEmailJourneyService({
  db: databaseService.client, provider: databaseService.provider,
  auth: authService, contacts: contactService, submissions: submissionStore,
  sendEmail, baseUrl, enabled: emailJourneysEnabled,
  postalAddress: process.env.EMAIL_JOURNEY_POSTAL_ADDRESS || "",
  headerImagePath: path.join(__dirname, "public", "vst-contributors.png"),
  mode: emailJourneyMode, allowedRecipients: emailJourneyBetaRecipients, dayMinutes: emailJourneyDayMinutes
});

async function enrollSignupJourney(user, nextPath) {
  const match = /^\/split-sheet\/sign\/([^/?]+)\/([^/?]+)$/.exec(safeRedirectPath(nextPath));
  let invitationId = null;
  if (match) {
    const doc = await loadSubmission(match[1]);
    if (doc?.type === "split-sheet" && doc.payload?.contributors?.some(c =>
      c.signerToken === match[2] && String(c.email).toLowerCase() === user.email.toLowerCase()
      && !isPast(c.signerTokenExpiresAt))) invitationId = doc.id;
  }
  await emailJourneyService.enroll({ userId: user.id, journey: invitationId ? "invited" : "direct", invitationId });
}

const loginAttempts = new Map();
function loginKey(req) {
  return String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown");
}
function canAttemptLogin(req) {
  const key = loginKey(req);
  const row = loginAttempts.get(key) || { count: 0, blockedUntil: 0 };
  const now = Date.now();
  if (row.blockedUntil > now) {
    return { allowed: false, retryAfterSec: Math.ceil((row.blockedUntil - now) / 1000) };
  }
  return { allowed: true, retryAfterSec: 0 };
}
function recordLoginFailure(req) {
  const key = loginKey(req);
  const row = loginAttempts.get(key) || { count: 0, blockedUntil: 0 };
  row.count += 1;
  if (row.count >= 5) {
    row.count = 0;
    row.blockedUntil = Date.now() + 1000 * 60 * 10;
  }
  loginAttempts.set(key, row);
}
function clearLoginFailures(req) {
  loginAttempts.delete(loginKey(req));
}

function compactText(value, maxLength = 240) {
  const normalized = String(value || "").trim();
  return normalized ? normalized.slice(0, maxLength) : "";
}

function externalReferrerHost(req) {
  const header = String(req.headers.referer || "").trim();
  if (!header) return "";
  try {
    const referrer = new URL(header);
    const referrerHost = referrer.hostname.toLowerCase();
    const internalHosts = new Set([appHost, rootDomain, `www.${rootDomain}`].filter(Boolean));
    if (internalHosts.has(referrerHost)) return "";
    return referrerHost.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function sourceFromHost(host) {
  const normalized = String(host || "").toLowerCase();
  if (!normalized) return "";
  if (normalized.includes("facebook.com") || normalized === "fb.com" || normalized.includes("messenger.com")) return "facebook";
  if (normalized.includes("instagram.com")) return "instagram";
  if (normalized.includes("reddit.com")) return "reddit";
  if (normalized.includes("tiktok.com")) return "tiktok";
  if (normalized.includes("youtube.com") || normalized.includes("youtu.be")) return "youtube";
  if (normalized.includes("google.")) return "google";
  if (normalized.includes("bing.com")) return "bing";
  if (normalized.includes("linkedin.com")) return "linkedin";
  if (normalized.includes("twitter.com") || normalized === "x.com") return "x";
  if (normalized.includes("discord.")) return "discord";
  if (normalized.includes("linktr.ee") || normalized.includes("linktree.com")) return "linktree";
  return normalized;
}

function attributionFromRequest(req, { includeDirect = false } = {}) {
  const query = req.query || {};
  const referrer = externalReferrerHost(req);
  const utmSource = compactText(query.utm_source, 80).toLowerCase();
  const clickSource = query.fbclid ? "facebook"
    : query.gclid ? "google"
      : query.ttclid ? "tiktok"
        : query.msclkid ? "bing"
          : "";
  const source = utmSource || clickSource || sourceFromHost(referrer) || (includeDirect ? "direct" : "");
  if (!source) return null;
  const timestamp = nowIso();
  return {
    source,
    medium: compactText(query.utm_medium, 80) || (clickSource ? "paid" : referrer ? "referral" : "direct"),
    campaign: compactText(query.utm_campaign, 140),
    content: compactText(query.utm_content, 140),
    term: compactText(query.utm_term, 140),
    landingPath: compactText(req.originalUrl || req.url || req.path || "/", 240),
    referrer: compactText(referrer, 240),
    capturedAt: timestamp
  };
}

function rememberAttribution(req) {
  if (!req.session || req.method !== "GET") return;
  if (req.path.startsWith("/admin") || req.path.startsWith("/api") || req.path.startsWith("/downloads")) return;
  if (/\.(css|js|png|jpg|jpeg|svg|ico|webp|woff2?)$/i.test(req.path)) return;

  const visit = attributionFromRequest(req);
  if (!visit) return;
  const stored = req.session.attribution || {};
  const first = stored.firstCapturedAt ? {} : {
    firstSource: visit.source,
    firstMedium: visit.medium,
    firstCampaign: visit.campaign,
    firstContent: visit.content,
    firstTerm: visit.term,
    firstLandingPath: visit.landingPath,
    firstReferrer: visit.referrer,
    firstCapturedAt: visit.capturedAt
  };
  req.session.attribution = {
    ...stored,
    ...first,
    lastSource: visit.source,
    lastMedium: visit.medium,
    lastCampaign: visit.campaign,
    lastContent: visit.content,
    lastTerm: visit.term,
    lastLandingPath: visit.landingPath,
    lastReferrer: visit.referrer,
    lastCapturedAt: visit.capturedAt
  };
}

function attributionForSignup(req, signupProvider) {
  const stored = req.session?.attribution || {};
  const visit = attributionFromRequest(req, { includeDirect: true }) || {};
  return {
    signupProvider,
    firstSource: stored.firstSource || visit.source || "direct",
    firstMedium: stored.firstMedium || visit.medium || "direct",
    firstCampaign: stored.firstCampaign || visit.campaign || "",
    firstContent: stored.firstContent || visit.content || "",
    firstTerm: stored.firstTerm || visit.term || "",
    firstLandingPath: stored.firstLandingPath || visit.landingPath || compactText(req.originalUrl || req.path || "/", 240),
    firstReferrer: stored.firstReferrer || visit.referrer || "",
    firstCapturedAt: stored.firstCapturedAt || visit.capturedAt || nowIso(),
    lastSource: visit.source || stored.lastSource || stored.firstSource || "direct",
    lastMedium: visit.medium || stored.lastMedium || stored.firstMedium || "direct",
    lastCampaign: visit.campaign || stored.lastCampaign || "",
    lastContent: visit.content || stored.lastContent || "",
    lastTerm: visit.term || stored.lastTerm || "",
    lastLandingPath: visit.landingPath || stored.lastLandingPath || stored.firstLandingPath || compactText(req.originalUrl || req.path || "/", 240),
    lastReferrer: visit.referrer || stored.lastReferrer || "",
    lastCapturedAt: visit.capturedAt || stored.lastCapturedAt || nowIso()
  };
}

function contactSource(baseSource, attribution) {
  const source = compactText(attribution?.firstSource || attribution?.lastSource || "", 80);
  return source ? `${baseSource}:${source}` : baseSource;
}

function userAcquisitionSource(user) {
  return compactText(user?.attribution?.firstSource || user?.firstSource || "unknown", 80).toLowerCase() || "unknown";
}

function userSignupProvider(user) {
  return compactText(user?.attribution?.signupProvider || user?.signupProvider || "unknown", 40).toLowerCase() || "unknown";
}

function incrementGroup(map, key, patch = {}) {
  const normalizedKey = compactText(key || "unknown", 120) || "unknown";
  const row = map.get(normalizedKey) || { key: normalizedKey, count: 0, paid: 0, free: 0, landingCounts: new Map() };
  row.count += 1;
  if (patch.paid) row.paid += 1;
  if (patch.free) row.free += 1;
  if (patch.landingPath) {
    const landing = compactText(patch.landingPath, 240) || "/";
    row.landingCounts.set(landing, (row.landingCounts.get(landing) || 0) + 1);
  }
  map.set(normalizedKey, row);
}

function groupRows(map) {
  return [...map.values()]
    .map((row) => ({
      ...row,
      topLandingPath: [...row.landingCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || ""
    }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

function requestIp(req) {
  return String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "");
}

function clientIpKey(req) {
  return String(req.ip || requestIp(req) || "unknown").trim().toLowerCase();
}

function isStagingHost(req) {
  return /^staging\./i.test(requestHost(req));
}

function queueGaEvent(req, name, params = {}) {
  if (!analyticsMeasurementId || isStagingHost(req) || !req.session) return null;
  const event = sanitizeGaEvent(name, params);
  if (!event) return null;
  const pending = Array.isArray(req.session.gaEvents) ? req.session.gaEvents : [];
  pending.push(event);
  req.session.gaEvents = pending.slice(-10);
  console.log(JSON.stringify({ event: "analytics_event", name: event.name, params: event.params }));
  return event;
}

async function emitConfirmedPurchase(req, stripeSession, expectedUserId = "") {
  if (!analyticsMeasurementId || isStagingHost(req)) return;
  try {
    const event = purchaseParamsFromStripeSession(stripeSession, {
      expectedUserId,
      plans: PLAN_DEFINITIONS
    });
    if (!event) return;
    const claimed = await claimPurchaseOnce(launchStore, event.params.transaction_id);
    if (!claimed) return;
    queueGaEvent(req, event.name, event.params);
  } catch (error) {
    console.error(JSON.stringify({ event: "analytics_purchase_failed", message: error.message || String(error) }));
  }
}

function requestHost(req) {
  const forwardedHost = String(req.headers["x-forwarded-host"] || "").split(",")[0].trim();
  const directHost = String(req.headers.host || "").split(",")[0].trim();
  return (forwardedHost || directHost).replace(/:\d+$/, "").toLowerCase();
}

function isMarketingHost(req) {
  const host = requestHost(req);
  if (!host || host === appHost) {
    return false;
  }
  return marketingHosts.has(host);
}

function isWwwMarketingHost(req) {
  const host = requestHost(req);
  if (!host || !rootDomain || host === appHost) {
    return false;
  }
  return host === `www.${rootDomain}`;
}

function preferNonWwwHost(req, res, next) {
  if (!isWwwMarketingHost(req)) {
    return next();
  }
  return res.redirect(301, marketingSiteUrl(req.originalUrl || "/"));
}

function rateLimitHandler(req, res) {
  const retryAfterSeconds = req.rateLimit?.resetTime
    ? Math.max(1, Math.ceil((new Date(req.rateLimit.resetTime).getTime() - Date.now()) / 1000))
    : undefined;

  if (retryAfterSeconds) {
    res.setHeader("Retry-After", String(retryAfterSeconds));
  }

  const payload = {
    ok: false,
    error: "Too many requests. Please wait and try again.",
    retryAfterSeconds
  };

  if (req.path.startsWith("/api/")) {
    return res.status(429).json(payload);
  }

  return res.status(429).render("auth-message", {
    title: "Too many requests",
    message: "This action has been rate limited for now.",
    details: retryAfterSeconds
      ? `Try again in about ${retryAfterSeconds} seconds.`
      : "Try again in a few minutes.",
    actionHref: baseUrl,
    actionLabel: "Back to app",
    debugLink: null,
    supportEmail
  });
}

function createRateLimiter({
  prefix,
  windowMs,
  limit,
  message,
  keyGenerator,
  skip,
  standardHeaders = true
}) {
  const store = redisClient
    ? new RateLimitRedisStore({
      sendCommand: async (...args) => {
        await redisReady;
        return redisClient.sendCommand(args);
      },
      prefix: `rl:${prefix}:`
    })
    : undefined;

  return rateLimit({
    windowMs,
    limit,
    standardHeaders,
    legacyHeaders: false,
    skip,
    keyGenerator: keyGenerator || ((req) => clientIpKey(req)),
    store,
    handler: (req, res) => {
      if (message) {
        req.rateLimit = { ...req.rateLimit, message };
      }
      return rateLimitHandler(req, res);
    }
  });
}

function ensureAppHost(req, res, next) {
  if (!isMarketingHost(req)) {
    return next();
  }
  return res.redirect(302, `${baseUrl}${req.originalUrl}`);
}

async function loadSubmission(id) {
  return submissionStore.getSubmission(id);
}

async function saveSubmissionRow(row) {
  return submissionStore.saveSubmission(row);
}

async function saveSubmissionIfUnchanged(row, expectedUpdatedAt) {
  return submissionStore.saveSubmissionIfUnchanged(row, expectedUpdatedAt);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function updateSubmissionWithRetry(id, mutate, attempts = 5) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const doc = await loadSubmission(id);
    if (!doc) return { notFound: true };
    const expectedUpdatedAt = doc.updatedAt;
    const result = await mutate(doc);
    if (result?.skipSave) {
      return { ...result, doc };
    }
    doc.updatedAt = nowIso();
    const saved = await saveSubmissionIfUnchanged(doc, expectedUpdatedAt);
    if (saved) {
      return { ...result, doc: saved };
    }
    await sleep(15 + (attempt * 20));
  }
  throw new ApiAuthError("This split sheet was updated at the same time. Reload and try again.", 409);
}

async function saveSubmission(type, payload, req) {
  return submissionStore.createSubmission({
    id: nanoid(10),
    type,
    status: payload.collectSignaturesByInvite ? "pending-signatures" : "completed",
    createdAt: nowIso(),
    updatedAt: nowIso(),
    ip: requestIp(req),
    userAgent: req.headers["user-agent"],
    ownerUserId: req.apiUser?.id || null,
    ownerEmail: req.apiUser?.email || null,
    payload
  });
}

async function listSubmissions() {
  return submissionStore.listSubmissions();
}

async function listUserSplitSheets(user) {
  if (!user?.id && !user?.email) return [];
  const submissions = await submissionStore.listSubmissions({
    ownerUserId: user.id,
    ownerEmail: user.email,
    participantUserId: user.id,
    type: "split-sheet"
  });
  return submissions.filter((doc) => String(doc.status || "").toLowerCase() !== "archived" || (!canAccessSplitSheet(doc, user) && canReadSharedSplitSheet(doc, user)));
}

async function usageSummaryForUser(user) {
  const rows = await launchStore.usageRows(user);
  const splitSheets = rows.map(row=>({type:'split-sheet',status:'submitted',createdAt:row.charged_at}));
  const unlimited = Boolean(ownerUsageEmail && String(user?.email || "").trim().toLowerCase() === ownerUsageEmail);
  return buildUsageSummary(user, splitSheets, new Date(), { unlimited });
}

async function requireAvailableSplitSheetUsage(user) {
  if (!user?.id) {
    throw new ApiAuthError("Sign in before creating a split sheet.", 401);
  }
  const usage = await usageSummaryForUser(user);
  if (!usage.canCreate) {
    const capLabel = usage.unlimited ? "Unlimited" : usage.limit;
    throw new ApiAuthError(`${usage.plan.name} plan limit reached: ${usage.used}/${capLabel} split sheets used for ${usage.window.label}. Upgrade to create more split sheets.`, 402);
  }
  return usage;
}

async function nextSplitVersion(songTitle) {
  return submissionStore.nextSplitVersion(songTitle);
}

function splitPdfPath(id) {
  return path.join(pdfDir, `split-sheet-${id}-final.pdf`);
}

function splitSheetSummary(doc) {
  const summary = summarizeSplitSheet(doc, baseUrl);
  summary.pdfUrl = pdfDownloadUrl(doc);
  return summary;
}

function splitSheetDetail(doc) {
  const detail = detailSplitSheet(doc, baseUrl);
  detail.pdfUrl = pdfDownloadUrl(doc);
  return detail;
}

function splitSheetSongName(doc) {
  return String(doc?.payload?.songTitle || doc?.payload?.title || doc?.payload?.song || doc?.payload?.workTitle || "Untitled song").trim();
}

function canDownloadSplitPdf(req, doc) {
  const suppliedToken = String(req.query.token || "").trim();
  if (suppliedToken && constantTimeEqual(suppliedToken, ensurePdfAccessToken(doc))) {
    return true;
  }
  if (req.session?.isAdmin) {
    return true;
  }
  if (req.webUser && (canAccessSplitSheet(doc, req.webUser) || canReadSharedSplitSheet(doc, req.webUser))) {
    return true;
  }
  return false;
}

function checksumFor(row) {
  return checksumForSubmission(row);
}

function splitSignerTimeline(docJson) {
  const contributors = docJson?.payload?.contributors || [];
  return contributors.map((c, index) => ({
    index: index + 1,
    legalName: c.legalName || "",
    role: c.role || "",
    email: c.email || "",
    writerShare: Number(c.writerShare || 0),
    publisherShare: Number(c.publisherShare || 0),
    masterShare: Number(c.masterShare || 0),
    inviteSentAt: c.inviteSentAt || null,
    inviteEmailStatus: c.inviteEmailStatus || "unknown",
    inviteCount: Number(c.inviteCount || 0),
    signerTokenExpiresAt: c.signerTokenExpiresAt || null,
    viewedAt: c.viewedAt || null,
    reminderSentAt: c.reminderSentAt || null,
    reminderCount: Number(c.reminderCount || 0),
    agreementAcceptedAt: c.agreementAcceptedAt || null,
    signedAt: c.signedAt || null,
    typedSignatureName: c.typedSignatureName || "",
    status: c.signedAt ? "Signed" : (isPast(c.signerTokenExpiresAt) ? "Expired" : (c.viewedAt ? "Viewed" : (c.inviteSentAt ? "Invited" : "Pending")))
  }));
}

function safeText(value) {
  return String(value || "").trim() || "N/A";
}

function formatPercent(value) {
  const amount = Number(value || 0);
  return Number.isFinite(amount) ? `${amount}%` : "0%";
}

function formatIsoLabel(value) {
  if (!value) return "Pending";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

function signatureImageBuffer(signatureData) {
  const match = String(signatureData || "").match(/^data:image\/\w+;base64,(.+)$/);
  if (!match) return null;
  try {
    return Buffer.from(match[1], "base64");
  } catch {
    return null;
  }
}

function ensurePdfSpace(pdf, neededHeight = 80) {
  const bottom = pdf.page.height - pdf.page.margins.bottom;
  if (pdf.y + neededHeight > bottom) {
    pdf.addPage();
  }
}

function drawPdfHeader(pdf, title, subtitle, options = {}) {
  const left = pdf.page.margins.left;
  const width = pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;
  const top = pdf.y;
  const textLeft = left + 82;
  const customLogoPath = options.customLogoPath && fs.existsSync(options.customLogoPath)
    ? options.customLogoPath
    : null;
  const logoPath = customLogoPath || (fs.existsSync(pdfLogoMarkPath) ? pdfLogoMarkPath : null);
  const brandLabel = customLogoPath ? "STUDIO BRANDED RECORD" : "SPLIT SHEET STUDIO";

  pdf.save();
  pdf.roundedRect(left, top, width, 62, 10).fill("#111111");
  if (logoPath) {
    try {
      if (String(logoPath).toLowerCase().endsWith(".svg")) {
        SVGtoPDF(pdf, fs.readFileSync(logoPath, "utf8"), left + 14, top + 8, {
          width: 54,
          height: 54,
          preserveAspectRatio: "xMidYMid meet"
        });
      } else {
        pdf.image(logoPath, left + 14, top + 8, { fit: [54, 54], align: "center", valign: "center" });
      }
    } catch {
      pdf.roundedRect(left + 14, top + 11, 54, 38, 8).fill("#d4af37");
    }
  } else {
    pdf.roundedRect(left + 14, top + 11, 54, 38, 8).fill("#d4af37");
  }
  pdf.fillColor("#d4af37").fontSize(9).text(brandLabel, textLeft, top + 12, {
    width: width - (textLeft - left) - 18,
    characterSpacing: 1.2
  });
  pdf.fillColor("#ffffff").fontSize(15.5).text(title, textLeft, top + 24, {
    width: width - (textLeft - left) - 18
  });
  if (subtitle) {
    const subtitleSuffix = customLogoPath ? "Studio branded packet" : "Blak Marigold Studio";
    pdf.fillColor("#d8d8d8").fontSize(8).text(`${subtitle} | ${subtitleSuffix}`, textLeft, top + 42, {
      width: width - (textLeft - left) - 18
    });
  }
  pdf.restore();
  pdf.moveDown(3.8);
}

function drawPdfFooter(pdf, docJson, pageNumber, options = {}) {
  const left = pdf.page.margins.left;
  const width = pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;
  const footerY = pdf.page.height - pdf.page.margins.bottom - 18;
  const verificationUrl = options.verificationUrl || verificationUrlFor(docJson, baseUrl);
  const verificationId = options.verificationId || verificationIdFor(docJson);
  const label = `Split Sheet Studio | ${safeText(docJson.id)} | Verify ${safeText(verificationId)} | Page ${pageNumber}`;

  pdf.save();
  pdf.fontSize(6.2).fillColor("#777777").text(label, left, footerY, {
    width,
    align: "center",
    lineBreak: false
  });
  pdf.fontSize(5.8).fillColor("#999999").text(verificationUrl, left, footerY + 9, {
    width,
    align: "center",
    lineBreak: false
  });
  pdf.restore();
}

function drawSectionHeading(pdf, title) {
  ensurePdfSpace(pdf, 22);
  const headingTop = pdf.y + 2;
  const headingLeft = pdf.page.margins.left + 18;
  const headingWidth = pdf.page.width - pdf.page.margins.left - pdf.page.margins.right - 36;
  pdf.fillColor("#b8860b").fontSize(9).text(title.toUpperCase(), headingLeft, headingTop, {
    width: headingWidth,
    align: "left"
  });
  pdf.y = headingTop + 16;
  pdf.fillColor("#111111");
}

function drawKeyValueGrid(pdf, rows = []) {
  const usableWidth = pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;
  const colGap = 16;
  const colWidth = (usableWidth - colGap) / 2;
  const startX = pdf.page.margins.left;
  const rightX = startX + colWidth + colGap;

  for (let index = 0; index < rows.length; index += 2) {
    const pair = rows.slice(index, index + 2);
    const rowHeight = Math.max(24, ...pair.map((item) => {
      const valueHeight = pdf.heightOfString(safeText(item.value), {
        width: colWidth - 18,
        lineGap: 1
      });
      return Math.ceil(valueHeight) + 17;
    }));
    ensurePdfSpace(pdf, rowHeight + 10);
    const rowTop = pdf.y;

    pair.forEach((item, offset) => {
      const x = offset === 0 ? startX : rightX;
      pdf.save();
      pdf.roundedRect(x, rowTop, colWidth, rowHeight, 6).fillAndStroke("#f7f2e7", "#d7c49b");
      pdf.fillColor("#6b5b3a").fontSize(6.5).text(item.label, x + 9, rowTop + 4, { width: colWidth - 18 });
      pdf.fillColor("#111111").fontSize(8.5).text(safeText(item.value), x + 9, rowTop + 12, {
        width: colWidth - 18,
        lineGap: 1
      });
      pdf.restore();
    });

    pdf.y = rowTop + rowHeight + 4;
  }
}

function drawContributorCard(pdf, contributor, index, options = {}) {
  const signed = Boolean(contributor.signedAt);
  const statusLabel = signed ? "Signed" : (options.pendingSummary ? "Awaiting signature" : "Pending");
  const signatureBuffer = signatureImageBuffer(contributor.signatureData);
  const cardHeight = signatureBuffer ? 104 : 92;
  ensurePdfSpace(pdf, cardHeight);

  const left = pdf.page.margins.left;
  const width = pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;
  const top = pdf.y;

  pdf.save();
  pdf.lineWidth(1);
  pdf.roundedRect(left, top, width, cardHeight, 10).fillAndStroke("#ffffff", "#c8b68b");
  pdf.roundedRect(left + 12, top + 9, 80, 18, 9).fill("#f3ead4");
  pdf.fillColor("#6b5b3a").fontSize(6.4).text(`PARTY ${index + 1}`, left + 12, top + 15, { width: 80, align: "center" });
  pdf.fillColor("#111111").fontSize(9.4).text(`${safeText(contributor.legalName)}`, left + 102, top + 11, { width: width - 210 });
  pdf.fillColor(signed ? "#1f5f35" : "#8a6d1d").fontSize(7.8).text(statusLabel, left + width - 120, top + 14, { width: 100, align: "right" });

  const detailsTop = top + 23;
  const columnGap = 16;
  const columnWidth = (width - 32 - columnGap) / 2;
  const leftCol = left + 16;
  const rightCol = leftCol + columnWidth + columnGap;

  const leftDetails = [
    `Role: ${safeText(contributor.role)}`,
    `Email / Phone: ${safeText(contributor.email)} / ${safeText(contributor.phone)}`,
    `Address: ${safeText(contributor.address)}`
  ];
  const rightDetails = [
    `Shares: W ${formatPercent(contributor.writerShare)} / P ${formatPercent(contributor.publisherShare)}`,
    `PRO / IPI: ${safeText(contributor.pro)} / ${safeText(contributor.ipi)}`,
    `Pub / IPI: ${safeText(contributor.publisherName)} / ${safeText(contributor.publisherIpi)}`
  ];

  pdf.fontSize(7.2).fillColor("#222222");
  leftDetails.forEach((line, lineIndex) => pdf.text(line, leftCol, detailsTop + (lineIndex * 7.5), { width: columnWidth }));
  rightDetails.forEach((line, lineIndex) => pdf.text(line, rightCol, detailsTop + (lineIndex * 7.5), { width: columnWidth }));

  pdf.moveTo(left + 14, top + 48).lineTo(left + width - 14, top + 48).strokeColor("#e2d8bd").stroke();
  pdf.fillColor("#6b5b3a").fontSize(6.4).text("EXECUTED BY", left + 14, top + 53, { width: 150 });
  pdf.moveTo(left + 14, top + 74).lineTo(left + 205, top + 74).strokeColor("#6f6f6f").lineWidth(0.8).stroke();
  pdf.fillColor("#111111").fontSize(7.8).text(safeText(contributor.typedSignatureName || contributor.legalName), left + 14, top + 61, { width: 190, align: "center" });
  pdf.fontSize(6.2).fillColor("#666666").text("Typed name / electronic signature", left + 14, top + 76, { width: 190, align: "center" });
  pdf.fontSize(6.6).fillColor("#444444").text(`Date signed: ${formatIsoLabel(contributor.signedAt)}`, left + 14, top + 85, { width: 210 });

  if (signatureBuffer) {
    try {
      pdf.roundedRect(left + width - 138, top + 55, 108, 26, 6).fill("#fbf7ee").strokeColor("#d9ccb1").stroke();
      pdf.image(signatureBuffer, left + width - 134, top + 58, {
        fit: [100, 16],
        align: "right",
        valign: "center"
      });
    } catch {
      pdf.fontSize(6).fillColor("#666666").text("Signature image on file could not be rendered.", left + width - 138, top + 65, {
        width: 108,
        align: "right"
      });
    }
  } else {
    pdf.fontSize(6).fillColor("#666666").text("No drawn signature on file yet.", left + width - 138, top + 65, {
      width: 108,
      align: "right"
    });
  }

  pdf.restore();
  pdf.y = top + cardHeight + 5;
}

function drawContributorGrid(pdf, contributors, options = {}) {
  if (contributors.length !== 2) {
    contributors.forEach((contributor, index) => drawContributorCard(pdf, contributor, index, options));
    return;
  }

  const left = pdf.page.margins.left;
  const gap = 12;
  const totalWidth = pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;
  const cardWidth = (totalWidth - gap) / 2;
  const top = pdf.y;
  const cardHeight = 122;
  ensurePdfSpace(pdf, cardHeight + 4);

  contributors.forEach((contributor, index) => {
    const signed = Boolean(contributor.signedAt);
    const statusLabel = signed ? "Signed" : (options.pendingSummary ? "Awaiting signature" : "Pending");
    const x = left + (index * (cardWidth + gap));

    pdf.save();
    pdf.lineWidth(1);
    pdf.roundedRect(x, top, cardWidth, cardHeight, 10).fillAndStroke("#ffffff", "#c8b68b");
    pdf.roundedRect(x + 10, top + 9, 72, 16, 8).fill("#f3ead4");
    pdf.fillColor("#6b5b3a").fontSize(6.2).text(`PARTY ${index + 1}`, x + 10, top + 14, { width: 72, align: "center" });
    pdf.fillColor("#111111").fontSize(9.2).text(safeText(contributor.legalName), x + 12, top + 31, { width: cardWidth - 24 });
    pdf.fillColor(signed ? "#1f5f35" : "#8a6d1d").fontSize(7.2).text(statusLabel, x + cardWidth - 78, top + 14, { width: 66, align: "right" });

    const shareLine = includesMasterRights(normalizeRightsScope(options.rightsScope))
      ? `Writer ${formatPercent(contributor.writerShare)} | Publisher ${formatPercent(contributor.publisherShare)} | Master ${formatPercent(contributor.masterShare)}`
      : `Writer ${formatPercent(contributor.writerShare)} | Publisher ${formatPercent(contributor.publisherShare)}`;
    const lines = [
      `Role: ${safeText(contributor.role)}`,
      `Email: ${safeText(contributor.email)}`,
      shareLine,
      `Signed: ${formatIsoLabel(contributor.signedAt)}`
    ];
    pdf.fillColor("#222222").fontSize(7.2).text(lines.join("\n"), x + 12, top + 47, {
      width: cardWidth - 24,
      lineGap: 2
    });

    pdf.moveTo(x + 12, top + 91).lineTo(x + cardWidth - 12, top + 91).strokeColor("#e2d8bd").stroke();
    pdf.fillColor("#6b5b3a").fontSize(6.2).text("EXECUTED BY", x + 12, top + 97, { width: 110 });
    pdf.moveTo(x + 12, top + 113).lineTo(x + cardWidth - 12, top + 113).strokeColor("#6f6f6f").lineWidth(0.8).stroke();
    pdf.fillColor("#111111").fontSize(7.6).text(safeText(contributor.typedSignatureName || contributor.legalName), x + 12, top + 101, {
      width: cardWidth - 24,
      align: "center"
    });
    pdf.fontSize(6).fillColor("#666666").text("Typed name / electronic signature", x + 12, top + 114, {
      width: cardWidth - 24,
      align: "center"
    });

    pdf.restore();
  });

  pdf.y = top + cardHeight + 5;
}

function drawDetailRow(pdf, label, value, x, y, width) {
  pdf.fillColor("#7a6740").fontSize(7).text(label, x, y, { width });
  pdf.fillColor("#111111").fontSize(9).text(safeText(value), x, y + 10, { width });
}

function drawContributorDetailSection(pdf, contributor, index, rightsScope = "composition") {
  ensurePdfSpace(pdf, 470);
  const left = pdf.page.margins.left;
  const width = pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;
  const top = pdf.y;
  const signatureBuffer = signatureImageBuffer(contributor.signatureData);

  pdf.save();
  pdf.roundedRect(left, top, width, 470, 10).fillAndStroke("#ffffff", "#c8b68b");
  pdf.roundedRect(left + 16, top + 16, 110, 22, 10).fill("#f3ead4");
  pdf.fillColor("#6b5b3a").fontSize(8).text(`CONTRIBUTOR ${index + 1}`, left + 16, top + 23, { width: 110, align: "center" });
  pdf.fillColor("#111111").fontSize(14).text(safeText(contributor.legalName), left + 140, top + 19, { width: width - 156 });

  const colGap = 18;
  const colWidth = (width - 48 - colGap) / 2;
  const col1 = left + 16;
  const col2 = col1 + colWidth + colGap;
  let y = top + 52;

  drawDetailRow(pdf, "Role", contributor.role, col1, y, colWidth);
  drawDetailRow(pdf, "Email", contributor.email, col2, y, colWidth);
  y += 28;
  drawDetailRow(pdf, "Phone", contributor.phone, col1, y, colWidth);
  drawDetailRow(pdf, "Address", contributor.address, col2, y, colWidth);
  y += 34;
  drawDetailRow(pdf, "PRO", contributor.pro, col1, y, colWidth);
  drawDetailRow(pdf, "IPI / CAE", contributor.ipi, col2, y, colWidth);
  y += 28;
  drawDetailRow(pdf, "Publisher Name", contributor.publisherName, col1, y, colWidth);
  drawDetailRow(pdf, "Publisher IPI / CAE", contributor.publisherIpi, col2, y, colWidth);
  y += 34;
  drawDetailRow(pdf, "Writer Share", formatPercent(contributor.writerShare), col1, y, colWidth);
  drawDetailRow(pdf, "Publisher Share", formatPercent(contributor.publisherShare), col2, y, colWidth);

  if (includesMasterRights(normalizeRightsScope(rightsScope))) {
    y += 34;
    drawDetailRow(pdf, "Master Recording Share", formatPercent(contributor.masterShare), col1, y, colWidth);
    drawDetailRow(pdf, "Rights Scope", rightsScopeLabel(rightsScope), col2, y, colWidth);
  }

  const signatureTop = y + 42;
  pdf.moveTo(left + 16, signatureTop).lineTo(left + width - 16, signatureTop).strokeColor("#e2d8bd").lineWidth(1).stroke();
  pdf.fillColor("#b8860b").fontSize(10).text("SIGNATURE AND EXECUTION", left + 16, signatureTop + 12, { width: 220 });

  pdf.roundedRect(left + 16, signatureTop + 44, width - 32, 76, 8).fillAndStroke("#fbf7ee", "#d9ccb1");
  pdf.fillColor("#7a6740").fontSize(8).text("Drawn signature on file", left + 30, signatureTop + 58, { width: 180 });

  if (signatureBuffer) {
    try {
      pdf.image(signatureBuffer, left + 30, signatureTop + 72, {
        fit: [width - 92, 38],
        align: "center",
        valign: "center"
      });
    } catch {
      pdf.fontSize(8).fillColor("#666666").text("Signature image could not be rendered from saved data.", left + 30, signatureTop + 82, {
        width: width - 92,
        align: "center"
      });
    }
  } else {
    pdf.fontSize(8).fillColor("#666666").text("No drawn signature was saved for this contributor.", left + 30, signatureTop + 82, {
      width: width - 92,
      align: "center"
    });
  }

  pdf.moveTo(left + 16, signatureTop + 157).lineTo(left + 290, signatureTop + 157).strokeColor("#6f6f6f").lineWidth(0.8).stroke();
  pdf.fillColor("#111111").fontSize(10).text(safeText(contributor.typedSignatureName || contributor.legalName), left + 16, signatureTop + 136, {
    width: 274,
    align: "center"
  });
  pdf.fontSize(7).fillColor("#666666").text("Typed name / electronic signature", left + 16, signatureTop + 160, {
    width: 274,
    align: "center"
  });
  drawDetailRow(pdf, "Signed At", formatIsoLabel(contributor.signedAt), left + 330, signatureTop + 132, 180);
  drawDetailRow(pdf, "Email Confirmation", contributor.email, left + 330, signatureTop + 172, 180);
  drawDetailRow(pdf, "Agreement Confirmed", formatIsoLabel(contributor.agreementAcceptedAt), left + 16, signatureTop + 194, 250);

  pdf.restore();
  pdf.y = top + 486;
}

function drawAgreementLanguage(pdf, payload) {
  drawSectionHeading(pdf, "Agreement Language");
  ensurePdfSpace(pdf, 366);

  const legalLeft = pdf.page.margins.left;
  const legalWidth = pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;
  const legalTop = pdf.y;
  const innerLeft = legalLeft + 18;
  const innerWidth = legalWidth - 36;
  const clauses = [
    {
      label: "Purpose",
      text: `This split sheet records the parties' agreed ownership, contributor, and administration information for the song or recording identified in this packet.`
    },
    {
      label: "Rights recorded",
      text: `Writer share, publisher share, and master recording share are separate rights categories. Only the categories shown in this packet are being documented for registration, royalty administration, catalog records, clearance, and sync licensing review.`
    },
    {
      label: "No hidden transfer",
      text: "This packet does not by itself transfer copyright, assign publishing administration, create a work-made-for-hire relationship, grant a sync license, grant a master-use license, or replace a separate producer, label, publishing, administration, or sample-clearance agreement unless those terms are expressly stated in a separate signed writing."
    },
    {
      label: "Contributor confirmations",
      text: "Each signer confirms that the names, roles, contact details, PRO, IPI/CAE, publisher details, percentages, and signature information shown for that signer are accurate to the best of that signer's knowledge at the time of signing."
    },
    {
      label: "Missing or updated metadata",
      text: "If a PRO, IPI/CAE, publisher, address, phone, or similar metadata field is incomplete or later changes, the signer agrees to provide updated information in good faith. Metadata updates do not change ownership percentages unless the affected parties sign a revised split sheet."
    },
    {
      label: "Electronic signature and revisions",
      text: "The typed name, drawn signature, email confirmation, timestamp, and audit record are intended to authenticate each signer's electronic signature. Any later change to ownership percentages or rights ownership should be documented in a new signed revision."
    },
    {
      label: "Platform disclaimer",
      text: "Split Sheet Studio provides workflow and documentation tools only. It does not provide legal, tax, publishing, royalty, or clearance advice, and each party may consult their own attorney, manager, publisher, or advisor before relying on this packet."
    }
  ];

  pdf.save();
  pdf.roundedRect(legalLeft, legalTop, legalWidth, 336, 10).fillAndStroke("#fffdf8", "#d7c49b");
  pdf.fillColor("#111111").fontSize(10).text(
    `This packet memorializes the parties' current agreement regarding ${rightsScopeLabel(payload.rightsScope).toLowerCase()}.`,
    innerLeft,
    legalTop + 18,
    { width: innerWidth, lineGap: 2 }
  );

  let y = legalTop + 48;
  clauses.forEach((clause, index) => {
    pdf.fillColor("#7a6740").fontSize(7.4).text(`${index + 1}. ${clause.label.toUpperCase()}`, innerLeft, y, {
      width: innerWidth
    });
    y += 10;
    pdf.fillColor("#222222").fontSize(7.8).text(clause.text, innerLeft, y, {
      width: innerWidth,
      lineGap: 1.7
    });
    y += pdf.heightOfString(clause.text, { width: innerWidth, lineGap: 1.7 }) + 6;
  });
  pdf.restore();
  pdf.y = legalTop + 352;
}

function renderSplitSheetPdf(pdf, docJson, options = {}) {
  const payload = docJson.payload || {};
  const contributors = payload.contributors || [];
  const totals = splitTotals(contributors);
  const auditChecksum = checksumFor(docJson);
  const packetLabel = options.pendingSummary ? "Signature Packet Summary" : "Final Executed Split Sheet";
  const branding = options.branding || {};
  const verificationUrl = verificationUrlFor(docJson, baseUrl);
  const verificationId = verificationIdFor({ ...docJson, payload: { ...payload, auditChecksum } });
  let pageNumber = 1;
  const finishPage = () => drawPdfFooter(pdf, docJson, pageNumber, { verificationUrl, verificationId });
  const nextPage = () => {
    finishPage();
    pdf.addPage();
    pageNumber += 1;
  };
  const headerOptions = { customLogoPath: branding.customLogoPath || null };

  drawPdfHeader(
    pdf,
    "Rights Split Sheet",
    `${packetLabel} for ${safeText(payload.songTitle)}`,
    headerOptions
  );

  const summaryLeft = pdf.page.margins.left;
  const summaryTop = pdf.y + 6;
  pdf.y = summaryTop + 14;

  drawSectionHeading(pdf, "Song Information");
  const songInfoRows = [
    { label: "Song title", value: safeText(payload.songTitle) },
    { label: "Alternate title", value: safeText(payload.alternateTitle) },
    { label: "Session date", value: safeText(payload.date) },
    { label: "Session location", value: safeText(payload.sessionLocation) },
    { label: "ISWC", value: safeText(payload.iswc) },
    { label: "ISRC", value: safeText(payload.isrc) },
    { label: "Submission ID", value: safeText(docJson.id) },
    { label: "Version / status", value: `${safeText(payload.version || 1)} / ${safeText(docJson.status)}` },
    { label: "Rights covered", value: rightsScopeLabel(payload.rightsScope) },
    { label: "Completed", value: formatIsoLabel(payload.completedAt) }
  ];
  drawKeyValueGrid(pdf, songInfoRows);

  if (String(payload.notes || "").trim()) {
    drawSectionHeading(pdf, "Session Notes");
    ensurePdfSpace(pdf, 50);
    pdf.roundedRect(pdf.page.margins.left, pdf.y, pdf.page.width - pdf.page.margins.left - pdf.page.margins.right, 42, 8)
      .fillAndStroke("#fffdf8", "#d7c49b");
    pdf.fillColor("#111111").fontSize(9).text(safeText(payload.notes), pdf.page.margins.left + 12, pdf.y + 10, {
      width: pdf.page.width - pdf.page.margins.left - pdf.page.margins.right - 24
    });
    pdf.y += 52;
  }

  drawSectionHeading(pdf, "Ownership Summary");
  const ownershipRows = [
    { label: "Contributors", value: String(contributors.length) },
    { label: "Signature state", value: options.pendingSummary ? "Still collecting signatures" : "All signatures completed" }
  ];
  if (includesCompositionRights(normalizeRightsScope(payload.rightsScope))) {
    ownershipRows.unshift(
      { label: "Total writer share", value: formatPercent(totals.writer) },
      { label: "Total publisher share", value: formatPercent(totals.publisher) }
    );
  }
  if (includesMasterRights(normalizeRightsScope(payload.rightsScope))) {
    ownershipRows.unshift({ label: "Total master share", value: formatPercent(totals.master) });
  }
  drawKeyValueGrid(pdf, ownershipRows);

  drawSectionHeading(pdf, "Contributor Snapshot");
  drawContributorGrid(pdf, contributors, { ...options, rightsScope: payload.rightsScope });

  ensurePdfSpace(pdf, 72);
  pdf.roundedRect(summaryLeft, pdf.y + 4, pdf.page.width - pdf.page.margins.left - pdf.page.margins.right, 58, 8)
    .fillAndStroke("#111111", "#d7c49b");
  pdf.fillColor("#d4af37").fontSize(7).text("PACKET CONTENTS", summaryLeft + 14, pdf.y + 14, { width: 140 });
  pdf.fillColor("#ffffff").fontSize(8.5).text(
    [
      `${contributors.length} contributor signature page${contributors.length === 1 ? "" : "s"}`,
      "Agreement language",
      "Execution audit and checksum"
    ].join(" | "),
    summaryLeft + 14,
    pdf.y + 25,
    { width: pdf.page.width - pdf.page.margins.left - pdf.page.margins.right - 28 }
  );
  pdf.fillColor("#d8d8d8").fontSize(7.5).text(
    "This packet is the locked record for the completed split sheet. Use a revised split sheet for future changes.",
    summaryLeft + 14,
    pdf.y + 42,
    { width: pdf.page.width - pdf.page.margins.left - pdf.page.margins.right - 28 }
  );
  pdf.y += 74;

  contributors.forEach((contributor, index) => {
    nextPage();
    drawPdfHeader(
      pdf,
      "Contributor Signature Packet",
      `${safeText(payload.songTitle)} | contributor ${index + 1} of ${contributors.length}`,
      headerOptions
    );
    drawSectionHeading(pdf, "Contributor Details");
    drawContributorDetailSection(pdf, contributor, index, payload.rightsScope);
  });

  nextPage();
  drawPdfHeader(
    pdf,
    "Agreement Language",
    `${safeText(payload.songTitle)} | legal summary`,
    headerOptions
  );
  drawAgreementLanguage(pdf, payload);

  drawSectionHeading(pdf, "Execution Audit");
  drawKeyValueGrid(pdf, [
    { label: "All parties confirmed", value: payload.allPartiesAgree ? "Yes" : "No" },
    { label: "Completed at", value: formatIsoLabel(payload.completedAt) },
    { label: "Audit events", value: String((payload.auditTrail || []).length) },
    { label: "Record checksum", value: auditChecksum },
    { label: "Verification ID", value: verificationId },
    { label: "Verification URL", value: verificationUrl }
  ]);
  if (options.verificationQrPng) {
    ensurePdfSpace(pdf, 88);
    const qrLeft = pdf.page.margins.left;
    pdf.fontSize(8).fillColor("#7a6740").text("Scan to verify this signed record", qrLeft, pdf.y + 4, {
      width: 220
    });
    try {
      pdf.image(options.verificationQrPng, qrLeft, pdf.y + 2, { fit: [72, 72] });
      pdf.y += 78;
    } catch {
      pdf.moveDown(0.4);
    }
  }

  finishPage();

  return { auditChecksum };
}

async function generateFinalSplitPdf(docJson) {
  const outPath = splitPdfPath(docJson.id);
  const branding = await resolveOwnerPdfBranding(docJson);
  const pdf = new PDFDocument({ margin: 24 });
  const stream = fs.createWriteStream(outPath);
  pdf.pipe(stream);
  const verificationQrPng = await buildQrPngBuffer(verificationUrlFor(docJson, baseUrl), { width: 144 });
  const { auditChecksum } = renderSplitSheetPdf(pdf, docJson, {
    pendingSummary: false,
    branding,
    verificationQrPng
  });
  pdf.end();

  return new Promise((resolve, reject) => {
    stream.on("finish", async () => {
      try {
        let storage = null;
        if (pdfStorageMode === "s3") {
          const key = splitPdfS3Key(docJson.id);
          await s3Client.send(new PutObjectCommand({
            Bucket: s3Bucket,
            Key: key,
            Body: fs.createReadStream(outPath),
            ContentType: "application/pdf",
            ContentDisposition: `attachment; filename="${pdfDownloadFilename(docJson.id)}"`
          }));
          storage = {
            provider: "s3",
            bucket: s3Bucket,
            key,
            region: s3Region,
            uploadedAt: nowIso()
          };
          docJson.payload = docJson.payload || {};
          docJson.payload.finalPdfStorage = storage;
        }
        docJson.payload = docJson.payload || {};
        docJson.payload.verificationUrl = verificationUrlFor(docJson, baseUrl);
        docJson.payload.verificationId = verificationIdFor({
          ...docJson,
          payload: { ...docJson.payload, auditChecksum }
        });
        resolve({ outPath, auditChecksum, storage, branding });
      } catch (error) {
        reject(error);
      }
    });
    stream.on("error", reject);
  });
}

async function streamStoredFinalPdf(docJson, res, options = {}) {
  const remotePdf = docJson?.payload?.finalPdfStorage;
  if (!remotePdf || remotePdf.provider !== "s3" || !remotePdf.bucket || !remotePdf.key || !s3Client) {
    return false;
  }

  const s3Object = await s3Client.send(new GetObjectCommand({
    Bucket: remotePdf.bucket,
    Key: remotePdf.key
  }));
  res.setHeader("Content-Type", s3Object.ContentType || "application/pdf");
  res.setHeader(
    "Content-Disposition",
    options.inline ? pdfContentDisposition(docJson.id, "final", true) : (s3Object.ContentDisposition || pdfContentDisposition(docJson.id))
  );
  if (s3Object.ContentLength) {
    res.setHeader("Content-Length", String(s3Object.ContentLength));
  }
  s3Object.Body.pipe(res);
  return true;
}

async function initializeRuntime() {
  await redisReady;
  await databaseService.ping();
  if (pdfStorageMode === "s3") {
    console.log(`S3 PDF storage enabled (${s3Bucket}/${s3Prefix || "."})`);
  }
  if (automaticSignerReminders) {
    const timer = setInterval(() => {
      runAutomaticSignerRemindersWithLock().catch((error) => console.error("Automatic signer reminder failed:", error.message || error));
    }, signerReminderIntervalMinutes * 60 * 1000);
    timer.unref();
    setTimeout(() => {
      runAutomaticSignerRemindersWithLock().catch((error) => console.error("Initial signer reminder run failed:", error.message || error));
    }, 5000).unref();
    console.log(`Automatic signer reminders enabled (${signerReminderAfterHours}h threshold)`);
  }
}

async function sendEmail({ subject, html, text, to, attachments = [], headers = {} }) {
  const recipientList = Array.isArray(to) ? uniq(to.filter(Boolean)) : [];
  if (!recipientList.length) {
    return { ok: false, skipped: true, reason: "no_recipients" };
  }
  if (emailJourneysEnabled && emailJourneyMode === "beta" && recipientList.some(email => !emailJourneyBetaRecipients.includes(String(email).toLowerCase()))) {
    return { ok: false, skipped: true, reason: "beta_recipient_not_allowed" };
  }

  const hasSmtp = Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
  const senderAddress = require('nodemailer/lib/addressparser')(process.env.FROM_EMAIL || process.env.SMTP_USER || '')[0]?.address;
  const sender = { name: 'Split Sheet Studio', address: senderAddress };
  const hasSes = Boolean((process.env.SES_REGION || process.env.AWS_REGION || process.env.AWS_PROFILE || process.env.FROM_EMAIL) && process.env.FROM_EMAIL);

  if (!hasSmtp && !hasSes) {
    return { ok: false, skipped: true, reason: "smtp_not_configured" };
  }

  if (hasSmtp) {
    const t = nodemailer.createTransport({
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: Number(process.env.SMTP_PORT || 465),
      secure: String(process.env.SMTP_SECURE || "true") === "true",
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      tls: {
        rejectUnauthorized: String(process.env.SMTP_TLS_REJECT_UNAUTHORIZED || "true") === "true"
      }
    });
    try {
      const info = await t.sendMail({ from: sender, to: recipientList.join(","), subject, html, text, attachments, headers });
      return { ok: true, skipped: false, reason: "sent", provider: "smtp", messageId: info.messageId || null, sentAt: nowIso() };
    } catch (e) {
      console.error("Email send failed:", e.message || e);
      return { ok: false, skipped: false, reason: `smtp_error:${e.message || "unknown"}` };
    }
  }

  const sesRegion = process.env.SES_REGION || process.env.AWS_REGION || "us-east-1";
  const sesClient = new SESv2Client({ region: sesRegion });
  let normalizedRecipients = recipientList;
  try {
    if (!sesIdentityCache) {
      const identityResp = await sesClient.send(new ListEmailIdentitiesCommand({}));
      sesIdentityCache = (identityResp.EmailIdentities || [])
        .filter((row) => row.IdentityType === "EMAIL_ADDRESS" && row.VerificationStatus === "SUCCESS")
        .reduce((map, row) => {
          map[String(row.IdentityName || "").toLowerCase()] = row.IdentityName;
          return map;
        }, {});
    }
    normalizedRecipients = recipientList.map((address) => sesIdentityCache[String(address).toLowerCase()] || address);
  } catch (e) {
    console.error("SES identity lookup failed:", e.message || e);
  }
  const sesTransport = nodemailer.createTransport({
    SES: { sesClient, SendEmailCommand }
  });
  try {
    const info = await sesTransport.sendMail({
      from: sender,
      to: uniq(normalizedRecipients).join(","),
      replyTo: process.env.REPLY_TO_EMAIL || process.env.NOTIFY_EMAIL || process.env.FROM_EMAIL,
      subject,
      html,
      text,
      attachments,
      headers
    });
    return { ok: true, skipped: false, reason: "sent", provider: "ses", messageId: info.messageId || null, sentAt: nowIso() };
  } catch (e) {
    console.error("SES send failed:", e.message || e);
    return { ok: false, skipped: false, reason: `ses_error:${e.message || "unknown"}` };
  }
}

function verificationEmailHtml({ displayName, verifyUrl, expiresAt }) {
  return `<div style="font-family:Arial,sans-serif;line-height:1.55;color:#111">
    <h2 style="margin:0 0 10px">Verify your Split Sheet Studio account</h2>
    <p style="margin:0 0 12px">Hi ${escapeHtml(displayName || "there")},</p>
    <p style="margin:0 0 12px">Confirm this email address so you can recover your password and keep your account secure.</p>
    <p style="margin:0 0 14px"><a href="${verifyUrl}">Verify your email</a></p>
    <p style="margin:0 0 12px">This link expires on ${new Date(expiresAt).toUTCString()}.</p>
    <hr style="border:none;border-top:1px solid #ddd;margin:14px 0" />
    <p style="margin:0">Split Sheet Studio<br/>Account verification</p>
  </div>`;
}

function passwordResetEmailHtml({ displayName, resetUrl, expiresAt }) {
  return `<div style="font-family:Arial,sans-serif;line-height:1.55;color:#111">
    <h2 style="margin:0 0 10px">Reset your Split Sheet Studio password</h2>
    <p style="margin:0 0 12px">Hi ${escapeHtml(displayName || "there")},</p>
    <p style="margin:0 0 12px">Use the link below to set a new password for your account.</p>
    <p style="margin:0 0 14px"><a href="${resetUrl}">Reset password</a></p>
    <p style="margin:0 0 12px">This link expires on ${new Date(expiresAt).toUTCString()}.</p>
    <p style="margin:0 0 12px">If you did not request this change, you can ignore this email.</p>
    <hr style="border:none;border-top:1px solid #ddd;margin:14px 0" />
    <p style="margin:0">Split Sheet Studio<br/>Account recovery</p>
  </div>`;
}

async function sendVerificationEmail({ user, token, expiresAt, next = '/account' }) {
  if (!user?.email || !token || !expiresAt) {
    return { ok: false, skipped: true, reason: "missing_verification_payload" };
  }
  const verifyUrl = `${baseUrl}/verify-email?token=${encodeURIComponent(token)}&next=${encodeURIComponent(safeRedirectPath(next))}`;
  const emailResult = await sendEmail({
    to: [user.email],
    subject: "Verify your Split Sheet Studio account",
    html: verificationEmailHtml({
      displayName: user.displayName,
      verifyUrl,
      expiresAt
    })
  });
  return {
    ...emailResult,
    verifyUrl: authDebugTokens ? verifyUrl : undefined
  };
}

async function sendPasswordResetEmail({ user, token, expiresAt }) {
  if (!user?.email || !token || !expiresAt) {
    return { ok: false, skipped: true, reason: "missing_reset_payload" };
  }
  const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(token)}`;
  const emailResult = await sendEmail({
    to: [user.email],
    subject: "Reset your Split Sheet Studio password",
    html: passwordResetEmailHtml({
      displayName: user.displayName,
      resetUrl,
      expiresAt
    })
  });
  return {
    ...emailResult,
    resetUrl: authDebugTokens ? resetUrl : undefined
  };
}

async function notifyApprovedCollaboratorSaved({ owner, profile, doc }) {
  if (!owner?.email || !profile?.email) return { ok: false, skipped: true, reason: "missing_owner_or_profile" };
  return sendEmail({
    to: [owner.email],
    subject: `Approved collaborator saved - ${profile.legalName || profile.email}`,
    html: `<div style="font-family:Arial,sans-serif;line-height:1.55;color:#111">
      <h2 style="margin:0 0 10px">Approved collaborator saved</h2>
      <p style="margin:0 0 12px">${escapeHtml(profile.legalName || profile.email)} approved and signed the split sheet for <b>${escapeHtml(doc?.payload?.songTitle || "your song")}</b>.</p>
      <p style="margin:0 0 12px">Their verified collaborator profile is now available when you create your next split sheet.</p>
      <p style="margin:0 0 14px"><a href="${baseUrl}/split-sheet">Create another split sheet</a></p>
      <hr style="border:none;border-top:1px solid #ddd;margin:14px 0" />
      <p style="margin:0">Split Sheet Studio<br/>Approved collaborators</p>
    </div>`
  });
}

async function saveApprovedCollaboratorFromSignature(doc, signer) {
  if (!doc?.ownerUserId || !signer?.email) return null;
  const owner = await authService.getUserById(doc.ownerUserId);
  if (!owner || !approvedCollaboratorsEnabled(owner)) return null;
  const profile = await collaboratorService.upsertApprovedProfile({
    ownerUserId: owner.id,
    sourceSubmissionId: doc.id,
    contributor: signer,
    approvedAt: signer.signedAt || nowIso()
  });
  if (profile) {
    notifyApprovedCollaboratorSaved({ owner, profile, doc })
      .catch((error) => console.error("Failed to notify approved collaborator save:", error.message || error));
  }
  return profile;
}

async function saveApprovedCollaboratorsFromCompletedSplit(doc) {
  const contributors = doc?.payload?.contributors || [];
  const signedContributors = contributors.filter((contributor) => contributor?.signedAt && contributor?.email);
  await Promise.all(signedContributors.map((contributor) => saveApprovedCollaboratorFromSignature(doc, contributor)));
}

function formatMoney(amountCents, currency = "usd") {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: String(currency || "usd").toUpperCase()
  }).format(Number(amountCents || 0) / 100);
}

function storefrontPriceLabel() {
  return formatMoney(stripePluginPriceUsdCents, "usd");
}

function versionParts(value) {
  return String(value || "")
    .trim()
    .replace(/^v/i, "")
    .split(/[^\d]+/)
    .filter(Boolean)
    .slice(0, 4)
    .map((part) => Number(part) || 0);
}

function compareVersions(a, b) {
  const left = versionParts(a);
  const right = versionParts(b);
  const length = Math.max(left.length, right.length, 3);
  for (let index = 0; index < length; index += 1) {
    const diff = (left[index] || 0) - (right[index] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

function latestBlogPosts(limit = 3) {
  return listPosts().slice(0, limit);
}

function marketingSiteUrl(pathname = "") {
  const origin = rootDomain === appHost ? baseOrigin.origin : `https://${rootDomain}`;
  return `${origin}${pathname}`;
}

function escapeXml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function csvCell(value) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function publicNavModel() {
  return {
    appUrl: baseUrl,
    signupUrl: `${baseUrl}/signup`,
    pricingUrl: "/pricing",
    blogUrl: "/blog",
    supportUrl: "/support",
    supportEmail,
    rootDomain
  };
}

function socialImageUrl() {
  return marketingSiteUrl("/vst-contributors.png");
}

function paidPlanOptions() {
  return Object.values(PLAN_DEFINITIONS).filter((plan) => Number(plan.monthlyPriceUsdCents || 0) > 0);
}

function approvedCollaboratorsEnabled(user = {}) {
  return planForUser(user).key !== "free";
}

function studioBrandingEnabled(user = {}) {
  return planForUser(user).key === "studio_pro";
}

async function approvedCollaboratorViewModel(user) {
  const enabled = approvedCollaboratorsEnabled(user);
  const profiles = enabled && user?.id ? await collaboratorService.listProfiles(user.id) : [];
  return {
    enabled,
    profiles
  };
}

async function brandingViewModel(user) {
  const enabled = studioBrandingEnabled(user);
  const logo = enabled ? await brandingService.getLogoMeta(user) : null;
  return {
    enabled,
    hasLogo: Boolean(logo),
    logoUrl: logo ? `/account/branding/logo?v=${encodeURIComponent(logo.updatedAt || "")}` : null,
    mimeType: logo?.mimeType || null,
    updatedAt: logo?.updatedAt || null,
    maxBytes: brandingService.MAX_LOGO_BYTES
  };
}

async function resolveOwnerPdfBranding(doc) {
  if (!doc?.ownerUserId) {
    return { customLogoPath: null, studioBranding: false };
  }
  const owner = await authService.getUserById(doc.ownerUserId);
  if (!owner || !studioBrandingEnabled(owner)) {
    return { customLogoPath: null, studioBranding: false, owner };
  }
  const logo = await brandingService.getLogoMeta(owner);
  return {
    customLogoPath: logo?.path || null,
    studioBranding: Boolean(logo?.path),
    owner
  };
}

function ensureSessionQrOnPayload(payload) {
  return ensureSessionSignToken(payload, {
    hoursFromNow,
    ttlHours: signerLinkTtlHours
  });
}

async function saveCollaboratorsFromSentSheet(doc) {
  if (!doc?.ownerUserId) return;
  const owner = await authService.getUserById(doc.ownerUserId);
  if (!owner || !approvedCollaboratorsEnabled(owner)) return;
  const contributors = Array.isArray(doc?.payload?.contributors) ? doc.payload.contributors : [];
  await Promise.all(contributors.filter((contributor) => contributor?.email).map((contributor) =>
    collaboratorService.upsertApprovedProfile({
      ownerUserId: owner.id,
      sourceSubmissionId: doc.id,
      contributor,
      approvedAt: contributor.signedAt || nowIso()
    })
  ));
}

async function lastOwnedCrewSheet(user) {
  if (!user?.id) return null;
  const docs = await submissionStore.listSubmissions({
    ownerUserId: user.id,
    ownerEmail: user.email,
    type: "split-sheet"
  });
  return docs.find((doc) => {
    const status = String(doc.status || "").toLowerCase();
    return status !== "draft" && status !== "archived" && Array.isArray(doc.payload?.contributors) && doc.payload.contributors.length > 0;
  }) || null;
}

function crewPrefillFromDoc(doc) {
  return {
    songTitle: doc?.payload?.songTitle || "",
    submissionId: doc?.id || null,
    contributors: (doc?.payload?.contributors || []).map((contributor) => ({
      legalName: contributor.legalName || "",
      stageName: contributor.stageName || "",
      role: contributor.role || "",
      address: contributor.address || "",
      phone: contributor.phone || "",
      email: contributor.email || "",
      pro: contributor.pro || "",
      ipi: contributor.ipi || "",
      publisherName: contributor.publisherName || "",
      publisherIpi: contributor.publisherIpi || "",
      writerShare: contributor.writerShare || "",
      publisherShare: contributor.publisherShare || "",
      masterShare: contributor.masterShare || ""
    }))
  };
}

async function qrPayloadForDoc(doc) {
  const payload = ensureSessionQrOnPayload(doc.payload || {});
  if (payload.sessionSignToken !== doc.payload?.sessionSignToken) {
    doc.payload = payload;
    doc.updatedAt = nowIso();
    await saveSubmissionRow(doc);
  }
  const url = sessionSignUrl(doc, baseUrl);
  const qrDataUrl = await buildQrDataUrl(url);
  const pendingCount = (doc.payload?.contributors || []).filter((contributor) => !contributor.signedAt).length;
  return {
    url,
    qrDataUrl,
    expiresAt: doc.payload.sessionSignTokenExpiresAt || null,
    songTitle: doc.payload.songTitle || "",
    status: doc.status,
    pendingCount,
    slots: publicQrSlots(doc)
  };
}

function normalizeBillingInterval(value) {
  return String(value || "").trim().toLowerCase() === "year" ? "year" : "month";
}

function stripePriceIdForPlan(plan, interval = "month") {
  const envName = normalizeBillingInterval(interval) === "year" ? plan.annualStripePriceEnv : plan.stripePriceEnv;
  return String(process.env[envName] || "").trim();
}

function pluginDownloadHref(purchase) {
  return `${baseUrl}/downloads/plugin/${encodeURIComponent(purchase.id)}?token=${encodeURIComponent(purchase.downloadToken)}`;
}

function isPaidStripeCheckoutSession(session) {
  return String(session?.payment_status || "").toLowerCase() === "paid";
}

function pluginPurchaseEmailHtml({ purchase, downloadHref }) {
  return `<div style="font-family:Arial,sans-serif;line-height:1.55;color:#111">
    <h2 style="margin:0 0 10px">Your Split Sheet Studio plugin is ready</h2>
    <p style="margin:0 0 10px">Thanks for purchasing <b>${stripePluginProductName}</b>.</p>
    <p style="margin:0 0 10px">Order amount: <b>${formatMoney(purchase.amountTotal, purchase.currency)}</b></p>
    <p style="margin:0 0 10px">Version: <b>${pluginVersionLabel}</b></p>
    <p style="margin:0 0 14px"><a href="${downloadHref}">Download the installer</a></p>
    <p style="margin:0 0 10px">This link is tied to your purchase record and can be used to install the current build.</p>
    <hr style="border:none;border-top:1px solid #ddd;margin:14px 0" />
    <p style="margin:0">Split Sheet Studio storefront<br/>${rootDomain}</p>
  </div>`;
}

async function sendPluginPurchaseEmail(purchase) {
  if (!purchase?.customerEmail) {
    return { ok: false, skipped: true, reason: "missing_customer_email" };
  }
  const downloadHref = pluginDownloadHref(purchase);
  const result = await sendEmail({
    to: [purchase.customerEmail],
    subject: `${stripePluginProductName} download`,
    html: pluginPurchaseEmailHtml({ purchase, downloadHref })
  });
  if (result.ok) {
    await storefrontService.markDeliveryEmailSent(purchase.id);
  }
  return result;
}

async function fulfillPluginCheckoutSession(session) {
  const purchase = await storefrontService.recordCheckoutSession(session, {
    productSku: stripePluginProductSku
  });
  if (!purchase.deliveryEmailSentAt && String(purchase.paymentStatus).toLowerCase() === "paid") {
    await sendPluginPurchaseEmail(purchase);
    return storefrontService.getPurchaseById(purchase.id);
  }
  return purchase;
}

async function redirectToPresignedPluginDownload({ bucket, key, filename }) {
  if (!s3Client || !bucket || !key) return false;
  const expiresIn = Math.max(60, Number(process.env.PLUGIN_DOWNLOAD_PRESIGN_SECONDS || 300));
  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: key,
    ResponseContentDisposition: `attachment; filename="${filename || path.basename(key)}"`
  });
  const url = await getSignedUrl(s3Client, command, { expiresIn });
  return url;
}

async function sendPluginInstaller(res) {
  if (pluginDownloadUrl) {
    return res.redirect(302, pluginDownloadUrl);
  }

  if (pluginDownloadPath && fs.existsSync(pluginDownloadPath)) {
    return res.download(pluginDownloadPath, path.basename(pluginDownloadPath));
  }

  if (s3Client && pluginDownloadBucket && pluginDownloadKey) {
    try {
      const url = await redirectToPresignedPluginDownload({
        bucket: pluginDownloadBucket,
        key: pluginDownloadKey,
        filename: path.basename(pluginDownloadKey)
      });
      if (url) {
        res.setHeader("Cache-Control", "no-store");
        return res.redirect(302, url);
      }
    } catch (error) {
      console.error("Plugin installer delivery failed:", error.message || error);
    }
  }

  return res.status(503).render("auth-message", {
    title: "Installer unavailable",
    message: "The plugin installer is not configured on this environment yet.",
    details: "Set PLUGIN_DOWNLOAD_URL, PLUGIN_DOWNLOAD_PATH, or S3 download settings before opening storefront downloads.",
    actionHref: "/pricing",
    actionLabel: "Back to pricing",
    debugLink: null
  });
}

async function sendMacPluginInstaller(res) {
  if (!macPluginDownloadEnabled) {
    return res.status(503).render("auth-message", {
      title: "Mac download coming soon",
      message: "The macOS Audio Unit version is prepared but not publicly available yet.",
      details: "It must be built on macOS, signed with an Apple Developer ID, notarized, and validated in Logic Pro before this download is enabled.",
      actionHref: "/plugin",
      actionLabel: "View Windows plugin downloads",
      debugLink: null
    });
  }

  if (macPluginDownloadUrl) {
    return res.redirect(302, macPluginDownloadUrl);
  }

  if (macPluginDownloadPath && fs.existsSync(macPluginDownloadPath)) {
    return res.download(macPluginDownloadPath, path.basename(macPluginDownloadPath));
  }

  if (s3Client && macPluginDownloadBucket && macPluginDownloadKey) {
    try {
      const url = await redirectToPresignedPluginDownload({
        bucket: macPluginDownloadBucket,
        key: macPluginDownloadKey,
        filename: path.basename(macPluginDownloadKey)
      });
      if (url) {
        res.setHeader("Cache-Control", "no-store");
        return res.redirect(302, url);
      }
    } catch (error) {
      console.error("Mac plugin installer delivery failed:", error.message || error);
    }
  }

  return res.status(503).render("auth-message", {
    title: "Mac installer unavailable",
    message: "The Mac download is enabled, but its installer source is not configured.",
    details: "Set MAC_PLUGIN_DOWNLOAD_URL, MAC_PLUGIN_DOWNLOAD_PATH, or the Mac S3 download settings.",
    actionHref: "/plugin",
    actionLabel: "View Windows plugin downloads",
    debugLink: null
  });
}

function parseWebhookBody(req) {
  if (Buffer.isBuffer(req.body)) {
    return req.body;
  }
  return Buffer.from(JSON.stringify(req.body || {}));
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function splitSummaryHtml(contributors = [], rightsScope = "composition") {
  if (!Array.isArray(contributors) || !contributors.length) return "";
  const scope = normalizeRightsScope(rightsScope);
  const compositionColumns = includesCompositionRights(scope)
    ? `<th style="padding:6px 8px;border:1px solid #ddd;text-align:right;">Writer %</th><th style="padding:6px 8px;border:1px solid #ddd;text-align:right;">Publisher %</th>`
    : "";
  const masterColumn = includesMasterRights(scope)
    ? `<th style="padding:6px 8px;border:1px solid #ddd;text-align:right;">Master %</th>`
    : "";
  const rows = contributors.map((c) => {
    return `<tr>
      <td style="padding:6px 8px;border:1px solid #ddd;">${escapeHtml(c.legalName || c.email)}</td>
      <td style="padding:6px 8px;border:1px solid #ddd;">${escapeHtml(c.role)}</td>
      ${includesCompositionRights(scope) ? `<td style="padding:6px 8px;border:1px solid #ddd;text-align:right;">${Number(c.writerShare || 0)}%</td><td style="padding:6px 8px;border:1px solid #ddd;text-align:right;">${Number(c.publisherShare || 0)}%</td>` : ""}
      ${includesMasterRights(scope) ? `<td style="padding:6px 8px;border:1px solid #ddd;text-align:right;">${Number(c.masterShare || 0)}%</td>` : ""}
    </tr>`;
  }).join("");

  return `<h3 style="margin:12px 0 6px;">Split summary</h3><p><b>Rights covered:</b> ${escapeHtml(rightsScopeLabel(scope))}</p>
    <table style="border-collapse:collapse;width:100%;max-width:720px;font-size:14px;">
      <thead>
        <tr>
          <th style="padding:6px 8px;border:1px solid #ddd;text-align:left;">Contributor</th>
          <th style="padding:6px 8px;border:1px solid #ddd;text-align:left;">Role</th>
          ${compositionColumns}${masterColumn}
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function completionEmailHtml({ title, id, songLabel, downloadUrl, recipients, splitHtml = "", revisionUrl = "" }) {
  const revisionBlock = revisionUrl
    ? `<div style="margin:18px 0 0;padding:16px;border:1px solid #eadfca;border-radius:12px;background:#fffaf0">
      <p style="margin:0 0 8px;font-size:14px;color:#6b5430"><b>Need to change the split later?</b></p>
      <p style="margin:0 0 14px;color:#4b4034">Create a new version without replacing this completed record. Every contributor must review and sign the revised split before it becomes final.</p>
      <p style="margin:0"><a href="${revisionUrl}" style="display:inline-block;background:#171311;color:#f8d76f;border:1px solid #c78a33;padding:11px 16px;border-radius:8px;text-decoration:none;font-weight:bold;">Request revised split sheet</a></p>
    </div>`
    : "";
  const viewUrl = `${downloadUrl}${downloadUrl.includes("?") ? "&" : "?"}view=1`;
  return `<div style="margin:0;padding:0;background:#f4efe5;font-family:Arial,sans-serif;line-height:1.55;color:#171311">
    <div style="max-width:760px;margin:0 auto;padding:24px 14px">
      <div style="overflow:hidden;border:1px solid #ddcfb9;border-radius:18px;background:#fffdf8;box-shadow:0 18px 48px rgba(23,19,17,.12)">
        <div style="padding:24px 26px;background:#171311;color:#f6f3ec">
          <p style="margin:0 0 8px;color:#f8d76f;font-size:11px;font-weight:bold;letter-spacing:.16em;text-transform:uppercase">Split Sheet Studio</p>
          <h2 style="margin:0;font-size:28px;line-height:1.15">${title}</h2>
          <p style="margin:10px 0 0;color:#d9cbb9">The executed split sheet packet is ready for your records.</p>
        </div>
        <div style="padding:24px 26px">
          <div style="display:block;margin:0 0 18px;padding:14px 16px;border:1px solid #eadfca;border-radius:12px;background:#fbf7ee">
            <p style="margin:0 0 8px;color:#7d673f;font-size:12px;font-weight:bold;letter-spacing:.08em;text-transform:uppercase">Packet details</p>
            <p style="margin:0 0 6px">Submission ID: <b>${escapeHtml(id)}</b></p>
            ${songLabel ? `<p style="margin:0">${escapeHtml(songLabel)}</p>` : ""}
          </div>
          ${splitHtml || ""}
          <p style="margin:18px 0 18px;color:#3d352e">Your agreement is complete and the PDF is attached. You can also view it in your browser before downloading.</p>
          <p style="margin:0 0 20px">
            <a href="${viewUrl}" style="display:inline-block;background:#f8d76f;color:#36302a;padding:13px 18px;border-radius:8px;text-decoration:none;font-weight:bold;">View packet</a>
            <a href="${downloadUrl}" style="display:inline-block;margin-left:8px;background:#171311;color:#f8d76f;border:1px solid #c78a33;padding:12px 17px;border-radius:8px;text-decoration:none;font-weight:bold;">Download PDF</a>
          </p>
          ${revisionBlock}
          <div style="margin-top:18px;padding-top:16px;border-top:1px solid #eadfca">
            <p style="margin:0 0 8px;color:#6b5430"><b>Recipients</b></p>
            <p style="margin:0;color:#4b4034">${recipients.map(escapeHtml).join(", ")}</p>
          </div>
        </div>
        <div style="padding:18px 26px;background:#171311;color:#d9cbb9">
          <p style="margin:0"><b style="color:#f8d76f">Blak Marigold Studio</b><br/>blakmarigold.com<br/>512-593-1267</p>
        </div>
      </div>
    </div>
  </div>`;
}

function ensureRevisionToken(doc) {
  doc.payload = doc.payload || {};
  if (!doc.payload.revisionToken) {
    doc.payload.revisionToken = nanoid(22);
  }
  return doc.payload.revisionToken;
}

function revisionUrlFor(doc) {
  const token = ensureRevisionToken(doc);
  return `${baseUrl}/split-sheet/revise/${doc.id}/${token}`;
}

async function sendCompletedSplitSheetPacket(doc, { title = "Split Sheet Completed", subjectPrefix = "Completed Split Sheet", auditType = "completion-email-sent" } = {}) {
  if (!doc || doc.type !== "split-sheet") {
    throw new Error("A split-sheet document is required to send the completed packet.");
  }
  ensureRevisionToken(doc);
  const contributors = doc.payload?.contributors || [];
  const recipients = uniq([
    ...contributors.map((contributor) => contributor.email),
    ...(doc.payload?.recipientEmails || [])
  ]);
  const finalPdf = splitPdfPath(doc.id);
  const { auditChecksum } = await generateFinalSplitPdf(doc);
  doc.payload.auditChecksum = auditChecksum;
  const emailResult = await sendEmail({
    subject: `${subjectPrefix} - ${doc.payload.songTitle} (v${doc.payload.version})`,
    to: recipients,
    html: completionEmailHtml({
      title,
      id: doc.id,
      songLabel: `Song: ${doc.payload.songTitle} (v${doc.payload.version})`,
      downloadUrl: pdfDownloadUrl(doc),
      recipients,
      revisionUrl: revisionUrlFor(doc),
      splitHtml: splitSummaryHtml(doc.payload?.contributors || [], doc.payload?.rightsScope)
    }),
    attachments: fs.existsSync(finalPdf) ? [{ filename: path.basename(finalPdf), path: finalPdf }] : []
  });
  doc.payload.completionEmailDelivery = emailResult;
  if (auditType === "completion-email-resent") {
    doc.payload.lastCompletionEmailResentAt = nowIso();
  }
  appendAuditEvent(doc, { type: auditType, deliveryStatus: emailResult.ok ? "sent" : "failed" });
  doc.updatedAt = nowIso();
  await saveSubmissionRow(doc);
  return { emailResult, recipients };
}

function refreshSignerToken(contributor) {
  contributor.signerToken = nanoid(22);
  contributor.signerTokenExpiresAt = hoursFromNow(signerLinkTtlHours);
}

async function sendSplitInvite(doc, contributor, { reminder = false, renew = false } = {}) {
  if (renew || !contributor.signerToken || !contributor.signerTokenExpiresAt || isPast(contributor.signerTokenExpiresAt)) {
    refreshSignerToken(contributor);
  }
  const link = `${baseUrl}/split-sheet/sign/${doc.id}/${contributor.signerToken}`;
  const splitHtml = splitSummaryHtml(doc.payload?.contributors || [], doc.payload?.rightsScope);
  const result = await sendEmail({
    subject: `${reminder ? "Reminder" : "Action required"}: Review and sign ${doc.payload.songTitle}`,
    to: [contributor.email],
    html: `<div style="font-family:Arial,sans-serif;line-height:1.55;color:#111"><h2>${reminder ? "Signature reminder" : "Your split sheet is ready for review"}</h2><p>Song: <b>${escapeHtml(doc.payload.songTitle)}</b></p><p>Contributor: <b>${escapeHtml(contributor.legalName || contributor.email)}</b></p>${splitHtml}<p style="margin:18px 0;"><a href="${link}" style="display:inline-block;background:#b8860b;color:#111;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:bold;">Review and sign split sheet</a></p><p>Create a free Split Sheet Studio account using this invitation email, or sign in to your existing account. Review the split, add your details, and sign from your phone or computer. Your signed sheet is saved in your account, and the completed packet will be available in every signer's vault. No payment is required.</p><p><b>Secure link expires:</b> ${escapeHtml(formatIsoLabel(contributor.signerTokenExpiresAt))}</p><p>Submission ID: ${escapeHtml(doc.id)}</p></div>`
  });
  contributor.inviteEmailStatus = result.ok ? "sent" : "failed";
  contributor.inviteEmailReason = result.reason || null;
  if (result.ok) {
    contributor.inviteSentAt = result.sentAt || nowIso();
    contributor.inviteCount = Number(contributor.inviteCount || 0) + 1;
  }
  if (reminder) {
    contributor.reminderSentAt = result.ok ? (result.sentAt || nowIso()) : contributor.reminderSentAt;
    contributor.reminderCount = Number(contributor.reminderCount || 0) + 1;
  }
  appendAuditEvent(doc, {
    type: reminder ? "signer-reminder-sent" : "signer-invite-sent",
    contributorEmail: contributor.email,
    deliveryStatus: contributor.inviteEmailStatus,
    expiresAt: contributor.signerTokenExpiresAt
  });
  return result;
}

async function runAutomaticSignerReminders() {
  const thresholdMs = signerReminderAfterHours * 60 * 60 * 1000;
  const docs = await listSubmissions();
  for (const doc of docs.filter((row) => row.type === "split-sheet" && row.status === "pending-signatures")) {
    let changed = false;
    for (const contributor of doc.payload?.contributors || []) {
      if (contributor.signedAt || !contributor.email) continue;
      const lastContactAt = contributor.reminderSentAt || contributor.inviteSentAt || doc.createdAt;
      const lastContactTime = new Date(lastContactAt || 0).getTime();
      if (!Number.isFinite(lastContactTime) || Date.now() - lastContactTime < thresholdMs) continue;
      await sendSplitInvite(doc, contributor, { reminder: true, renew: isPast(contributor.signerTokenExpiresAt) });
      changed = true;
    }
    if (changed) {
      doc.updatedAt = nowIso();
      doc.lastReminderRun = { at: nowIso(), mode: "automatic" };
      await saveSubmissionRow(doc);
    }
  }
}

async function runAutomaticSignerRemindersWithLock() {
  if (!redisClient) return runAutomaticSignerReminders();
  await redisReady;
  const lockKey = "splitsheet:jobs:signer-reminders";
  const lockValue = randomToken(16);
  const acquired = await redisClient.set(lockKey, lockValue, { NX: true, EX: Math.max(300, signerReminderIntervalMinutes * 60) });
  if (!acquired) return;
  try {
    return await runAutomaticSignerReminders();
  } finally {
    await redisClient.eval(
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
      { keys: [lockKey], arguments: [lockValue] }
    ).catch((error) => console.error("Reminder lock release failed:", error.message || error));
  }
}

function requireAdmin(req, res, next) { if (req.session && req.session.isAdmin) return next(); res.redirect("/admin/login"); }
function apiError(res, status, message, details = undefined) {
  const body = { ok: false, error: message };
  if (details) body.details = details;
  return res.status(status).json(body);
}

function bearerTokenFrom(req) {
  const authHeader = String(req.headers.authorization || "").trim();
  if (!authHeader.toLowerCase().startsWith("bearer ")) return "";
  return authHeader.slice(7).trim();
}

async function requireApiAuth(req, res, next) {
  try {
    // Browser sessions may use the web API; bearer sessions are the paid desktop API.
    if (!bearerTokenFrom(req) && req.webUser && req.get('origin') === baseOrigin.origin) {
      req.apiUser=req.webUser;
      return next();
    }
    const session = await authService.getSessionByAccessToken(bearerTokenFrom(req));
    if(req.path.startsWith('/api/split-sheets') && session.user.planKey === 'free') {
      return apiError(res,402,'The plugin API requires Creator or Studio. Use the website with your Free plan.');
    }
    req.apiUser = session.user;
    req.apiSession = session;
    return next();
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return apiError(res, error.statusCode, error.message);
    }
    console.error(error);
    return apiError(res, 500, "Unexpected server error while authenticating request.");
  }
}

function requireContactExportAuth(req, res, next) {
  if (!contactExportToken) {
    return apiError(res, 404, "Contact export is not configured.");
  }
  const suppliedToken = bearerTokenFrom(req);
  if (!suppliedToken) {
    return apiError(res, 401, "Contact export token required.");
  }
  if (!constantTimeEqual(suppliedToken, contactExportToken)) {
    return apiError(res, 403, "Contact export token rejected.");
  }
  return next();
}

async function attachWebUser(req, res, next) {
  try {
    if (req.session?.userId) {
      const user = await authService.getUserById(req.session.userId);
      // Web sessions may continue before email verification; signing invites and API tokens still require it.
      if (user?.status === "active"
          && (req.session.passwordChangedAt || null) === (user.passwordChangedAt || null)) {
        req.webUser = user;
        res.locals.webUser = user;
      } else {
        delete req.session.userId;
        delete req.session.passwordChangedAt;
      }
    }
    return next();
  } catch (error) {
    console.error(error);
    return next(error);
  }
}

function safeRedirectPath(value, fallback = "/account") {
  const candidate = String(value || "").trim();
  if (!candidate || !candidate.startsWith("/") || candidate.startsWith("//") || /[\\\x00-\x20]/.test(candidate)) return fallback;
  return candidate;
}

function defaultPostAuthPath(value, fallback = "/split-sheet") {
  return safeRedirectPath(value, fallback);
}

function isSigningInvitePath(pathname) {
  return Boolean(/^\/split-sheet\/sign\/[^/?]+\/[^/?]+$/.exec(String(pathname || "")));
}

async function establishWebSession(req, user) {
  await new Promise((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
  req.session.userId = user.id;
  req.session.passwordChangedAt = user.passwordChangedAt || null;
}

function oauthRedirectUri(providerKey) {
  return `${baseUrl}/auth/${providerKey}/callback`;
}

function oauthUiProviders() {
  return Object.entries(oauthProviderConfigs)
    .filter(([key]) => key === "google")
    .map(([key, config]) => ({
      key,
      label: config.label,
      enabled: Boolean(config.clientId && (config.clientSecret || appleJwtConfigReady(config)))
    }))
    .filter((provider) => provider.enabled);
}

function appleJwtConfigReady(config) {
  return Boolean(config?.teamId && config?.keyId && (config?.privateKey || config?.privateKeyPath));
}

function oauthProvider(key) {
  const provider = oauthProviderConfigs[key];
  if (!provider || !provider.clientId || (!provider.clientSecret && !appleJwtConfigReady(provider))) {
    throw new ApiAuthError(`${provider?.label || "This"} sign-in is not configured yet.`, 503);
  }
  return provider;
}

function applePrivateKey(config) {
  if (config.privateKey) return config.privateKey.replace(/\\n/g, "\n");
  return fs.readFileSync(path.resolve(config.privateKeyPath), "utf8");
}

async function oauthClientSecret(providerKey, provider) {
  if (provider.clientSecret) return provider.clientSecret;
  if (providerKey !== "apple" || !appleJwtConfigReady(provider)) {
    throw new ApiAuthError(`${provider.label} sign-in is not configured yet.`, 503);
  }
  const key = await importPKCS8(applePrivateKey(provider), "ES256");
  return new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: provider.keyId })
    .setIssuer(provider.teamId)
    .setIssuedAt()
    .setExpirationTime("180d")
    .setAudience("https://appleid.apple.com")
    .setSubject(provider.clientId)
    .sign(key);
}

function oauthError(res, error, next = "/account") {
  const message = error instanceof ApiAuthError ? error.message : "Social sign-in failed. Try again or use email and password.";
  return res.status(error.statusCode || 400).render("auth-message", {
    title: "Sign-in unavailable",
    message,
    details: "Google sign-in requires provider credentials before it can be used in production.",
    actionHref: `/login?next=${encodeURIComponent(next)}`,
    actionLabel: "Back to sign in",
    debugLink: null,
    supportEmail
  });
}

async function exchangeOAuthCode(providerKey, code) {
  const provider = oauthProvider(providerKey);
  const tokenResponse = await fetch(provider.tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: provider.clientId,
      client_secret: await oauthClientSecret(providerKey, provider),
      code,
      grant_type: "authorization_code",
      redirect_uri: oauthRedirectUri(providerKey)
    })
  });
  const tokenBody = await tokenResponse.json().catch(() => ({}));
  if (!tokenResponse.ok || !tokenBody.id_token) {
    throw new ApiAuthError(`${provider.label} did not complete sign-in.`, 401);
  }

  oauthJwks[providerKey] = oauthJwks[providerKey] || createRemoteJWKSet(new URL(provider.jwksUrl));
  const { payload } = await jwtVerify(tokenBody.id_token, oauthJwks[providerKey], {
    issuer: provider.issuer,
    audience: provider.clientId
  });
  const email = String(payload.email || "").trim().toLowerCase();
  if (!email) {
    throw new ApiAuthError(`${provider.label} did not return an email address.`, 400);
  }
  if (payload.email_verified === false || payload.email_verified === "false") {
    throw new ApiAuthError(`${provider.label} has not verified this email address.`, 403);
  }
  return {
    email,
    displayName: String(payload.name || "").trim() || email.split("@")[0],
    emailVerifiedAt: nowIso()
  };
}

function requireWebAuth(req, res, next) {
  if (req.webUser) {
    req.apiUser = req.webUser;
    return next();
  }
  return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl || "/account")}`);
}
function requirePaidDownload(req,res,next) {
  res.setHeader('Cache-Control','no-store');
  if(planForUser(req.webUser).key === 'free') return res.redirect('/account?tab=plans');
  return next();
}

function canAccessSplitSheet(doc, user) {
  if (!doc) return false;
  if (doc.ownerUserId && user?.id) return doc.ownerUserId === user.id;
  if (doc.ownerEmail && user?.email) return String(doc.ownerEmail).toLowerCase() === String(user.email).toLowerCase();
  if (doc.ownerUsername && user?.email) return String(doc.ownerUsername).toLowerCase() === String(user.email).toLowerCase();
  return false;
}

function canReadSharedSplitSheet(doc, user) {
  return Boolean(user?.id && (doc?.payload?.contributors || []).some((contributor) => contributor.accountUserId === user.id));
}

function requireSignerAccount(req, res, signer) {
  res.setHeader("Cache-Control", "no-store");
  if (!req.webUser) {
    res.redirect(`/signup?next=${encodeURIComponent(req.originalUrl)}`);
    return true;
  }
  const signedInEmail = String(req.webUser.email).trim().toLowerCase();
  const invitedEmail = String(signer.email).trim().toLowerCase();
  if (signedInEmail !== invitedEmail) {
    res.status(403).render("auth-message", {
      title: "Use your invited account",
      message: `Sign in with a verified account for ${signer.email} to complete this split sheet.`,
      details: "This keeps your signature and saved split sheet connected to the correct account. Sign out of your current account first if needed.",
      actionHref: `/login?next=${encodeURIComponent(req.originalUrl)}`,
      actionLabel: "Sign in with invited email",
      debugLink: null
    });
    return true;
  }
  if (!req.webUser.emailVerifiedAt) {
    res.status(403).render("auth-message", {
      title: "Verify your email to sign",
      message: `Confirm ${signer.email} before signing this split sheet.`,
      details: "We already sent a verification link. After you verify, you will return here to finish signing. Creating sheets on the free plan does not require verification first.",
      actionHref: req.originalUrl,
      actionLabel: "I verified — continue signing",
      debugLink: null
    });
    return true;
  }
  return null;
}

function revisionPrefillFromDoc(doc) {
  const payload = doc?.payload || {};
  return {
    songTitle: payload.songTitle || "",
    alternateTitle: payload.alternateTitle || "",
    rightsScope: normalizeRightsScope(payload.rightsScope),
    date: payload.date || "",
    sessionLocation: payload.sessionLocation || "",
    iswc: payload.iswc || "",
    isrc: payload.isrc || "",
    notes: payload.notes || "",
    supersedesPrevious: true,
    collectSignaturesByInvite: true,
    contributors: (payload.contributors || []).map((contributor) => ({
      legalName: contributor.legalName || "",
      stageName: contributor.stageName || "",
      role: contributor.role || "",
      address: contributor.address || "",
      phone: contributor.phone || "",
      email: contributor.email || "",
      pro: contributor.pro || "",
      ipi: contributor.ipi || "",
      publisherName: contributor.publisherName || "",
      publisherIpi: contributor.publisherIpi || "",
      writerShare: contributor.writerShare || "",
      publisherShare: contributor.publisherShare || "",
      masterShare: contributor.masterShare || "",
      typedSignatureName: "",
      signatureData: ""
    }))
  };
}

async function createSplitSheetSubmission(input, req) {
  const usage = await requireAvailableSplitSheetUsage(req.apiUser);

  let draft = null;
  if (input.draftId) {
    draft = await loadSubmission(String(input.draftId).trim());
    if (!draft || draft.type !== "split-sheet") {
      throw new SplitSheetValidationError("Draft split sheet not found.", { field: "draftId" });
    }
    if (!canAccessSplitSheet(draft, req.apiUser)) {
      throw new ApiAuthError("You do not have access to this draft.", 403);
    }
    if (draft.status !== "draft") {
      throw new ApiAuthError("Submitted split sheets are locked. Create a new revision instead.", 409);
    }
  }

  let revisionSource = null;
  if (input.revisionOfId) {
    revisionSource = await loadSubmission(String(input.revisionOfId).trim());
    if (!revisionSource || revisionSource.type !== "split-sheet") {
      throw new ApiAuthError("Original split sheet not found.", 404);
    }
    if (!canAccessSplitSheet(revisionSource, req.apiUser)) {
      throw new ApiAuthError("You do not have access to revise this split sheet.", 403);
    }
    if (revisionSource.status !== "completed") {
      throw new ApiAuthError("Only completed split sheets can be revised.", 409);
    }
  }

  let { payload, collectByInvite, recipientEmails } = await buildSplitSheetPayload(input, {
    nextVersion: nextSplitVersion,
    createSignerToken: () => nanoid(22),
    signerLinkExpiresAt: () => hoursFromNow(signerLinkTtlHours),
    nowIso
  });
  if (collectByInvite) {
    payload = ensureSessionQrOnPayload(payload);
  }
  payload.revisionToken = nanoid(22);
  if (revisionSource) {
    payload.revisionOfId = revisionSource.id;
    payload.revisionOfVersion = Number(revisionSource.payload.version || 1);
    payload.supersedesPrevious = true;
    payload.auditTrail.push({
      type: "revision-created",
      at: nowIso(),
      revisionOfId: payload.revisionOfId,
      revisionOfVersion: payload.revisionOfVersion
    });
  }
  const documentId = draft?.id || nanoid(10);
  payload.usageChargedAt = await launchStore.reserve(req.apiUser,documentId,usage.window,usage.limit);
  let saved;
  try {
    saved = draft
    ? await saveSubmissionRow({
      ...draft,
      status: collectByInvite ? "pending-signatures" : "completed",
      updatedAt: nowIso(),
      ip: requestIp(req),
      userAgent: req.headers["user-agent"],
      payload
    })
    : await submissionStore.createSubmission({id:documentId,type:'split-sheet',status:collectByInvite?'pending-signatures':'completed',
      createdAt:nowIso(),updatedAt:nowIso(),ip:requestIp(req),userAgent:req.headers['user-agent'],
      ownerUserId:req.apiUser.id,ownerEmail:req.apiUser.email,payload});
  } catch(error) { await launchStore.release(documentId); throw error; }
  await Promise.all(payload.contributors.map((contributor) => contactService.recordContact({
    email: contributor.email,
    displayName: contributor.legalName,
    source: "contributor_invite",
    marketingOptIn: false,
    ip: requestIp(req),
    userAgent: req.headers["user-agent"] || ""
  })));
  const recipients = uniq([
    ...payload.contributors.map((contributor) => contributor.email),
    ...recipientEmails
  ]);

  let emailResult = { ok: false, skipped: true, reason: "not_attempted" };

  if (collectByInvite) {
    const inviteResults = [];
    for (const contributor of saved.payload.contributors) {
      inviteResults.push(await sendSplitInvite(saved, contributor));
    }
    const proposalEmailResult = await sendEmail({
      subject: `Split Sheet Created - ${payload.songTitle} (v${payload.version})`,
      to: recipients,
      html: `<h2>Split Sheet Created</h2><p>ID: ${escapeHtml(saved.id)}</p><p>Song: ${escapeHtml(payload.songTitle)}</p><p>Rights covered: ${escapeHtml(rightsScopeLabel(payload.rightsScope))}</p><p>Version: ${payload.version}</p>${payload.revisionOfId ? `<p><b>Revision:</b> This is a revised request for submission ${escapeHtml(payload.revisionOfId)}. The previous completed PDF remains preserved until this version is fully signed.</p>` : ""}<p>Status: Pending signatures</p><p>Every contributor must review, agree, and sign before the final packet is generated.</p><p><a href="${pdfDownloadUrl(saved)}">Download Current PDF Summary</a></p><p>Studio QR sign link: <a href="${escapeHtml(sessionSignUrl(saved, baseUrl))}">${escapeHtml(sessionSignUrl(saved, baseUrl))}</a></p><p><b>Recipients:</b> ${recipients.map(escapeHtml).join(", ")}</p>`
    });
    saved.payload.proposalEmailDelivery = proposalEmailResult;
    appendAuditEvent(saved, { type: "proposal-email-sent", deliveryStatus: proposalEmailResult.ok ? "sent" : "failed" });
    await saveSubmissionRow(saved);
    await saveCollaboratorsFromSentSheet(saved).catch((error) => console.error("Failed to upsert sent collaborators:", error.message || error));
    emailResult = {
      ok: inviteResults.every((result) => result.ok) && proposalEmailResult.ok,
      skipped: false,
      reason: inviteResults.every((result) => result.ok) && proposalEmailResult.ok ? "sent" : "partial_failure",
      inviteResults: inviteResults.map((result) => ({ ok: result.ok, reason: result.reason })),
      proposalEmail: proposalEmailResult
    };
  } else {
    const { auditChecksum } = await generateFinalSplitPdf(saved);
    saved.payload.auditChecksum = auditChecksum;
    saved.updatedAt = nowIso();
    await saveSubmissionRow(saved);
    await saveApprovedCollaboratorsFromCompletedSplit(saved);
    ({ emailResult } = await sendCompletedSplitSheetPacket(saved, {
      title: "Split Sheet Completed",
      subjectPrefix: "Split Sheet Complete"
    }));
  }

  return { saved, payload, collectByInvite, emailResult };
}

async function createDraftSplitSheet(input, req) {
  const payload = await buildSplitSheetDraftPayload(input, {
    nextVersion: nextSplitVersion
  });
  return submissionStore.createSubmission({
    id: nanoid(10),
    type: "split-sheet",
    status: "draft",
    createdAt: nowIso(),
    updatedAt: nowIso(),
    ip: requestIp(req),
    userAgent: req.headers["user-agent"],
    ownerUserId: req.apiUser.id,
    ownerEmail: req.apiUser.email,
    payload
  });
}

async function updateDraftSplitSheet(doc, input, req) {
  const payload = await buildSplitSheetDraftPayload(input, {
    nextVersion: nextSplitVersion,
    existingPayload: doc.payload || {}
  });
  return saveSubmissionRow({
    ...doc,
    status: "draft",
    updatedAt: nowIso(),
    ip: requestIp(req),
    userAgent: req.headers["user-agent"],
    payload
  });
}

const publicPageLimiter = createRateLimiter({
  prefix: "public-page",
  windowMs: 15 * 60 * 1000,
  limit: 300
});

const loginLimiter = createRateLimiter({
  prefix: "auth-login",
  windowMs: 15 * 60 * 1000,
  limit: 10
});

const registerLimiter = createRateLimiter({
  prefix: "auth-register",
  windowMs: 60 * 60 * 1000,
  limit: 5
});

const contactCaptureLimiter = createRateLimiter({
  prefix: "contact-capture",
  windowMs: 60 * 60 * 1000,
  limit: 10
});

const forgotPasswordLimiter = createRateLimiter({
  prefix: "auth-forgot-password",
  windowMs: 60 * 60 * 1000,
  limit: 5
});

const resendVerificationLimiter = createRateLimiter({
  prefix: "auth-resend-verification",
  windowMs: 60 * 60 * 1000,
  limit: 6
});

const authenticatedApiLimiter = createRateLimiter({
  prefix: "api-authenticated",
  windowMs: 15 * 60 * 1000,
  limit: 600,
  keyGenerator: (req) => `user:${req.apiUser?.id || req.apiUser?.email || clientIpKey(req)}`
});

const splitValidateLimiter = createRateLimiter({
  prefix: "split-validate",
  windowMs: 15 * 60 * 1000,
  limit: 60,
  keyGenerator: (req) => `user:${req.apiUser?.id || req.apiUser?.email || clientIpKey(req)}`
});

const splitDraftLimiter = createRateLimiter({
  prefix: "split-draft-write",
  windowMs: 15 * 60 * 1000,
  limit: 120,
  keyGenerator: (req) => `user:${req.apiUser?.id || req.apiUser?.email || clientIpKey(req)}`
});

const splitFinalizeLimiter = createRateLimiter({
  prefix: "split-finalize",
  windowMs: 60 * 60 * 1000,
  limit: 20,
  keyGenerator: (req) => `user:${req.apiUser?.id || req.apiUser?.email || clientIpKey(req)}`
});

const pluginDownloadLimiter = createRateLimiter({
  prefix: "plugin-download",
  windowMs: 60 * 60 * 1000,
  limit: 20,
  keyGenerator: (req) => {
    const purchaseId = String(req.params.purchaseId || "").trim();
    const token = String(req.query.token || "").trim();
    return `download:${purchaseId}:${token || clientIpKey(req)}`;
  }
});

const adminLimiter = createRateLimiter({
  prefix: "admin-surface",
  windowMs: 15 * 60 * 1000,
  limit: 60
});

const splitSheetPublicLimiter = createRateLimiter({
  prefix: "split-sheet-public",
  windowMs: 15 * 60 * 1000,
  limit: 60
});

const splitSheetSubmitLimiter = createRateLimiter({
  prefix: "split-sheet-submit",
  windowMs: 60 * 60 * 1000,
  limit: 20
});

const signerViewLimiter = createRateLimiter({
  prefix: "signer-view",
  windowMs: 15 * 60 * 1000,
  limit: 60,
  keyGenerator: (req) => `signer:${String(req.params.id || "")}:${String(req.params.token || "")}:${clientIpKey(req)}`
});

const signerSubmitLimiter = createRateLimiter({
  prefix: "signer-submit",
  windowMs: 60 * 60 * 1000,
  limit: 20,
  keyGenerator: (req) => `signer-submit:${String(req.params.id || "")}:${String(req.params.token || "")}:${clientIpKey(req)}`
});

app.use(["/split-sheet", "/account", "/login", "/logout", "/admin", "/signup", "/forgot-password", "/reset-password", "/verify-email", "/auth"], ensureAppHost);
app.use(attachWebUser);
app.use((req, res, next) => {
  res.locals.pdfDownloadPath = pdfDownloadPath;
  res.locals.pdfViewPath = pdfViewPath;
  res.locals.signupNext = defaultPostAuthPath(req.body?.next || req.query.next || req.session.signupNext, "/split-sheet");
  if(req.path === '/signup' && req.query.next) req.session.signupNext=res.locals.signupNext;
  next();
});

app.get("/robots.txt", (req, res) => {
  res.type("text/plain");
  if (!isMarketingHost(req)) return res.send("User-agent: *\nDisallow: /\n");
  return res.send(`User-agent: *\nAllow: /\nAllow: /llms.txt\nDisallow: /admin\nDisallow: /account\nDisallow: /split-sheet\nSitemap: ${marketingSiteUrl("/sitemap.xml")}\n`);
});
app.get("/sitemap.xml", publicPageLimiter, (req, res) => {
  if (!isMarketingHost(req)) return res.status(404).type("text/plain").send("Not found");
  const month1SeoPaths = [
    "/free-split-sheet-template",
    "/vst-split-sheet-plugin",
    "/split-sheet-app-comparison",
    "/remote-split-sheet-signing"
  ];
  const staticUrls = ["/", "/pricing", "/plugin", ...month1SeoPaths, "/blog", "/support", "/about", "/contact", "/featured"].map((pathname) => ({
    pathname,
    lastmod: ["/about", "/contact", "/featured"].includes(pathname)
      ? "2026-12-04"
      : month1SeoPaths.includes(pathname)
        ? "2026-12-20"
        : "2026-09-13",
    changefreq: pathname === "/" ? "weekly" : "monthly",
    priority: pathname === "/"
      ? "1.0"
      : pathname === "/featured"
        ? "0.4"
        : month1SeoPaths.includes(pathname)
          ? "0.85"
          : "0.8"
  }));
  const blogUrls = listPosts().map((post) => ({
    pathname: `/blog/${post.slug}`,
    lastmod: post.publishedAt,
    changefreq: "monthly",
    priority: "0.7"
  }));
  const legalUrls = listLegalPages().map((page) => ({
    pathname: `/legal/${page.slug}`,
    lastmod: "2026-08-25",
    changefreq: "yearly",
    priority: "0.3"
  }));
  const urls = [...staticUrls, ...blogUrls, ...legalUrls];
  res.type("application/xml");
  return res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((url) => `  <url><loc>${escapeXml(marketingSiteUrl(url.pathname))}</loc><lastmod>${escapeXml(url.lastmod)}</lastmod><changefreq>${escapeXml(url.changefreq)}</changefreq><priority>${escapeXml(url.priority)}</priority></url>`).join("\n")}\n</urlset>\n`);
});
app.get("/llms.txt", publicPageLimiter, (req, res) => {
  if (!isMarketingHost(req)) return res.status(404).type("text/plain").send("Not found");
  const posts = listPosts();
  res.type("text/plain");
  return res.send([
    "# Split Sheet Studio",
    "",
    "> Split Sheet Studio helps artists, producers, songwriters, managers, and recording studios create music split sheets, validate composition and master ownership percentages, collect remote signatures, and deliver final PDF records.",
    "",
    "## Product Facts",
    "- Free web plan: 3 split sheets sent per month on the Split Sheet Studio website.",
    "- Creator launch plan: $7/month or $70/year for 50 split sheets sent per month.",
    "- Studio launch plan: $19/month or $190/year for unlimited split sheets sent per month.",
    "- Paid plans include the Windows VST3 plugin and standalone Windows app during launch.",
    "- The app is built for music split sheets, sync licensing readiness, recording studio paperwork, remote collaboration, and clean rights metadata.",
    "- No refunds are offered except where required by law.",
    "",
    "## Key Pages",
    `- Homepage: ${marketingSiteUrl("/")}`,
    `- Pricing: ${marketingSiteUrl("/pricing")}`,
    `- Blog: ${marketingSiteUrl("/blog")}`,
    `- Free split sheet template: ${marketingSiteUrl("/free-split-sheet-template")}`,
    `- VST and DAW split sheet plugin: ${marketingSiteUrl("/vst-split-sheet-plugin")}`,
    `- Split sheet app comparison: ${marketingSiteUrl("/split-sheet-app-comparison")}`,
    `- Remote split sheet signing: ${marketingSiteUrl("/remote-split-sheet-signing")}`,
    `- Windows plugin downloads: ${marketingSiteUrl("/plugin")}`,
    `- Support: ${marketingSiteUrl("/support")}`,
    `- About: ${marketingSiteUrl("/about")}`,
    `- Contact: ${marketingSiteUrl("/contact")}`,
    "",
    "## Blog Guides",
    ...posts.map((post) => `- ${post.title}: ${marketingSiteUrl(`/blog/${post.slug}`)} - ${post.excerpt}`),
    "",
    "## Audience",
    "The primary audience is independent artists, producers, songwriters, sync producers, studio owners, engineers, managers, publishers, labels, music supervisors, and collaborators who need clear ownership records before release or licensing conversations."
  ].join("\n"));
});
app.get("/.well-known/security.txt", (req, res) => {
  res.type("text/plain");
  return res.send(`Contact: mailto:${supportEmail}\nCanonical: ${marketingSiteUrl("/.well-known/security.txt")}\nPolicy: ${marketingSiteUrl("/legal/privacy")}\nPreferred-Languages: en\nExpires: 2027-08-25T00:00:00.000Z\n`);
});
app.get("/support", publicPageLimiter, (req, res) => res.render("support", {
  ...publicNavModel(),
  pluginVersionLabel,
  socialImageUrl: socialImageUrl()
}));
app.get("/about", publicPageLimiter, (req, res) => res.render("about", {
  ...publicNavModel(),
  socialImageUrl: socialImageUrl()
}));
app.get("/contact", publicPageLimiter, (req, res) => res.render("contact", {
  ...publicNavModel(),
  socialImageUrl: socialImageUrl()
}));
app.get("/featured", publicPageLimiter, (req, res) => res.render("featured", {
  ...publicNavModel(),
  socialImageUrl: socialImageUrl()
}));

app.get("/", publicPageLimiter, (req, res) => {
  if (isMarketingHost(req)) {
    return res.render("landing", {
      ...publicNavModel(),
      pluginUrl: `${baseUrl}#plugin`,
      pluginPriceLabel: storefrontPriceLabel(),
      stripeEnabled,
      newsletterStatus: String(req.query.newsletter || ""),
      latestPosts: latestBlogPosts(),
      socialImageUrl: socialImageUrl()
    });
  }
  if (req.webUser) {
    return res.redirect("/account");
  }
  return res.render("index", {
    ...publicNavModel(),
    forgotPasswordUrl: `${baseUrl}/forgot-password`,
    latestPosts: latestBlogPosts()
  });
});
app.post("/newsletter/subscribe", contactCaptureLimiter, async (req, res) => {
  const marketingOptIn = isAffirmative(req.body.marketingOptIn);
  if (!marketingOptIn) return res.redirect("/?newsletter=consent-required#newsletter");
  const contact = await contactService.recordContact({
    email: req.body.email,
    displayName: req.body.displayName,
    source: "website_newsletter",
    marketingOptIn: true,
    ip: requestIp(req),
    userAgent: req.headers["user-agent"] || ""
  });
  return res.redirect(`/?newsletter=${contact ? "subscribed" : "invalid-email"}#newsletter`);
});
app.get("/email-preferences/:token", publicPageLimiter, async (req, res) => {
  const contact = await contactService.getByUnsubscribeToken(req.params.token);
  if (!contact) return res.status(404).render("auth-message", {
    title: "Preference link unavailable",
    message: "This email preference link is invalid or no longer available.",
    details: "Contact support if you still need help.",
    actionHref: "/",
    actionLabel: "Return home",
    debugLink: null
  });
  return res.render("email-preferences", { contact, updated: false });
});
app.post("/email-preferences/:token/unsubscribe", contactCaptureLimiter, async (req, res) => {
  const contact = await contactService.unsubscribe(req.params.token, {
    ip: requestIp(req),
    userAgent: req.headers["user-agent"] || ""
  });
  if (!contact) return res.status(404).send("Invalid preference link");
  return res.render("email-preferences", { contact, updated: true });
});
app.get("/pricing", publicPageLimiter, (req, res) => {
  return res.render("pricing", {
    ...publicNavModel(),
    priceLabel: storefrontPriceLabel(),
    pluginName: stripePluginProductName,
    pluginVersionLabel,
    planOptions: Object.values(PLAN_DEFINITIONS),
    checkoutEnabled: stripeEnabled,
    launchMode: stripeEnabled ? "checkout" : "prelaunch",
    socialImageUrl: socialImageUrl()
  });
});
app.get("/beta", publicPageLimiter, (req, res) => {
  return res.redirect(301, "/plugin");
});

app.get("/plugin", publicPageLimiter, (req, res) => {
  const canDownloadPlugin = Boolean(req.webUser && planForUser(req.webUser).key !== "free");
  return res.render("beta", {
    ...publicNavModel(),
    pluginVersionLabel,
    installerUrl: `${baseUrl}/downloads/plugin/latest`,
    canDownloadPlugin,
    downloadCtaHref: canDownloadPlugin
      ? `${baseUrl}/downloads/plugin/latest`
      : (req.webUser ? `${baseUrl}/account?tab=plans` : `${baseUrl}/signup?next=${encodeURIComponent("/account?tab=plans")}`),
    downloadCtaLabel: canDownloadPlugin
      ? "Download Windows installer →"
      : (req.webUser ? "Upgrade to download →" : "Create account to get the plugin →"),
    appHealthUrl: `${baseUrl}/health`,
    apiReadyUrl: `${baseUrl}/api/ready`,
    socialImageUrl: socialImageUrl()
  });
});
app.get("/free-split-sheet-template", publicPageLimiter, (req, res) => {
  return res.render("free-split-sheet-template", {
    ...publicNavModel(),
    socialImageUrl: socialImageUrl()
  });
});
app.get("/free-split-sheet-template.pdf", publicPageLimiter, async (req, res, next) => {
  try {
    const pdfBuffer = await getFreeSplitSheetTemplatePdfBuffer();
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", 'attachment; filename="split-sheet-studio-free-template.pdf"');
    res.setHeader("Content-Length", String(pdfBuffer.length));
    res.setHeader("Cache-Control", productionRuntime ? "public, max-age=86400, must-revalidate" : "no-store");
    return res.send(pdfBuffer);
  } catch (error) {
    return next(error);
  }
});
app.get("/vst-split-sheet-plugin", publicPageLimiter, (req, res) => {
  return res.render("vst-split-sheet-plugin", {
    ...publicNavModel(),
    socialImageUrl: socialImageUrl()
  });
});
app.get("/split-sheet-app-comparison", publicPageLimiter, (req, res) => {
  return res.render("split-sheet-app-comparison", {
    ...publicNavModel(),
    socialImageUrl: socialImageUrl()
  });
});
app.get("/remote-split-sheet-signing", publicPageLimiter, (req, res) => {
  return res.render("remote-split-sheet-signing", {
    ...publicNavModel(),
    socialImageUrl: socialImageUrl()
  });
});
app.post("/buy/plugin", publicPageLimiter, async (req, res) => {
  if (!standalonePluginCheckoutEnabled) {
    return res.status(404).render("auth-message", {
      title: "Plugin included with plans",
      message: "The Windows plugin is included with Creator and Studio during launch.",
      details: "Choose a package from the pricing page to use the hosted app, Windows VST3 plugin, and standalone app together.",
      actionHref: "/pricing",
      actionLabel: "View packages",
      debugLink: null,
      supportEmail
    });
  }

  if (!stripeEnabled) {
    return res.status(503).render("pricing", {
      ...publicNavModel(),
      priceLabel: storefrontPriceLabel(),
      pluginName: stripePluginProductName,
      pluginVersionLabel,
      planOptions: paidPlanOptions(),
      checkoutEnabled: false,
      launchMode: "prelaunch",
      error: "Stripe checkout is not configured on this environment yet.",
      socialImageUrl: socialImageUrl()
    });
  }

  try {
    const session = await stripeClient.checkout.sessions.create({
      mode: "payment",
      wallet_options: {
        link: { display: "never" }
      },
      customer_creation: "always",
      billing_address_collection: "auto",
      success_url: `${baseUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${baseUrl}/checkout/cancel`,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: stripePluginPriceUsdCents,
            product_data: {
              name: stripePluginProductName,
              description: `${stripePluginProductDescription} Version ${pluginVersionLabel}.`
            }
          }
        }
      ],
      metadata: {
        productSku: stripePluginProductSku,
        pluginVersionLabel
      }
    });

    return res.redirect(303, session.url);
  } catch (error) {
    console.error(error);
    return res.status(500).render("pricing", {
      ...publicNavModel(),
      priceLabel: storefrontPriceLabel(),
      pluginName: stripePluginProductName,
      pluginVersionLabel,
      planOptions: paidPlanOptions(),
      checkoutEnabled: stripeEnabled,
      launchMode: stripeEnabled ? "checkout" : "prelaunch",
      error: "Stripe checkout failed to initialize.",
      socialImageUrl: socialImageUrl()
    });
  }
});

app.post("/account/billing/checkout", requireWebAuth, async (req, res) => {
  if (!stripeEnabled) {
    return res.status(503).render("auth-message", {
      title: "Billing unavailable",
      message: "Stripe is not configured on this environment.",
      details: "Connect Stripe keys before live subscription upgrades.",
      actionHref: "/account",
      actionLabel: "Back to account",
      debugLink: null
    });
  }

  const planKey = normalizePlanKey(req.body.planKey);
  const billingInterval = normalizeBillingInterval(req.body.billingInterval);
  const plan = PLAN_DEFINITIONS[planKey];
  if (!plan || Number(plan.monthlyPriceUsdCents || 0) <= 0) {
    return res.redirect("/account");
  }

  try {
    return res.redirect(303, await billingService.checkout(req.webUser,plan,billingInterval));
  } catch (error) {
    console.error(error);
    return res.status(500).render("auth-message", {
      title: "Checkout failed",
      message: "Stripe could not start the subscription checkout.",
      details: "Check Stripe API keys and price configuration, then try again.",
      actionHref: "/account",
      actionLabel: "Back to account",
      debugLink: null
    });
  }
});

app.post("/account/billing/portal", requireWebAuth, async (req, res) => {
  if (!stripeEnabled || !req.webUser.stripeCustomerId) {
    return res.redirect("/account");
  }

  try {
    const portalSession = await stripeClient.billingPortal.sessions.create({
      customer: req.webUser.stripeCustomerId,
      return_url: `${baseUrl}/account`
    });
    return res.redirect(303, portalSession.url);
  } catch (error) {
    console.error(error);
    return res.status(500).render("auth-message", {
      title: "Billing portal unavailable",
      message: "Stripe could not open the customer billing portal.",
      details: "Confirm the Stripe Customer Portal is configured in your Stripe dashboard.",
      actionHref: "/account",
      actionLabel: "Back to account",
      debugLink: null
    });
  }
});

app.get("/checkout/cancel", publicPageLimiter, (req, res) => {
  return res.render("checkout-cancel", {
    pricingUrl: "/pricing",
    appUrl: baseUrl
  });
});
app.get("/checkout/success", publicPageLimiter, async (req, res) => {
  if (!stripeEnabled) {
    return res.status(503).render("auth-message", {
      title: "Checkout unavailable",
      message: "Stripe is not configured on this environment.",
      details: "Configure STRIPE_SECRET_KEY before using hosted checkout.",
      actionHref: "/pricing",
      actionLabel: "Back to pricing",
      debugLink: null
    });
  }

  const sessionId = String(req.query.session_id || "").trim();
  if (!sessionId) {
    return res.status(400).render("auth-message", {
      title: "Missing checkout session",
      message: "Stripe did not return a checkout session ID.",
      details: "Retry the purchase flow from the pricing page.",
      actionHref: "/pricing",
      actionLabel: "Back to pricing",
      debugLink: null
    });
  }

  try {
    const session = await stripeClient.checkout.sessions.retrieve(sessionId);
    if (!isPaidStripeCheckoutSession(session)) {
      return res.status(402).render("auth-message", {
        title: "Payment not completed",
        message: "Stripe has not marked this payment as complete yet.",
        details: "If you just finished checkout, wait a moment and refresh from your Stripe receipt. Otherwise, restart the purchase from pricing.",
        actionHref: "/pricing",
        actionLabel: "Back to pricing",
        debugLink: null
      });
    }
    const purchase = await fulfillPluginCheckoutSession(session);
    res.setHeader("Cache-Control", "no-store");
    await emitConfirmedPurchase(req, session);
    return res.render("checkout-success", {
      purchase,
      pluginName: stripePluginProductName,
      pluginVersionLabel,
      priceLabel: formatMoney(purchase.amountTotal, purchase.currency),
      downloadHref: pluginDownloadHref(purchase),
      pricingUrl: "/pricing",
      appUrl: baseUrl
    });
  } catch (error) {
    console.error(error);
    return res.status(500).render("auth-message", {
      title: "Checkout verification failed",
      message: "The payment completed page could not verify your Stripe session.",
      details: "Retry from your Stripe receipt or contact support.",
      actionHref: "/pricing",
      actionLabel: "Back to pricing",
      debugLink: null
    });
  }
});
app.post("/api/stripe/webhook", async (req, res) => {
  if (!stripeEnabled) {
    return res.status(503).json({ ok: false, error: "stripe_not_configured" });
  }

  try {
    const rawBody = parseWebhookBody(req);
    const signature = req.headers["stripe-signature"];
    let event;

    if (!stripeWebhookSecret || !signature) {
      return res.status(400).json({ ok: false, error: "stripe_webhook_signature_required" });
    }
    event = stripeClient.webhooks.constructEvent(rawBody, signature, stripeWebhookSecret);

    if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
      const session = event.data.object;
      if (session.metadata?.checkoutType === "subscription_plan") {
        await billingService.event(event);
      } else {
        await fulfillPluginCheckoutSession(session);
      }
    }

    if (['customer.subscription.created','customer.subscription.updated','customer.subscription.deleted','invoice.paid','invoice.payment_failed'].includes(event.type)) {
      await billingService.event(event);
      if(event.type === 'invoice.payment_failed') console.warn(JSON.stringify({event:'billing_payment_failed',stripeEventId:event.id}));
    }

    return res.json({ received: true });
  } catch (error) {
    const signatureFailure = error.type === 'StripeSignatureVerificationError';
    console.error(JSON.stringify({event:'stripe_webhook_failed',type:error.type || error.name}));
    return res.status(signatureFailure ? 400 : 500).json({ ok: false, error: "stripe_webhook_failed" });
  }
});
app.get("/downloads/plugin/latest", pluginDownloadLimiter, requireWebAuth, requirePaidDownload, async (req, res) => {
  await emailJourneyService.recordActivity(req.webUser.id, "windows_download");
  return sendPluginInstaller(res);
});
app.get("/downloads/plugin/mac/latest", pluginDownloadLimiter, requireWebAuth, requirePaidDownload, async (req, res) => {
  return sendMacPluginInstaller(res);
});
app.get("/downloads/plugin/:purchaseId", pluginDownloadLimiter, async (req, res) => {
  const purchaseId = String(req.params.purchaseId || "").trim();
  const token = String(req.query.token || "").trim();
  const purchase = await storefrontService.getPurchaseByIdAndToken(purchaseId, token);
  if (!purchase) {
    return res.status(404).render("auth-message", {
      title: "Download link not found",
      message: "That plugin download link is invalid or expired.",
      details: "Use the most recent purchase email or purchase again from the pricing page.",
      actionHref: "/pricing",
      actionLabel: "Back to pricing",
      debugLink: null
    });
  }
  await storefrontService.recordDownload(purchase.id);
  return sendPluginInstaller(res);
});
app.get("/blog", publicPageLimiter, (req, res) => {
  return res.render("blog-index", {
    posts: listPosts(),
    ...publicNavModel(),
    socialImageUrl: socialImageUrl()
  });
});
app.get("/blog/:slug", publicPageLimiter, (req, res) => {
  const post = getPostBySlug(String(req.params.slug || ""));
  if (!post) {
    return res.status(404).render("auth-message", {
      title: "Article not found",
      message: "That blog post does not exist.",
      details: null,
      actionHref: "/blog",
      actionLabel: "View all articles",
      debugLink: null
    });
  }
  return res.render("blog-post", {
    post,
    ...publicNavModel(),
    socialImageUrl: socialImageUrl()
  });
});
app.get("/legal", publicPageLimiter, (req, res) => res.redirect(302, "/legal/terms"));
app.get("/legal/:slug", publicPageLimiter, (req, res) => {
  const page = getLegalPage(req.params.slug);
  if (!page) {
    return res.status(404).render("auth-message", {
      title: "Legal page not found",
      message: "That legal page is unavailable.",
      details: "Use the footer links to open the current policies.",
      actionHref: "/legal/terms",
      actionLabel: "View terms",
      debugLink: null,
      supportEmail
    });
  }
  return res.render("legal-page", {
    ...publicNavModel(),
    page,
    legalPages: listLegalPages(),
    commonNotice,
    updatedLabel: legalUpdatedLabel,
    socialImageUrl: socialImageUrl()
  });
});
async function runtimeReadiness() {
  const checks = {
    database: false,
    sessionStore: sessionStoreMode !== "redis",
    artifactStorage: pdfStorageMode !== "s3",
    emailDelivery: Boolean((process.env.SMTP_USER && process.env.SMTP_PASS) || process.env.FROM_EMAIL)
  };
  try {
    checks.database = await databaseService.ping();
  } catch (error) {
    console.error("Database readiness check failed:", error.message || error);
  }
  if (sessionStoreMode === "redis") {
    try {
      await redisReady;
      checks.sessionStore = (await redisClient.ping()) === "PONG";
    } catch (error) {
      console.error("Redis readiness check failed:", error.message || error);
    }
  }
  if (pdfStorageMode === "s3") {
    try {
      if (!s3Client || !s3Bucket) throw new Error("S3 client or bucket is not configured");
      await s3Client.send(new HeadBucketCommand({ Bucket: s3Bucket }));
      checks.artifactStorage = true;
    } catch (error) {
      console.error("Artifact storage readiness check failed:", error.message || error);
    }
  }
  const requiredChecks = productionRuntime ? Object.values(checks) : [checks.database, checks.sessionStore];
  return { ok: requiredChecks.every(Boolean), checks };
}
app.get("/health", (req, res) => res.json({ ok: true, at: nowIso(), release: process.env.APP_RELEASE_ID || 'development' }));
app.get("/ready", async (req, res) => {
  const readiness = await runtimeReadiness();
  return res.status(readiness.ok ? 200 : 503).json({
    ...readiness,
    at: nowIso(),
    version: pluginVersionLabel,
    dbProvider: databaseService.provider,
    requireEmailVerification,
    stripeEnabled,
    baseUrl
  });
});
app.get("/api/health", (req, res) => res.json({ ok: true, at: nowIso(), api: "v1" }));
app.get("/api/plugin/update", publicPageLimiter, (req, res) => {
  const currentVersion = String(req.query.currentVersion || "").trim();
  const latestVersion = pluginLatestVersionLabel;
  const updateAvailable = currentVersion ? compareVersions(latestVersion, currentVersion) > 0 : false;
  const updateRequired = currentVersion && pluginMinimumSupportedVersion
    ? compareVersions(currentVersion, pluginMinimumSupportedVersion) < 0
    : false;
  return res.json({
    ok: true,
    product: "Split Sheet Studio",
    currentVersion,
    latestVersion,
    minimumSupportedVersion: pluginMinimumSupportedVersion || null,
    updateAvailable,
    updateRequired,
    downloadUrl: `${baseUrl}/account?tab=vst`,
    releaseNotesUrl: pluginReleaseNotesUrl,
    message: updateAvailable
      ? `Split Sheet Studio ${latestVersion} is available.`
      : "Split Sheet Studio is up to date."
  });
});
app.get("/api/ready", async (req, res) => {
  const readiness = await runtimeReadiness();
  return res.status(readiness.ok ? 200 : 503).json({
    ...readiness,
    at: nowIso(),
    api: "v1",
    version: pluginVersionLabel,
    dbProvider: databaseService.provider,
    allowPublicRegistration,
    requireEmailVerification,
    stripeEnabled,
    baseUrl
  });
});
app.post("/api/auth/register", registerLimiter, async (req, res) => {
  if (!allowPublicRegistration && await authService.userCount() > 0) {
    return apiError(res, 403, "Public registration is disabled.");
  }
  try {
    const attribution = attributionForSignup(req, "email_api");
    const result = await authService.registerUser({
      email: req.body.email,
      password: req.body.password,
      displayName: req.body.displayName,
      ip: requestIp(req),
      userAgent: req.headers["user-agent"],
      attribution
    });
    const verificationEmail = await sendVerificationEmail({
      user: result.user,
      token: result.verificationToken,
      expiresAt: result.verificationExpiresAt
    });
    await contactService.recordContact({
      email: result.user.email,
      displayName: result.user.displayName,
      source: contactSource("account_signup_api", attribution),
      marketingOptIn: isAffirmative(req.body.marketingOptIn),
      ip: requestIp(req),
      userAgent: req.headers["user-agent"] || ""
    });
    await enrollSignupJourney(result.user, req.body.next);
    clearLoginFailures(req);
    return res.status(201).json({
      ok: true,
      ...result,
      verificationEmail,
      verificationToken: authDebugTokens ? result.verificationToken : undefined
    });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return apiError(res, error.statusCode, error.message);
    }
    console.error(error);
    return apiError(res, 500, "Unexpected server error while creating account.");
  }
});
app.post("/api/auth/login", loginLimiter, async (req, res) => {
  const gate = canAttemptLogin(req);
  if (!gate.allowed) {
    return apiError(res, 429, `Too many attempts. Try again in ${gate.retryAfterSec}s.`);
  }
  try {
    const result = await authService.createSession({
      email: req.body.email,
      password: req.body.password,
      ip: requestIp(req),
      userAgent: req.headers["user-agent"]
    });
    clearLoginFailures(req);
    return res.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      if (error.statusCode === 401) {
        recordLoginFailure(req);
      }
      return apiError(res, error.statusCode, error.message);
    }
    console.error(error);
    return apiError(res, 500, "Unexpected server error while creating API session.");
  }
});
app.post("/api/auth/resend-verification", resendVerificationLimiter, async (req, res) => {
  try {
    const verification = await authService.createVerificationRequest({
      email: req.body.email
    });
    let verificationEmail = { ok: true, skipped: true, reason: "not_requested" };
    if (verification.created) {
      verificationEmail = await sendVerificationEmail({
        user: verification.user,
        token: verification.token,
        expiresAt: verification.expiresAt
      });
    }
    return res.json({
      ok: true,
      message: "If an account needs verification, a link will be sent to that email address.",
      sent: authDebugTokens ? Boolean(verification.created) : undefined,
      verificationEmail: authDebugTokens ? verificationEmail : undefined,
      verificationToken: authDebugTokens ? verification.token : undefined
    });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return apiError(res, error.statusCode, error.message);
    }
    console.error(error);
    return apiError(res, 500, "Unexpected server error while resending verification.");
  }
});
app.post("/api/auth/verify-email", async (req, res) => {
  try {
    const result = await authService.verifyEmailToken(req.body.token);
    await emailJourneyService.activate(result.user.id);
    return res.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return apiError(res, error.statusCode, error.message);
    }
    console.error(error);
    return apiError(res, 500, "Unexpected server error while verifying email.");
  }
});
app.post("/api/auth/request-password-reset", forgotPasswordLimiter, async (req, res) => {
  try {
    const resetRequest = await authService.createPasswordResetRequest({
      email: req.body.email
    });
    let resetEmail = { ok: true, skipped: true, reason: "not_requested" };
    if (resetRequest.created) {
      resetEmail = await sendPasswordResetEmail({
        user: resetRequest.user,
        token: resetRequest.token,
        expiresAt: resetRequest.expiresAt
      });
    }
    return res.json({
      ok: true,
      message: "If the account exists, a password reset link will be sent to that email address.",
      sent: authDebugTokens ? Boolean(resetRequest.created) : undefined,
      resetEmail: authDebugTokens ? resetEmail : undefined,
      resetToken: authDebugTokens ? resetRequest.token : undefined
    });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return apiError(res, error.statusCode, error.message);
    }
    console.error(error);
    return apiError(res, 500, "Unexpected server error while requesting password reset.");
  }
});
app.post("/api/auth/reset-password", async (req, res) => {
  try {
    const result = await authService.resetPasswordWithToken({
      token: req.body.token,
      password: req.body.password
    });
    return res.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return apiError(res, error.statusCode, error.message);
    }
    console.error(error);
    return apiError(res, 500, "Unexpected server error while resetting password.");
  }
});
app.post("/api/auth/refresh", async (req, res) => {
  try {
    const result = await authService.refreshSession({
      refreshToken: req.body.refreshToken,
      ip: requestIp(req),
      userAgent: req.headers["user-agent"]
    });
    return res.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return apiError(res, error.statusCode, error.message);
    }
    console.error(error);
    return apiError(res, 500, "Unexpected server error while refreshing API session.");
  }
});
app.post("/api/auth/logout", async (req, res) => {
  const revoked = await authService.revokeSessionByRefreshToken(req.body.refreshToken);
  return res.json({ ok: true, revoked });
});
app.get("/api/me", requireApiAuth, authenticatedApiLimiter, async (req, res) => {
  const usage = await usageSummaryForUser(req.apiUser);
  const branding = await brandingViewModel(req.apiUser);
  return res.json({
    ok: true,
    user: req.apiUser,
    usage,
    branding,
    features: {
      approvedCollaborators: approvedCollaboratorsEnabled(req.apiUser),
      studioBranding: studioBrandingEnabled(req.apiUser)
    }
  });
});
app.get("/api/account/usage", requireApiAuth, authenticatedApiLimiter, async (req, res) => {
  const usage = await usageSummaryForUser(req.apiUser);
  return res.json({ ok: true, usage });
});
app.get("/api/account/branding", requireApiAuth, authenticatedApiLimiter, async (req, res) => {
  const branding = await brandingViewModel(req.apiUser);
  return res.json({
    ok: true,
    studioBrandingEnabled: branding.enabled,
    hasLogo: branding.hasLogo,
    logoUrl: branding.logoUrl ? `${baseUrl}${branding.logoUrl}` : null,
    maxBytes: branding.maxBytes
  });
});
app.post("/api/account/branding/logo", requireApiAuth, authenticatedApiLimiter, async (req, res) => {
  try {
    if (!studioBrandingEnabled(req.apiUser)) {
      return apiError(res, 402, "Studio branding is available on the Studio plan.");
    }
    const dataUrl = String(req.body?.dataUrl || req.body?.logoDataUrl || "").trim();
    const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|svg\+xml));base64,(.+)$/i);
    if (!match) {
      return apiError(res, 400, "Provide a PNG, JPG, or SVG logo as a data URL.");
    }
    const buffer = Buffer.from(match[2], "base64");
    const user = await brandingService.saveStudioLogo(req.apiUser, {
      buffer,
      mimeType: match[1].toLowerCase(),
      originalName: String(req.body?.filename || "")
    });
    req.apiUser = user;
    const branding = await brandingViewModel(user);
    return res.json({ ok: true, branding });
  } catch (error) {
    return apiError(res, error.statusCode || 500, error.message || "Failed to save studio logo.");
  }
});
app.delete("/api/account/branding/logo", requireApiAuth, authenticatedApiLimiter, async (req, res) => {
  if (!studioBrandingEnabled(req.apiUser)) {
    return apiError(res, 402, "Studio branding is available on the Studio plan.");
  }
  const user = await brandingService.clearStudioLogo(req.apiUser);
  return res.json({ ok: true, branding: await brandingViewModel(user) });
});
app.get("/api/collaborators", requireApiAuth, authenticatedApiLimiter, async (req, res) => {
  const enabled = approvedCollaboratorsEnabled(req.apiUser);
  const profiles = enabled ? await collaboratorService.listProfiles(req.apiUser.id) : [];
  const query = String(req.query.q || "").trim().toLowerCase();
  const filtered = query
    ? profiles.filter((profile) => [profile.legalName, profile.stageName, profile.email, profile.role, profile.pro]
      .join(" ")
      .toLowerCase()
      .includes(query))
    : profiles;
  return res.json({ ok: true, enabled, profiles: filtered });
});
app.get("/api/collaborators/last-crew", requireApiAuth, authenticatedApiLimiter, async (req, res) => {
  const enabled = approvedCollaboratorsEnabled(req.apiUser);
  if (!enabled) {
    return res.json({ ok: true, enabled: false, songTitle: "", submissionId: null, contributors: [] });
  }
  const doc = await lastOwnedCrewSheet(req.apiUser);
  if (!doc) {
    return res.json({ ok: true, enabled: true, songTitle: "", submissionId: null, contributors: [] });
  }
  const crew = crewPrefillFromDoc(doc);
  return res.json({
    ok: true,
    enabled: true,
    songTitle: crew.songTitle,
    submissionId: crew.submissionId,
    contributors: crew.contributors
  });
});
app.get("/api/split-presets/:preset", requireApiAuth, authenticatedApiLimiter, (req, res) => {
  const preset = String(req.params.preset || "").trim();
  const contributors = Array.isArray(req.body?.contributors) ? req.body.contributors : [];
  // GET with query roles for plugin convenience
  const roles = String(req.query.roles || "")
    .split(",")
    .map((role) => role.trim())
    .filter(Boolean);
  const source = contributors.length
    ? contributors
    : roles.map((role) => ({ role }));
  if (!source.length) {
    return apiError(res, 400, "Provide contributors or roles query.");
  }
  if (preset === "even") {
    const shares = splitEvenly(source.length);
    return res.json({ ok: true, preset, shares });
  }
  if (preset === "producer50") {
    return res.json({ ok: true, preset, shares: producerFiftySplitRest(source) });
  }
  if (preset === "autoBalance") {
    const field = String(req.query.field || "writerShare");
    const values = String(req.query.values || "").split(",").map((value) => Number(value) || 0);
    return res.json({ ok: true, preset, shares: autoBalanceTo100(values.length ? values : source.map((item) => item[field])) });
  }
  return apiError(res, 404, "Unknown preset.");
});
app.post("/api/split-presets/:preset", requireApiAuth, authenticatedApiLimiter, (req, res) => {
  const preset = String(req.params.preset || "").trim();
  const contributors = Array.isArray(req.body?.contributors) ? req.body.contributors : [];
  if (!contributors.length) return apiError(res, 400, "contributors array is required.");
  if (!["even", "producer50", "autoBalance"].includes(preset)) {
    return apiError(res, 404, "Unknown preset.");
  }
  const updated = applyPresetToContributors(contributors, preset);
  return res.json({ ok: true, preset, contributors: updated });
});
app.get("/login", publicPageLimiter, (req, res) => res.render("auth-login", {
  error: null,
  values: { email: "" },
  next: defaultPostAuthPath(req.query.next || req.session.signupNext, "/account"),
  signupUrl: `${baseUrl}/signup`,
  forgotPasswordUrl: `${baseUrl}/forgot-password`,
  oauthProviders: oauthUiProviders(),
  supportEmail
}));
app.post("/login", loginLimiter, async (req, res) => {
  const next = defaultPostAuthPath(req.body.next || req.session.signupNext, "/account");
  try {
    const user = await authService.authenticateWebUser({
      email: req.body.email,
      password: req.body.password
    });
    await establishWebSession(req, user);
    clearLoginFailures(req);
    return res.redirect(next);
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return res.status(error.statusCode).render("auth-login", {
        error: error.message,
        values: { email: String(req.body.email || "") },
        next,
        signupUrl: `${baseUrl}/signup`,
        forgotPasswordUrl: `${baseUrl}/forgot-password`,
        oauthProviders: oauthUiProviders(),
        supportEmail
      });
    }
    console.error(error);
    return res.status(500).render("auth-login", {
      error: "Unexpected server error while signing in.",
      values: { email: String(req.body.email || "") },
      next,
      signupUrl: `${baseUrl}/signup`,
      forgotPasswordUrl: `${baseUrl}/forgot-password`,
      oauthProviders: oauthUiProviders(),
      supportEmail
    });
  }
});
app.get("/auth/:provider", publicPageLimiter, (req, res) => {
  const providerKey = String(req.params.provider || "").toLowerCase();
  const next = defaultPostAuthPath(req.query.next, "/split-sheet");
  try {
    const provider = oauthProvider(providerKey);
    const state = randomToken(24);
    req.session.oauth = {
      provider: providerKey,
      state,
      next,
      attribution: attributionForSignup(req, providerKey),
      createdAt: nowIso()
    };
    const authUrl = new URL(provider.authUrl);
    authUrl.searchParams.set("client_id", provider.clientId);
    authUrl.searchParams.set("redirect_uri", oauthRedirectUri(providerKey));
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("scope", provider.scope);
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("prompt", "select_account");
    if (provider.responseMode) {
      authUrl.searchParams.set("response_mode", provider.responseMode);
    }
    return res.redirect(authUrl.toString());
  } catch (error) {
    return oauthError(res, error, next);
  }
});
async function handleOAuthCallback(req, res) {
  const providerKey = String(req.params.provider || "").toLowerCase();
  const code = String(req.query.code || req.body.code || "").trim();
  const state = String(req.query.state || req.body.state || "").trim();
  const stored = req.session.oauth || {};
  const requestedNext = stored.next;

  try {
    if (!code || !state || stored.provider !== providerKey || stored.state !== state) {
      throw new ApiAuthError("Sign-in state expired. Please try again.", 400);
    }
    delete req.session.oauth;
    const providerProfile = await exchangeOAuthCode(providerKey, code);
    if (providerKey === "apple" && req.body.user) {
      try {
        const appleUser = JSON.parse(String(req.body.user || "{}"));
        const appleName = [appleUser?.name?.firstName, appleUser?.name?.lastName].filter(Boolean).join(" ").trim();
        if (appleName) providerProfile.displayName = appleName;
      } catch {}
    }
    const existing = await authService.getUserByEmail(providerProfile.email);
    if (!existing && !allowPublicRegistration && await authService.userCount() > 0) {
      throw new ApiAuthError("Public registration is disabled right now.", 403);
    }
    const attribution = stored.attribution || attributionForSignup(req, providerKey);
    const user = await authService.findOrCreateProviderUser({
      ...providerProfile,
      signupProvider: providerKey,
      attribution
    });
    await contactService.recordContact({
      email: user.email,
      displayName: user.displayName,
      source: contactSource(`oauth_${providerKey}`, attribution),
      marketingOptIn: false,
      ip: requestIp(req),
      userAgent: req.headers["user-agent"] || ""
    });
    const next = defaultPostAuthPath(requestedNext, existing ? "/account" : "/split-sheet");
    if (!existing) await enrollSignupJourney(user, next);
    await establishWebSession(req, user);
    clearLoginFailures(req);
    if (!existing) queueGaEvent(req, "sign_up", { method: providerKey });
    return res.redirect(next);
  } catch (error) {
    delete req.session.oauth;
    console.error("OAuth callback failed:", error.message || error);
    return oauthError(res, error, defaultPostAuthPath(requestedNext, "/account"));
  }
}
app.get("/auth/:provider/callback", publicPageLimiter, handleOAuthCallback);
app.post("/auth/:provider/callback", publicPageLimiter, handleOAuthCallback);
app.post("/logout", requireWebAuth, (req, res) => {
  req.session.destroy(() => res.redirect("/login"));
});
app.get("/account", requireWebAuth, async (req, res) => {
  if (req.query.billing === "success" && stripeClient && req.query.session_id) {
    try {
      const checkout = await stripeClient.checkout.sessions.retrieve(String(req.query.session_id));
      await emitConfirmedPurchase(req, checkout, req.webUser.id);
    } catch (error) {
      console.error(JSON.stringify({ event: "analytics_purchase_lookup_failed", message: error.message || String(error) }));
    }
  }
  const usage = await usageSummaryForUser(req.webUser);
  const splitSheets = await listUserSplitSheets(req.webUser);
  const requestedTab = String(req.query.tab || "overview").toLowerCase();
  const approvedCollaborators = await approvedCollaboratorViewModel(req.webUser);
  const branding = await brandingViewModel(req.webUser);
  const accountTab = ["overview", "vault", "collaborators", "branding", "resources", "vst", "plans"].includes(requestedTab)
    ? requestedTab
    : "overview";
  return res.render("account", {
    user: req.webUser,
    usage,
    splitSheets: accountTab === "vault" ? splitSheets : splitSheets.slice(0, 10),
    canManageSplitSheet: (doc) => canAccessSplitSheet(doc, req.webUser),
    planOptions: Object.values(PLAN_DEFINITIONS),
    paidPlanOptions: paidPlanOptions(),
    currentPlan: planForUser(req.webUser),
    billingEnabled: stripeEnabled,
    billingNotice: req.query.billing || "",
    selectedPlan: String(req.query.plan || ""),
    selectedInterval: normalizeBillingInterval(req.query.interval),
    accountTab,
    vaultNotice: String(req.query.vault || ""),
    collaboratorNotice: String(req.query.collaborators || ""),
    brandingNotice: String(req.query.branding || ""),
    approvedCollaborators,
    branding,
    pricingUrl: "/pricing",
    splitSheetUrl: "/split-sheet",
    blogUrl: "/blog",
    latestPosts: latestBlogPosts(),
    supportEmail
  });
});
app.get("/account/branding/logo", requireWebAuth, async (req, res) => {
  if (!studioBrandingEnabled(req.webUser)) return res.status(404).send("Not found");
  const logo = await brandingService.getLogoMeta(req.webUser);
  if (!logo) return res.status(404).send("Not found");
  res.setHeader("Content-Type", logo.mimeType || "application/octet-stream");
  res.setHeader("Cache-Control", "private, max-age=300");
  return res.sendFile(logo.path);
});
app.post("/account/branding/logo", requireWebAuth, async (req, res) => {
  try {
    if (!studioBrandingEnabled(req.webUser)) {
      return res.redirect("/account?tab=plans");
    }
    const dataUrl = String(req.body?.dataUrl || "").trim();
    const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|svg\+xml));base64,(.+)$/i);
    if (!match) {
      return res.redirect("/account?tab=branding&branding=invalid");
    }
    const user = await brandingService.saveStudioLogo(req.webUser, {
      buffer: Buffer.from(match[2], "base64"),
      mimeType: match[1].toLowerCase(),
      originalName: String(req.body?.filename || "logo")
    });
    req.session.userId = user.id;
    return res.redirect("/account?tab=branding&branding=saved");
  } catch (error) {
    console.error("Studio logo upload failed:", error.message || error);
    return res.redirect("/account?tab=branding&branding=error");
  }
});
app.post("/account/branding/logo/delete", requireWebAuth, async (req, res) => {
  if (!studioBrandingEnabled(req.webUser)) {
    return res.redirect("/account?tab=plans");
  }
  await brandingService.clearStudioLogo(req.webUser);
  return res.redirect("/account?tab=branding&branding=removed");
});
app.post("/account/split-sheets/:id/archive", requireWebAuth, async (req, res) => {
  const doc = await loadSubmission(req.params.id);
  if (!doc || doc.type !== "split-sheet") {
    return res.status(404).render("auth-message", {
      title: "Split sheet not found",
      message: "We could not find that split sheet.",
      details: "It may have already been deleted or moved.",
      actionHref: "/account?tab=vault",
      actionLabel: "Back to vault",
      debugLink: null,
      supportEmail
    });
  }
  if (!canAccessSplitSheet(doc, req.webUser)) {
    return res.status(403).render("auth-message", {
      title: "Access denied",
      message: "You do not have access to archive this split sheet.",
      details: "Sign in with the account that created the split sheet.",
      actionHref: "/account?tab=vault",
      actionLabel: "Back to vault",
      debugLink: null,
      supportEmail
    });
  }
  await launchStore.usageRows(req.webUser);
  const previousStatus = doc.status;
  doc.status = "archived";
  doc.updatedAt = nowIso();
  doc.payload = doc.payload || {};
  doc.payload.archivedAt = doc.updatedAt;
  doc.payload.archivedFromStatus = doc.payload.archivedFromStatus || previousStatus;
  await saveSubmissionRow(doc);
  return res.redirect("/account?tab=vault&vault=archived");
});
app.post("/account/split-sheets/:id/delete", requireWebAuth, async (req, res) => {
  const doc = await loadSubmission(req.params.id);
  if (!doc || doc.type !== "split-sheet") {
    return res.status(404).render("auth-message", {
      title: "Split sheet not found",
      message: "We could not find that split sheet.",
      details: "It may have already been deleted or moved.",
      actionHref: "/account?tab=vault",
      actionLabel: "Back to vault",
      debugLink: null,
      supportEmail
    });
  }
  if (!canAccessSplitSheet(doc, req.webUser)) {
    return res.status(403).render("auth-message", {
      title: "Access denied",
      message: "You do not have access to delete this split sheet.",
      details: "Sign in with the account that created the split sheet.",
      actionHref: "/account?tab=vault",
      actionLabel: "Back to vault",
      debugLink: null,
      supportEmail
    });
  }
  const songName = splitSheetSongName(doc);
  if ((doc.payload?.contributors || []).some((contributor) => contributor.accountUserId)) {
    return res.status(409).render("auth-message", {
      title: "Shared split sheet saved",
      message: "This signed split sheet is saved in contributor accounts and cannot be permanently deleted.",
      details: "You can archive it to hide it from your vault while keeping the shared record available to the contributors.",
      actionHref: "/account?tab=vault",
      actionLabel: "Back to vault",
      debugLink: null,
      supportEmail
    });
  }
  const confirmation = String(req.body.confirmSongTitle || "").trim();
  if (confirmation !== songName) {
    return res.status(400).render("auth-message", {
      title: "Deletion not confirmed",
      message: `Type the song name exactly as "${songName}" before deleting this split sheet.`,
      details: "No changes were made.",
      actionHref: "/account?tab=vault",
      actionLabel: "Back to vault",
      debugLink: null,
      supportEmail
    });
  }
  await launchStore.usageRows(req.webUser);
  await submissionStore.deleteSubmission(doc.id);
  return res.redirect("/account?tab=vault&vault=deleted");
});
app.post("/account/collaborators/:id/delete", requireWebAuth, async (req, res) => {
  await collaboratorService.deleteProfile(req.webUser.id, req.params.id);
  if (String(req.get("accept") || "").includes("application/json")) {
    return res.json({
      ok: true,
      profiles: await collaboratorService.listProfiles(req.webUser.id)
    });
  }
  return res.redirect("/account?tab=collaborators&collaborators=deleted");
});
app.post("/account/collaborators/:id/keep-only", requireWebAuth, async (req, res) => {
  const profile = await collaboratorService.getProfile(req.webUser.id, req.params.id);
  if (!profile) return apiError(res, 404, "Approved collaborator not found.");
  await collaboratorService.deleteAllExcept(req.webUser.id, req.params.id);
  if (String(req.get("accept") || "").includes("application/json")) {
    return res.json({
      ok: true,
      profiles: await collaboratorService.listProfiles(req.webUser.id)
    });
  }
  return res.redirect("/account?tab=collaborators&collaborators=kept");
});
app.get("/signup", publicPageLimiter, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  let invitedSigner = null;
  const signingPath = /^\/split-sheet\/sign\/([^/?]+)\/([^/?]+)$/.exec(res.locals.signupNext);
  if (signingPath) {
    const doc = await loadSubmission(signingPath[1]);
    invitedSigner = doc?.payload?.contributors?.find((c) => c.signerToken === signingPath[2] && !isPast(c.signerTokenExpiresAt));
  }
  return res.render("auth-signup", {
  error: null,
  values: { displayName: invitedSigner?.legalName || "", email: invitedSigner?.email || "", marketingOptIn: false },
  allowPublicRegistration,
  baseUrl,
  oauthProviders: oauthUiProviders(),
  supportEmail
  });
});
app.post("/signup", registerLimiter, async (req, res) => {
  req.session.signupNext=res.locals.signupNext;
  if (!allowPublicRegistration && await authService.userCount() > 0) {
    return res.status(403).render("auth-signup", {
      error: "Public registration is disabled right now.",
      values: {
        displayName: String(req.body.displayName || ""),
        email: String(req.body.email || ""),
        marketingOptIn: isAffirmative(req.body.marketingOptIn)
      },
      allowPublicRegistration,
      baseUrl,
      oauthProviders: oauthUiProviders(),
      supportEmail
    });
  }
  try {
    const attribution = attributionForSignup(req, "email_web");
    const result = await authService.registerUser({
      email: req.body.email,
      password: req.body.password,
      displayName: req.body.displayName,
      ip: requestIp(req),
      userAgent: req.headers["user-agent"],
      attribution
    });
    const nextPath = defaultPostAuthPath(res.locals.signupNext, "/split-sheet");
    const verificationEmail = await sendVerificationEmail({
      user: result.user,
      token: result.verificationToken,
      expiresAt: result.verificationExpiresAt,
      next: nextPath
    });
    await contactService.recordContact({
      email: result.user.email,
      displayName: result.user.displayName,
      source: contactSource("account_signup_web", attribution),
      marketingOptIn: isAffirmative(req.body.marketingOptIn),
      ip: requestIp(req),
      userAgent: req.headers["user-agent"] || ""
    });
    await enrollSignupJourney(result.user, nextPath);
    await establishWebSession(req, result.user);
    queueGaEvent(req, "sign_up", { method: "email" });
    // Signing invites still require email ownership proof; other new users go straight to the tool.
    if (isSigningInvitePath(nextPath)) {
      return res.render("auth-message", {
        title: "Account created",
        message: `You're signed in as ${result.user.email}. Verify your email to finish signing this split sheet.`,
        details: verificationEmail.ok
          ? "Verification email sent. After you confirm, you can continue signing without signing in again."
          : `Verification email status: ${verificationEmail.reason || "not_sent"}.`,
        actionHref: nextPath,
        actionLabel: "Continue to signing page",
        debugLink: authDebugTokens ? verificationEmail.verifyUrl : null
      });
    }
    return res.redirect(303, nextPath);
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return res.status(error.statusCode).render("auth-signup", {
        error: error.message,
        values: {
          displayName: String(req.body.displayName || ""),
          email: String(req.body.email || ""),
          marketingOptIn: isAffirmative(req.body.marketingOptIn)
        },
        allowPublicRegistration,
        baseUrl,
        oauthProviders: oauthUiProviders(),
        supportEmail
      });
    }
    console.error(error);
    return res.status(500).render("auth-signup", {
      error: "Unexpected server error while creating your account.",
      values: {
        displayName: String(req.body.displayName || ""),
        email: String(req.body.email || ""),
        marketingOptIn: isAffirmative(req.body.marketingOptIn)
      },
      allowPublicRegistration,
      baseUrl,
      oauthProviders: oauthUiProviders(),
      supportEmail
    });
  }
});
app.get("/forgot-password", publicPageLimiter, (req, res) => res.render("auth-forgot-password", {
  error: null,
  value: "",
  baseUrl,
  supportEmail
}));
app.post("/forgot-password", forgotPasswordLimiter, async (req, res) => {
  try {
    const resetRequest = await authService.createPasswordResetRequest({
      email: req.body.email
    });
    let resetEmail = { ok: true, skipped: true, reason: "not_requested" };
    if (resetRequest.created) {
      resetEmail = await sendPasswordResetEmail({
        user: resetRequest.user,
        token: resetRequest.token,
        expiresAt: resetRequest.expiresAt
      });
    }
    return res.render("auth-message", {
      title: "Check your inbox",
      message: "If that email exists in Split Sheet Studio, a password reset link is on the way.",
      details: resetEmail.ok
        ? "Password reset email sent."
        : `Password reset email status: ${resetEmail.reason || "not_sent"}.`,
      actionHref: "/signup",
      actionLabel: "Create a new account",
      debugLink: authDebugTokens ? resetEmail.resetUrl : null
    });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return res.status(error.statusCode).render("auth-forgot-password", {
        error: error.message,
        value: String(req.body.email || ""),
        baseUrl,
        supportEmail
      });
    }
    console.error(error);
    return res.status(500).render("auth-forgot-password", {
      error: "Unexpected server error while requesting password reset.",
      value: String(req.body.email || ""),
      baseUrl,
      supportEmail
    });
  }
});
app.get("/reset-password", publicPageLimiter, (req, res) => res.render("auth-reset-password", {
  error: null,
  success: false,
  token: String(req.query.token || ""),
  baseUrl,
  supportEmail
}));
app.post("/reset-password", async (req, res) => {
  try {
    await authService.resetPasswordWithToken({
      token: req.body.token,
      password: req.body.password
    });
    return res.render("auth-reset-password", {
      error: null,
      success: true,
      token: "",
      baseUrl,
      supportEmail
    });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return res.status(error.statusCode).render("auth-reset-password", {
        error: error.message,
        success: false,
        token: String(req.body.token || ""),
        baseUrl,
        supportEmail
      });
    }
    console.error(error);
    return res.status(500).render("auth-reset-password", {
      error: "Unexpected server error while resetting your password.",
      success: false,
      token: String(req.body.token || ""),
      baseUrl,
      supportEmail
    });
  }
});
app.get("/verify-email", publicPageLimiter, async (req, res) => {
  try {
    const token = String(req.query.token || "");
    const nextPath = defaultPostAuthPath(req.query.next || res.locals.signupNext, "/split-sheet");
    if (!token) {
      return res.status(400).render("auth-message", {
        title: "Verification link missing",
        message: "This verification link is incomplete.",
        details: "Request a fresh link from the signup flow or contact support.",
        actionHref: "/signup",
        actionLabel: "Create account",
        debugLink: null
      });
    }
    const result = await authService.verifyEmailToken(token);
    await emailJourneyService.activate(result.user.id);
    await establishWebSession(req, result.user);
    return res.redirect(303, nextPath);
  } catch (error) {
    const message = error instanceof ApiAuthError ? error.message : "Unexpected server error while verifying email.";
    if (!(error instanceof ApiAuthError)) {
      console.error(error);
    }
    return res.status(error instanceof ApiAuthError ? error.statusCode : 500).render("auth-message", {
      title: "Verification failed",
      message,
      details: "Request a fresh verification link if you still need access.",
      actionHref: "/signup",
      actionLabel: "Back to signup",
      debugLink: null
    });
  }
});
app.get("/api/split-sheets", requireApiAuth, authenticatedApiLimiter, async (req, res) => {
  const statusFilter = String(req.query.status || "").trim().toLowerCase();
  let docs = await submissionStore.listSubmissions({
    ownerUserId: req.apiUser.id,
    ownerEmail: req.apiUser.email,
    type: "split-sheet"
  });
  if (statusFilter) {
    docs = docs.filter((doc) => String(doc.status || "").toLowerCase() === statusFilter);
  }
  return res.json({
    ok: true,
    splitSheets: docs.map((doc) => splitSheetSummary(doc))
  });
});
app.get("/api/split-sheets/:id", requireApiAuth, authenticatedApiLimiter, async (req, res) => {
  const doc = await loadSubmission(req.params.id);
  if (!doc || doc.type !== "split-sheet") {
    return apiError(res, 404, "Split sheet not found.");
  }
  if (!canAccessSplitSheet(doc, req.apiUser)) {
    return apiError(res, 403, "You do not have access to this split sheet.");
  }
  return res.json({
    ok: true,
    splitSheet: splitSheetDetail(doc)
  });
});
app.post("/api/split-sheets/drafts", requireApiAuth, splitDraftLimiter, async (req, res) => {
  try {
    const draft = await createDraftSplitSheet(req.body, req);
    return res.status(201).json({
      ok: true,
      splitSheet: splitSheetDetail(draft)
    });
  } catch (error) {
    console.error(error);
    return apiError(res, 500, "Unexpected server error while saving draft.");
  }
});
app.put("/api/split-sheets/:id/draft", requireApiAuth, splitDraftLimiter, async (req, res) => {
  try {
    const doc = await loadSubmission(req.params.id);
    if (!doc || doc.type !== "split-sheet") {
      return apiError(res, 404, "Split sheet not found.");
    }
    if (!canAccessSplitSheet(doc, req.apiUser)) {
      return apiError(res, 403, "You do not have access to this split sheet.");
    }
    if (doc.status !== "draft") {
      return apiError(res, 409, "Only draft split sheets can be updated with this endpoint.");
    }
    const updated = await updateDraftSplitSheet(doc, req.body, req);
    return res.json({
      ok: true,
      splitSheet: splitSheetDetail(updated)
    });
  } catch (error) {
    console.error(error);
    return apiError(res, 500, "Unexpected server error while updating draft.");
  }
});
app.post("/api/split-sheets/validate", requireApiAuth, splitValidateLimiter, async (req, res) => {
  try {
    const prepared = await buildSplitSheetPayload(req.body, {
      nextVersion: nextSplitVersion,
      createSignerToken: () => nanoid(22),
      signerLinkExpiresAt: () => hoursFromNow(signerLinkTtlHours),
      nowIso
    });
    return res.json({
      ok: true,
      songTitle: prepared.payload.songTitle,
      version: prepared.payload.version,
      collectSignaturesByInvite: prepared.collectByInvite,
      rightsScope: prepared.payload.rightsScope,
      totals: prepared.totals,
      contributorCount: prepared.contributors.length
    });
  } catch (error) {
    if (error instanceof SplitSheetValidationError) {
      return apiError(res, error.statusCode, error.message, error.details);
    }
    console.error(error);
    return apiError(res, 500, "Unexpected server error while validating split sheet.");
  }
});
app.post("/api/split-sheets", requireApiAuth, splitFinalizeLimiter, async (req, res) => {
  try {
    const result = await createSplitSheetSubmission(req.body, req);
    let qr = null;
    if (result.collectByInvite && result.saved.status === "pending-signatures") {
      qr = await qrPayloadForDoc(result.saved);
    }
    return res.status(201).json({
      ok: true,
      splitSheet: splitSheetSummary(result.saved),
      emailResult: result.emailResult,
      qr
    });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return apiError(res, error.statusCode, error.message);
    }
    if (error instanceof SplitSheetValidationError) {
      return apiError(res, error.statusCode, error.message, error.details);
    }
    console.error(error);
    return apiError(res, 500, "Unexpected server error while saving split sheet.");
  }
});
app.get("/api/split-sheets/:id/status", requireApiAuth, authenticatedApiLimiter, async (req, res) => {
  const doc = await loadSubmission(req.params.id);
  if (!doc || doc.type !== "split-sheet") {
    return apiError(res, 404, "Split sheet not found.");
  }
  if (!canAccessSplitSheet(doc, req.apiUser)) {
    return apiError(res, 403, "You do not have access to this split sheet.");
  }
  return res.json({
    ok: true,
    splitSheet: splitSheetSummary(doc)
  });
});
app.get("/api/split-sheets/:id/qr", requireApiAuth, authenticatedApiLimiter, async (req, res) => {
  const doc = await loadSubmission(req.params.id);
  if (!doc || doc.type !== "split-sheet") {
    return apiError(res, 404, "Split sheet not found.");
  }
  if (!canAccessSplitSheet(doc, req.apiUser)) {
    return apiError(res, 403, "You do not have access to this split sheet.");
  }
  if (doc.status === "draft") {
    return apiError(res, 409, "Finalize the split sheet before generating a QR sign code.");
  }
  const qr = await qrPayloadForDoc(doc);
  return res.json({ ok: true, ...qr });
});
app.post("/api/split-sheets/:id/signers/:index/resend", requireApiAuth, splitFinalizeLimiter, async (req, res) => {
  const doc = await loadSubmission(req.params.id);
  if (!doc || doc.type !== "split-sheet") return apiError(res, 404, "Split sheet not found.");
  if (!canAccessSplitSheet(doc, req.apiUser)) return apiError(res, 403, "You do not have access to this split sheet.");
  if (doc.status === "completed") return apiError(res, 409, "Completed split sheets are locked and cannot be resent.");
  const contributorIndex = Number(req.params.index) - 1;
  const contributor = doc.payload?.contributors?.[contributorIndex];
  if (!contributor) return apiError(res, 404, "Contributor not found.");
  if (contributor.signedAt) return apiError(res, 409, "This contributor has already signed.");
  const emailResult = await sendSplitInvite(doc, contributor, { reminder: true, renew: true });
  doc.updatedAt = nowIso();
  await saveSubmissionRow(doc);
  return res.json({
    ok: emailResult.ok,
    emailResult,
    contributor: splitSignerTimeline(doc)[contributorIndex]
  });
});
async function splitSheetRenderModel(req, overrides = {}) {
  const usage = await usageSummaryForUser(req.webUser);
  const approvedCollaborators = await approvedCollaboratorViewModel(req.webUser);
  return {
    error: null,
    user: req.webUser,
    usage,
    prefill: null,
    revisionSource: null,
    crewNotice: null,
    approvedCollaborators,
    ...overrides
  };
}

app.get("/split-sheet", splitSheetPublicLimiter, requireWebAuth, async (req, res) => {
  const overrides = {};
  if (String(req.query.copyLastCrew || "") === "1") {
    const doc = await lastOwnedCrewSheet(req.webUser);
    if (doc) {
      overrides.prefill = {
        ...crewPrefillFromDoc(doc),
        collectSignaturesByInvite: true
      };
      overrides.crewNotice = `Loaded contributors from ${doc.payload?.songTitle || "your last session"}. Adjust splits before sending.`;
    }
  }
  return res.render("split-sheet", await splitSheetRenderModel(req, overrides));
});

app.get("/split-sheet/revise/:id/:token", splitSheetPublicLimiter, requireWebAuth, async (req, res) => {
  const doc = await loadSubmission(req.params.id);
  if (!doc || doc.type !== "split-sheet") return res.status(404).send("Not found");
  if (!canAccessSplitSheet(doc, req.webUser)) {
    return res.status(403).render("auth-message", {
      title: "Revision restricted",
      message: "Only the split-sheet requester can create a revised version from this link.",
      details: "Ask the original requester to sign in and start the revised split-sheet request.",
      actionHref: "/account",
      actionLabel: "Go to account",
      debugLink: null,
      supportEmail
    });
  }
  const expectedToken = doc.payload?.revisionToken || "";
  if (!expectedToken || expectedToken !== req.params.token) {
    return res.status(404).send("Invalid revision link");
  }
  return res.render("split-sheet", await splitSheetRenderModel(req, {
    prefill: revisionPrefillFromDoc(doc),
    revisionSource: {
      id: doc.id,
      version: doc.payload?.version || 1,
      songTitle: doc.payload?.songTitle || "Untitled split sheet"
    }
  }));
});

app.post("/split-sheet", splitSheetSubmitLimiter, requireWebAuth, async (req, res) => {
  try {
    const { saved, payload, collectByInvite, emailResult } = await createSplitSheetSubmission(req.body, req);
    if (collectByInvite) {
      queueGaEvent(req, "split_sheet_sent", {
        method: "invite",
        contributor_count: Array.isArray(payload.contributors) ? payload.contributors.length : undefined
      });
    }

    let qr = null;
    if (collectByInvite && saved.status === "pending-signatures") {
      qr = await qrPayloadForDoc(saved);
    }

    res.render("success", {
      title: collectByInvite ? "Split Sheet created. Signature invites sent." : "Split Sheet submitted",
      id: saved.id,
      type: "split-sheet",
      songTitle: payload.songTitle,
      version: payload.version,
      pdfUrl: pdfDownloadUrl(saved),
      status: saved.status,
      collectSignaturesByInvite: collectByInvite,
      emailResult,
      qr,
      clearDraftKey: `splitSheetDraft.v2.${req.webUser.id}.${payload.revisionOfId || 'new'}`
    });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return res.status(error.statusCode).render("split-sheet", await splitSheetRenderModel(req, { error: error.message }));
    }
    if (error instanceof SplitSheetValidationError) {
      return res.status(error.statusCode).render("split-sheet", await splitSheetRenderModel(req, { error: error.message }));
    }
    console.error(error);
    res.status(500).render("split-sheet", await splitSheetRenderModel(req, { error: "Unexpected server error while saving split sheet." }));
  }
});

app.get("/split-sheet/sign/:id/:token", signerViewLimiter, async (req, res) => {
  const doc = await loadSubmission(req.params.id);
  if (!doc || doc.type !== "split-sheet") return res.status(404).send("Not found");
  const signer = (doc.payload?.contributors || []).find((c) => c.signerToken === req.params.token);
  if (!signer) return res.status(404).send("Invalid sign link");
  if (requireSignerAccount(req, res, signer)) return;

  if (signer.signedAt) {
    return res.render("split-sign-success", {
      doc,
      signer,
      everyoneSigned: doc.status === "completed",
      emailResult: doc.payload?.completionEmailDelivery || null,
      message: doc.status === "completed"
        ? "Your signature is already saved and the completed split sheet has been issued."
        : "Your signature is already saved. We are waiting on the remaining contributor(s)."
    });
  }
  if (isPast(signer.signerTokenExpiresAt)) {
    return res.status(410).render("auth-message", {
      title: "Signing link expired",
      message: "This secure signing link has expired.",
      details: `Ask the split-sheet creator to resend your invitation. Submission ID: ${doc.id}`,
      actionHref: "/",
      actionLabel: "Return home",
      debugLink: null
    });
  }

  if (!signer.viewedAt) {
    signer.viewedAt = nowIso();
    appendAuditEvent(doc, {
      type: "signer-viewed",
      contributorEmail: signer.email,
      ip: requestIp(req),
      userAgent: req.headers["user-agent"] || ""
    });
    doc.updatedAt = nowIso();
    await saveSubmissionRow(doc);
  }

  res.render("split-sign", { doc, signer, timeline: splitSignerTimeline(doc), error: null, success: null });
});

function signerProfileFromInput(input = {}) {
  return {
    legalName: String(input.legalName || "").trim(),
    stageName: String(input.stageName || "").trim(),
    role: String(input.role || "").trim(),
    address: String(input.address || "").trim(),
    phone: String(input.phone || "").trim(),
    pro: String(input.pro || "").trim(),
    ipi: String(input.ipi || "").trim(),
    publisherName: String(input.publisherName || "").trim(),
    publisherIpi: String(input.publisherIpi || "").trim()
  };
}

function missingSignerProfileFields(contributor = {}, rightsScope = "composition") {
  const required = [
    ["legalName", "legal name"],
    ["role", "role"],
    ["address", "address"],
    ["phone", "phone"],
    ["pro", "PRO"],
    ["ipi", "IPI number"]
  ];
  if (includesCompositionRights(normalizeRightsScope(rightsScope))) {
    required.push(["publisherName", "publisher name"], ["publisherIpi", "publisher IPI"]);
  }
  return required.filter(([key]) => !String(contributor[key] || "").trim()).map(([, label]) => label);
}

app.post("/split-sheet/sign/:id/:token", signerSubmitLimiter, async (req, res) => {
  const invitation = await loadSubmission(req.params.id);
  const invitedSigner = invitation?.payload?.contributors?.find((c) => c.signerToken === req.params.token);
  if (!invitation || invitation.type !== "split-sheet" || !invitedSigner) return res.status(404).send("Invalid sign link");
  if (requireSignerAccount(req, res, invitedSigner)) return;
  const typedSignatureName = String(req.body.typedSignatureName || "").trim();
  const signatureData = String(req.body.signatureData || "").trim();
  const agreementAccepted = ["yes", "true", "1", "on"].includes(String(req.body.agreeToSplits || "").trim().toLowerCase());
  const profileInput = signerProfileFromInput(req.body);

  let validationError = null;
  const mutation = await updateSubmissionWithRetry(req.params.id, async (doc) => {
    if (doc.type !== "split-sheet") return { wrongType: true, skipSave: true };
    const contributors = doc.payload?.contributors || [];
    const signerIndex = contributors.findIndex((c) => c.signerToken === req.params.token);
    if (signerIndex < 0) return { invalidToken: true, skipSave: true };
    const currentSigner = contributors[signerIndex];
    if (currentSigner.signedAt) {
      return { alreadySigned: true, signer: currentSigner, skipSave: true };
    }
    if (isPast(currentSigner.signerTokenExpiresAt)) {
      return { expired: true, doc, signer: currentSigner, skipSave: true };
    }
    Object.assign(currentSigner, profileInput);
    const missingProfile = missingSignerProfileFields(currentSigner, doc.payload?.rightsScope);
    if (!typedSignatureName || !signatureData.startsWith("data:image/") || !agreementAccepted) {
      validationError = { doc, signer: currentSigner, missingProfile };
      return { invalidInput: true, skipSave: true };
    }
    if (missingProfile.length) {
      validationError = { doc, signer: currentSigner, missingProfile };
      return { invalidInput: true, skipSave: true };
    }

    currentSigner.typedSignatureName = typedSignatureName;
    currentSigner.accountUserId = req.webUser.id;
    currentSigner.signatureData = signatureData;
    currentSigner.agreementAcceptedAt = nowIso();
    currentSigner.agreementVersion = "remote-split-v1";
    currentSigner.signerIp = requestIp(req);
    currentSigner.signerUserAgent = req.headers["user-agent"] || "";
    currentSigner.signedAt = nowIso();
    appendAuditEvent(doc, {
      type: "signer-agreed-and-signed",
      contributorEmail: currentSigner.email,
      ip: requestIp(req),
      userAgent: req.headers["user-agent"] || "",
      agreementVersion: "remote-split-v1"
    });

    const everyoneSigned = contributors.every((c) => c.signedAt);
    const finalizedNow = everyoneSigned && doc.status !== "completed";
    if (finalizedNow) {
      doc.status = "completed";
      doc.payload.allPartiesAgree = true;
      doc.payload.completedAt = nowIso();
      ensurePdfAccessToken(doc);
      appendAuditEvent(doc, { type: "split-sheet-finalized", contributorCount: contributors.length });
    }
    return { signer: currentSigner, everyoneSigned, finalizedNow };
  });

  if (mutation.notFound) return res.status(404).send("Not found");
  if (mutation.wrongType) return res.status(400).send("Not a split sheet");
  if (mutation.invalidToken) return res.status(404).send("Invalid sign link");
  if (mutation.expired) {
    return res.status(410).render("auth-message", {
      title: "Signing link expired",
      message: "This secure signing link has expired.",
      details: `Ask the split-sheet creator to resend your invitation. Submission ID: ${mutation.doc.id}`,
      actionHref: "/",
      actionLabel: "Return home",
      debugLink: null
    });
  }
  if (mutation.invalidInput) {
    const missingProfile = validationError.missingProfile || [];
    return res.status(400).render("split-sign", {
      doc: validationError.doc,
      signer: validationError.signer,
      timeline: splitSignerTimeline(validationError.doc),
      error: missingProfile.length
        ? `Complete your missing profile details before signing: ${missingProfile.join(", ")}.`
        : "Review confirmation, typed name, and drawn signature are required.",
      success: null
    });
  }

  if (!mutation.alreadySigned && mutation.signer) {
    contactService.recordContact({
      email: mutation.signer.email,
      displayName: mutation.signer.legalName,
      source: "remote_signature",
      marketingOptIn: isAffirmative(req.body.marketingOptIn),
      ip: requestIp(req),
      userAgent: req.headers["user-agent"] || ""
    }).catch((error) => console.error("Failed to record remote signature contact:", error.message || error));
    try {
      await saveApprovedCollaboratorFromSignature(mutation.doc, mutation.signer);
    } catch (error) {
      console.error("Failed to save approved collaborator:", error.message || error);
    }
  }

  let emailResult = mutation.doc.payload?.completionEmailDelivery || null;
  if (mutation.finalizedNow) {
    ({ emailResult } = await sendCompletedSplitSheetPacket(mutation.doc, {
      title: "All Signatures Completed",
      subjectPrefix: "Completed Split Sheet"
    }));
    mutation.doc = await loadSubmission(mutation.doc.id) || mutation.doc;
  }

  const signer = (mutation.doc.payload?.contributors || []).find((c) => c.signerToken === req.params.token) || mutation.signer;
  const everyoneSigned = mutation.doc.status === "completed";
  res.render("split-sign-success", {
    doc: mutation.doc,
    signer,
    everyoneSigned,
    emailResult,
    message: mutation.alreadySigned
      ? "Your signature was already submitted. No duplicate signature was created."
      : everyoneSigned
      ? (emailResult?.ok
        ? "Submitted. The final packet was generated and emailed to every contributor."
        : "Submitted and finalized, but email delivery reported a problem. The completed packet remains available for download.")
      : "Submitted. Your signature is saved. We are waiting on the remaining signer(s)."
  });
});

app.get("/split-sheet/qr/:id/:token", signerViewLimiter, async (req, res) => {
  const doc = await loadSubmission(req.params.id);
  if (!doc || doc.type !== "split-sheet") return res.status(404).send("Not found");
  if (!sessionTokensEqual(doc.payload?.sessionSignToken, req.params.token)) {
    return res.status(404).send("Invalid QR sign link");
  }
  if (isPast(doc.payload.sessionSignTokenExpiresAt)) {
    return res.status(410).render("auth-message", {
      title: "QR sign link expired",
      message: "This studio QR code has expired.",
      details: `Ask the session host to open the split sheet vault and refresh the QR code. Submission ID: ${doc.id}`,
      actionHref: "/",
      actionLabel: "Return home",
      debugLink: null
    });
  }
  if (doc.status === "completed") {
    return res.render("split-sign-success", {
      doc,
      signer: (doc.payload.contributors || [])[0] || {},
      everyoneSigned: true,
      emailResult: doc.payload?.completionEmailDelivery || null,
      message: "This split sheet is already fully signed."
    });
  }

  const selectedIndex = Number(req.query.slot);
  const contributors = doc.payload.contributors || [];
  const selected = Number.isInteger(selectedIndex) && selectedIndex >= 0 && selectedIndex < contributors.length
    ? contributors[selectedIndex]
    : null;

  if (selected && selected.signedAt) {
    return res.render("split-qr", {
      doc,
      token: req.params.token,
      slots: publicQrSlots(doc),
      selected: null,
      joinMode: false,
      error: "That contributor already signed. Pick another open slot or join as a new contributor.",
      timeline: splitSignerTimeline(doc)
    });
  }

  if (selected) {
    return res.render("split-qr-sign", {
      doc,
      token: req.params.token,
      signer: selected,
      slotIndex: selectedIndex,
      joinMode: false,
      error: null,
      timeline: splitSignerTimeline(doc)
    });
  }

  return res.render("split-qr", {
    doc,
    token: req.params.token,
    slots: publicQrSlots(doc),
    selected: null,
    joinMode: String(req.query.join || "") === "1",
    error: null,
    timeline: splitSignerTimeline(doc)
  });
});

app.post("/split-sheet/qr/:id/:token", signerSubmitLimiter, async (req, res) => {
  const invitation = await loadSubmission(req.params.id);
  if (!invitation || invitation.type !== "split-sheet") return res.status(404).send("Invalid QR sign link");
  if (!sessionTokensEqual(invitation.payload?.sessionSignToken, req.params.token)) {
    return res.status(404).send("Invalid QR sign link");
  }
  if (isPast(invitation.payload.sessionSignTokenExpiresAt)) {
    return res.status(410).render("auth-message", {
      title: "QR sign link expired",
      message: "This studio QR code has expired.",
      details: `Ask the session host to refresh the QR code. Submission ID: ${invitation.id}`,
      actionHref: "/",
      actionLabel: "Return home",
      debugLink: null
    });
  }

  const typedSignatureName = String(req.body.typedSignatureName || "").trim();
  const signatureData = String(req.body.signatureData || "").trim();
  const agreementAccepted = ["yes", "true", "1", "on"].includes(String(req.body.agreeToSplits || "").trim().toLowerCase());
  const profileInput = signerProfileFromInput(req.body);
  const email = String(req.body.email || "").trim();
  const joinMode = String(req.body.joinMode || "") === "1";
  const requestedSlot = Number(req.body.slotIndex);
  let validationError = null;

  const mutation = await updateSubmissionWithRetry(req.params.id, async (doc) => {
    if (doc.type !== "split-sheet") return { wrongType: true, skipSave: true };
    if (!sessionTokensEqual(doc.payload?.sessionSignToken, req.params.token)) {
      return { invalidToken: true, skipSave: true };
    }
    if (isPast(doc.payload.sessionSignTokenExpiresAt)) {
      return { expired: true, doc, skipSave: true };
    }

    let contributors = doc.payload.contributors || [];
    let signerIndex = Number.isInteger(requestedSlot) ? requestedSlot : -1;

    if (joinMode) {
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        validationError = { doc, missingProfile: ["email"], joinMode: true };
        return { invalidInput: true, skipSave: true };
      }
      const existing = contributors.findIndex((contributor) =>
        String(contributor.email || "").trim().toLowerCase() === email.toLowerCase()
      );
      if (existing >= 0) {
        signerIndex = existing;
      } else {
        const newContributor = {
          ...profileInput,
          email,
          writerShare: 0,
          publisherShare: 0,
          masterShare: 0,
          signerToken: nanoid(22),
          signerTokenExpiresAt: hoursFromNow(signerLinkTtlHours),
          inviteSentAt: null,
          inviteEmailStatus: "qr-join",
          inviteCount: 0,
          reminderCount: 0,
          viewedAt: nowIso(),
          agreementAcceptedAt: null,
          agreementVersion: "remote-split-v1",
          signedAt: null
        };
        contributors = redistributeWithJoin(contributors, newContributor);
        doc.payload.contributors = contributors;
        signerIndex = contributors.length - 1;
        appendAuditEvent(doc, {
          type: "qr-contributor-joined",
          contributorEmail: email,
          ip: requestIp(req),
          userAgent: req.headers["user-agent"] || ""
        });
      }
    }

    if (signerIndex < 0 || signerIndex >= contributors.length) {
      return { invalidToken: true, skipSave: true };
    }

    const currentSigner = contributors[signerIndex];
    if (currentSigner.signedAt) {
      return { alreadySigned: true, signer: currentSigner, skipSave: true };
    }

    Object.assign(currentSigner, profileInput);
    if (email) currentSigner.email = email;
    if (!currentSigner.email) {
      validationError = { doc, signer: currentSigner, missingProfile: ["email"], slotIndex: signerIndex };
      return { invalidInput: true, skipSave: true };
    }

    const missingProfile = missingSignerProfileFields(currentSigner, doc.payload?.rightsScope);
    if (!typedSignatureName || !signatureData.startsWith("data:image/") || !agreementAccepted) {
      validationError = { doc, signer: currentSigner, missingProfile, slotIndex: signerIndex };
      return { invalidInput: true, skipSave: true };
    }
    if (missingProfile.length) {
      validationError = { doc, signer: currentSigner, missingProfile, slotIndex: signerIndex };
      return { invalidInput: true, skipSave: true };
    }

    // Keep ownership totals valid after a QR join redistribution.
    const totals = splitTotals(contributors);
    const rightsScope = normalizeRightsScope(doc.payload?.rightsScope);
    const compositionOk = !includesCompositionRights(rightsScope)
      || (Math.round(totals.writer * 100) / 100 === 100 && Math.round(totals.publisher * 100) / 100 === 100);
    const masterOk = !includesMasterRights(rightsScope) || Math.round(totals.master * 100) / 100 === 100;
    if (!compositionOk || !masterOk) {
      validationError = {
        doc,
        signer: currentSigner,
        missingProfile: [],
        slotIndex: signerIndex,
        totalsError: true
      };
      return { invalidInput: true, skipSave: true };
    }

    currentSigner.typedSignatureName = typedSignatureName;
    currentSigner.signatureData = signatureData;
    currentSigner.agreementAcceptedAt = nowIso();
    currentSigner.agreementVersion = "remote-split-v1";
    currentSigner.signerIp = requestIp(req);
    currentSigner.signerUserAgent = req.headers["user-agent"] || "";
    currentSigner.signedAt = nowIso();
    currentSigner.viewedAt = currentSigner.viewedAt || nowIso();
    if (!currentSigner.signerToken) {
      currentSigner.signerToken = nanoid(22);
      currentSigner.signerTokenExpiresAt = hoursFromNow(signerLinkTtlHours);
    }
    appendAuditEvent(doc, {
      type: "qr-signer-agreed-and-signed",
      contributorEmail: currentSigner.email,
      ip: requestIp(req),
      userAgent: req.headers["user-agent"] || "",
      agreementVersion: "remote-split-v1"
    });

    const everyoneSigned = contributors.every((contributor) => contributor.signedAt);
    const finalizedNow = everyoneSigned && doc.status !== "completed";
    if (finalizedNow) {
      doc.status = "completed";
      doc.payload.allPartiesAgree = true;
      doc.payload.completedAt = nowIso();
      ensurePdfAccessToken(doc);
      appendAuditEvent(doc, { type: "split-sheet-finalized", contributorCount: contributors.length, via: "qr" });
    }
    return { signer: currentSigner, everyoneSigned, finalizedNow, slotIndex: signerIndex };
  });

  if (mutation.notFound || mutation.wrongType || mutation.invalidToken) return res.status(404).send("Invalid QR sign link");
  if (mutation.expired) {
    return res.status(410).render("auth-message", {
      title: "QR sign link expired",
      message: "This studio QR code has expired.",
      details: `Ask the session host to refresh the QR code. Submission ID: ${mutation.doc?.id || req.params.id}`,
      actionHref: "/",
      actionLabel: "Return home",
      debugLink: null
    });
  }
  if (mutation.invalidInput) {
    const missingProfile = validationError?.missingProfile || [];
    return res.status(400).render("split-qr-sign", {
      doc: validationError.doc,
      token: req.params.token,
      signer: validationError.signer || { ...profileInput, email },
      slotIndex: validationError.slotIndex ?? requestedSlot,
      joinMode,
      timeline: splitSignerTimeline(validationError.doc),
      error: validationError.totalsError
        ? "Ownership totals must equal 100% before this signature can be saved."
        : (missingProfile.length
          ? `Complete your missing profile details before signing: ${missingProfile.join(", ")}.`
          : "Review confirmation, typed name, and drawn signature are required.")
    });
  }

  if (!mutation.alreadySigned && mutation.signer) {
    contactService.recordContact({
      email: mutation.signer.email,
      displayName: mutation.signer.legalName,
      source: "qr_signature",
      marketingOptIn: isAffirmative(req.body.marketingOptIn),
      ip: requestIp(req),
      userAgent: req.headers["user-agent"] || ""
    }).catch((error) => console.error("Failed to record QR signature contact:", error.message || error));
    try {
      await saveApprovedCollaboratorFromSignature(mutation.doc, mutation.signer);
    } catch (error) {
      console.error("Failed to save approved collaborator from QR sign:", error.message || error);
    }
  }

  let emailResult = mutation.doc.payload?.completionEmailDelivery || null;
  if (mutation.finalizedNow) {
    ({ emailResult } = await sendCompletedSplitSheetPacket(mutation.doc, {
      title: "All Signatures Completed",
      subjectPrefix: "Completed Split Sheet"
    }));
    mutation.doc = await loadSubmission(mutation.doc.id) || mutation.doc;
  }

  const signer = mutation.signer;
  const everyoneSigned = mutation.doc.status === "completed";
  return res.render("split-sign-success", {
    doc: mutation.doc,
    signer,
    everyoneSigned,
    emailResult,
    message: mutation.alreadySigned
      ? "Your signature was already submitted. No duplicate signature was created."
      : everyoneSigned
        ? (emailResult?.ok
          ? "Submitted. The final packet was generated and emailed to every contributor."
          : "Submitted and finalized, but email delivery reported a problem. The completed packet remains available for download.")
        : "Submitted. Your signature is saved. We are waiting on the remaining signer(s)."
  });
});

app.get("/verify/split-sheet/:id", splitSheetPublicLimiter, async (req, res) => {
  const doc = await loadSubmission(req.params.id);
  if (!doc || doc.type !== "split-sheet") {
    return res.status(404).render("verify-split-sheet", {
      record: null,
      error: "No Split Sheet Studio record was found for that ID."
    });
  }
  const expected = doc.payload?.auditChecksum || checksumFor(doc);
  const provided = String(req.query.checksum || req.query.hash || "").trim().toLowerCase();
  const checksumMatch = provided ? provided === String(expected).toLowerCase() : null;
  const record = publicVerificationView(doc, { baseUrl, checksumMatch });
  return res.render("verify-split-sheet", { record, error: null });
});

app.get("/split-sheet/pdf/:id", splitSheetPublicLimiter, async (req, res) => {
  const docJson = await loadSubmission(req.params.id);
  if (!docJson) return res.status(404).send("Not found");
  if (docJson.type !== "split-sheet") return res.status(400).send("Not a split sheet");
  const inline = wantsInlinePdf(req);
  if (!canDownloadSplitPdf(req, docJson)) {
    return res.status(403).render("auth-message", {
      title: "PDF link restricted",
      message: "This split sheet requires a valid download link or signed-in access.",
      details: "Use the download link from the completion email, or sign in with the account that created the split sheet.",
      actionHref: `/login?next=${encodeURIComponent(req.originalUrl || "/account")}`,
      actionLabel: "Sign in",
      debugLink: null,
      supportEmail
    });
  }

  const finalPdf = splitPdfPath(docJson.id);
  if (fs.existsSync(finalPdf)) {
    if (inline) {
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", pdfContentDisposition(docJson.id, "final", true));
      return res.sendFile(finalPdf);
    }
    return res.download(finalPdf, pdfDownloadFilename(docJson.id));
  }
  try {
    if (await streamStoredFinalPdf(docJson, res, { inline })) {
      return;
    }
  } catch (error) {
    console.error(`Failed to stream final PDF from S3 for ${docJson.id}:`, error.message || error);
  }

  // fallback summary packet if final not generated yet
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", pdfContentDisposition(docJson.id, "summary", inline));

  const pdf = new PDFDocument({ margin: 24 });
  pdf.pipe(res);
  const branding = await resolveOwnerPdfBranding(docJson);
  const verificationQrPng = await buildQrPngBuffer(verificationUrlFor(docJson, baseUrl), { width: 144 });
  renderSplitSheetPdf(pdf, docJson, { pendingSummary: true, branding, verificationQrPng });
  pdf.end();
});

app.get("/admin/login", adminLimiter, (req, res) => res.render("admin-login", { error: null }));
app.post("/admin/login", adminLimiter, async (req, res, next) => {
  const gate = canAttemptLogin(req);
  if (!gate.allowed) {
    return res.status(429).render("admin-login", { error: `Too many attempts. Try again in ${gate.retryAfterSec}s.` });
  }

  const adminUser = String(process.env.ADMIN_USER || "");
  const adminPass = String(process.env.ADMIN_PASS || "");
  if (!adminUser || !adminPass) {
    return res.status(503).render("admin-login", { error: "Admin access is not configured." });
  }

  if (constantTimeEqual(req.body.username, adminUser) && constantTimeEqual(req.body.password, adminPass)) {
    clearLoginFailures(req);
    try {
      await new Promise((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
      req.session.isAdmin = true;
      return res.redirect("/admin");
    } catch (error) {
      return next(error);
    }
  }

  recordLoginFailure(req);
  res.status(401).render("admin-login", { error: "Invalid credentials" });
});
app.get("/admin", adminLimiter, requireAdmin, async (req, res) => {
  const docs = (await listSubmissions()).map((d) => {
    if (d.type !== "split-sheet") return d;
    const contributors = d.payload?.contributors || [];
    const signedCount = contributors.filter((c) => c.signedAt).length;
    const emailIssues = [];
    if (d.payload?.proposalEmailDelivery && !d.payload.proposalEmailDelivery.ok) {
      emailIssues.push(`proposal:${d.payload.proposalEmailDelivery.reason || "failed"}`);
    }
    if (d.payload?.completionEmailDelivery && !d.payload.completionEmailDelivery.ok) {
      emailIssues.push(`final:${d.payload.completionEmailDelivery.reason || "failed"}`);
    }
    contributors.forEach((contributor, index) => {
      if (contributor.inviteEmailStatus === "failed") {
        emailIssues.push(`invite #${index + 1}:${contributor.inviteEmailReason || "failed"}`);
      }
    });
    return {
      ...d,
      emailIssues,
      signerStats: {
        total: contributors.length,
        signed: signedCount,
        pending: Math.max(0, contributors.length - signedCount)
      }
    };
  });
  const users = await Promise.all((await authService.listUsers()).map(async (user) => ({
    ...user,
    usage: await usageSummaryForUser(user)
  })));
  const contacts = await contactService.listContacts();
  const complimentaryGrants = await authService.listComplimentaryGrants();
  const filters = {
    q: compactText(req.query.q, 120).toLowerCase(),
    plan: compactText(req.query.plan, 40),
    status: compactText(req.query.status, 40),
    source: compactText(req.query.source, 80).toLowerCase()
  };
  const sourceMap = new Map();
  const providerMap = new Map();
  users.forEach((user) => {
    const effectivePlan = planForUser(user);
    const paid = effectivePlan.key !== "free";
    incrementGroup(sourceMap, userAcquisitionSource(user), {
      paid,
      free: !paid,
      landingPath: user.attribution?.firstLandingPath
    });
    incrementGroup(providerMap, userSignupProvider(user), { paid, free: !paid });
  });
  const availableSources = groupRows(sourceMap).map((row) => row.key);
  const filteredUsers = users.filter((user) => {
    const effectivePlan = planForUser(user);
    const source = userAcquisitionSource(user);
    if (filters.plan && effectivePlan.key !== filters.plan) return false;
    if (filters.status && user.status !== filters.status) return false;
    if (filters.source && source !== filters.source) return false;
    if (filters.q) {
      const haystack = [
        user.displayName,
        user.email,
        user.id,
        source,
        user.attribution?.firstCampaign,
        user.attribution?.firstLandingPath,
        user.attribution?.firstReferrer
      ].join(" ").toLowerCase();
      if (!haystack.includes(filters.q)) return false;
    }
    return true;
  });
  const splitSheetDocs = docs.filter((doc) => doc.type === "split-sheet");
  const adminStats = {
    totalUsers: users.length,
    filteredUsers: filteredUsers.length,
    activeUsers: users.filter((user) => user.status === "active").length,
    paidUsers: users.filter((user) => planForUser(user).key !== "free").length,
    freeUsers: users.filter((user) => planForUser(user).key === "free").length,
    verifiedUsers: users.filter((user) => user.emailVerifiedAt).length,
    marketingSubscribers: contacts.filter((contact) => contact.marketingStatus === "subscribed").length,
    splitSheets: splitSheetDocs.length,
    pendingSignatures: splitSheetDocs.filter((doc) => doc.status === "pending-signatures").length,
    completedSplitSheets: splitSheetDocs.filter((doc) => doc.status === "completed").length,
    emailFailures: splitSheetDocs.filter((doc) => doc.emailIssues && doc.emailIssues.length).length,
    sourceBreakdown: groupRows(sourceMap),
    providerBreakdown: groupRows(providerMap),
    availableSources,
    filters
  };
  res.render("admin", {
    docs,
    users: filteredUsers,
    allUsers: users,
    contacts,
    complimentaryGrants,
    adminStats,
    planOptions: Object.values(PLAN_DEFINITIONS),
    planForUser,
    banner: req.query.banner || ""
  });
});

app.get("/admin/contacts.csv", adminLimiter, requireAdmin, async (req, res) => {
  const contacts = (await contactService.listContacts()).filter((contact) => contact.marketingStatus === "subscribed");
  const headers = ["email", "display_name", "marketing_status", "source", "consent_at", "created_at", "updated_at"];
  const rows = contacts.map((contact) => [
    contact.email,
    contact.displayName,
    contact.marketingStatus,
    contact.latestSource,
    contact.consentAt,
    contact.createdAt,
    contact.updatedAt
  ]);
  res.type("text/csv");
  res.setHeader("Content-Disposition", `attachment; filename="splitsheetstudio-subscribers-${new Date().toISOString().slice(0, 10)}.csv"`);
  return res.send([headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\n"));
});

app.get("/admin/email-journeys", adminLimiter, requireAdmin, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.render("email-journeys", { mode: emailJourneyMode, enabled: emailJourneysEnabled,
    recipients: emailJourneyBetaRecipients, dayMinutes: emailJourneyDayMinutes,
    states: await emailJourneyService.betaStatus(), notice: String(req.query.notice || "") });
});
app.get("/admin/email-journeys/preview/:journey/:step", adminLimiter, requireAdmin, (req, res) => {
  if (!JOURNEYS.includes(req.params.journey) || !/^[0-5]$/.test(req.params.step)) return res.status(404).send("Preview not found");
  const email = journeyEmail({ journey: req.params.journey, step: Number(req.params.step),
    user: { email: emailJourneyBetaRecipients[0] || "preview@example.test", displayName: "Blak Marigold", planKey: ['creator', 'studio_pro'].includes(req.query.plan) ? req.query.plan : "free" },
    contact: { unsubscribeToken: "beta-preview" }, activity: { createdCount: 0, pluginDownloaded: req.query.downloaded === '1' }, baseUrl,
    invitation: require('./services/email-journey-content').betaInvitation(req.params.journey, Number(req.params.step), emailJourneyBetaRecipients[0] || "preview@example.test") });
  res.setHeader("Cache-Control", "no-store");
  res.send(email.html);
});
app.post("/admin/email-journeys/beta/:action", adminLimiter, requireAdmin, async (req, res) => {
  if (emailJourneyMode !== "beta" || !emailJourneysEnabled) return res.status(403).send("Enabled beta environment required");
  const journey = String(req.body.journey || "");
  if (!JOURNEYS.includes(journey)) return res.status(400).send("Invalid journey");
  try {
    if (req.params.action === "start") await emailJourneyService.startBeta({ email: req.body.email, journey });
    else if (req.params.action === "next") await emailJourneyService.advanceBeta(journey);
    else if (req.params.action === "preview") {
      const result = await emailJourneyService.sendBetaPreview({ email: req.body.email, journey, step: Number(req.body.step), planKey: req.body.plan || 'free', pluginDownloaded: req.body.downloaded === 'yes' });
      return res.redirect(`/admin/email-journeys?notice=${encodeURIComponent(result.ok ? 'Preview email accepted by the email provider.' : 'Preview delivery failed; check beta email configuration.')}`);
    }
    else return res.status(404).send("Unknown beta action");
    const result = await emailJourneyService.run(journey, { dryRun: false });
    return res.redirect(`/admin/email-journeys?notice=${encodeURIComponent(`${result.sent} beta email(s) sent; ${result.needsReview} need review.`)}`);
  } catch {
    return res.status(400).send("Beta action could not be completed. Check the recipient allowlist and delivery status.");
  }
});

app.post("/api/automations/onboarding/:journey/run", authenticatedApiLimiter, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!onboardingAutomationToken) return apiError(res, 404, "Onboarding automation is not configured.");
  if (!constantTimeEqual(bearerTokenFrom(req), onboardingAutomationToken)) return apiError(res, 401, "Onboarding automation token required.");
  if (!JOURNEYS.includes(req.params.journey)) return apiError(res, 400, "Unknown onboarding journey.");
  try {
    const result = await emailJourneyService.run(req.params.journey, { dryRun: req.body.dryRun !== false, limit: req.body.limit });
    return res.json({ ok: true, journey: req.params.journey, ...result });
  } catch {
    console.error("Onboarding automation run failed");
    return apiError(res, 500, "Onboarding automation run failed.");
  }
});

app.get("/api/admin/marketing-contacts", authenticatedApiLimiter, requireContactExportAuth, async (req, res) => {
  const requestedStatus = String(req.query.status || "subscribed").trim().toLowerCase();
  const allowedStatuses = new Set(["subscribed", "transactional_only", "unsubscribed", "all"]);
  const status = allowedStatuses.has(requestedStatus) ? requestedStatus : "subscribed";
  const contacts = (await contactService.listContacts())
    .filter((contact) => status === "all" || contact.marketingStatus === status)
    .map((contact) => ({
      email: contact.email,
      displayName: contact.displayName,
      marketingStatus: contact.marketingStatus,
      latestSource: contact.latestSource,
      consentAt: contact.consentAt,
      unsubscribedAt: contact.unsubscribedAt,
      createdAt: contact.createdAt,
      updatedAt: contact.updatedAt,
      unsubscribeUrl: `${baseUrl}/email-preferences/${contact.unsubscribeToken}`
    }));
  return res.json({
    ok: true,
    status,
    count: contacts.length,
    contacts
  });
});

app.post("/admin/users/:id/plan", adminLimiter, requireAdmin, async (req, res) => {
  const planKey = normalizePlanKey(req.body.planKey);
  const updated = await authService.updateUserPlan({
    userId: req.params.id,
    planKey
  });
  const banner = updated
    ? `${updated.email} moved to ${PLAN_DEFINITIONS[planKey].name}.`
    : "User not found.";
  const returnPath = String(req.get("referer") || "").includes(`/admin/users/${req.params.id}`)
    ? `/admin/users/${req.params.id}`
    : "/admin";
  res.redirect(`${returnPath}?banner=${encodeURIComponent(banner)}`);
});

app.post("/admin/complimentary-access", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const planKey = normalizePlanKey(req.body.planKey || "studio_pro");
    const plan = PLAN_DEFINITIONS[planKey] && planKey !== "free" ? PLAN_DEFINITIONS[planKey] : PLAN_DEFINITIONS.studio_pro;
    const reason = ["plugin_review", "sponsorship", "partner", "manual"].includes(String(req.body.reason || ""))
      ? String(req.body.reason)
      : "sponsorship";
    const result = await authService.grantComplimentaryAccess({
      email: req.body.email,
      planKey: plan.key,
      reason,
      note: req.body.note,
      grantedBy: "admin"
    });
    const accountHint = result.user ? "Existing account updated now." : "Grant saved for when they sign up.";
    return res.redirect(`/admin?banner=${encodeURIComponent(`${result.grant.email} granted complimentary ${plan.name}. ${accountHint}`)}`);
  } catch (error) {
    return res.redirect(`/admin?banner=${encodeURIComponent(error.message || "Could not grant complimentary access.")}`);
  }
});

app.post("/admin/complimentary-access/revoke", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const updated = await authService.revokeComplimentaryAccess({ email: req.body.email });
    const target = updated?.email || String(req.body.email || "").trim().toLowerCase();
    return res.redirect(`/admin?banner=${encodeURIComponent(`Complimentary access revoked for ${target}.`)}`);
  } catch (error) {
    return res.redirect(`/admin?banner=${encodeURIComponent(error.message || "Could not revoke complimentary access.")}`);
  }
});

app.get("/admin/users/:id", adminLimiter, requireAdmin, async (req, res) => {
  const user = await authService.getUserById(req.params.id);
  if (!user) return res.status(404).send("Not found");
  const splitSheets = (await listUserSplitSheets(user)).map((doc) => {
    const contributors = doc.payload?.contributors || [];
    const signedCount = contributors.filter((contributor) => contributor.signedAt).length;
    return {
      ...doc,
      signerStats: {
        total: contributors.length,
        signed: signedCount,
        pending: Math.max(0, contributors.length - signedCount)
      }
    };
  });
  res.render("admin-user-detail", {
    user,
    usage: await usageSummaryForUser(user),
    splitSheets,
    planOptions: Object.values(PLAN_DEFINITIONS),
    banner: req.query.banner || ""
  });
});

app.get("/admin/split/:id", adminLimiter, requireAdmin, async (req, res) => {
  const doc = await loadSubmission(req.params.id);
  if (!doc || doc.type !== "split-sheet") return res.status(404).send("Not found");

  const timeline = splitSignerTimeline(doc).map((row, index) => {
    const contributor = doc.payload?.contributors?.[index] || {};
    return {
      ...row,
      signerLink: contributor.signerToken ? `${baseUrl}/split-sheet/sign/${doc.id}/${contributor.signerToken}` : null
    };
  });
  const signerStats = {
    total: timeline.length,
    signed: timeline.filter((row) => row.signedAt).length,
    viewed: timeline.filter((row) => row.viewedAt).length,
    pending: timeline.filter((row) => !row.signedAt).length
  };

  res.render("admin-split-detail", {
    doc,
    timeline,
    signerStats,
    revisionUrl: doc.status === "completed" ? revisionUrlFor(doc) : null,
    banner: req.query.banner || ""
  });
});

app.post("/admin/split/:id/remind", adminLimiter, requireAdmin, async (req, res) => {
  const doc = await loadSubmission(req.params.id);
  if (!doc || doc.type !== "split-sheet") return res.status(404).send("Not found");

  const pending = (doc.payload?.contributors || []).filter((c) => c.signerToken && !c.signedAt);
  let sent = 0;
  for (const contributor of pending) {
    const result = await sendSplitInvite(doc, contributor, { reminder: true, renew: isPast(contributor.signerTokenExpiresAt) });
    if (result.ok) sent += 1;
  }
  doc.updatedAt = nowIso();
  doc.lastReminderRun = { at: nowIso(), sent, mode: "manual" };
  await saveSubmissionRow(doc);
  res.redirect(`/admin/split/${doc.id}?banner=${encodeURIComponent(`Reminder email run complete. Sent ${sent} reminder(s).`)}`);
});

app.post("/admin/split/:id/resend/:index", adminLimiter, requireAdmin, async (req, res) => {
  const doc = await loadSubmission(req.params.id);
  if (!doc || doc.type !== "split-sheet") return res.status(404).send("Not found");
  if (doc.status === "completed") return res.redirect(`/admin/split/${doc.id}?banner=${encodeURIComponent("Completed split sheets are locked.")}`);
  const contributorIndex = Number(req.params.index) - 1;
  const contributor = doc.payload?.contributors?.[contributorIndex];
  if (!contributor || contributor.signedAt) return res.redirect(`/admin/split/${doc.id}?banner=${encodeURIComponent("Contributor is unavailable or already signed.")}`);
  const result = await sendSplitInvite(doc, contributor, { reminder: true, renew: true });
  doc.updatedAt = nowIso();
  await saveSubmissionRow(doc);
  const banner = result.ok ? `A new secure link was sent to ${contributor.email}.` : `Resend failed: ${result.reason}`;
  res.redirect(`/admin/split/${doc.id}?banner=${encodeURIComponent(banner)}`);
});

app.post("/admin/split/:id/resend-final", adminLimiter, requireAdmin, async (req, res) => {
  const doc = await loadSubmission(req.params.id);
  if (!doc || doc.type !== "split-sheet") return res.status(404).send("Not found");
  if (doc.status !== "completed") {
    return res.redirect(`/admin/split/${doc.id}?banner=${encodeURIComponent("Only completed split sheets can resend the final packet.")}`);
  }
  const { emailResult, recipients } = await sendCompletedSplitSheetPacket(doc, {
    title: "Completed Split Sheet Copy",
    subjectPrefix: "Completed Split Sheet Copy",
    auditType: "completion-email-resent"
  });
  const banner = emailResult.ok
    ? `Final packet resent to ${recipients.length} recipient(s).`
    : `Final packet resend failed: ${emailResult.reason || "unknown_error"}`;
  res.redirect(`/admin/split/${doc.id}?banner=${encodeURIComponent(banner)}`);
});

app.get("/admin/doc/:id", adminLimiter, requireAdmin, async (req, res) => {
  const doc = await loadSubmission(req.params.id);
  if (!doc) return res.status(404).send("Not found");
  res.type("application/json").send(submissionStore.serializeSubmission(doc));
});

app.use((req, res) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ ok: false, error: "Not found" });
  }
  return res.status(404).render("auth-message", {
    title: "Page not found",
    message: "That page is not available.",
    details: "Use the navigation or return to the app.",
    actionHref: isMarketingHost(req) ? "/" : baseUrl,
    actionLabel: "Go back",
    debugLink: null,
    supportEmail
  });
});

app.use((error, req, res, next) => {
  void next;
  console.error("Unhandled request error:", error.message || error);
  if (res.headersSent) return;
  if (req.path.startsWith("/api/")) {
    return res.status(500).json({ ok: false, error: "Unexpected server error" });
  }
  return res.status(500).render("auth-message", {
    title: "Server error",
    message: "Something went wrong while handling that request.",
    details: "The issue was logged. Try again or contact support if it continues.",
    actionHref: isMarketingHost(req) ? "/" : baseUrl,
    actionLabel: "Go back",
    debugLink: null,
    supportEmail
  });
});

if (require.main === module) {
  initializeRuntime()
    .then(() => {
      app.listen(PORT, HOST, () => console.log(`Split Sheet Studio running at ${baseUrl}`));
    })
    .catch((error) => {
      console.error("Startup failed:", error.message || error);
      process.exit(1);
    });
}

module.exports = app;
