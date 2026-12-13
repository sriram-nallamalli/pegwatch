# Demo video script (under 3 minutes)

Record the live Vercel site. Loom or unlisted YouTube both work.

**0:00 to 0:20. The question.**
"Stablecoins are meant to be worth one dollar. On Solana, how close are they really? Peg Watch checks seven USD stablecoins every hour, using Coingecko's on-chain data."

**0:20 to 0:50. The board.**
Scroll the table. "Each coin gets a score out of 100 from its last 7 days of hourly prices on Solana DEXs. The worst one is at the top." Point at the score, the worst traded hour, hours off peg, and the sparkline with the green ±0.5% band.

**0:50 to 1:30. Why it's different.**
Open Details on USDC. "Coingecko's top pools for USDC on Solana included two that were a day old and claimed $1.8 billion each. That's more than all of USDC's DEX liquidity. Peg Watch skips pools like that and tells you why."
Point at the thin hours column. "Hours with under a thousand dollars traded are thin. A tiny trade can print 96 cents in a quiet pool, so those hours don't count toward the score."

**1:30 to 2:00. A real finding.**
Point at the weakest coin. Read its numbers: worst traded hour, hours off peg, liquidity. "If you hold this coin on Solana, your exit price can be well away from the global price shown next to it."

**2:00 to 2:30. Share it.**
Scroll to Today's note. "This note is written from the numbers on the board, nothing added. Copy it into a post or a newsletter." Click Copy note.
Open a coin's Details and show the badge snippet. Open `/embed.html?mint=<that mint>` in a new tab. "Any site can embed a live badge for one coin."

**2:30 to 2:50. How it's built.**
"Four Coingecko endpoints: tokens multi with top pools, the pool list, hourly OHLCV, and simple price. Solana RPC getTokenSupply for live supply. Keys stay on the server, and the code is open on GitHub."

**2:50. Close.**
"Peg Watch. Data from CoinGecko."
