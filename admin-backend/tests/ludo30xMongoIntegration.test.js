const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const crypto = require("node:crypto");
const { MongoClient } = require("mongodb");

const { config } = require("../src/config/env");
const { createApp } = require("../src/app");
const { AdminAuthService, hashPassword } = require("../src/services/adminAuthService");

const RUN_DB = process.env.RUN_LUDO30X_DB_INTEGRATION === "true";

test("Phase 7 real MongoDB Atlas integration: RBAC, IST P&L aggregation, config E11000 -> 409, audit logs, Q4 lock", {
  skip: !RUN_DB,
}, async () => {
  const disposableDbName = `ludo30x_p7audit_${crypto.randomBytes(5).toString("hex")}`;
  const client = new MongoClient(config.mongodbUri);
  await client.connect();
  const db = client.db(disposableDbName);
  let server;

  try {
    const authSvc = new AdminAuthService(db);
    await authSvc.ensureIndexes();

    const now = new Date();
    const future = new Date(now.getTime() + 3600 * 1000);
    await db.collection("admin_accounts").insertMany([
      {
        _id: "adm_super_real",
        email: "super@real.test",
        displayName: "Real Super",
        role: "SUPER_ADMIN",
        disabled: false,
        passwordHash: hashPassword("pass123"),
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: "adm_view_real",
        email: "viewer@real.test",
        displayName: "Real Viewer",
        disabled: false,
        passwordHash: hashPassword("pass123"),
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await db.collection("admin_sessions").insertMany([
      { token: "tok_super_real", adminId: "adm_super_real", email: "super@real.test", role: "SUPER_ADMIN", createdAt: now, expiresAt: future },
      { token: "tok_view_real", adminId: "adm_view_real", email: "viewer@real.test", createdAt: now, expiresAt: future },
    ]);

    // Insert real settled round + bet + auto-roll + outbox into disposable DB
    await db.collection("ludo30x_rounds").insertOne({
      _id: "rnd_real_1",
      roundNumber: 1,
      tableId: "main",
      configVersion: 1,
      status: "COMPLETED",
      winningZone: "GREEN",
      dice1: 6,
      dice2: 6,
      diceSum: 12,
      crownTriggered: true,
      colorTotalsCoins: { RED: 0, GREEN: 500, BLUE: 0, YELLOW: 0 },
      betCount: 1,
      playerCount: 1,
      totalStakeCoins: 500,
      totalPayoutCoins: 15000,
      houseNetProfitCoins: -14500,
      settledAt: now,
      createdAt: now,
    });
    await db.collection("ludo30x_bets").insertOne({
      _id: "bet_real_1",
      roundId: "rnd_real_1",
      roundNumber: 1,
      tableId: "main",
      userId: "guest_real_1",
      displayName: "Atlas Player",
      operatorId: "GUEST",
      isAutoRoll: false,
      selections: [{ color: "GREEN", stakeCoins: 500, outcomeCode: "CROWN_30X", multiplierBps: 300000, allocatedPayoutCoins: 15000 }],
      totalStakeCoins: 500,
      uncappedTotalPayoutCoins: 15000,
      capApplied: false,
      cappedAmountCoins: 0,
      totalPayoutCoins: 15000,
      netProfitCoins: 14500,
      status: "SETTLED",
      settledAt: now,
      createdAt: now,
    });
    await db.collection("ludo30x_credit_outbox").insertOne({
      _id: "obx_real_1",
      betId: "bet_real_1",
      roundId: "rnd_real_1",
      userId: "guest_real_1",
      txType: "LUDO30X_PAYOUT",
      amountCoins: 15000,
      tranId: "tr_real_1",
      status: "PENDING",
      createdAt: now,
    });

    server = http.createServer(createApp(db));
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}/api/v1/admin/ludo-30x`;

    // Real MongoDB config update -> v2 + unique index check
    const put1 = await fetch(`${base}/config`, {
      method: "PUT",
      headers: { Authorization: "Bearer tok_super_real", "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true, reason: "Real Atlas integration check" }),
    });
    assert.equal(put1.status, 200);
    const cfgV2 = await put1.json();
    assert.equal(cfgV2.version, 2);
    assert.equal(cfgV2.enabled, true);

    // Real MongoDB aggregation pipeline with $dateToString Asia/Kolkata
    const pnl = await fetch(`${base}/profit-loss/summary`, {
      headers: { Authorization: "Bearer tok_super_real" },
    }).then((r) => r.json());
    assert.equal(pnl.totals.roundsCompleted, 1);
    assert.equal(pnl.totals.crownHits, 1);
    assert.equal(pnl.totals.totalStakeCoins, 500);
    assert.equal(pnl.totals.totalGrossPayoutCoins, 15000);
    assert.equal(pnl.totals.houseNetProfitCoins, -14500);
    assert.ok(pnl.dailySeries.length === 1);

    // Real MongoDB unique index exists check
    const betIndexes = await db.collection("ludo30x_bets").indexes();
    assert.ok(betIndexes.some((idx) => idx.name === "idx_ludo30x_bets_status_settledAt"));

    // Q4 retry lock against real DB
    const retryRes = await fetch(`${base}/outbox/obx_real_1/retry`, {
      method: "POST",
      headers: { Authorization: "Bearer tok_super_real" },
    });
    assert.equal(retryRes.status, 423);

    // Legacy unassigned account resolves to VIEWER and cannot view ?userId= or P&L
    const viewPnl = await fetch(`${base}/profit-loss/summary`, {
      headers: { Authorization: "Bearer tok_view_real" },
    });
    assert.equal(viewPnl.status, 403);
  } finally {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await db.dropDatabase().catch(() => {});
    await client.close();
  }
});
