// server/routes/dev-jwt.js
const express = require("express");
const { sign, verify } = require("../lib/jwt");

const router = express.Router();
const DEV_SECRET = process.env.JWT_DEV_SECRET || "dev-only-secret";

router.post("/sign", (req, res) => {
  const token = sign(req.body.payload ?? {}, DEV_SECRET, { expiresIn: 300 });
  res.json({ token });
});

router.post("/verify", (req, res) => {
  res.json(verify(req.body.token, DEV_SECRET));
});

module.exports = router;