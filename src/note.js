// The daily note: a short plain-text summary built only from the numbers on the board.
// No language model writes it, so every claim in it can be traced to a row.
import { BAND, MIN_VOLUME, pct, usd } from "./peg.js";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const when = (t) => {
  const d = new Date(t * 1000);
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}, ${d.toISOString().slice(11, 16)} UTC`;
};

export function buildNote(rows, at = Date.now()) {
  const day = new Date(at).toISOString().slice(0, 10);
  const scored = rows.filter((r) => r.score !== null);
  const lines = [`Solana stablecoin peg check, ${day}, last 7 days of hourly DEX prices.`];
  if (!scored.length) {
    lines.push("Not enough trading data today to score any stablecoin.");
    lines.push("Data: CoinGecko API, Solana RPC. Made with Peg Watch.");
    return lines.join("\n");
  }

  const held = scored.filter((r) => r.stats.offPegHours === 0);
  lines.push(`${held.length} of ${scored.length} scored USD stablecoins stayed within ±${BAND * 100}% in every hour with real trading.`);

  const weakest = [...scored].sort((a, b) => a.score - b.score)[0];
  if (weakest.stats.offPegHours > 0 || Math.abs(weakest.stats.worst.dev) > BAND) {
    lines.push(
      `Weakest: ${weakest.symbol} (score ${weakest.score}), traded at ${weakest.stats.worst.price.toFixed(4)} on ${when(weakest.stats.worst.t)}, ` +
        `${weakest.stats.offPegHours} of ${weakest.stats.tradedHours} traded hours off peg.`,
    );
  }

  // The chart can look worse than the market. Say so when thin hours print wild prices.
  const noisy = scored
    .filter((r) => r.stats.rawWorst && Math.abs(r.stats.rawWorst.dev) - Math.abs(r.stats.worst.dev) > 0.01)
    .sort((a, b) => b.stats.thinShare - a.stats.thinShare)[0];
  if (noisy) {
    lines.push(
      `Careful with ${noisy.symbol} charts: ${Math.round(noisy.stats.thinShare * 100)}% of hours had under ${usd(MIN_VOLUME)} traded, ` +
        `and those quiet hours printed ${noisy.stats.rawWorst.price.toFixed(4)}. Hours with real volume never went past ${noisy.stats.worst.price.toFixed(4)}.`,
    );
  }

  const deepest = [...scored].sort((a, b) => (b.token.reserveUsd ?? 0) - (a.token.reserveUsd ?? 0))[0];
  lines.push(`Deepest DEX liquidity: ${deepest.symbol} at ${usd(deepest.token.reserveUsd)}.`);

  const gaps = scored
    .filter((r) => r.globalPrice && r.stats.lastClose)
    .map((r) => ({ r, gap: r.stats.lastClose - r.globalPrice }))
    .sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
  if (gaps.length && Math.abs(gaps[0].gap) >= 0.001) {
    lines.push(`Biggest gap to the global price: ${gaps[0].r.symbol}, ${pct(gaps[0].gap / gaps[0].r.globalPrice)} on Solana DEXs.`);
  }

  const failed = (r) => (r.errors ?? []).some((e) => /^(Pool list|Price history) failed/.test(e));
  const unscored = rows.filter((r) => r.score === null && !failed(r)).map((r) => r.symbol);
  const unloaded = rows.filter((r) => r.score === null && failed(r)).map((r) => r.symbol);
  if (unscored.length) lines.push(`Not scored (too little trading or no trusted pool): ${unscored.join(", ")}.`);
  if (unloaded.length) lines.push(`Not loaded this time (data source busy): ${unloaded.join(", ")}.`);
  lines.push("Data: CoinGecko API, Solana RPC. Made with Peg Watch.");
  return lines.join("\n");
}
