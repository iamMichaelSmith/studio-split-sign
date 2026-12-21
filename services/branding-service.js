const fs = require("fs");
const path = require("path");

const ALLOWED_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/svg+xml"
]);

const EXT_BY_MIME = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/svg+xml": ".svg"
};

const MAX_LOGO_BYTES = 512 * 1024;

function detectMimeFromBuffer(buffer) {
  if (!buffer || buffer.length < 4) return "";
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return "image/png";
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  const head = buffer.slice(0, Math.min(256, buffer.length)).toString("utf8").trim().toLowerCase();
  if (head.startsWith("<?xml") || head.startsWith("<svg")) return "image/svg+xml";
  return "";
}

function sanitizeSvg(content) {
  return String(content || "")
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?>[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(['"]).*?\1/gi, "")
    .replace(/javascript:/gi, "");
}

function createBrandingService({ dataDir, authService }) {
  const brandingDir = path.join(dataDir, "branding");
  fs.mkdirSync(brandingDir, { recursive: true });

  function logoPathFor(userId, extension) {
    return path.join(brandingDir, `${userId}${extension}`);
  }

  async function getLogoMeta(user) {
    if (!user?.studioLogoPath) return null;
    const absolute = path.isAbsolute(user.studioLogoPath)
      ? user.studioLogoPath
      : path.join(dataDir, user.studioLogoPath);
    if (!fs.existsSync(absolute)) return null;
    return {
      path: absolute,
      relativePath: path.relative(dataDir, absolute).replace(/\\/g, "/"),
      mimeType: user.studioLogoMime || "",
      updatedAt: user.studioLogoUpdatedAt || null
    };
  }

  async function saveStudioLogo(user, { buffer, mimeType, originalName = "" }) {
    if (!user?.id) throw new Error("User required");
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      const error = new Error("Logo file is required.");
      error.statusCode = 400;
      throw error;
    }
    if (buffer.length > MAX_LOGO_BYTES) {
      const error = new Error("Logo must be 512KB or smaller.");
      error.statusCode = 400;
      throw error;
    }

    const detected = detectMimeFromBuffer(buffer) || String(mimeType || "").toLowerCase();
    const normalizedMime = detected === "image/jpg" ? "image/jpeg" : detected;
    if (!ALLOWED_MIME.has(normalizedMime)) {
      const error = new Error("Logo must be a PNG, JPG, or SVG file.");
      error.statusCode = 400;
      throw error;
    }

    let payload = buffer;
    if (normalizedMime === "image/svg+xml") {
      payload = Buffer.from(sanitizeSvg(buffer.toString("utf8")), "utf8");
    }

    const extension = EXT_BY_MIME[normalizedMime] || path.extname(String(originalName || "")).toLowerCase() || ".png";
    const relativePath = path.join("branding", `${user.id}${extension}`).replace(/\\/g, "/");
    const absolute = path.join(dataDir, relativePath);

    // Remove previous logo variants for this user.
    for (const ext of [".png", ".jpg", ".jpeg", ".svg"]) {
      const prior = logoPathFor(user.id, ext);
      if (prior !== absolute && fs.existsSync(prior)) {
        try { fs.unlinkSync(prior); } catch {}
      }
    }

    fs.writeFileSync(absolute, payload);
    const updated = await authService.updateStudioLogo(user.id, {
      studioLogoPath: relativePath,
      studioLogoMime: normalizedMime,
      studioLogoUpdatedAt: new Date().toISOString()
    });
    return updated;
  }

  async function clearStudioLogo(user) {
    if (!user?.id) return null;
    for (const ext of [".png", ".jpg", ".jpeg", ".svg"]) {
      const prior = logoPathFor(user.id, ext);
      if (fs.existsSync(prior)) {
        try { fs.unlinkSync(prior); } catch {}
      }
    }
    return authService.updateStudioLogo(user.id, {
      studioLogoPath: null,
      studioLogoMime: null,
      studioLogoUpdatedAt: null
    });
  }

  return {
    MAX_LOGO_BYTES,
    ALLOWED_MIME,
    getLogoMeta,
    saveStudioLogo,
    clearStudioLogo,
    detectMimeFromBuffer
  };
}

module.exports = {
  createBrandingService,
  MAX_LOGO_BYTES,
  ALLOWED_MIME
};
