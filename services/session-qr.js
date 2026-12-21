const crypto = require("crypto");
const QRCode = require("qrcode");
const { nanoid } = require("nanoid");
const { applyPresetToContributors } = require("./split-presets");

function sessionTokensEqual(leftValue, rightValue) {
  const left = Buffer.from(String(leftValue || ""));
  const right = Buffer.from(String(rightValue || ""));
  if (!left.length || left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function ensureSessionSignToken(payload = {}, { hoursFromNow, ttlHours = 168 } = {}) {
  const next = { ...payload };
  if (!next.sessionSignToken) {
    next.sessionSignToken = nanoid(28);
  }
  if (!next.sessionSignTokenExpiresAt && typeof hoursFromNow === "function") {
    next.sessionSignTokenExpiresAt = hoursFromNow(ttlHours);
  }
  return next;
}

function sessionSignUrl(doc, baseUrl) {
  const token = doc?.payload?.sessionSignToken;
  if (!doc?.id || !token) return "";
  return `${baseUrl}/split-sheet/qr/${encodeURIComponent(doc.id)}/${encodeURIComponent(token)}`;
}

async function buildQrDataUrl(url, options = {}) {
  if (!url) return "";
  return QRCode.toDataURL(String(url), {
    errorCorrectionLevel: "M",
    margin: 1,
    width: Number(options.width || 280),
    color: {
      dark: "#1a1410",
      light: "#ffffff"
    }
  });
}

async function buildQrPngBuffer(url, options = {}) {
  if (!url) return null;
  return QRCode.toBuffer(String(url), {
    type: "png",
    errorCorrectionLevel: "M",
    margin: 1,
    width: Number(options.width || 96),
    color: {
      dark: "#1a1410",
      light: "#ffffff"
    }
  });
}

function publicQrSlots(doc) {
  const contributors = Array.isArray(doc?.payload?.contributors) ? doc.payload.contributors : [];
  return contributors.map((contributor, index) => ({
    index,
    legalName: contributor.legalName || "",
    stageName: contributor.stageName || "",
    role: contributor.role || "",
    emailHint: maskEmail(contributor.email),
    signed: Boolean(contributor.signedAt),
    writerShare: Number(contributor.writerShare || 0),
    publisherShare: Number(contributor.publisherShare || 0),
    masterShare: Number(contributor.masterShare || 0)
  }));
}

function maskEmail(email) {
  const value = String(email || "").trim();
  const at = value.indexOf("@");
  if (at < 1) return "";
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${"*".repeat(Math.max(1, local.length - visible.length))}@${domain}`;
}

function findSessionSigner(doc, token) {
  if (!doc?.payload?.sessionSignToken || !token) return null;
  if (!sessionTokensEqual(doc.payload.sessionSignToken, token)) return null;
  return true;
}

function redistributeWithJoin(contributors, newContributor) {
  const next = [...contributors, newContributor];
  return applyPresetToContributors(next, "even", ["writerShare", "publisherShare", "masterShare"]);
}

module.exports = {
  buildQrDataUrl,
  buildQrPngBuffer,
  ensureSessionSignToken,
  findSessionSigner,
  maskEmail,
  publicQrSlots,
  redistributeWithJoin,
  sessionSignUrl,
  sessionTokensEqual
};
