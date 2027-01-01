// server/routes/dev-auth.js
const express = require("express");
const {
  issueAccessToken,
  verifyAccessToken,
  createTokenFamily,
  rotateRefreshToken,
  revokeFamilyByRefreshToken,
} = require("../lib/tokens");

function createDevAuthRouter(refreshCol) {
  const router = express.Router();
  const SECRET = process.env.JWT_DEV_SECRET || "dev-only-secret";

  // POST /dev/auth/login  { userId }
  router.post("/login", async (req, res) => {
    try {
      const userId = req.body && req.body.userId;
      if (!userId) {
        return res.status(400).json({ success: false, message: "userId is required" });
      }

      const { familyId, rawToken, expiresAt } = await createTokenFamily(refreshCol, userId);
      const accessToken = issueAccessToken(userId, SECRET);

      return res.json({
        success: true,
        accessToken,
        refreshToken: rawToken,
        familyId,
        refreshExpiresAt: expiresAt,
      });
    } catch (err) {
      console.error("/dev/auth/login ERROR:", err);
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  // POST /dev/auth/refresh  { refreshToken }
  router.post("/refresh", async (req, res) => {
    try {
      const refreshToken = req.body && req.body.refreshToken;
      if (!refreshToken) {
        return res.status(400).json({ success: false, message: "refreshToken is required" });
      }

      const result = await rotateRefreshToken(refreshCol, refreshToken);
      if (!result.ok) {
        return res.status(401).json({ success: false, reason: result.reason });
      }

      const accessToken = issueAccessToken(result.userId, SECRET);
      return res.json({
        success: true,
        accessToken,
        refreshToken: result.rawToken,
        familyId: result.familyId,
        refreshExpiresAt: result.expiresAt,
      });
    } catch (err) {
      console.error("/dev/auth/refresh ERROR:", err);
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  // POST /dev/auth/logout  { refreshToken }
  router.post("/logout", async (req, res) => {
    try {
      const refreshToken = req.body && req.body.refreshToken;
      if (!refreshToken) {
        return res.status(400).json({ success: false, message: "refreshToken is required" });
      }
      await revokeFamilyByRefreshToken(refreshCol, refreshToken);
      return res.json({ success: true });
    } catch (err) {
      console.error("/dev/auth/logout ERROR:", err);
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  // GET /dev/auth/me  (Authorization: Bearer <accessToken>)
  router.get("/me", (req, res) => {
    const auth = req.headers.authorization || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
    if (!token) {
      return res.status(401).json({ success: false, reason: "missing_token" });
    }
    const result = verifyAccessToken(token, SECRET);
    if (!result.valid) {
      return res.status(401).json({ success: false, reason: result.reason });
    }
    return res.json({ success: true, user: { id: result.payload.sub } });
  });

  return router;
}

module.exports = createDevAuthRouter;