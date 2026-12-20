# Day Trading Practice

A browser-based practice tool for replaying a US stock trading day one minute at a time. It is meant for beginners and for people who cannot watch the live market session. New visitors get a 7-day trial of the full feature set. After the trial, a limited free version remains available.

**Practice only. This is not financial advice, not a broker, and not a recommendation to buy or sell any security.**

**Payments are not active.** The app does not charge anyone. PayPal is the planned payment provider, but no PayPal products, plans, or subscriptions have been created from this repository.

## What the app does

- Replays a past-style US regular session (9:30–16:00 Eastern) on a candlestick chart, minute by minute.
- Hides future candles so you cannot see ahead.
- Lets you step one candle at a time or play forward at several speeds.
- Lets you place practice long and short orders, with an optional stop loss and profit target.
- Shows the open position and profit or loss as the replay advances. Stops and targets fill from the replayed candle high and low.
- Saves each practice session in the browser (`localStorage`), including notes, trades, and profit or loss.
- Shows a journal of saved sessions and a weekly summary with trade count, win rate, and total profit or loss.
- Includes sample days for AAPL, MSFT, NVDA, TSLA, and SPY.
- Lets you import your own minute-bar CSV file.
- Shows trial status and days remaining.
- Includes a Pricing screen for the monthly, annual, and 2-year plans.
- Runs entirely in the browser. There is no server, account, or paid data feed.

## Trial, free version, and paid plans

On first visit, the app starts a **7-day free trial** with no credit card. During the trial you get unlimited practice sessions, minute-by-minute replay, long and short trades with stops and targets, the journal, the weekly summary, and CSV import.

If the trial ends without a subscription, the app keeps a limited free version:

- Up to 3 practice sessions per week on the bundled sample days
- The current week's summary
- Replay, long and short trades, stops, and targets

Paid features are unlimited sessions, full journal history, CSV import, and more detailed statistics.

Planned prices:

- Monthly: **$6.99 per month**
- Annual: **$65.88 per year**, billed once a year, equal to $5.49 per month
- 2-year: **$119.76 paid all at once**, equal to $4.99 per month

These limits are stored in browser `localStorage`. Anyone can clear or edit that storage, so the limits can be bypassed. Reliable paid access needs user accounts and server-side payment verification. This static site cannot securely enforce a subscription.

## Sample data is simulated

The repository does **not** include real historical minute prices. Real exchange data generally cannot be redistributed freely.

Every bundled sample day is **synthetic data generated for practice**. The app labels it as simulated sample data so it is not mistaken for real market prices. Do not use these prices for investment decisions.

The generator lives in `scripts/generate-sample-data.py`. Re-run it with:

```bash
python3 scripts/generate-sample-data.py
```

## Run locally

The app is a static site. Serve the repository folder over HTTP so the browser can load the sample CSV files:

```bash
python3 -m http.server 8000
```

Then open [http://localhost:8000](http://localhost:8000).

You can also use any other static file server. Opening `index.html` directly as a `file://` URL will not load the sample catalog.

### Practice controls

- **Load day** chooses a bundled simulated session.
- **Step candle** reveals the next minute.
- **Play / Pause** advances automatically. **Speed** changes how quickly candles appear.
- **Buy / Long** and **Sell / Short** fill at the current candle close.
- Optional **stop loss** and **profit target** are checked on later candles. If one candle trades through both levels, the stop is assumed to fill first.
- At the last candle of the day, any open position is closed at that candle’s close.
- **Save session** stores the journal entry in this browser only.

Keyboard: Space plays or pauses, Right Arrow steps one candle.

## Add or import data

### Import in the app

Use **Import CSV** on the Practice screen. The file should contain one-minute bars for a single session.

Accepted columns:

```csv
timestamp,open,high,low,close,volume
2024-11-04T09:30:00-05:00,180.30,180.36,180.25,180.28,62660
```

Also accepted:

- `datetime` instead of `timestamp`
- separate `date` and `time` columns
- headerless rows in `timestamp,open,high,low,close,volume` order

Timestamps may include a timezone offset, or they may be naive `YYYY-MM-DD HH:MM:SS` values. Naive times are treated as America/New_York. A small example file is included at `data/example-import.csv`.

Imported files stay in the browser for that practice session. They are not uploaded anywhere.

### Add another bundled sample day

1. Put a CSV in `data/` using the same columns as the sample files.
2. Add an entry to `data/catalog.json` with `id`, `symbol`, `name`, `date`, `file`, `bars`, `simulated`, and `label`.
3. If the prices are not real licensed market data, keep `simulated: true` and say so in the label.

Only add real historical prices if you have a license that allows redistribution.

## Publish with GitHub Pages

This repository includes a GitHub Actions workflow at `.github/workflows/pages.yml`. It publishes the static files when `main` is updated.

GitHub Pages still has to be enabled once in the repository settings. This project does not change those settings for you.

1. Push the site to the `main` branch.
2. On GitHub, open **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **GitHub Actions**.
4. Wait for the **Deploy GitHub Pages** workflow to finish.
5. Open the Pages URL shown in the workflow or in **Settings → Pages**. For this repository it will look like `https://zzjaym.github.io/day-trading-practices/`.

The site uses relative paths, so it works as a project page under `/day-trading-practices/`.

The candlestick chart uses TradingView Lightweight Charts, which is vendored in `vendor/` under the Apache 2.0 license.

## Tests

```bash
node tests/run-tests.mjs
```

The tests cover CSV parsing, sample files, long and short accounting, stop and target fills, session-end flattening, weekly summary stats, trial and free-plan limits, and inactive PayPal checkout configuration.

## PayPal setup still needed

PayPal is not connected. Do not put a PayPal Client Secret or other secret credentials in this repository.

To prepare real PayPal subscriptions later, the account owner would still need to:

1. Create or use a PayPal Business account.
2. In the PayPal dashboard, create three subscription plans:
   - Monthly, $6.99 billed every month
   - Annual, $65.88 billed once a year
   - 2-year, $119.76 billed every 2 years
3. Copy the public Client ID and the three plan IDs (`P-...`) into `js/billing-config.js`. Optional hosted subscribe-button URLs can go in `subscribeUrls`.
4. Set `paymentsEnabled` to `true` only after those public values are in place.
5. Add a server that verifies PayPal subscriptions and webhooks before unlocking paid features. The browser must not grant paid access just because a PayPal button returned an approval.

Until that work is done, the Pricing buttons say that payments are not active yet, and no charge is made.

`js/billing-config.js` is the only checkout configuration file. It should contain public Client ID and plan ID values only.

## Disclaimer

This software is for education and practice only. Simulated results do not predict live trading results. Markets involve risk of loss. Nothing in this app is financial, investment, or trading advice.
