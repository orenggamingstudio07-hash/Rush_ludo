const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const crypto = require("node:crypto");
const { MongoClient } = require("mongodb");

const { config } = require("../src/config/env");
const { createApp } = require("../src/app");
const { AdminAuthService, hashPassword } = require("../src/services/adminAuthService");

const RUN_DB = process.env.RUN_LUDO30X_DB_INTEGRATION === "true";

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Number(sorted[idx].toFixed(2));
}

function summarizeLatencies(samplesMs) {
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    count: sorted.length,
    minMs: Number((sorted[0] ?? 0).toFixed(2)),
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    maxMs: Number((sorted[sorted.length - 1] ?? 0).toFixed(2)),
    avgMs: Number((sorted.length ? sum / sorted.length : 0).toFixed(2)),
  };
}

function matchSimple(doc, filter = {}) {
  for (const [k, cond] of Object.entries(filter)) {
    if (k === "$or") {
      if (!cond.some((sub) => matchSimple(doc, sub))) return false;
      continue;
    }
    const v = doc[k];
    if (cond && typeof cond === "object" && !Array.isArray(cond) && !(cond instanceof Date)) {
      if ("$ne" in cond && v === cond.$ne) return false;
      if ("$in" in cond && !cond.$in.includes(v)) return false;
      if ("$gt" in cond && !(new Date(v) > new Date(cond.$gt))) return false;
      if ("$gte" in cond && !(new Date(v) >= new Date(cond.$gte))) return false;
      if ("$lte" in cond && !(new Date(v) <= new Date(cond.$lte))) return false;
    } else if (v !== cond) {
      return false;
    }
  }
  return true;
}

function createSecMemoryDb() {
  const store = {
    admin_accounts: [],
    admin_sessions: [],
    ludo30x_configs: [],
    ludo30x_rounds: [],
    ludo30x_bets: [],
    ludo30x_auto_rolls: [],
    ludo30x_table_participants: [],
    ludo30x_credit_outbox: [],
    admin_audit_logs: [],
    matches: [],
    platform_settings: [],
  };

  return {
    store,
    collection(name) {
      if (!store[name]) store[name] = [];
      const arr = store[name];
      return {
        async createIndex() { return "ok"; },
        async insertOne(doc) {
          arr.push({ ...doc });
          return { insertedId: doc._id };
        },
        async findOne(filter = {}) {
          return arr.find((d) => matchSimple(d, filter)) ?? null;
        },
        find(filter = {}) {
          let rows = arr.filter((d) => matchSimple(d, filter));
          return {
            sort(spec) {
              const [[f, dir]] = Object.entries(spec);
              rows = [...rows].sort((a, b) => (dir < 0 ? (a[f] > b[f] ? -1 : 1) : (a[f] < b[f] ? -1 : 1)));
              return this;
            },
            skip(n) { rows = rows.slice(n); return this; },
            limit(n) { rows = rows.slice(0, n); return this; },
            async next() { return rows[0] ?? null; },
            async toArray() { return rows; },
          };
        },
        async countDocuments(filter = {}) {
          return arr.filter((d) => matchSimple(d, filter)).length;
        },
        async updateOne(filter, update) {
          const item = arr.find((d) => matchSimple(d, filter));
          if (item && update.$set) Object.assign(item, update.$set);
          return { modifiedCount: item ? 1 : 0 };
        },
        async updateMany(filter, update) {
          let n = 0;
          for (const item of arr) {
            if (matchSimple(item, filter) && update.$set) {
              Object.assign(item, update.$set);
              n += 1;
            }
          }
          return { modifiedCount: n };
        },
        async findOneAndUpdate(filter, update) {
          const item = arr.find((d) => matchSimple(d, filter));
          if (!item) return null;
          if (update.$set) Object.assign(item, update.$set);
          return { ...item };
        },
        aggregate() {
          return { async toArray() { return []; } };
        },
      };
    },
  };
}

test("Phase 8 Admin Security Hardening: NoSQL injection, size limits, proto-pollution, headers, rate limit, RBAC", async () => {
  const db = createSecMemoryDb();
  const now = new Date();
  const future = new Date(now.getTime() + 3600 * 1000);

  db.store.admin_accounts.push(
    {
      _id: "adm_super",
      email: "super@sec.test",
      displayName: "Sec Super",
      role: "SUPER_ADMIN",
      disabled: false,
      passwordHash: hashPassword("CorrectHorse1!"),
      createdAt: now,
      updatedAt: now,
    },
    {
      _id: "adm_ops",
      email: "ops@sec.test",
      displayName: "Sec Ops",
      role: "OPS",
      disabled: false,
      passwordHash: hashPassword("CorrectHorse1!"),
      createdAt: now,
      updatedAt: now,
    },
    {
      _id: "adm_fin",
      email: "fin@sec.test",
      displayName: "Sec Fin",
      role: "FINANCE",
      disabled: false,
      passwordHash: hashPassword("CorrectHorse1!"),
      createdAt: now,
      updatedAt: now,
    },
    {
      _id: "adm_view",
      email: "viewer@sec.test",
      displayName: "Sec Viewer",
      disabled: false,
      passwordHash: hashPassword("CorrectHorse1!"),
      createdAt: now,
      updatedAt: now,
    },
  );
  db.store.admin_sessions.push(
    { token: "tok_super", adminId: "adm_super", email: "super@sec.test", role: "SUPER_ADMIN", createdAt: now, expiresAt: future },
    { token: "tok_ops", adminId: "adm_ops", email: "ops@sec.test", role: "OPS", createdAt: now, expiresAt: future },
    { token: "tok_fin", adminId: "adm_fin", email: "fin@sec.test", role: "FINANCE", createdAt: now, expiresAt: future },
    { token: "tok_view", adminId: "adm_view", email: "viewer@sec.test", createdAt: now, expiresAt: future },
  );
  db.store.ludo30x_rounds.push({
    _id: "rnd_sec_1",
    roundNumber: 1,
    tableId: "main",
    status: "COMPLETED",
    winningZone: "RED",
    dice1: 6,
    dice2: 6,
    diceSum: 12,
    crownTriggered: true,
    totalStakeCoins: 100,
    totalPayoutCoins: 3000,
    houseNetProfitCoins: -2900,
    createdAt: now,
  });

  const server = http.createServer(createApp(db));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const root = `http://127.0.0.1:${port}`;
  const adminBase = `${root}/api/v1/admin/ludo-30x`;

  try {
    // 1. Security Headers & x-powered-by removed
    const liveRes = await fetch(`${adminBase}/live`, {
      headers: { Authorization: "Bearer tok_super" },
    });
    assert.equal(liveRes.status, 200);
    assert.equal(liveRes.headers.get("x-powered-by"), null);
    assert.equal(liveRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(liveRes.headers.get("x-frame-options"), "DENY");
    assert.equal(liveRes.headers.get("referrer-policy"), "no-referrer");
    assert.equal(liveRes.headers.get("cache-control"), "no-store");

    // 2. Literal null/undefined bearer tokens & invalid auth rejected cleanly (401)
    for (const badAuth of ["", "Bearer null", "Bearer undefined", "Bearer bogus_tok"]) {
      const r = await fetch(`${adminBase}/config`, {
        headers: badAuth ? { Authorization: badAuth } : {},
      });
      assert.equal(r.status, 401);
    }

    // 3. NoSQL injection attempt in login & query string cannot bypass auth or execute query objects
    const nosqlLogin = await fetch(`${root}/api/v1/admin/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: { $ne: "" }, password: { $gt: "" } }),
    });
    assert.equal(nosqlLogin.status, 400);

    const nosqlFilter = await fetch(`${adminBase}/rounds?roundId[$ne]=rnd_sec_1&status[$ne]=VOIDED`, {
      headers: { Authorization: "Bearer tok_super" },
    });
    // Express 5 simple query parser ignores bracketed `$ne` operators completely (never builds Mongo $ne);
    // explicit array injection `?status=VOIDED&status=COMPLETED` stringifies cleanly or fails exact string match.
    assert.equal(nosqlFilter.status, 200);
    const arrayInjection = await fetch(`${adminBase}/rounds?status=VOIDED&status=NONE`, {
      headers: { Authorization: "Bearer tok_super" },
    });
    assert.equal(arrayInjection.status, 200);
    const arrayBody = await arrayInjection.json();
    assert.equal(arrayBody.data.length, 0);

    // 4. Oversized payload (> 32kb) returns 413
    const hugeReason = "x".repeat(40_000);
    const oversizedRes = await fetch(`${adminBase}/config`, {
      method: "PUT",
      headers: { Authorization: "Bearer tok_super", "Content-Type": "application/json" },
      body: JSON.stringify({ reason: hugeReason }),
    });
    assert.equal(oversizedRes.status, 413);

    // 5. Prototype pollution JSON body does not mutate Object.prototype
    const protoRes = await fetch(`${adminBase}/config`, {
      method: "PUT",
      headers: { Authorization: "Bearer tok_super", "Content-Type": "application/json" },
      body: '{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"reason":"Proto pollution test"}',
    });
    assert.equal(protoRes.status, 200);
    assert.equal(({}).polluted, undefined);

    // 6. RBAC cross-matrix enforcement
    assert.equal((await fetch(`${adminBase}/profit-loss/summary`, { headers: { Authorization: "Bearer tok_view" } })).status, 403);
    assert.equal((await fetch(`${adminBase}/audit-logs`, { headers: { Authorization: "Bearer tok_view" } })).status, 403);
    assert.equal((await fetch(`${adminBase}/outbox`, { headers: { Authorization: "Bearer tok_view" } })).status, 403);
    assert.equal((await fetch(`${adminBase}/reports/export`, { headers: { Authorization: "Bearer tok_ops" } })).status, 403);
    assert.equal((await fetch(`${adminBase}/config`, { method: "PUT", headers: { Authorization: "Bearer tok_fin", "Content-Type": "application/json" }, body: JSON.stringify({ reason: "Nope" }) })).status, 403);
    assert.equal((await fetch(`${adminBase}/outbox/obx1/retry`, { method: "POST", headers: { Authorization: "Bearer tok_fin" } })).status, 403);

    // 7. Login brute-force rate limiter triggers 429 on 16th attempt (already used 1 above -> 14 more + 16th triggers 429)
    let got429 = false;
    for (let i = 0; i < 16; i += 1) {
      const attempt = await fetch(`${root}/api/v1/admin/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "super@sec.test", password: "wrong" }),
      });
      if (attempt.status === 429) {
        got429 = true;
        break;
      }
    }
    assert.equal(got429, true);

    // 8. Legacy traditional Ludo endpoints removed (404 NOT_FOUND), LUDO 30X live stays 200
    const removedRounds = await fetch(`${root}/api/v1/rounds/ludo`);
    assert.equal(removedRounds.status, 404);
    const removedSettings = await fetch(`${root}/api/v1/admin/settings`, {
      headers: { Authorization: "Bearer tok_super" },
    });
    assert.equal(removedSettings.status, 404);
    const activeLudo30x = await fetch(`${adminBase}/live`, {
      headers: { Authorization: "Bearer tok_super" },
    });
    assert.equal(activeLudo30x.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Phase 8 Real MongoDB Atlas Performance & Reporting Load Benchmark (500 rounds, 2000 bets)", {
  skip: !RUN_DB,
}, async () => {
  const disposableDbName = `ludo30x_p8admin_${crypto.randomBytes(5).toString("hex")}`;
  const client = new MongoClient(config.mongodbUri);
  await client.connect();
  const db = client.db(disposableDbName);
  let server;

  try {
    const authSvc = new AdminAuthService(db);
    await authSvc.ensureIndexes();

    const now = new Date();
    const future = new Date(now.getTime() + 3600 * 1000);
    await db.collection("admin_accounts").insertOne({
      _id: "adm_perf",
      email: "perf@rushludo.test",
      displayName: "Perf Super",
      role: "SUPER_ADMIN",
      disabled: false,
      passwordHash: hashPassword("pass123"),
      createdAt: now,
      updatedAt: now,
    });
    await db.collection("admin_sessions").insertOne({
      token: "tok_perf",
      adminId: "adm_perf",
      email: "perf@rushludo.test",
      role: "SUPER_ADMIN",
      createdAt: now,
      expiresAt: future,
    });

    const roundDocs = [];
    const betDocs = [];
    const zones = ["RED", "GREEN", "BLUE", "YELLOW"];
    for (let r = 1; r <= 500; r += 1) {
      const settledAt = new Date(now.getTime() - (r % 5) * 86_400_000 - r * 1000);
      const isCrown = r % 36 === 0;
      const winZone = zones[r % 4];
      const roundId = `rnd_perf_${r}`;
      roundDocs.push({
        _id: roundId,
        roundNumber: r,
        tableId: "main",
        configVersion: 1,
        status: "COMPLETED",
        winningZone: winZone,
        dice1: isCrown ? 6 : ((r % 6) + 1),
        dice2: isCrown ? 6 : (((r + 1) % 6) + 1),
        diceSum: isCrown ? 12 : ((r % 6) + ((r + 1) % 6) + 2),
        crownTriggered: isCrown,
        colorTotalsCoins: { RED: 400, GREEN: 400, BLUE: 400, YELLOW: 400 },
        betCount: 4,
        playerCount: 4,
        totalStakeCoins: 1600,
        totalPayoutCoins: isCrown ? 12000 : 1400,
        houseNetProfitCoins: isCrown ? -10400 : 200,
        settledAt,
        createdAt: settledAt,
      });

      for (let b = 0; b < 4; b += 1) {
        const stake = 400;
        const payout = isCrown ? 3000 : 350;
        betDocs.push({
          _id: `bet_perf_${r}_${b}`,
          roundId,
          roundNumber: r,
          tableId: "main",
          userId: `guest_perf_${b}`,
          // Include dangerous spreadsheet formula string on bet #1 to verify bulk CSV sanitization
          displayName: r === 1 && b === 0 ? "=CMD|'/C calc'!A0" : `Guest_${b}`,
          operatorId: b % 2 === 0 ? "GUEST" : "OP_ALPHA",
          isAutoRoll: b === 3,
          selections: [{ color: zones[b], stakeCoins: stake, outcomeCode: "DIRECT_1_1X", multiplierBps: 11000, allocatedPayoutCoins: payout }],
          totalStakeCoins: stake,
          uncappedTotalPayoutCoins: payout,
          capApplied: false,
          cappedAmountCoins: 0,
          totalPayoutCoins: payout,
          netProfitCoins: payout - stake,
          status: "SETTLED",
          settledAt,
          createdAt: settledAt,
        });
      }
    }

    await db.collection("ludo30x_rounds").insertMany(roundDocs, { ordered: false });
    await db.collection("ludo30x_bets").insertMany(betDocs, { ordered: false });

    server = http.createServer(createApp(db));
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}/api/v1/admin/ludo-30x`;
    const headers = { Authorization: "Bearer tok_perf" };

    async function benchmarkEndpoint(name, path, roundsCount = 20, concurrency = 5) {
      const samples = [];
      for (let batch = 0; batch < roundsCount / concurrency; batch += 1) {
        await Promise.all(
          Array.from({ length: concurrency }, async () => {
            const t0 = performance.now();
            const res = await fetch(`${base}${path}`, { headers });
            assert.equal(res.status, 200);
            await res.text();
            samples.push(performance.now() - t0);
          }),
        );
      }
      const stats = summarizeLatencies(samples);
      console.log(`[PHASE8-ADMIN-PERF] ${name}: ${JSON.stringify(stats)}`);
      return stats;
    }

    // Warm-up 1 call before timed runs
    await fetch(`${base}/profit-loss/summary`, { headers });

    const liveStats = await benchmarkEndpoint("GET /live", "/live", 25, 5);
    const roundsStats = await benchmarkEndpoint("GET /rounds", "/rounds?page=1&limit=25", 25, 5);
    const pnlStats = await benchmarkEndpoint("GET /profit-loss/summary (2k bets IST agg)", "/profit-loss/summary", 20, 5);
    const csvStats = await benchmarkEndpoint("GET /reports/export?type=bets (2k rows CSV)", "/reports/export?type=bets", 10, 2);

    assert.ok(liveStats.p95Ms < 2000, `Expected GET /live p95 < 2000ms, got ${liveStats.p95Ms}`);
    assert.ok(roundsStats.p95Ms < 2000, `Expected GET /rounds p95 < 2000ms, got ${roundsStats.p95Ms}`);
    assert.ok(pnlStats.p95Ms < 3000, `Expected P&L p95 < 3000ms, got ${pnlStats.p95Ms}`);
    assert.ok(csvStats.p95Ms < 4000, `Expected CSV export p95 < 4000ms, got ${csvStats.p95Ms}`);

    // Verify formula injection sanitized inside 2,000-row CSV export
    const csvText = await fetch(`${base}/reports/export?type=bets`, { headers }).then((r) => r.text());
    assert.match(csvText, /'=CMD\|/);
  } finally {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await db.dropDatabase().catch(() => {});
    await client.close();
  }
});
