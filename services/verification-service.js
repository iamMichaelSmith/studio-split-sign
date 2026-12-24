const crypto = require("crypto");

function checksumForSubmission(row) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify({ id: row.id, payload: row.payload, createdAt: row.createdAt }))
    .digest("hex");
}

function verificationIdFor(doc) {
  const checksum = String(doc?.payload?.auditChecksum || checksumForSubmission(doc) || "").trim();
  if (!checksum) return String(doc?.id || "");
  return `${doc.id}-${checksum.slice(0, 12)}`;
}

function publicVerificationView(doc, { baseUrl = "", checksumMatch = null } = {}) {
  const payload = doc?.payload || {};
  const checksum = payload.auditChecksum || checksumForSubmission(doc);
  const signedAt = payload.completedAt || null;
  const contributors = Array.isArray(payload.contributors) ? payload.contributors : [];
  return {
    id: doc.id,
    verificationId: verificationIdFor({ ...doc, payload: { ...payload, auditChecksum: checksum } }),
    songTitle: String(payload.songTitle || "").trim() || "Untitled song",
    status: String(doc.status || "").trim() || "unknown",
    completed: String(doc.status || "").toLowerCase() === "completed",
    signedAt,
    signedAtLabel: signedAt || null,
    contributorCount: contributors.length,
    signedCount: contributors.filter((contributor) => contributor?.signedAt).length,
    documentHash: checksum,
    hashAlgorithm: "SHA-256",
    verificationUrl: `${baseUrl}/verify/split-sheet/${encodeURIComponent(doc.id)}`,
    authentic: checksumMatch == null ? true : Boolean(checksumMatch),
    checksumMatch
  };
}

function verificationUrlFor(doc, baseUrl) {
  return `${baseUrl}/verify/split-sheet/${encodeURIComponent(doc.id)}`;
}

module.exports = {
  checksumForSubmission,
  publicVerificationView,
  verificationIdFor,
  verificationUrlFor
};
