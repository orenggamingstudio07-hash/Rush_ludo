const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

const { createApp } = require("../src/app");
const { hashPassword } = require("../src/services/adminAuthService");
const { sanitizeCsvCell } = require("../src/services/ludo30x/ludo30xProfitLossService");
const { calculateMaxTableLiability } = require("../src/services/ludo30x/ludo30xRoundsService");
const { CANONICAL_MULTIPLIERS_BPS, Ludo30xConfigService } = require("../src/services/ludo30x/ludo30xConfigService");

function matchFilter(doc, filter = {}) {
  for (const [key, cond] of Object.entries(filter)) {
    if (key === "$or") {
      if (!cond.some((sub) => matchFilter(doc, sub))) return false;
      continue;
    }
    const val = doc[key];
    if (cond && typeof cond === "object" && !Array.isArray(cond) && !(cond instanceof Date)) {
      if ("$ne" in cond && val === cond.$ne) return false;
      if ("$gt" in cond && !(new Date(val) > new Date(cond.$gt))) return false;
      if ("$gte" in cond && !(new Date(val) >= new Date(cond.$gte))) return false;
      if ("$lte" in cond && !(new Date(val) <= new Date(cond.$lte))) return false;
      if ("$in" in cond && !cond.$in.includes(val)) return false;
      if ("$exists" in cond && (cond.$exists ? val === undefined : val !== undefined)) return false;
    } else if (val !== cond) {
      return false;
    }
  }
  return true;
}

function createCursor(rows) {
  let items = [...rows];
  return {
    sort(spec) {
      const [[field, dir]] = Object.entries(spec);
      items.sort((a, b) => {
        const av = a[field] instanceof Date ? a[field].getTime() : a[field];
        const bv = b[field] instanceof Date ? b[field].getTime() : b[field];
        if (av === bv) return 0;
        return dir < 0 ? (av > bv ? -1 : 1) : (av < bv ? -1 : 1);
      });
      return this;
    },
    skip(n) {
      items = items.slice(n);
      return this;
    },
    limit(n) {
      items = items.slice(0, n);
      return this;
    },
    async next() {
      return items[0] ?? null;
    },
    async toArray() {
      return items;
    },
  };
}

function createInMemoryDatabase(initial = {}) {
  const store = {
    admin_accounts: initial.admin_accounts || [],
    admin_sessions: initial.admin_sessions || [],
    ludo30x_configs: initial.ludo30x_configs || [],
    ludo30x_rounds: initial.ludo30x_rounds || [],
    ludo30x_bets: initial.ludo30x_bets || [],
    ludo30x_auto_rolls: initial.ludo30x_auto_rolls || [],
    ludo30x_table_participants: initial.ludo30x_table_participants || [],
    ludo30x_credit_outbox: initial.ludo30x_credit_outbox || [],
    admin_audit_logs: initial.admin_audit_logs || [],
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
        async findOne(filter) {
          return arr.find((d) => matchFilter(d, filter)) ?? null;
        },
        find(filter = {}) {
          return createCursor(arr.filter((d) => matchFilter(d, filter)));
        },
        async countDocuments(filter = {}) {
          return arr.filter((d) => matchFilter(d, filter)).length;
        },
        async updateOne(filter, update) {
          const item = arr.find((d) => matchFilter(d, filter));
          if (item && update.$set) Object.assign(item, update.$set);
          return { modifiedCount: item ? 1 : 0 };
        },
        async updateMany(filter, update) {
          let count = 0;
          for (const item of arr) {
            if (matchFilter(item, filter)) {
              if (update.$set) Object.assign(item, update.$set);
              count += 1;
            }
          }
          return { modifiedCount: count };
        },
        async findOneAndUpdate(filter, update) {
          const item = arr.find((d) => matchFilter(d, filter));
          if (!item) return null;
          if (update.$set) Object.assign(item, update.$set);
          return { ...item };
        },
        async deleteOne(filter) {
          const idx = arr.findIndex((d) => matchFilter(d, filter));
          if (idx >= 0) arr.splice(idx, 1);
          return { deletedCount: idx >= 0 ? 1 : 0 };
        },
        aggregate(pipeline) {
          // Minimal deterministic aggregation mock for P&L summary integration test
          const matchStage = pipeline.find((s) => s.$match)?.$match || {};
          const matched = arr.filter((d) => matchFilter(d, matchStage));
          return {
            async toArray() {
              if (name === "ludo30x_rounds") {
                return [{
                  _id: null,
                  roundsCompleted: matched.filter((r) => r.status === "COMPLETED").length,
                  roundsVoided: matched.filter((r) => r.status === "VOIDED").length,
                  crownHits: matched.filter((r) => r.crownTriggered === true).length,
                }];
              }
              if (name === "ludo30x_bets") {
                const isDaily = Boolean(pipeline.find((s) => s.$group?._id?.$dateToString));
                if (isDaily) {
                  return [{
                    _id: "2026-12-30",
                    betsCount: matched.length,
                    totalStakeCoins: matched.filter((b) => b.status === "SETTLED").reduce((s, b) => s + b.totalStakeCoins, 0),
                    totalGrossPayoutCoins: matched.filter((b) => b.status === "SETTLED").reduce((s, b) => s + b.totalPayoutCoins, 0),
                  }];
                }
                return [{
                  _id: "GUEST",
                  totalBets: matched.length,
                  settledBets: matched.filter((b) => b.status === "SETTLED").length,
                  totalStakeCoins: matched.filter((b) => b.status === "SETTLED").reduce((s, b) => s + b.totalStakeCoins, 0),
                  totalGrossPayoutCoins: matched.filter((b) => b.status === "SETTLED").reduce((s, b) => s + b.totalPayoutCoins, 0),
                  cappedBetsCount: matched.filter((b) => b.capApplied).length,
                  totalCappedReductionCoins: matched.reduce((s, b) => s + (b.cappedAmountCoins || 0), 0),
                  voidRefundedCoins: matched.filter((b) => b.status === "VOID_REFUNDED").reduce((s, b) => s + b.totalStakeCoins, 0),
                }];
              }
              return [];
            },
          };
        },
      };
    },
  };
}

test("CSV sanitizer neutralizes spreadsheet formula injection and liability math matches Model 1", () => {
  assert.equal(sanitizeCsvCell("=CMD|'/C calc'!A0"), "'=CMD|'/C calc'!A0");
  assert.equal(sanitizeCsvCell("+1+2"), "'+1+2");
  assert.equal(sanitizeCsvCell("-500"), "'-500");
  assert.equal(sanitizeCsvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(sanitizeCsvCell("Normal Player"), "Normal Player");

  // RED=1000, GREEN=500, BLUE=200, YELLOW=0 -> worst winning zone RED: 1000*30 + 500*2 + 200*2 = 31,400
  const liability = calculateMaxTableLiability(
    { RED: 1000, GREEN: 500, BLUE: 200, YELLOW: 0 },
    CANONICAL_MULTIPLIERS_BPS,
  );
  assert.equal(liability.worstCaseWinningZone, "RED");
  assert.equal(liability.worstCaseLiabilityCoins, 31400);
});

test("RBAC matrix, config versioning audit, P&L CSV, Auto Roll stop, and Q4 423 lock work end-to-end", async () => {
  const future = new Date(Date.now() + 3600 * 1000);
  const now = new Date("2026-12-30T10:00:00Z");

  const db = createInMemoryDatabase({
    admin_accounts: [
      { _id: "adm_super", email: "super@rush.test", displayName: "Super", role: "SUPER_ADMIN", disabled: false, passwordHash: hashPassword("pw123") },
      { _id: "adm_ops", email: "ops@rush.test", displayName: "Ops", role: "OPS", disabled: false, passwordHash: hashPassword("pw123") },
      { _id: "adm_fin", email: "fin@rush.test", displayName: "Finance", role: "FINANCE", disabled: false, passwordHash: hashPassword("pw123") },
      { _id: "adm_view", email: "view@rush.test", displayName: "Viewer", disabled: false, passwordHash: hashPassword("pw123") }, // legacy unassigned defaults to VIEWER
      { _id: "adm_off", email: "off@rush.test", displayName: "Off", role: "OPS", disabled: true, passwordHash: hashPassword("pw123") },
    ],
    admin_sessions: [
      { token: "tok_super", adminId: "adm_super", email: "super@rush.test", expiresAt: future },
      { token: "tok_ops", adminId: "adm_ops", email: "ops@rush.test", expiresAt: future },
      { token: "tok_fin", adminId: "adm_fin", email: "fin@rush.test", expiresAt: future },
      { token: "tok_view", adminId: "adm_view", email: "view@rush.test", expiresAt: future },
      { token: "tok_off", adminId: "adm_off", email: "off@rush.test", expiresAt: future },
    ],
    ludo30x_rounds: [
      {
        _id: "rnd_1",
        roundNumber: 1,
        tableId: "main",
        configVersion: 1,
        status: "COMPLETED",
        winningZone: "RED",
        dice1: 6,
        dice2: 6,
        diceSum: 12,
        crownTriggered: true,
        colorTotalsCoins: { RED: 100, GREEN: 0, BLUE: 0, YELLOW: 0 },
        betCount: 1,
        playerCount: 1,
        totalStakeCoins: 100,
        totalPayoutCoins: 3000,
        houseNetProfitCoins: -2900,
        settledAt: now,
        createdAt: now,
      },
    ],
    ludo30x_bets: [
      {
        _id: "bet_1",
        roundId: "rnd_1",
        roundNumber: 1,
        tableId: "main",
        userId: "guest_abc",
        displayName: "=MaliciousName",
        operatorId: "GUEST",
        isAutoRoll: false,
        selections: [{ color: "RED", stakeCoins: 100, outcomeCode: "CROWN_30X", multiplierBps: 300000, allocatedPayoutCoins: 3000 }],
        totalStakeCoins: 100,
        uncappedTotalPayoutCoins: 3000,
        capApplied: false,
        cappedAmountCoins: 0,
        totalPayoutCoins: 3000,
        netProfitCoins: 2900,
        status: "SETTLED",
        createdAt: now,
        settledAt: now,
      },
    ],
    ludo30x_auto_rolls: [
      {
        _id: "ar_1",
        tableId: "main",
        userId: "guest_abc",
        selections: [{ color: "RED", stakeCoins: 100 }],
        remainingRounds: 5,
        executedRounds: 0,
        status: "ACTIVE",
        updatedAt: now,
      },
    ],
    ludo30x_credit_outbox: [
      { _id: "obx_1", betId: "bet_1", roundId: "rnd_1", userId: "guest_abc", txType: "LUDO30X_PAYOUT", amountCoins: 3000, tranId: "tr_1", status: "PENDING" },
    ],
  });

  const server = http.createServer(createApp(db));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api/v1/admin`;

  try {
    // Disabled admin session rejected with 401
    const disabledRes = await fetch(`${baseUrl}/ludo-30x/config`, {
      headers: { Authorization: "Bearer tok_off" },
    });
    assert.equal(disabledRes.status, 401);

    // Unassigned role resolves conservatively to VIEWER & is blocked from P&L / config mutation / audit logs
    const meView = await fetch(`${baseUrl}/auth/me`, { headers: { Authorization: "Bearer tok_view" } }).then((r) => r.json());
    assert.equal(meView.admin.role, "VIEWER");
    const viewPnl = await fetch(`${baseUrl}/ludo-30x/profit-loss/summary`, { headers: { Authorization: "Bearer tok_view" } });
    assert.equal(viewPnl.status, 403);

    // FINANCE cannot edit config (403), but CAN inspect P&L & export sanitized CSV
    const finPut = await fetch(`${baseUrl}/ludo-30x/config`, {
      method: "PUT",
      headers: { Authorization: "Bearer tok_fin", "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true, reason: "Unauthorized test" }),
    });
    assert.equal(finPut.status, 403);

    const finPnl = await fetch(`${baseUrl}/ludo-30x/profit-loss/summary`, {
      headers: { Authorization: "Bearer tok_fin" },
    }).then((r) => r.json());
    assert.equal(finPnl.totals.totalStakeCoins, 100);
    assert.equal(finPnl.totals.totalGrossPayoutCoins, 3000);
    assert.equal(finPnl.totals.crownHits, 1);

    const csvText = await fetch(`${baseUrl}/ludo-30x/reports/export?type=bets`, {
      headers: { Authorization: "Bearer tok_fin" },
    }).then((r) => r.text());
    assert.match(csvText, /'=MaliciousName/);

    // OPS cannot export financial CSV (403), CAN update config + stop Auto Roll (and Q4 operatorSettlementEnabled stays 423 locked)
    const opsCsv = await fetch(`${baseUrl}/ludo-30x/reports/export?type=pnl`, {
      headers: { Authorization: "Bearer tok_ops" },
    });
    assert.equal(opsCsv.status, 403);

    const q4Attempt = await fetch(`${baseUrl}/ludo-30x/config`, {
      method: "PUT",
      headers: { Authorization: "Bearer tok_super", "Content-Type": "application/json" },
      body: JSON.stringify({ operatorSettlementEnabled: true, reason: "Should be 423 locked" }),
    });
    assert.equal(q4Attempt.status, 423);

    const opsUpdate = await fetch(`${baseUrl}/ludo-30x/config`, {
      method: "PUT",
      headers: { Authorization: "Bearer tok_ops", "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true, bettingSeconds: 20, reason: "Staging QA round timer adjust" }),
    });
    assert.equal(opsUpdate.status, 200);
    const updatedCfg = await opsUpdate.json();
    assert.equal(updatedCfg.version, 2);
    assert.equal(updatedCfg.enabled, true);
    assert.equal(updatedCfg.bettingSeconds, 20);
    assert.equal(updatedCfg.operatorSettlementEnabled, false);

    // Stop Auto Roll plan cleanly
    const stopRes = await fetch(`${baseUrl}/ludo-30x/auto-rolls/ar_1/stop`, {
      method: "POST",
      headers: { Authorization: "Bearer tok_ops", "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "Ops safety stop" }),
    }).then((r) => r.json());
    assert.equal(stopRes.status, "STOPPED_ADMIN");

    // Outbox retry blocked with 423 LOCKED
    const retryRes = await fetch(`${baseUrl}/ludo-30x/outbox/obx_1/retry`, {
      method: "POST",
      headers: { Authorization: "Bearer tok_super" },
    });
    assert.equal(retryRes.status, 423);

    // Audit logs recorded config update + auto-roll stop + blocked retry + CSV export
    const logs = await fetch(`${baseUrl}/ludo-30x/audit-logs`, {
      headers: { Authorization: "Bearer tok_ops" },
    }).then((r) => r.json());
    assert.ok(logs.data.length >= 4);

    // Phase 7 Audit Hardening Checks:
    // 1. Bearer null rejected cleanly
    const nullAuth = await fetch(`${baseUrl}/ludo-30x/config`, {
      headers: { Authorization: "Bearer null" },
    });
    assert.equal(nullAuth.status, 401);

    // 2. VIEWER cannot enumerate userId via ?userId= filter and auto-rolls redact userId
    const viewerEnumBets = await fetch(`${baseUrl}/ludo-30x/bets?userId=guest_abc`, {
      headers: { Authorization: "Bearer tok_view" },
    });
    assert.equal(viewerEnumBets.status, 403);

    const viewerEnumAuto = await fetch(`${baseUrl}/ludo-30x/auto-rolls?userId=guest_abc`, {
      headers: { Authorization: "Bearer tok_view" },
    });
    assert.equal(viewerEnumAuto.status, 403);

    const viewerAutoList = await fetch(`${baseUrl}/ludo-30x/auto-rolls`, {
      headers: { Authorization: "Bearer tok_view" },
    }).then((r) => r.json());
    assert.equal(viewerAutoList.data[0].userId, "guest_ab***");

    // 3. Invalid date range returns 400 INVALID_DATE_RANGE
    const badRange = await fetch(`${baseUrl}/ludo-30x/rounds?from=2026-12-31&to=2026-12-01`, {
      headers: { Authorization: "Bearer tok_ops" },
    });
    assert.equal(badRange.status, 400);

    // 4. Kotlin config parity: minBet=50 with chip=10 rejected; maxPayout < 30x rejected; 4x cap enforced
    const chipMismatch = await fetch(`${baseUrl}/ludo-30x/config`, {
      method: "PUT",
      headers: { Authorization: "Bearer tok_ops", "Content-Type": "application/json" },
      body: JSON.stringify({ minBetCoins: 50, chipValuesCoins: [10, 50, 100], reason: "Invalid chip bounds" }),
    });
    assert.equal(chipMismatch.status, 400);

    const lowCrownCap = await fetch(`${baseUrl}/ludo-30x/config`, {
      method: "PUT",
      headers: { Authorization: "Bearer tok_ops", "Content-Type": "application/json" },
      body: JSON.stringify({ maxBetPerColorCoins: 10000, maxPayoutPerBetCoins: 200000, reason: "Below 30x cap" }),
    });
    assert.equal(lowCrownCap.status, 400);

    const over4xRound = await fetch(`${baseUrl}/ludo-30x/config`, {
      method: "PUT",
      headers: { Authorization: "Bearer tok_ops", "Content-Type": "application/json" },
      body: JSON.stringify({ maxBetPerColorCoins: 5000, maxTotalBetPerRoundCoins: 25000, reason: "Over 4x" }),
    });
    assert.equal(over4xRound.status, 400);

    // 5. E11000 duplicate config version returns clean 409 CONFLICT
    const dupCol = {
      find: () => ({
        sort: () => ({
          limit: () => ({
            next: async () => ({
              _id: "cfg30x_main_v1",
              version: 1,
              active: true,
              tableId: "main",
              enabled: false,
              operatorSettlementEnabled: false,
              gameCode: "LUDO30X",
              operatorGameId: null,
              minBetCoins: 10,
              maxBetPerColorCoins: 10000,
              maxTotalBetPerRoundCoins: 25000,
              maxPayoutPerBetCoins: 300000,
              maxTableExposureCoins: 5000000,
              chipValuesCoins: [10, 50, 100, 500, 1000, 5000],
              bettingSeconds: 15,
              betLockBufferMillis: 1000,
              rollingMillis: 3000,
              resultPauseMillis: 4000,
              autoRollPresets: [5, 10, 20],
              maxUnlimitedAutoRolls: 500,
              multipliersBps: { ...CANONICAL_MULTIPLIERS_BPS },
              updatedBy: "seed",
              updatedAt: new Date(),
            }),
          }),
        }),
      }),
      insertOne: async () => {
        throw Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
      },
      updateMany: async () => ({}),
    };
    const conflictSvc = new Ludo30xConfigService(
      { collection: () => dupCol },
      { recordAudit: async () => {} },
    );
    await assert.rejects(
      () =>
        conflictSvc.publishConfigUpdate({
          tableId: "main",
          patch: { bettingSeconds: 20, reason: "Conflict check" },
          admin: { id: "a_ops", email: "ops@rushludo.local", role: "OPS" },
        }),
      (err) => err.status === 409 && err.code === "CONCURRENT_CONFIG_UPDATE",
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
