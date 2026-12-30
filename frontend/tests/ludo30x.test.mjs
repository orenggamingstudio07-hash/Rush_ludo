import test from "node:test";
import assert from "node:assert/strict";

import {
  formatCoins,
  formatMultiplierFromBps,
  formatSignedCoins,
  generateClientRequestId,
  normalizeBetRecord,
  validatePendingSelections,
} from "../app/services/ludo30x/ludo30x-types.js";
import { createLudo30xApiClient, Ludo30xApiError } from "../app/services/ludo30x/ludo30x-api.js";
import { buildLudo30xWsUrl, connectLudo30xSocket } from "../app/services/ludo30x/ludo30x-ws.js";

const BASE_CONFIG = {
  version: 1,
  tableId: "main",
  enabled: true,
  operatorSettlementEnabled: false,
  minBet: 10,
  maxBetPerColor: 10000,
  maxTotalBetPerRound: 25000,
  maxPayoutPerBet: 300000,
  maxTableExposure: 5000000,
  chipValues: [10, 50, 100, 500, 1000, 5000],
  multipliersBps: { CROWN_30X: 300000, DIRECT_2_0X: 20000 },
};

test("formatting and clientRequestId helpers work safely for integers", () => {
  assert.equal(formatCoins(300000), "3,00,000");
  assert.equal(formatSignedCoins(29000), "+29,000");
  assert.equal(formatSignedCoins(-500), "-500");
  assert.equal(formatSignedCoins(0), "0");
  assert.equal(formatMultiplierFromBps(300000), "30.0x");
  assert.equal(formatMultiplierFromBps(11000), "1.1x");
  assert.equal(formatMultiplierFromBps(9000), "0.9x");
  assert.equal(formatMultiplierFromBps(0), "0.0x");

  const reqId = generateClientRequestId("l30x_test");
  assert.ok(reqId.startsWith("l30x_test_"));
  assert.ok(reqId.length >= 12 && reqId.length <= 64);
});

test("validatePendingSelections enforces Model 1 stakes, cumulative caps, balance, and 300k cap preview", () => {
  // Multiples of 10 blocked if invalid
  const oddStake = validatePendingSelections({ RED: 25 }, BASE_CONFIG, [], 100000);
  assert.equal(oddStake.valid, false);
  assert.match(oddStake.reason, /multiple of 10/i);

  // Per-color cumulative limit (6000 already placed + 5000 pending = 11000 > 10000)
  const existing = [
    {
      id: "b_1",
      roundId: "r_1",
      roundNumber: 1,
      status: "PLACED",
      totalStakeCoins: 6000,
      selections: [{ color: "RED", stakeCoins: 6000 }],
    },
  ];
  const colorOver = validatePendingSelections({ RED: 5000 }, BASE_CONFIG, existing, 100000);
  assert.equal(colorOver.valid, false);
  assert.match(colorOver.reason, /RED limit/i);

  // Round cumulative limit (20k placed + 6k pending = 26k > 25k)
  const roundExisting = [
    {
      id: "b_2",
      roundId: "r_1",
      roundNumber: 1,
      status: "PLACED",
      totalStakeCoins: 20000,
      selections: [
        { color: "RED", stakeCoins: 10000 },
        { color: "GREEN", stakeCoins: 10000 },
      ],
    },
  ];
  const roundOver = validatePendingSelections({ BLUE: 6000 }, BASE_CONFIG, roundExisting, 100000);
  assert.equal(roundOver.valid, false);
  assert.match(roundOver.reason, /Round limit/i);

  // Insufficient balance
  const lowBal = validatePendingSelections({ BLUE: 500 }, BASE_CONFIG, [], 100);
  assert.equal(lowBal.valid, false);
  assert.match(lowBal.reason, /Insufficient wallet balance/i);

  // Multi-color uncapped > 300k shows conservative cap preview at 300,000
  const capped = validatePendingSelections(
    { RED: 10000, GREEN: 10000, BLUE: 5000 },
    BASE_CONFIG,
    [],
    100000,
  );
  assert.equal(capped.valid, true);
  assert.equal(capped.totalStake, 25000);
  assert.equal(capped.maxEstimatedPayout, 300000);
  assert.equal(capped.capWouldApply, true);
});

test("normalizeBetRecord aligns both Ludo30xBetDocument and Ludo30xBetReceipt", () => {
  const docShape = normalizeBetRecord({
    id: "l30x_bet_1",
    roundId: "rnd_1",
    roundNumber: 12,
    totalStakeCoins: 1000,
    totalPayoutCoins: 30000,
    netProfitCoins: 29000,
    capApplied: false,
    status: "SETTLED",
    selections: [{ color: "RED", stakeCoins: 1000, multiplierBps: 300000, allocatedPayoutCoins: 30000 }],
  });
  assert.equal(docShape.betId, "l30x_bet_1");
  assert.equal(docShape.totalStake, 1000);
  assert.equal(docShape.totalPayout, 30000);
  assert.equal(docShape.netProfit, 29000);
  assert.equal(docShape.selections[0].grossPayoutCoins, 30000);
});

test("createLudo30xApiClient integrates all 9 endpoints and error contracts", async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith("/leave")) {
      return new Response(null, { status: 204 });
    }
    if (url.endsWith("/bets") && init.headers["X-Session-Token"] === "tok_poor") {
      return new Response(JSON.stringify({ status: 402, message: "Insufficient wallet balance." }), {
        status: 402,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.endsWith("/join") && init.headers["X-Session-Token"] === "tok_disabled") {
      return new Response(JSON.stringify({ status: 503, message: "LUDO 30X is currently disabled." }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ ok: true, url }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const api = createLudo30xApiClient({ baseUrl: "http://localhost:8080", fetchImpl: fakeFetch });
  await api.getConfig("tok_1", "main");
  await api.joinTable("tok_1", "main");
  await api.getTableState("tok_1", "main");
  await api.placeBet("tok_1", "rnd_1", {
    clientRequestId: "req_12345678",
    selections: [{ color: "RED", stake: 100 }],
  });
  await api.startAutoRoll("tok_1", "main", { selections: [{ color: "RED", stake: 100 }], rounds: 5 });
  await api.stopAutoRoll("tok_1", "main");
  await api.getHistory("tok_1", { page: 2, limit: 10 });
  await api.issueWsTicket("tok_1");
  const leaveRes = await api.leaveTable("tok_1", "main");
  assert.equal(leaveRes, null);
  assert.equal(calls.length, 9);
  assert.equal(calls[3].init.headers["X-Session-Token"], "tok_1");

  await assert.rejects(
    () =>
      api.placeBet("tok_poor", "rnd_1", {
        clientRequestId: "req_poor1234",
        selections: [{ color: "RED", stake: 100 }],
      }),
    (err) => err instanceof Ludo30xApiError && err.status === 402,
  );

  await assert.rejects(
    () => api.joinTable("tok_disabled", "main"),
    (err) => err instanceof Ludo30xApiError && err.status === 503,
  );
});

test("connectLudo30xSocket fetches fresh single-use tickets on connect and reconnect and disposes cleanly", async () => {
  let ticketCounter = 0;
  const mockApi = {
    async issueWsTicket() {
      ticketCounter += 1;
      return { ticket: `wst_test_${ticketCounter}`, expiresAt: new Date(Date.now() + 30000).toISOString() };
    },
  };

  const sockets = [];
  class FakeWebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      this.sent = [];
      sockets.push(this);
      queueMicrotask(() => this.onopen?.());
    }
    send(msg) {
      this.sent.push(msg);
    }
    close() {
      this.readyState = 3;
      this.onclose?.();
    }
  }

  const statuses = [];
  const envelopes = [];
  const conn = connectLudo30xSocket({
    tableId: "main",
    getSessionToken: () => "tok_ws",
    apiClient: mockApi,
    WebSocketCtor: FakeWebSocket,
    baseUrl: "http://localhost:8080",
    onStatusChange: (s) => statuses.push(s),
    onEnvelope: (e) => envelopes.push(e),
    pingIntervalMs: 60000,
    maxBackoffMs: 50,
  });

  await new Promise((r) => setTimeout(r, 25));
  assert.equal(sockets.length, 1);
  assert.equal(sockets[0].url, buildLudo30xWsUrl("main", "wst_test_1", "http://localhost:8080"));
  assert.ok(statuses.includes("connected"));

  sockets[0].onmessage({ data: JSON.stringify({ type: "round_locked", payload: { roundId: "r1" } }) });
  assert.equal(envelopes.length, 1);
  assert.equal(envelopes[0].type, "round_locked");

  // Trigger unexpected disconnect -> reconnect issues a brand new ticket wst_test_2
  sockets[0].readyState = 3;
  sockets[0].onclose();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(sockets.length, 2);
  assert.match(sockets[1].url, /ticket=wst_test_2/);

  conn.disconnect();
  assert.equal(sockets[1].readyState, 3);
});
