# Fixtures

Captured from GeckoTerminal (the same on-chain data the Coingecko API serves) on 11 Dec 2026, about 18:08 UTC, and reshaped into the Coingecko API's JSON format.

As captured:
- the hourly candles in `cg-ohlcv-pyusd.json` (PYUSD in pool PYUSD/USDC 9tXiuRRw…) and `cg-ohlcv-usde.json` (USDe in pool USDe/PYUSD FXPopoKV…), 168 each
- token prices, total DEX reserves, 24h volumes, supplies and Coingecko ids in `cg-multi-stables.json`
- pool addresses, names and reserves for the PYUSD and USDe pools, and the reserve and same-day creation of the two Stellar/USDC pools

Filled in by hand for tests:
- the counterpart mints of the Stellar/USDC, MONERO/USDC and PYUSD/PRIME pools (marked "standin"), some pool creation dates and 24h pool volumes
- `cg-simple-price.json` (global prices) is made up
- the `rpc-supply-*.json` answers use the supplies above in Solana's `getTokenSupply` format

USDC has no candle fixture, so the tests also cover a coin whose price history fails to load.
