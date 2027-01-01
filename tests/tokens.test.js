// tests/tokens.test.js
const {
  hashRefreshToken,
  generateRefreshToken,
  rotateRefreshToken,
} = require("../server/lib/tokens");

// Tiny in-memory mock of the MongoDB collection methods we use
function makeMockRefreshCol() {
  let docs = [];
  let id = 0;

  return {
    _docs: () => docs,
    async insertOne(doc) {
      const _id = ++id;
      docs.push({ _id, ...doc });
      return { insertedId: _id };
    },
    async findOne(query) {
      return docs.find((d) => matches(d, query)) || null;
    },
    async findOneAndUpdate(query, update) {
      const doc = docs.find((d) => matches(d, query));
      if (!doc) return null;
      const before = { ...doc };
      Object.assign(doc, update.$set || {});
      return before;
    },
    async updateMany(query, update) {
      let count = 0;
      for (const d of docs) {
        if (matches(d, query)) {
          Object.assign(d, update.$set || {});
          count++;
        }
      }
      return { modifiedCount: count };
    },
  };
}

function matches(doc, query) {
  return Object.keys(query).every((k) => doc[k] === query[k]);
}

describe("refresh token rotation", () => {
  test("rotates a valid token and issues a new one in the same family", async () => {
    const col = makeMockRefreshCol();
    const { rawToken, tokenHash, expiresAt } = generateRefreshToken();

    await col.insertOne({
      tokenHash,
      familyId: "fam-1",
      userId: "user-1",
      used: false,
      revoked: false,
      expiresAt,
    });

    const result = await rotateRefreshToken(col, rawToken);
    expect(result.ok).toBe(true);
    expect(result.familyId).toBe("fam-1");
    expect(result.userId).toBe("user-1");
    expect(result.rawToken).not.toBe(rawToken);
    expect(col._docs().length).toBe(2);
  });

  test("detects reuse of an already-used token and revokes the whole family", async () => {
    const col = makeMockRefreshCol();
    const { rawToken, tokenHash, expiresAt } = generateRefreshToken();

    await col.insertOne({
      tokenHash,
      familyId: "fam-reuse",
      userId: "user-1",
      used: false,
      revoked: false,
      expiresAt,
    });

    // First use → succeeds
    const first = await rotateRefreshToken(col, rawToken);
    expect(first.ok).toBe(true);

    // Replay the same old token → triggers reuse detection
    const replay = await rotateRefreshToken(col, rawToken);
    expect(replay.ok).toBe(false);
    expect(replay.reason).toBe("refresh_token_reused_family_revoked");
    expect(replay.familyRevoked).toBe(true);

    // Every token in the family should now be revoked
    const familyDocs = col._docs().filter((d) => d.familyId === "fam-reuse");
    expect(familyDocs.every((d) => d.revoked === true)).toBe(true);
  });

  test("rejects an unknown token", async () => {
    const col = makeMockRefreshCol();
    const result = await rotateRefreshToken(col, "totally-fake-token");
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("invalid_or_revoked_refresh_token");
  });

  test("hashRefreshToken is deterministic and does not store raw", () => {
    const { rawToken, tokenHash } = generateRefreshToken();
    expect(hashRefreshToken(rawToken)).toBe(tokenHash);
    expect(tokenHash).not.toBe(rawToken);
  });
});