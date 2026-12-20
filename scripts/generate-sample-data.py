#!/usr/bin/env python3
"""Generate simulated US regular-session minute bars for the practice app.

These series are synthetic. They are shaped to look like typical equity
intraday action (open/close volume, overnight gaps, trend and range days)
but they are not historical market prices.
"""

from __future__ import annotations

import csv
import json
import math
import random
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
ET = ZoneInfo("America/New_York")

# Starting prices are round, fictional levels chosen only so charts look
# like familiar share-price ranges. They are not quotes.
SYMBOLS = [
    {"symbol": "AAPL", "name": "Apple (simulated)", "price": 178.0, "vol": 0.00115, "base_volume": 82000},
    {"symbol": "MSFT", "name": "Microsoft (simulated)", "price": 412.0, "vol": 0.00095, "base_volume": 54000},
    {"symbol": "NVDA", "name": "NVIDIA (simulated)", "price": 118.0, "vol": 0.00185, "base_volume": 140000},
    {"symbol": "TSLA", "name": "Tesla (simulated)", "price": 246.0, "vol": 0.00205, "base_volume": 110000},
    {"symbol": "SPY", "name": "S&P 500 ETF (simulated)", "price": 512.0, "vol": 0.00055, "base_volume": 210000},
]

# Weekdays used as labeled sample sessions. Prices on these dates are simulated.
SESSION_DATES = [
    "2024-11-04",
    "2024-11-05",
    "2024-11-06",
    "2024-11-07",
    "2024-11-08",
]

DAY_STYLES = ["trend_up", "trend_down", "range", "gap_fade", "late_reversal"]


def gauss(rng: random.Random) -> float:
    # Box-Muller
    u1 = max(rng.random(), 1e-12)
    u2 = rng.random()
    return math.sqrt(-2.0 * math.log(u1)) * math.cos(2.0 * math.pi * u2)


def session_minutes(date_str: str) -> list[datetime]:
    day = datetime.strptime(date_str, "%Y-%m-%d").replace(tzinfo=ET)
    start = day.replace(hour=9, minute=30, second=0, microsecond=0)
    return [start + timedelta(minutes=i) for i in range(390)]


def volume_curve(minute_index: int) -> float:
    """U-shaped regular-session volume: busy open and close, quieter midday."""
    x = minute_index / 389.0
    open_burst = math.exp(-((x - 0.02) ** 2) / 0.012)
    close_burst = math.exp(-((x - 0.98) ** 2) / 0.018)
    midday = 0.42 + 0.18 * math.sin(math.pi * x)
    return 0.55 * midday + 0.85 * open_burst + 0.95 * close_burst


def drift_for_style(style: str, minute_index: int, rng: random.Random) -> float:
    x = minute_index / 389.0
    if style == "trend_up":
        return 0.000045 + 0.00002 * math.sin(2 * math.pi * x)
    if style == "trend_down":
        return -0.000042 - 0.000015 * math.cos(2 * math.pi * x)
    if style == "range":
        return 0.00003 * math.sin(6 * math.pi * x)
    if style == "gap_fade":
        return -0.00007 if minute_index < 90 else 0.000012 * math.sin(4 * math.pi * x)
    # late_reversal
    if minute_index < 240:
        return -0.000028
    return 0.000055


def generate_day(symbol_cfg: dict, date_str: str, style: str, seed: int) -> list[dict]:
    rng = random.Random(seed)
    minutes = session_minutes(date_str)
    prev_close = symbol_cfg["price"] * (1.0 + rng.uniform(-0.04, 0.04))

    if style == "gap_fade":
        gap = rng.choice([-1, 1]) * rng.uniform(0.008, 0.018)
    elif style == "trend_up":
        gap = rng.uniform(-0.004, 0.01)
    elif style == "trend_down":
        gap = rng.uniform(-0.01, 0.004)
    else:
        gap = rng.uniform(-0.007, 0.007)

    price = prev_close * (1.0 + gap)
    bars = []

    for i, ts in enumerate(minutes):
        vol = symbol_cfg["vol"] * (1.35 if i < 20 or i > 360 else 1.0)
        ret = drift_for_style(style, i, rng) + vol * gauss(rng)
        # Occasional one-minute impulse so charts are not perfectly smooth.
        if rng.random() < 0.018:
            ret += rng.choice([-1, 1]) * vol * rng.uniform(1.8, 3.4)

        open_px = price
        close_px = max(0.5, open_px * math.exp(ret))
        wick = abs(gauss(rng)) * vol * open_px * rng.uniform(0.35, 1.15)
        high_px = max(open_px, close_px) + wick * rng.uniform(0.15, 1.0)
        low_px = min(open_px, close_px) - wick * rng.uniform(0.15, 1.0)
        low_px = max(0.25, low_px)

        raw_vol = symbol_cfg["base_volume"] * volume_curve(i) * rng.uniform(0.55, 1.55)
        if abs(ret) > vol * 2:
            raw_vol *= rng.uniform(1.3, 2.1)
        volume = int(max(100, round(raw_vol / 10.0) * 10))

        bars.append(
            {
                "timestamp": ts.isoformat(),
                "open": round(open_px, 2),
                "high": round(high_px, 2),
                "low": round(low_px, 2),
                "close": round(close_px, 2),
                "volume": volume,
            }
        )
        price = close_px

    # Repair any rounding that broke OHLC order.
    for bar in bars:
        bar["high"] = round(max(bar["high"], bar["open"], bar["close"]), 2)
        bar["low"] = round(min(bar["low"], bar["open"], bar["close"]), 2)
    return bars


def write_csv(path: Path, bars: list[dict]) -> None:
    with path.open("w", newline="") as fh:
        writer = csv.DictWriter(
            fh, fieldnames=["timestamp", "open", "high", "low", "close", "volume"]
        )
        writer.writeheader()
        writer.writerows(bars)


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    sessions = []

    for s_idx, symbol_cfg in enumerate(SYMBOLS):
        for d_idx, date_str in enumerate(SESSION_DATES):
            style = DAY_STYLES[(s_idx + d_idx) % len(DAY_STYLES)]
            seed = 10_000 + s_idx * 100 + d_idx * 17
            bars = generate_day(symbol_cfg, date_str, style, seed)
            filename = f"sim-{symbol_cfg['symbol'].lower()}-{date_str}.csv"
            write_csv(DATA_DIR / filename, bars)
            sessions.append(
                {
                    "id": f"sim-{symbol_cfg['symbol'].lower()}-{date_str}",
                    "symbol": symbol_cfg["symbol"],
                    "name": symbol_cfg["name"],
                    "date": date_str,
                    "file": f"data/{filename}",
                    "bars": len(bars),
                    "style": style,
                    "simulated": True,
                    "label": f"{symbol_cfg['symbol']} · {date_str} · simulated",
                }
            )

    # Tiny file so people can try CSV import without preparing their own data.
    example_bars = generate_day(
        {"symbol": "DEMO", "price": 50.0, "vol": 0.0014, "base_volume": 30000},
        "2024-10-15",
        "range",
        seed=4242,
    )
    write_csv(DATA_DIR / "example-import.csv", example_bars)

    catalog = {
        "disclaimer": (
            "All bundled prices are simulated sample data generated for practice. "
            "They are not real historical market prices and must not be used for "
            "investment decisions."
        ),
        "timezone": "America/New_York",
        "session": "US regular hours, 09:30–16:00 Eastern, 1-minute bars",
        "sessions": sessions,
    }
    (DATA_DIR / "catalog.json").write_text(json.dumps(catalog, indent=2) + "\n")
    print(f"Wrote {len(sessions)} simulated sessions to {DATA_DIR}")


if __name__ == "__main__":
    main()
