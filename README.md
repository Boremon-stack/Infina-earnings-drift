# Infina — Earnings Drift

A personal research platform for studying post-earnings announcement drift (PEAD) in Indian equities. Infina brings earnings calendars, historical price reactions, configurable strategy rules and portfolio simulations into one local web workspace.

**Project status:** working local research prototype. This repository contains the application source. The original downloaded market dataset is intentionally excluded from the public repository; a compatible local dataset is required to run the research workspace.

## Features

- Upcoming earnings calendar with available consensus EPS estimates and sector information.
- Stock explorer with historical estimates, reported EPS, earnings surprises, price charts and trade outcomes.
- Configurable opening-gap and earnings-surprise thresholds, with intraday confirmation or a documented daily-close fallback.
- Recent qualifying entries and portfolio backtests with adjustable dates and allocation per signal.
- CSV exports, dated data snapshots and explicit handling of missing or conflicting observations.
- Original landing page with animated illustrative candlesticks.

## Research methodology

The eligible universe is drawn from the current Nifty 500 equity list, with a ₹10,000 crore full market-cap floor in the current implementation.

A simplified view of the long-only strategy:

1. Compare reported EPS with estimated EPS; reject non-positive or missing estimates.
2. Check the next trading session's opening gap and the 11:30 IST price checkpoint against the configured threshold.
3. Enter at noon only when the required intraday bars are available and the checks pass. Otherwise, use the session close when the specified opening and closing checks pass and no known checkpoint fails.
4. Set the stop at the announcement-day low and the target using either a fixed percentage or a risk multiple.
5. Evaluate subsequent price bars for target, stop or unresolved outcomes. Portfolio simulations allocate a fixed amount per qualifying entry.

The model distinguishes historical replays from signals with a recorded pre-announcement estimate. It does not treat ambiguous data as a confirmed trade.

## Architecture

```mermaid
flowchart LR
    A["NSE / Yahoo Finance"] --> B["market.py: data ingestion and cache"]
    B --> C["earnings_basis.py: EPS reconciliation"]
    C --> D["strategy.py: signal and exit logic"]
    D --> E["portfolio.py: portfolio aggregation"]
    B --> F["server.py: local JSON API"]
    D --> F
    E --> F
    F --> G["web/: HTML, CSS and JavaScript"]
```

| Component | Responsibility |
| --- | --- |
| `server.py` | Local HTTP routes, JSON API and refresh controls |
| `market.py` | Universe screening, market data, EPS calendar, cache and settings |
| `earnings_basis.py` | Historical EPS reconciliation and evidence checks |
| `strategy.py` | Entry rules, target/stop and outcome evaluation |
| `portfolio.py` | Date-filtered portfolio inputs and valuation |
| `web/` | Landing page, research interface, charts and client-side calculations |
| `build_offline.py` | Generates a portable snapshot from a populated local workspace |

## Technology

Python · NumPy · pandas · yfinance · curl_cffi · HTML · CSS · JavaScript

Data sources in the local implementation: Yahoo Finance via yfinance (earnings, prices and market capitalisation); NSE / Nifty Indices (universe and constituent membership); issuer filings for individually reviewed EPS discrepancies.

## Running locally

Python 3.9 or newer is required. From the repository directory:

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
```

Before starting, supply an authorised compatible snapshot in `data/seed/`:

- `fetched_at.txt` — ISO-style IST snapshot timestamp
- `universe.csv` — symbol, name, industry, as_of (optional ISIN)
- `earnings_dates.csv` — symbol, ts_utc, eps_est, eps_rep, surprise_pct
- `prices.npz` — NumPy archive with data (fields × dates × tickers), fields, dates and tickers arrays; OHLCV field names and NSE ticker suffixes are expected.

Market history and eligibility evidence are deliberately not bundled. The reviewed EPS evidence file in the private original workspace is likewise excluded. The code loads it when supplied.

Once the snapshot is present:

```sh
python server.py
```

Open http://127.0.0.1:8765/. The server binds to localhost. To request a network refresh, use the workspace controls after launch; availability depends on the upstream data providers.

## Limitations

- Historical estimates may lack verified pre-announcement timing or an identified accounting basis. Conflicting pairs are withheld when the available evidence cannot resolve them.
- The current universe is used for historical replay; this introduces survivorship bias.
- Historical intraday coverage and earnings calendars are incomplete. Daily-close entries are idealised fills.
- Gross simulated returns exclude brokerage, taxes, slippage, dividends and capital constraints.
- Infina is an exploratory research prototype, not an automated trading system or investment recommendation.

## Project contribution

Conceived the research concept, defined the trading methodology and data requirements, designed the research workflow, and reviewed the application's behaviour and results. Software implementation was developed with AI coding assistance.
