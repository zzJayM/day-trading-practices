export const STARTING_CASH = 25000;

export function createAccount(startingCash = STARTING_CASH) {
  return {
    startingCash,
    cash: startingCash,
    position: null,
    trades: [],
  };
}

export function realizedPnl(account) {
  return account.trades.reduce((sum, trade) => sum + trade.pnl, 0);
}

export function unrealizedPnl(account, price) {
  if (!account.position || !Number.isFinite(price)) return 0;
  const { side, shares, entryPrice } = account.position;
  return side === "long" ? (price - entryPrice) * shares : (entryPrice - price) * shares;
}

export function markToMarket(account, price) {
  const unrealized = unrealizedPnl(account, price);
  const realized = realizedPnl(account);
  let marketValue = 0;
  if (account.position) {
    const signed = account.position.side === "long" ? 1 : -1;
    marketValue = signed * account.position.shares * price;
  }
  return {
    cash: account.cash,
    equity: account.cash + marketValue,
    realized,
    unrealized,
    totalPnl: realized + unrealized,
  };
}

function requirePositiveShares(shares) {
  if (!Number.isInteger(shares) || shares <= 0) {
    throw new Error("Share quantity must be a whole number greater than zero.");
  }
}

function validateStops(side, price, stop, target) {
  if (stop != null) {
    if (!Number.isFinite(stop) || stop <= 0) throw new Error("Stop loss must be a positive price.");
    if (side === "long" && stop >= price) throw new Error("For a long trade, the stop must be below the entry price.");
    if (side === "short" && stop <= price) throw new Error("For a short trade, the stop must be above the entry price.");
  }
  if (target != null) {
    if (!Number.isFinite(target) || target <= 0) throw new Error("Profit target must be a positive price.");
    if (side === "long" && target <= price) throw new Error("For a long trade, the target must be above the entry price.");
    if (side === "short" && target >= price) throw new Error("For a short trade, the target must be below the entry price.");
  }
}

export function openPosition(account, order) {
  if (account.position) {
    throw new Error("Close the open position before entering a new one.");
  }
  const side = order.side;
  if (side !== "long" && side !== "short") throw new Error("Side must be long or short.");
  const shares = Number(order.shares);
  requirePositiveShares(shares);
  const price = Number(order.price);
  if (!Number.isFinite(price) || price <= 0) throw new Error("Need a valid fill price.");

  const stop = order.stop == null || order.stop === "" ? null : Number(order.stop);
  const target = order.target == null || order.target === "" ? null : Number(order.target);
  validateStops(side, price, stop, target);

  const cost = shares * price;
  if (side === "long" && cost > account.cash + 1e-9) {
    throw new Error("Not enough cash for that long order.");
  }
  if (side === "short" && cost > account.cash + 1e-9) {
    throw new Error("This practice account requires cash equal to the short value as collateral.");
  }

  if (side === "long") account.cash -= cost;
  else account.cash += cost;

  account.position = {
    side,
    shares,
    entryPrice: price,
    stop,
    target,
    entryTime: order.time,
    entryIndex: order.index,
  };
  return account.position;
}

export function closePosition(account, fill) {
  if (!account.position) throw new Error("There is no open position to close.");
  const price = Number(fill.price);
  if (!Number.isFinite(price) || price <= 0) throw new Error("Need a valid fill price.");

  const pos = account.position;
  const pnl =
    pos.side === "long"
      ? (price - pos.entryPrice) * pos.shares
      : (pos.entryPrice - price) * pos.shares;

  if (pos.side === "long") account.cash += pos.shares * price;
  else account.cash -= pos.shares * price;

  const trade = {
    id: `${pos.entryTime}-${fill.time}-${account.trades.length + 1}`,
    side: pos.side,
    shares: pos.shares,
    entryPrice: pos.entryPrice,
    exitPrice: price,
    entryTime: pos.entryTime,
    exitTime: fill.time,
    entryIndex: pos.entryIndex,
    exitIndex: fill.index,
    stop: pos.stop,
    target: pos.target,
    reason: fill.reason || "manual",
    pnl,
  };
  account.trades.push(trade);
  account.position = null;
  return trade;
}

function stopFillPrice(side, bar, stop) {
  if (side === "long") return bar.open <= stop ? bar.open : stop;
  return bar.open >= stop ? bar.open : stop;
}

function targetFillPrice(side, bar, target) {
  if (side === "long") return bar.open >= target ? bar.open : target;
  return bar.open <= target ? bar.open : target;
}

export function checkProtectiveOrders(account, bar, index) {
  if (!account.position) return null;
  const pos = account.position;
  if (index <= pos.entryIndex) return null;

  const stopHit =
    pos.stop != null && (pos.side === "long" ? bar.low <= pos.stop : bar.high >= pos.stop);
  const targetHit =
    pos.target != null && (pos.side === "long" ? bar.high >= pos.target : bar.low <= pos.target);

  if (!stopHit && !targetHit) return null;

  // If a single minute bar tags both levels, assume the stop filled first.
  if (stopHit) {
    return closePosition(account, {
      price: stopFillPrice(pos.side, bar, pos.stop),
      time: bar.timestamp,
      index,
      reason: "stop",
    });
  }
  return closePosition(account, {
    price: targetFillPrice(pos.side, bar, pos.target),
    time: bar.timestamp,
    index,
    reason: "target",
  });
}

export function flattenAtClose(account, bar, index) {
  if (!account.position) return null;
  return closePosition(account, {
    price: bar.close,
    time: bar.timestamp,
    index,
    reason: "session_end",
  });
}

export function winRate(trades) {
  if (!trades.length) return 0;
  const wins = trades.filter((trade) => trade.pnl > 0).length;
  return wins / trades.length;
}
