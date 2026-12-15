# Survival Intelligence

Kaplan-Meier survival analysis of crypto tokens, powered by the CoinGecko API.

1. Install Node 18 or newer.
2. Copy `.env.example` to `.env` and paste your CoinGecko API key.
3. Set `COINGECKO_PLAN=pro` if the key is a paid one, otherwise leave `demo`.
4. Run `npm start` and open http://localhost:3000
5. Click "Build cohort" and wait for the progress bar to finish.
6. Paste a token address in the lookup section.

Notes: the free key only exposes 365 days of history, so tokens older than that are skipped. A paid key removes this limit. The cohort is cached in `data/cohort.json`.
