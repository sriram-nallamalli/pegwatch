# Peg Watch

**Is every Solana stablecoin holding its dollar?** Peg Watch scores seven USD stablecoins on Solana from their last 7 days of hourly DEX prices, explains each score, and writes a short daily note you can paste into a post or newsletter.

Live demo: https://sriram-nallamalli.github.io/pegwatch/ · Video (about 80 seconds): https://sriram-nallamalli.github.io/pegwatch/docs/demo.mp4

Built for the Coingecko x Superteam "Long Tail" hackathon, Analytics, Data & Media track.

![Board](docs/screenshot-board.png)
![Details and note](docs/screenshot-note.png)

## What it finds

Stablecoin dashboards usually show one price per coin. On Solana that price comes from DEX pools, and two things make it misleading:

1. **The top pool isn't always real.** On 11 Dec 2026, Coingecko's top two Solana pools for USDC were a day old and each claimed $1.8B of liquidity, about six times all of USDC's DEX liquidity on Solana. Peg Watch skips pools like that and says why.
2. **Quiet hours print wild prices.** A $3 trade in a thin pool can close an hour at $0.96. Peg Watch counts those hours as thin and leaves them out of the score, so a depeg on the board is one people actually traded at.

From the data captured on 11 Dec 2026 (in `test/fixtures`):

- **PYUSD** scored 80 ("Wobbly"). 141 of 168 hours had real trading, 2 of them closed outside ±0.5%, and the worst traded hour closed at $1.0099.
- **USDe** scored 21 ("Under stress") in its deepest Solana pool, USDe/PYUSD on Orca. Only 60 hours had $1,000+ traded, and 43 of those closed outside ±0.5%. Hourly closes in the week ranged from $0.961 to $1.054. Its Solana DEX liquidity is $4.4M, so its price on Solana moves far more than its global price suggests.

## How the score works

Start at 100, then:

- lose up to 40 for the worst hourly close with $1,000+ traded (a 2% miss loses all 40)
- lose up to 40 for the share of traded hours that closed outside $0.995 to $1.005
- lose 20 for under $1M of Solana DEX liquidity, or 10 for under $10M

Fewer than 24 traded hours in a week gives no score. 90+ is "Holding", 70 to 89 "Wobbly", below 70 "Under stress".

Each coin's price comes from one pool: the deepest pool that trades against SOL or another stablecoin, is at least 7 days old, and claims no more than twice the coin's total Solana DEX liquidity. If none of the coin's top pools pass, Peg Watch reads the coin's full pool list and tries again.

## Features

- Board of 7 USD stablecoins (USDC, USDT, PYUSD, USDG, USDe, USD1, USDS), worst first
- Per coin: score, last DEX price, global price, worst traded hour, hours off peg, share of thin hours, DEX liquidity, supply read from Solana, a 7-day sparkline with the ±0.5% band
- Details per coin: which pool was used, which pools were skipped and why
- Daily note built only from the numbers on the board (no AI text), with a Copy button
- Embeddable badge for any coin: `<iframe src="https://<your-site>/embed.html?mint=<mint>" width="320" height="120" style="border:0"></iframe>`

## How Coingecko API is used

All calls go through `api/cg.js`, which adds the key on the server and only forwards the paths below (see `api/_lib.js`). Responses are cached at the edge.

| Endpoint | What for | Cache |
| --- | --- | --- |
| `GET /onchain/networks/solana/tokens/multi/{mints}?include=top_pools` | One call for all 7 coins: price, total DEX reserve, 24h volume, supply, Coingecko coin id, and each coin's top pools | 60 s |
| `GET /onchain/networks/solana/tokens/{mint}/pools` | Only when every top pool fails the checks: the coin's wider pool list | 5 min |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/hour?aggregate=1&limit=168&token={mint}&currency=usd` | 7 days of hourly candles for the coin in its chosen pool | 5 min |
| `GET /simple/price?ids=...&vs_currencies=usd` | The global price across all venues, to compare with the Solana DEX price | 60 s |

## How Solana is used

- Every price, pool and volume number is Solana on-chain DEX data (Orca, Raydium, Meteora and others) served by Coingecko's on-chain API.
- `api/rpc.js` calls Solana JSON-RPC `getTokenSupply` for each mint to show the live supply straight from the chain. The proxy only forwards that one read-only method.

## Run it locally

Needs Node 20 or later. No packages to install.

```bash
cp .env.example .env     # then put your Coingecko key in .env
npm run dev              # http://localhost:3000
npm test                 # 20 unit tests on real captured data
```

Page test (optional): `npm i --no-save jsdom && node test/ui.jsdom.mjs .`

Environment variables:

- `COINGECKO_API_KEY`: optional Coingecko key. Without one, the app uses Coingecko's keyless endpoints (on-chain data through the public GeckoTerminal API, about 30 calls a minute)
- `COINGECKO_PLAN`: `pro` for a paid or Analyst key, `demo` for a free Demo key
- `SOLANA_RPC_URL`: optional, a private RPC URL (the public one is rate limited)


## Run it on a static host (no server, no keys)

The page also works as plain files, for example on GitHub Pages (the live link above). When the host has no `/api` functions, `src/direct.js` sends the same read-only calls straight from the browser to Coingecko's public on-chain API (GeckoTerminal) and api.coingecko.com. Token supply comes from Jupiter's keyless token API, since Solana's public RPC refuses browser calls. No key is needed, and nothing is signed or sent. To try it locally: `npx serve .` and open the printed address.

The keyless on-chain API allows only a few calls a minute per visitor, and a full read takes about a dozen, so the keyless page spaces its calls out and takes about a minute to fill. If a `data/board.json` saved within the last 3 hours sits next to the page, the page opens from it at once, and Refresh still does a live read.

## Deploy

Import the repo on Vercel with framework preset "Other" and no build command. Add the three environment variables. `index.html` and `embed.html` are static, and the two files in `api/` become serverless functions.

## Project layout

- `src/peg.js`: pool checks, peg stats, score (pure functions)
- `src/load.js`: fetches the data through the two proxies
- `src/note.js`: the daily note
- `src/app.js`: the board and the badge
- `api/`: the Coingecko and Solana RPC proxies
- `test/`: unit tests and a jsdom page test, on fixtures captured from live data on 11 Dec 2026

## Limits

- One pool per coin. A coin traded across many pools may look worse in its deepest pool than across Solana as a whole.
- The $1,000 thin-hour line is a judgement call. It's one constant in `src/peg.js`.
- Prices are hourly closes, so a spike inside an hour that closed back on peg doesn't count.

Data from [CoinGecko](https://www.coingecko.com/en/api). Not financial advice.

## License

MIT
