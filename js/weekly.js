import { winRate } from "./trading.js";

export function startOfWeek(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const day = d.getDay(); // Sunday = 0
  const diff = day === 0 ? -6 : 1 - day; // Monday start
  d.setDate(d.getDate() + diff);
  return d;
}

export function weekKey(date) {
  const start = startOfWeek(date);
  const y = start.getFullYear();
  const m = String(start.getMonth() + 1).padStart(2, "0");
  const day = String(start.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function formatWeekLabel(key) {
  const start = new Date(`${key}T00:00:00`);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  const opts = { month: "short", day: "numeric" };
  return `Week of ${start.toLocaleDateString(undefined, opts)} – ${end.toLocaleDateString(undefined, opts)}`;
}

function summarizeSessions(sessions) {
  const trades = sessions.flatMap((session) => session.trades || []);
  const totalPnl = sessions.reduce((sum, session) => sum + (Number(session.totalPnl) || 0), 0);
  const wins = trades.filter((trade) => trade.pnl > 0).length;
  const losses = trades.filter((trade) => trade.pnl < 0).length;
  return {
    sessionCount: sessions.length,
    tradeCount: trades.length,
    wins,
    losses,
    winRate: winRate(trades),
    totalPnl,
    avgPnlPerTrade: trades.length ? trades.reduce((sum, t) => sum + t.pnl, 0) / trades.length : 0,
  };
}

export function weeklySummaries(sessions) {
  const groups = new Map();
  for (const session of sessions) {
    const key = weekKey(session.savedAt || session.createdAt || Date.now());
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(session);
  }
  return [...groups.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([key, weekSessions]) => ({
      key,
      label: formatWeekLabel(key),
      sessions: weekSessions,
      ...summarizeSessions(weekSessions),
    }));
}

export function overallSummary(sessions) {
  return summarizeSessions(sessions);
}

export function detailedStats(sessions) {
  const trades = sessions.flatMap((session) => session.trades || []);
  const wins = trades.filter((trade) => trade.pnl > 0);
  const losses = trades.filter((trade) => trade.pnl < 0);
  const longTrades = trades.filter((trade) => trade.side === "long");
  const shortTrades = trades.filter((trade) => trade.side === "short");
  const grossProfit = wins.reduce((sum, trade) => sum + trade.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((sum, trade) => sum + trade.pnl, 0));
  const bestTrade = trades.reduce((best, trade) => (!best || trade.pnl > best.pnl ? trade : best), null);
  const worstTrade = trades.reduce((worst, trade) => (!worst || trade.pnl < worst.pnl ? trade : worst), null);
  const bestSession = sessions.reduce(
    (best, session) => (!best || session.totalPnl > best.totalPnl ? session : best),
    null
  );
  const worstSession = sessions.reduce(
    (worst, session) => (!worst || session.totalPnl < worst.totalPnl ? session : worst),
    null
  );

  return {
    ...summarizeSessions(sessions),
    longTrades: longTrades.length,
    shortTrades: shortTrades.length,
    longWinRate: winRate(longTrades),
    shortWinRate: winRate(shortTrades),
    avgWin: wins.length ? grossProfit / wins.length : 0,
    avgLoss: losses.length ? -(grossLoss / losses.length) : 0,
    profitFactor: grossLoss === 0 ? (grossProfit > 0 ? Infinity : 0) : grossProfit / grossLoss,
    bestTradePnl: bestTrade ? bestTrade.pnl : 0,
    worstTradePnl: worstTrade ? worstTrade.pnl : 0,
    bestSessionPnl: bestSession ? bestSession.totalPnl : 0,
    worstSessionPnl: worstSession ? worstSession.totalPnl : 0,
  };
}
