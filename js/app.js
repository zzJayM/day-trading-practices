import { parseMinuteCsv, sessionDateFromBars } from "./csv.js";
import { createReplayChart, markersFromTrades } from "./chart.js";
import {
  STARTING_CASH,
  checkProtectiveOrders,
  closePosition,
  createAccount,
  flattenAtClose,
  markToMarket,
  openPosition,
} from "./trading.js";
import { createSessionId, deleteSession, loadSessions, upsertSession } from "./storage.js";
import { detailedStats, overallSummary, weeklySummaries, weekKey } from "./weekly.js";
import {
  PLANS,
  checkoutUnavailableReason,
  isCheckoutReady,
  subscribeUrlFor,
} from "./billing-config.js";
import { renderPaypalSubscribeButton } from "./paypal-checkout.js";
import {
  accessStatusText,
  canImportCsv,
  canStartSampleSession,
  canViewDetailedStats,
  canViewFullJournal,
  canViewPastWeeklySummaries,
  loadBillingState,
  recordInitialLoad,
  recordSessionStart,
  sessionsRemainingThisWeek,
  visibleJournalSessions,
} from "./access.js";
import {
  cash,
  escapeHtml,
  formatEt,
  formatEtDateTime,
  money,
  pct,
  pnlClass,
  price,
} from "./format.js";

const SPEED_MS = {
  "0.5": 2000,
  "1": 1000,
  "2": 500,
  "5": 200,
  "10": 100,
  "30": 33,
};

const state = {
  catalog: null,
  bars: [],
  index: 0,
  playing: false,
  timer: null,
  account: createAccount(),
  sessionMeta: null,
  notes: "",
  chart: null,
  imported: false,
  billing: null,
};

const els = {};

function $(id) {
  return document.getElementById(id);
}

function currentBar() {
  return state.bars[state.index] || null;
}

function visibleBars() {
  return state.bars.slice(0, state.index + 1);
}

function setStatus(message, kind = "info") {
  els.status.textContent = message;
  els.status.dataset.kind = kind;
}

function showView(name) {
  for (const view of document.querySelectorAll("[data-view]")) {
    view.hidden = view.dataset.view !== name;
  }
  for (const tab of document.querySelectorAll("[data-tab]")) {
    const active = tab.dataset.tab === name;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", active ? "true" : "false");
  }
  if (name === "journal") renderJournal();
  if (name === "weekly") renderWeekly();
  if (name === "pricing") renderPricing();
  if (name === "practice" && state.chart && state.bars.length) {
    state.chart.setVisibleBars(visibleBars());
  }
}

function refreshAccessUi() {
  const now = new Date();
  els.accessStatus.textContent = accessStatusText(state.billing, now);
  const importAllowed = canImportCsv(state.billing, now);
  els.importFile.disabled = !importAllowed;
  els.importSymbol.disabled = !importAllowed;
  const remaining = sessionsRemainingThisWeek(state.billing, now);
  if (!canStartSampleSession(state.billing, now)) {
    els.limitNote.hidden = false;
    els.limitNote.textContent =
      "Free plan limit reached: 3 sample practice sessions this week. Open Pricing to see the trial and paid plans.";
    els.loadSample.disabled = true;
  } else if (Number.isFinite(remaining)) {
    els.limitNote.hidden = false;
    els.limitNote.textContent = `Free plan: ${remaining} sample practice session${
      remaining === 1 ? "" : "s"
    } left this week. CSV import is a paid feature after the trial.`;
    els.loadSample.disabled = false;
  } else {
    els.limitNote.hidden = true;
    els.loadSample.disabled = false;
  }
}

function renderPricing() {
  els.pricingStatus.innerHTML = `<strong>${escapeHtml(accessStatusText(state.billing))}</strong>
    <p class="muted">The 7-day trial starts automatically on first visit. No credit card is required.</p>`;
  els.planGrid.innerHTML = PLANS.map((plan) => {
    const ready = isCheckoutReady(plan.id);
    const reason = checkoutUnavailableReason(plan.id);
    return `<article class="plan-card">
      <h3>${escapeHtml(plan.name)}</h3>
      <p class="plan-price">${escapeHtml(plan.priceLabel)} <span class="muted">${escapeHtml(plan.cadence)}</span></p>
      <p>${escapeHtml(plan.billed)}</p>
      ${plan.equivalent ? `<p class="muted">Equals ${escapeHtml(plan.equivalent)}</p>` : ""}
      <button type="button" data-plan="${escapeHtml(plan.id)}">${
        ready ? `Subscribe with PayPal` : "Payments not active yet"
      }</button>
      <div class="paypal-button-slot" id="paypal-${escapeHtml(plan.id)}"></div>
      <p class="muted">${escapeHtml(
        reason || "PayPal checkout is configured, but this site still cannot verify a subscription by itself."
      )}</p>
    </article>`;
  }).join("");

  for (const plan of PLANS) {
    if (!isCheckoutReady(plan.id)) continue;
    const slot = document.getElementById(`paypal-${plan.id}`);
    renderPaypalSubscribeButton(slot, plan.id).catch((error) => {
      if (slot) slot.textContent = error.message;
    });
  }
}

function startCheckout(planId) {
  if (!isCheckoutReady(planId)) {
    const reason = checkoutUnavailableReason(planId);
    setStatus(reason, "error");
    els.pricingStatus.insertAdjacentHTML(
      "beforeend",
      `<p class="status" data-kind="error">${escapeHtml(reason)}</p>`
    );
    return;
  }
  const hostedUrl = subscribeUrlFor(planId);
  if (hostedUrl) {
    window.open(hostedUrl, "_blank", "noopener,noreferrer");
    return;
  }
  const slot = document.getElementById(`paypal-${planId}`);
  slot?.scrollIntoView({ behavior: "smooth", block: "center" });
}

async function loadCatalog() {
  const response = await fetch("./data/catalog.json");
  if (!response.ok) throw new Error("Could not load the sample catalog.");
  state.catalog = await response.json();
  const symbols = [...new Set(state.catalog.sessions.map((s) => s.symbol))];
  els.symbol.innerHTML = symbols
    .map((symbol) => `<option value="${escapeHtml(symbol)}">${escapeHtml(symbol)}</option>`)
    .join("");
  fillDates();
}

function fillDates() {
  const symbol = els.symbol.value;
  const sessions = state.catalog.sessions.filter((s) => s.symbol === symbol);
  els.session.innerHTML = sessions
    .map(
      (session) =>
        `<option value="${escapeHtml(session.id)}">${escapeHtml(session.date)} · simulated</option>`
    )
    .join("");
}

async function loadSampleSession({ countTowardLimit = true } = {}) {
  pause();
  if (countTowardLimit && !canStartSampleSession(state.billing)) {
    refreshAccessUi();
    throw new Error("Free plan limit reached: 3 sample practice sessions this week.");
  }
  const session = state.catalog.sessions.find((item) => item.id === els.session.value);
  if (!session) throw new Error("Choose a sample session first.");
  const response = await fetch(`./${session.file}`);
  if (!response.ok) throw new Error(`Could not load ${session.file}.`);
  const bars = parseMinuteCsv(await response.text());
  startSession({
    bars,
    symbol: session.symbol,
    date: session.date,
    source: "sample",
    simulated: true,
    title: `${session.symbol} · ${session.date}`,
  });
  if (countTowardLimit) {
    state.billing = recordSessionStart(state.billing);
    refreshAccessUi();
  }
}

function startSession(meta) {
  pause();
  state.bars = meta.bars;
  state.index = 0;
  state.account = createAccount(STARTING_CASH);
  state.notes = "";
  els.notes.value = "";
  state.imported = meta.source === "import";
  state.sessionMeta = meta;
  els.sessionTitle.textContent = meta.title;
  els.dataBadge.textContent = meta.simulated
    ? "Simulated sample data — not real market prices"
    : "Imported minute bars — verify the file yourself";
  els.dataBadge.dataset.kind = meta.simulated ? "simulated" : "imported";
  els.stop.value = "";
  els.target.value = "";
  state.chart.setVisibleBars(visibleBars());
  refresh();
  setStatus("Replay starts at the open. Future candles stay hidden until you step or play.");
}

function refreshChartDecorations() {
  state.chart.setMarkers(markersFromTrades(state.account.trades, state.account.position));
  const pos = state.account.position;
  state.chart.setProtectiveLevels(pos?.stop ?? null, pos?.target ?? null);
}

function refresh() {
  const bar = currentBar();
  if (!bar) return;
  const mtm = markToMarket(state.account, bar.close);
  els.clock.textContent = `${formatEt(bar.timestamp)} ET`;
  els.lastPrice.textContent = price(bar.close);
  els.progress.textContent = `Candle ${state.index + 1} of ${state.bars.length}`;
  els.cash.textContent = cash(mtm.cash);
  els.equity.textContent = cash(mtm.equity);
  els.realized.textContent = money(mtm.realized);
  els.realized.className = pnlClass(mtm.realized);
  els.unrealized.textContent = money(mtm.unrealized);
  els.unrealized.className = pnlClass(mtm.unrealized);
  els.totalPnl.textContent = money(mtm.totalPnl);
  els.totalPnl.className = pnlClass(mtm.totalPnl);

  if (state.account.position) {
    const pos = state.account.position;
    els.position.textContent = `${pos.side.toUpperCase()} ${pos.shares} @ ${price(pos.entryPrice)}`;
    els.stopTarget.textContent = `Stop ${pos.stop == null ? "—" : price(pos.stop)} · Target ${
      pos.target == null ? "—" : price(pos.target)
    }`;
  } else {
    els.position.textContent = "Flat";
    els.stopTarget.textContent = "No stop or target";
  }

  els.tradeLog.innerHTML = state.account.trades.length
    ? state.account.trades
        .map(
          (trade) => `<li>
            <span>${escapeHtml(trade.side)} ${trade.shares}</span>
            <span>${price(trade.entryPrice)} → ${price(trade.exitPrice)}</span>
            <span class="${pnlClass(trade.pnl)}">${money(trade.pnl)}</span>
            <span class="muted">${escapeHtml(trade.reason)}</span>
          </li>`
        )
        .join("")
    : `<li class="muted">No closed trades yet.</li>`;

  const atEnd = state.index >= state.bars.length - 1;
  els.step.disabled = atEnd;
  els.play.disabled = atEnd;
  els.play.textContent = state.playing ? "Pause" : "Play";
  els.buy.disabled = Boolean(state.account.position) || atEnd;
  els.short.disabled = Boolean(state.account.position) || atEnd;
  els.closePos.disabled = !state.account.position;
  refreshChartDecorations();
}

function readOrderInputs() {
  const shares = Number(els.shares.value);
  const stop = els.stop.value === "" ? null : Number(els.stop.value);
  const target = els.target.value === "" ? null : Number(els.target.value);
  return { shares, stop, target };
}

function placeOrder(side) {
  const bar = currentBar();
  if (!bar) return;
  try {
    const { shares, stop, target } = readOrderInputs();
    openPosition(state.account, {
      side,
      shares,
      stop,
      target,
      price: bar.close,
      time: bar.timestamp,
      index: state.index,
    });
    setStatus(
      `${side === "long" ? "Bought" : "Shorted"} ${shares} at ${price(bar.close)}. Stops and targets are checked on later candles.`
    );
    refresh();
  } catch (error) {
    setStatus(error.message, "error");
  }
}

function closeOpenPosition() {
  const bar = currentBar();
  if (!bar || !state.account.position) return;
  const trade = closePosition(state.account, {
    price: bar.close,
    time: bar.timestamp,
    index: state.index,
    reason: "manual",
  });
  setStatus(`Closed ${trade.side} for ${money(trade.pnl)}.`);
  refresh();
}

function stepForward() {
  if (state.index >= state.bars.length - 1) {
    finishSessionIfNeeded();
    return false;
  }
  state.index += 1;
  const bar = currentBar();
  state.chart.appendBar(bar, state.index + 1);
  const stopped = checkProtectiveOrders(state.account, bar, state.index);
  if (stopped) {
    setStatus(
      `${stopped.reason === "stop" ? "Stop loss" : "Profit target"} filled at ${price(stopped.exitPrice)}.`
    );
  } else {
    setStatus(`Advanced to ${formatEt(bar.timestamp)} ET. Future candles are still hidden.`);
  }
  if (state.index >= state.bars.length - 1) {
    finishSessionIfNeeded();
    return false;
  }
  refresh();
  return true;
}

function finishSessionIfNeeded() {
  const bar = currentBar();
  if (state.account.position && bar) {
    const trade = flattenAtClose(state.account, bar, state.index);
    setStatus(`Session ended. Open position closed at ${price(trade.exitPrice)} for ${money(trade.pnl)}.`);
  } else {
    setStatus("Session ended. You can save it to the journal.");
  }
  pause();
  refresh();
}

function play() {
  if (state.playing) {
    pause();
    return;
  }
  if (state.index >= state.bars.length - 1) return;
  state.playing = true;
  els.play.textContent = "Pause";
  schedulePlay();
}

function schedulePlay() {
  clearTimeout(state.timer);
  if (!state.playing) return;
  const speed = SPEED_MS[els.speed.value] || 1000;
  state.timer = setTimeout(() => {
    const advanced = stepForward();
    if (advanced && state.playing) schedulePlay();
    else pause();
  }, speed);
}

function pause() {
  state.playing = false;
  clearTimeout(state.timer);
  state.timer = null;
  if (els.play) els.play.textContent = "Play";
}

function saveCurrentSession() {
  if (!state.sessionMeta || !state.bars.length) {
    setStatus("Load a session before saving.", "error");
    return;
  }
  const bar = currentBar();
  const mtm = markToMarket(state.account, bar.close);
  const record = {
    id: createSessionId(),
    savedAt: new Date().toISOString(),
    symbol: state.sessionMeta.symbol,
    date: state.sessionMeta.date,
    source: state.sessionMeta.source,
    simulated: Boolean(state.sessionMeta.simulated),
    notes: els.notes.value.trim(),
    trades: state.account.trades,
    openPosition: state.account.position,
    realizedPnl: mtm.realized,
    unrealizedPnl: mtm.unrealized,
    totalPnl: mtm.totalPnl,
    endingEquity: mtm.equity,
    startingCash: STARTING_CASH,
    candlesSeen: state.index + 1,
    candleCount: state.bars.length,
  };
  upsertSession(record);
  setStatus("Session saved in this browser.");
  renderJournal();
}

async function importCsvFile(file) {
  if (!canImportCsv(state.billing)) {
    throw new Error("CSV import is available during the trial and on a paid plan.");
  }
  const text = await file.text();
  const bars = parseMinuteCsv(text);
  const symbol = (els.importSymbol.value || "IMPORT").trim().toUpperCase() || "IMPORT";
  const date = sessionDateFromBars(bars);
  startSession({
    bars,
    symbol,
    date,
    source: "import",
    simulated: false,
    title: `${symbol} · ${date} · imported`,
  });
  setStatus(`Imported ${bars.length} minute bars from ${file.name}.`);
}

function renderJournal() {
  const allSessions = loadSessions();
  const sessions = visibleJournalSessions(allSessions, state.billing);
  const hiddenCount = allSessions.length - sessions.length;
  if (!canViewFullJournal(state.billing)) {
    els.journalLimit.hidden = false;
    els.journalLimit.textContent =
      hiddenCount > 0
        ? `Free plan shows this week's journal only. ${hiddenCount} older session${
            hiddenCount === 1 ? "" : "s"
          } stay saved and unlock with full journal history.`
        : "Free plan shows this week's journal only. Full journal history is a paid feature.";
  } else {
    els.journalLimit.hidden = true;
  }
  if (!sessions.length) {
    els.journalList.innerHTML = `<p class="empty">No saved sessions yet. Finish a practice day and save it here.</p>`;
    return;
  }
  els.journalList.innerHTML = sessions
    .map((session) => {
      const trades = session.trades || [];
      const tradeRows = trades.length
        ? trades
            .map(
              (trade) => `<li>${escapeHtml(trade.side)} ${trade.shares} · ${price(trade.entryPrice)} → ${price(
                trade.exitPrice
              )} · <span class="${pnlClass(trade.pnl)}">${money(trade.pnl)}</span> · ${escapeHtml(trade.reason)}</li>`
            )
            .join("")
        : `<li class="muted">No closed trades.</li>`;
      return `<article class="journal-card">
        <header>
          <div>
            <h3>${escapeHtml(session.symbol)} · ${escapeHtml(session.date)}</h3>
            <p class="muted">${escapeHtml(formatEtDateTime(session.savedAt))} · ${
              session.simulated ? "simulated sample" : "imported data"
            } · ${trades.length} trade${trades.length === 1 ? "" : "s"}</p>
          </div>
          <strong class="${pnlClass(session.totalPnl)}">${money(session.totalPnl)}</strong>
        </header>
        <p class="notes">${session.notes ? escapeHtml(session.notes) : "<span class='muted'>No notes.</span>"}</p>
        <ul class="trade-mini">${tradeRows}</ul>
        <button type="button" class="ghost" data-delete="${escapeHtml(session.id)}">Delete</button>
      </article>`;
    })
    .join("");
}

function formatProfitFactor(value) {
  if (!Number.isFinite(value)) return "∞";
  return value.toFixed(2);
}

function renderWeekly() {
  const allSessions = loadSessions();
  const currentKey = weekKey(new Date());
  const limited = !canViewPastWeeklySummaries(state.billing);
  const sessions = limited
    ? allSessions.filter((session) => weekKey(session.savedAt || Date.now()) === currentKey)
    : allSessions;
  if (limited) {
    els.weeklyLimit.hidden = false;
    els.weeklyLimit.textContent =
      "Free plan shows the current week's summary. Past weeks and detailed statistics are paid features.";
  } else {
    els.weeklyLimit.hidden = true;
  }
  const overall = overallSummary(sessions);
  els.overallStats.innerHTML = `
    <div><span>Sessions</span><strong>${overall.sessionCount}</strong></div>
    <div><span>Trades</span><strong>${overall.tradeCount}</strong></div>
    <div><span>Win rate</span><strong>${pct(overall.winRate)}</strong></div>
    <div><span>Total P/L</span><strong class="${pnlClass(overall.totalPnl)}">${money(overall.totalPnl)}</strong></div>
  `;
  if (canViewDetailedStats(state.billing)) {
    const detail = detailedStats(sessions);
    els.detailedStats.hidden = false;
    els.detailedStats.innerHTML = `
      <div><span>Avg P/L per trade</span><strong class="${pnlClass(detail.avgPnlPerTrade)}">${money(detail.avgPnlPerTrade)}</strong></div>
      <div><span>Wins / losses</span><strong>${detail.wins} / ${detail.losses}</strong></div>
      <div><span>Profit factor</span><strong>${formatProfitFactor(detail.profitFactor)}</strong></div>
      <div><span>Avg win</span><strong class="${pnlClass(detail.avgWin)}">${money(detail.avgWin)}</strong></div>
      <div><span>Avg loss</span><strong class="${pnlClass(detail.avgLoss)}">${money(detail.avgLoss)}</strong></div>
      <div><span>Best / worst trade</span><strong>${money(detail.bestTradePnl)} / ${money(detail.worstTradePnl)}</strong></div>
      <div><span>Long trades / win rate</span><strong>${detail.longTrades} / ${pct(detail.longWinRate)}</strong></div>
      <div><span>Short trades / win rate</span><strong>${detail.shortTrades} / ${pct(detail.shortWinRate)}</strong></div>
      <div><span>Best / worst session</span><strong>${money(detail.bestSessionPnl)} / ${money(detail.worstSessionPnl)}</strong></div>
    `;
  } else {
    els.detailedStats.hidden = true;
    els.detailedStats.innerHTML = "";
  }
  const weeks = weeklySummaries(sessions);
  if (!weeks.length) {
    els.weeklyList.innerHTML = `<p class="empty">Save a practice session to see weekly stats.</p>`;
    return;
  }
  els.weeklyList.innerHTML = weeks
    .map(
      (week) => `<article class="week-card">
        <h3>${escapeHtml(week.label)}</h3>
        <dl>
          <div><dt>Sessions</dt><dd>${week.sessionCount}</dd></div>
          <div><dt>Trades</dt><dd>${week.tradeCount}</dd></div>
          <div><dt>Win rate</dt><dd>${pct(week.winRate)}</dd></div>
          <div><dt>Wins / losses</dt><dd>${week.wins} / ${week.losses}</dd></div>
          <div><dt>Total P/L</dt><dd class="${pnlClass(week.totalPnl)}">${money(week.totalPnl)}</dd></div>
          <div><dt>Avg P/L per trade</dt><dd class="${pnlClass(week.avgPnlPerTrade)}">${money(week.avgPnlPerTrade)}</dd></div>
        </dl>
      </article>`
    )
    .join("");
}

function bind() {
  els.symbol = $("symbol");
  els.session = $("session");
  els.loadSample = $("load-sample");
  els.importFile = $("import-file");
  els.importSymbol = $("import-symbol");
  els.sessionTitle = $("session-title");
  els.dataBadge = $("data-badge");
  els.clock = $("clock");
  els.lastPrice = $("last-price");
  els.progress = $("progress");
  els.step = $("step");
  els.play = $("play");
  els.speed = $("speed");
  els.reset = $("reset");
  els.shares = $("shares");
  els.stop = $("stop");
  els.target = $("target");
  els.buy = $("buy");
  els.short = $("short");
  els.closePos = $("close-pos");
  els.cash = $("cash");
  els.equity = $("equity");
  els.position = $("position");
  els.stopTarget = $("stop-target");
  els.realized = $("realized");
  els.unrealized = $("unrealized");
  els.totalPnl = $("total-pnl");
  els.tradeLog = $("trade-log");
  els.notes = $("notes");
  els.saveSession = $("save-session");
  els.status = $("status");
  els.journalList = $("journal-list");
  els.weeklyList = $("weekly-list");
  els.overallStats = $("overall-stats");
  els.detailedStats = $("detailed-stats");
  els.accessStatus = $("access-status");
  els.limitNote = $("limit-note");
  els.journalLimit = $("journal-limit");
  els.weeklyLimit = $("weekly-limit");
  els.pricingStatus = $("pricing-status");
  els.planGrid = $("plan-grid");

  document.querySelectorAll("[data-tab]").forEach((tab) => {
    tab.addEventListener("click", () => showView(tab.dataset.tab));
  });
  els.symbol.addEventListener("change", fillDates);
  els.loadSample.addEventListener("click", () => {
    loadSampleSession({ countTowardLimit: true }).catch((error) => setStatus(error.message, "error"));
  });
  els.planGrid.addEventListener("click", (event) => {
    const button = event.target.closest("[data-plan]");
    if (!button) return;
    startCheckout(button.dataset.plan);
  });
  els.importFile.addEventListener("change", () => {
    const file = els.importFile.files?.[0];
    if (!file) return;
    importCsvFile(file).catch((error) => setStatus(error.message, "error"));
    els.importFile.value = "";
  });
  els.step.addEventListener("click", () => {
    pause();
    stepForward();
  });
  els.play.addEventListener("click", play);
  els.reset.addEventListener("click", () => {
    if (!state.sessionMeta) return;
    startSession(state.sessionMeta);
  });
  els.buy.addEventListener("click", () => placeOrder("long"));
  els.short.addEventListener("click", () => placeOrder("short"));
  els.closePos.addEventListener("click", closeOpenPosition);
  els.saveSession.addEventListener("click", saveCurrentSession);
  els.journalList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-delete]");
    if (!button) return;
    deleteSession(button.dataset.delete);
    renderJournal();
    renderWeekly();
  });
  document.addEventListener("keydown", (event) => {
    if (event.target.matches("input, textarea, select")) return;
    if (event.code === "Space") {
      event.preventDefault();
      play();
    } else if (event.code === "ArrowRight") {
      event.preventDefault();
      pause();
      stepForward();
    }
  });
}

async function init() {
  bind();
  state.billing = loadBillingState();
  refreshAccessUi();
  renderPricing();
  state.chart = createReplayChart($("chart"));
  try {
    await loadCatalog();
    if (!canStartSampleSession(state.billing)) {
      refreshAccessUi();
      setStatus("Free plan limit reached for this week. You can still review the journal and current week's summary.");
      return;
    }
    await loadSampleSession({ countTowardLimit: false });
    state.billing = recordInitialLoad(state.billing);
    refreshAccessUi();
  } catch (error) {
    setStatus(error.message, "error");
  }
}

init();
