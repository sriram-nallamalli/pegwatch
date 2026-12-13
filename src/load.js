// Fetches everything for the board through an injected api, so tests run on fixtures.
// api.cg(path, query) -> Coingecko JSON (through /api/cg)
// api.rpc(method, params) -> Solana JSON-RPC answer (through /api/rpc)
import { STABLES, readTokens, readPools, choosePool, readCandles, pegStats, pegScore, grade, WINDOW_HOURS } from "./peg.js";

export async function loadRow(api, stable, token, now) {
  const row = { ...stable, token: token ?? null, pool: null, rejected: [], candles: [], stats: null, score: null, grade: grade(null), supplyOnChain: null, errors: [] };
  if (!token) {
    row.errors.push("Coingecko has no on-chain data for this mint");
    return row;
  }
  let pick = choosePool(token.pools, stable.mint, token.reserveUsd, now);
  row.rejected = pick.rejected;
  if (!pick.pool) {
    // The token's top pools all failed the checks, so look further down its pool list.
    try {
      const more = readPools(await api.cg(`onchain/networks/solana/tokens/${stable.mint}/pools`, { sort: "h24_volume_usd_desc" }));
      const seen = new Set(token.pools.map((p) => p.address));
      pick = choosePool(more.filter((p) => !seen.has(p.address)), stable.mint, token.reserveUsd, now);
      row.rejected = row.rejected.concat(pick.rejected);
    } catch (e) {
      row.errors.push(`Pool list failed: ${e.message}`);
    }
  }
  row.pool = pick.pool;

  const [ohlcv, supply] = await Promise.allSettled([
    row.pool
      ? api.cg(`onchain/networks/solana/pools/${row.pool.address}/ohlcv/hour`, { aggregate: "1", limit: String(WINDOW_HOURS), token: stable.mint, currency: "usd" })
      : Promise.resolve(null),
    api.rpc("getTokenSupply", [stable.mint]),
  ]);
  if (ohlcv.status === "fulfilled" && ohlcv.value) {
    row.candles = readCandles(ohlcv.value);
    row.stats = pegStats(row.candles);
    if (row.stats) row.candles = row.candles.filter((k) => k.t > row.stats.end - WINDOW_HOURS * 3600);
  } else if (ohlcv.status === "rejected") {
    row.errors.push(`Price history failed: ${ohlcv.reason.message}`);
  } else {
    row.errors.push("No trusted pool to read a price history from");
  }
  if (supply.status === "fulfilled") {
    const v = supply.value?.result?.value;
    if (v?.uiAmountString) row.supplyOnChain = Number(v.uiAmountString);
  } else {
    row.errors.push(`Solana supply read failed: ${supply.reason.message}`);
  }
  row.score = pegScore(row.stats, token.reserveUsd);
  row.grade = grade(row.score);
  if (row.score === null && row.errors.some((e) => /^(Pool list|Price history) failed/.test(e))) {
    row.grade = "Couldn't load, press Refresh";
  }
  return row;
}

export async function loadBoard(api, { now = Date.now(), stables = STABLES, onProgress = () => {} } = {}) {
  const mints = stables.map((s) => s.mint).join(",");
  const tokens = readTokens(await api.cg(`onchain/networks/solana/tokens/multi/${mints}`, { include: "top_pools" }));
  let done = 0;
  onProgress(done, stables.length);
  const rows = await Promise.all(stables.map(async (s) => {
    const row = await loadRow(api, s, tokens[s.mint], now);
    onProgress(++done, stables.length);
    return row;
  }));

  // Global price across all venues, to compare with the Solana DEX price.
  const ids = [...new Set(rows.map((r) => r.token?.coingeckoId).filter(Boolean))];
  if (ids.length) {
    try {
      const g = await api.cg("simple/price", { ids: ids.join(","), vs_currencies: "usd" });
      for (const r of rows) {
        const p = g?.[r.token?.coingeckoId]?.usd;
        r.globalPrice = Number.isFinite(p) ? p : null;
      }
    } catch (e) {
      for (const r of rows) r.errors.push(`Global price failed: ${e.message}`);
    }
  }
  return { rows, at: now };
}

/** Rows sorted for the table: scored rows by score (worst first), then the rest. */
export function sortRows(rows) {
  return [...rows].sort((a, b) => {
    if (a.score === null && b.score === null) return a.symbol.localeCompare(b.symbol);
    if (a.score === null) return 1;
    if (b.score === null) return -1;
    return a.score - b.score;
  });
}
