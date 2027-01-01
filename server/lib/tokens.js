// server/lib/tokens.js
const crypto = require("crypto");
const { sign, verify } = require("./jwt");

const ACCESS_EXPIRES_IN = 15 * 60; // 15 minutes in seconds
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function hashRefreshToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function generateRefreshToken() {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  return {
    rawToken,
    tokenHash: hashRefreshToken(rawToken),
    expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
  };
}

function issueAccessToken(userId, secret) {
  return sign({ sub: String(userId), type: "access" }, secret, {
    expiresIn: ACCESS_EXPIRES_IN,
  });
}

function verifyAccessToken(token, secret) {
  const result = verify(token, secret);
  if (!result.valid) return result;
  if (result.payload.type !== "access") {
    return { valid: false, reason: "invalid_token_type" };
  }
  return result;
}

async function createTokenFamily(refreshCol, userId) {
  const familyId = crypto.randomUUID();
  const { rawToken, tokenHash, expiresAt } = generateRefreshToken();

  await refreshCol.insertOne({
    tokenHash,
    familyId,
    userId: String(userId),
    used: false,
    revoked: false,
    createdAt: new Date(),
    expiresAt,
  });

  return { familyId, rawToken, expiresAt };
}

async function rotateRefreshToken(refreshCol, rawToken) {
  const tokenHash = hashRefreshToken(rawToken);
  const now = new Date();

  // Atomic find-and-mark-used: prevents two concurrent requests from both
  // succeeding with the same refresh token.
  const existing = await refreshCol.findOneAndUpdate(
    { tokenHash, used: false, revoked: false },
    { $set: { used: true, usedAt: now } },
    { returnDocument: "before" }
  );

  if (!existing) {
    // Either token doesn't exist, is expired, was revoked, or was ALREADY USED.
    // Check if it's a reuse attack.
    const reused = await refreshCol.findOne({ tokenHash });
    if (reused && reused.used) {
      await refreshCol.updateMany(
        { familyId: reused.familyId },
        { $set: { revoked: true, revokedAt: now } }
      );
      return { ok: false, reason: "refresh_token_reused_family_revoked", familyRevoked: true };
    }
    return { ok: false, reason: "invalid_or_revoked_refresh_token", familyRevoked: false };
  }

  if (existing.revoked) {
    return { ok: false, reason: "family_revoked", familyRevoked: true };
  }
  if (existing.expiresAt && now >= new Date(existing.expiresAt)) {
    return { ok: false, reason: "refresh_token_expired", familyRevoked: false };
  }

  const { rawToken: newRaw, tokenHash: newHash, expiresAt } = generateRefreshToken();

  await refreshCol.insertOne({
    tokenHash: newHash,
    familyId: existing.familyId,
    userId: existing.userId,
    used: false,
    revoked: false,
    createdAt: now,
    expiresAt,
  });

  return {
    ok: true,
    familyId: existing.familyId,
    userId: existing.userId,
    rawToken: newRaw,
    expiresAt,
  };
}

async function revokeFamilyByRefreshToken(refreshCol, rawToken) {
  const tokenHash = hashRefreshToken(rawToken);
  const doc = await refreshCol.findOne({ tokenHash });
  if (!doc) return false;
  await refreshCol.updateMany(
    { familyId: doc.familyId },
    { $set: { revoked: true, revokedAt: new Date() } }
  );
  return true;
}

module.exports = {
  ACCESS_EXPIRES_IN,
  REFRESH_TTL_MS,
  hashRefreshToken,
  generateRefreshToken,
  issueAccessToken,
  verifyAccessToken,
  createTokenFamily,
  rotateRefreshToken,
  revokeFamilyByRefreshToken,
};