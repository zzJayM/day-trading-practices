import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseMinuteCsv, sessionDateFromBars } from "../js/csv.js";
import {
  checkProtectiveOrders,
  closePosition,
  createAccount,
  flattenAtClose,
  markToMarket,
  openPosition,
} from "../js/trading.js";
import { detailedStats, overallSummary, weeklySummaries, weekKey } from "../js/weekly.js";
import {
  accessLevel,
  canImportCsv,
  canStartSampleSession,
  defaultBillingState,
  recordSessionStart,
  sessionsRemainingThisWeek,
  trialDaysRemaining,
  visibleJournalSessions,
} from "../js/access.js";
import {
  BILLING_CONFIG,
  checkoutUnavailableReason,
  isCheckoutReady,
  isPaypalPlanId,
} from "../js/billing-config.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function bar(partial) {
  return {
    timestamp: partial.timestamp,
    time: Math.floor(new Date(partial.timestamp).getTime() / 1000),
    open: partial.open,
    high: partial.high,
    low: partial.low,
    close: partial.close,
    volume: partial.volume ?? 1000,
  };
}

function test(name, fn) {
  try {
    fn();
    console.log(`ok  ${name}`);
  } catch (error) {
    console.error(`not ok  ${name}`);
    throw error;
  }
}

test("sample catalog files parse as 390-bar sessions", () => {
  const catalog = JSON.parse(readFileSync(join(root, "data/catalog.json"), "utf8"));
  assert.equal(catalog.sessions.length, 25);
  assert.match(catalog.disclaimer, /simulated/i);
  for (const session of catalog.sessions) {
    assert.equal(session.simulated, true);
    const bars = parseMinuteCsv(readFileSync(join(root, session.file), "utf8"));
    assert.equal(bars.length, 390);
    assert.equal(sessionDateFromBars(bars), session.date);
  }
});

test("CSV import accepts date and time columns", () => {
  const csv = `date,time,open,high,low,close,volume
2024-11-04,09:30,10,10.2,9.9,10.1,100
2024-11-04,09:31,10.1,10.3,10.0,10.2,120`;
  const bars = parseMinuteCsv(csv);
  assert.equal(bars.length, 2);
  assert.equal(bars[0].open, 10);
});

test("long trade realizes profit and updates cash", () => {
  const account = createAccount(25000);
  openPosition(account, {
    side: "long",
    shares: 10,
    price: 100,
    time: "t0",
    index: 0,
  });
  assert.equal(account.cash, 24000);
  const trade = closePosition(account, { price: 110, time: "t1", index: 1, reason: "manual" });
  assert.equal(trade.pnl, 100);
  assert.equal(account.cash, 25100);
  assert.equal(account.position, null);
});

test("short trade profits when price falls", () => {
  const account = createAccount(25000);
  openPosition(account, {
    side: "short",
    shares: 10,
    price: 50,
    time: "t0",
    index: 0,
  });
  const mtm = markToMarket(account, 45);
  assert.equal(mtm.unrealized, 50);
  const trade = closePosition(account, { price: 45, time: "t1", index: 1 });
  assert.equal(trade.pnl, 50);
  assert.equal(account.cash, 25050);
});

test("long stop fills when a later candle trades through the stop", () => {
  const account = createAccount(25000);
  openPosition(account, {
    side: "long",
    shares: 10,
    price: 100,
    stop: 98,
    target: 105,
    time: "t0",
    index: 0,
  });
  const fill = checkProtectiveOrders(
    account,
    bar({ timestamp: "2024-11-04T14:31:00.000Z", open: 99.5, high: 99.8, low: 97.5, close: 97.8 }),
    1
  );
  assert.equal(fill.reason, "stop");
  assert.equal(fill.exitPrice, 98);
  assert.equal(fill.pnl, -20);
});

test("short target fills when a later candle reaches the target", () => {
  const account = createAccount(25000);
  openPosition(account, {
    side: "short",
    shares: 5,
    price: 40,
    stop: 42,
    target: 38,
    time: "t0",
    index: 0,
  });
  const fill = checkProtectiveOrders(
    account,
    bar({ timestamp: "2024-11-04T14:32:00.000Z", open: 39.5, high: 39.7, low: 37.8, close: 38.2 }),
    1
  );
  assert.equal(fill.reason, "target");
  assert.equal(fill.exitPrice, 38);
  assert.equal(fill.pnl, 10);
});

test("if stop and target both trade in one candle, the stop fills first", () => {
  const account = createAccount(25000);
  openPosition(account, {
    side: "long",
    shares: 1,
    price: 100,
    stop: 99,
    target: 101,
    time: "t0",
    index: 0,
  });
  const fill = checkProtectiveOrders(
    account,
    bar({ timestamp: "2024-11-04T14:33:00.000Z", open: 100, high: 101.5, low: 98.5, close: 100.2 }),
    1
  );
  assert.equal(fill.reason, "stop");
});

test("protective orders ignore the entry candle", () => {
  const account = createAccount(25000);
  openPosition(account, {
    side: "long",
    shares: 1,
    price: 100,
    stop: 99,
    time: "t0",
    index: 3,
  });
  const fill = checkProtectiveOrders(
    account,
    bar({ timestamp: "2024-11-04T14:33:00.000Z", open: 100, high: 100.2, low: 98, close: 99.5 }),
    3
  );
  assert.equal(fill, null);
  assert.ok(account.position);
});

test("session end flattens an open position", () => {
  const account = createAccount(25000);
  openPosition(account, {
    side: "long",
    shares: 2,
    price: 20,
    time: "t0",
    index: 0,
  });
  const trade = flattenAtClose(
    account,
    bar({ timestamp: "2024-11-04T20:59:00.000Z", open: 21, high: 21.2, low: 20.8, close: 21 }),
    389
  );
  assert.equal(trade.reason, "session_end");
  assert.equal(trade.pnl, 2);
});

test("weekly summary counts trades, win rate, and P/L", () => {
  const sessions = [
    {
      savedAt: "2026-12-16T15:00:00.000Z",
      totalPnl: 30,
      trades: [{ pnl: 40 }, { pnl: -10 }],
    },
    {
      savedAt: "2026-12-18T15:00:00.000Z",
      totalPnl: 5,
      trades: [{ pnl: 5 }],
    },
    {
      savedAt: "2026-12-08T15:00:00.000Z",
      totalPnl: -12,
      trades: [{ pnl: -12 }],
    },
  ];
  const weeks = weeklySummaries(sessions);
  assert.equal(weeks.length, 2);
  const current = weeks.find((week) => week.key === weekKey("2026-12-16T15:00:00.000Z"));
  assert.equal(current.tradeCount, 3);
  assert.equal(current.winRate, 2 / 3);
  assert.equal(current.totalPnl, 35);
  const overall = overallSummary(sessions);
  assert.equal(overall.tradeCount, 4);
  assert.equal(overall.sessionCount, 3);
});

test("new visitors start a 7-day trial with full access", () => {
  const now = new Date("2026-12-20T12:00:00.000Z");
  const state = defaultBillingState(now);
  assert.equal(trialDaysRemaining(state, now), 7);
  assert.equal(accessLevel(state, now), "trial");
  assert.equal(canImportCsv(state, now), true);
  assert.equal(canStartSampleSession(state, now), true);
});

test("after the trial, free plan allows 3 sample sessions per week", () => {
  const started = new Date("2026-12-01T12:00:00.000Z");
  const now = new Date("2026-12-20T12:00:00.000Z");
  let state = defaultBillingState(started);
  assert.equal(accessLevel(state, now), "free");
  assert.equal(canImportCsv(state, now), false);
  const memory = {
    store: {},
    getItem(key) {
      return this.store[key] ?? null;
    },
    setItem(key, value) {
      this.store[key] = value;
    },
  };
  state = recordSessionStart(state, now, memory);
  state = recordSessionStart(state, now, memory);
  state = recordSessionStart(state, now, memory);
  assert.equal(sessionsRemainingThisWeek(state, now), 0);
  assert.equal(canStartSampleSession(state, now), false);
});

test("free journal view keeps only the current week", () => {
  const started = new Date("2026-12-01T12:00:00.000Z");
  const now = new Date("2026-12-20T12:00:00.000Z");
  const state = defaultBillingState(started);
  const sessions = [
    { id: "new", savedAt: "2026-12-18T15:00:00.000Z" },
    { id: "old", savedAt: "2026-12-08T15:00:00.000Z" },
  ];
  const visible = visibleJournalSessions(sessions, state, now);
  assert.deepEqual(
    visible.map((session) => session.id),
    ["new"]
  );
});

test("detailed stats include profit factor and long/short counts", () => {
  const stats = detailedStats([
    {
      totalPnl: 30,
      trades: [
        { side: "long", pnl: 40 },
        { side: "short", pnl: -10 },
      ],
    },
  ]);
  assert.equal(stats.longTrades, 1);
  assert.equal(stats.shortTrades, 1);
  assert.equal(stats.profitFactor, 4);
});

test("PayPal checkout stays inactive until public plan configuration is added", () => {
  assert.equal(BILLING_CONFIG.paymentsEnabled, false);
  assert.equal(BILLING_CONFIG.paypalClientId, "");
  assert.equal(isCheckoutReady("monthly"), false);
  assert.match(checkoutUnavailableReason("annual"), /not active yet/i);
  assert.equal(isPaypalPlanId("P-5ML4271244454362WXNWU5NQ"), true);
  assert.equal(
    isCheckoutReady("monthly", {
      paymentsEnabled: true,
      paypalClientId: "public-client-id",
      planIds: { monthly: "P-5ML4271244454362WXNWU5NQ" },
      subscribeUrls: {},
    }),
    true
  );
});

console.log("All tests passed.");
