// Pure peg maths. No network, no DOM, so every number on the page is tested.

export const SOL_MINT = "So11111111111111111111111111111111111111112";

// USD stablecoins on Solana. Mints checked against Coingecko and the issuers' pages, 11 Dec 2026.
export const STABLES = [
  { symbol: "USDC", name: "USD Coin", mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" },
  { symbol: "USDT", name: "Tether USD", mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB" },
  { symbol: "PYUSD", name: "PayPal USD", mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo" },
  { symbol: "USDG", name: "Global Dollar", mint: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH" },
  { symbol: "USDe", name: "Ethena USDe", mint: "DEkqHyPN7GMRJ5cArtQFAWefqbZb33Hyf6s5iCwjEonT" },
  { symbol: "USD1", name: "World Liberty USD1", mint: "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB" },
  { symbol: "USDS", name: "Sky Dollar", mint: "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA" },
];

const TRUSTED_COUNTERPARTS = new Set([SOL_MINT, ...STABLES.map((s) => s.mint)]);

export const BAND = 0.005; // ±0.5% counts as on peg
export const MIN_VOLUME = 1000; // an hour with less than $1,000 traded is "thin"
export const WINDOW_HOURS = 168; // 7 days
export const MIN_POOL_AGE_DAYS = 7;

const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const mintOf = (id) => (typeof id === "string" ? id.replace(/^solana_/, "") : null);

/** Token rows from GET onchain/networks/solana/tokens/multi/{mints}?include=top_pools. */
export function readTokens(json) {
  const pools = new Map();
  for (const inc of json?.included ?? []) if (inc.type === "pool") pools.set(inc.id, readPool(inc));
  const out = {};
  for (const t of json?.data ?? []) {
    const a = t.attributes ?? {};
    if (!a.address) continue;
    out[a.address] = {
      mint: a.address,
      symbol: a.symbol ?? null,
      name: a.name ?? null,
      decimals: num(a.decimals),
      coingeckoId: a.coingecko_coin_id ?? null,
      priceUsd: num(a.price_usd),
      reserveUsd: num(a.total_reserve_in_usd),
      volume24hUsd: num(a.volume_usd?.h24),
      supply: num(a.normalized_total_supply),
      pools: (t.relationships?.top_pools?.data ?? []).map((p) => pools.get(p.id)).filter(Boolean),
    };
  }
  return out;
}

/** One pool from either an `included` entry or a row of tokens/{mint}/pools. */
export function readPool(p) {
  const a = p?.attributes ?? {};
  const r = p?.relationships ?? {};
  return {
    address: a.address ?? mintOf(p?.id),
    name: a.name ?? "",
    reserveUsd: num(a.reserve_in_usd),
    volume24hUsd: num(a.volume_usd?.h24),
    createdAt: a.pool_created_at ? Date.parse(a.pool_created_at) : null,
    base: mintOf(r.base_token?.data?.id),
    quote: mintOf(r.quote_token?.data?.id),
  };
}

export function readPools(json) {
  return (json?.data ?? []).filter((p) => p.type === "pool").map(readPool);
}

/**
 * Pick the pool whose price we trust for this token. The top pool by volume is
 * not always real: on 11 Dec 2026 USDC's top two "pools" were a day old and claimed
 * $1.8B each, six times all of USDC's DEX liquidity. So a pool must trade against
 * SOL or another stablecoin, be at least a week old, and not claim more than twice
 * the token's total DEX reserve. Among those, the deepest wins.
 */
export function choosePool(pools, mint, tokenReserveUsd, now) {
  const rejected = [];
  const ok = [];
  for (const p of pools ?? []) {
    const other = p.base === mint ? p.quote : p.quote === mint ? p.base : null;
    const fails = [];
    if (!other) fails.push("does not trade this token");
    else if (!TRUSTED_COUNTERPARTS.has(other)) fails.push("paired with a volatile token");
    if (!(p.reserveUsd > 0)) fails.push("no liquidity");
    else if (tokenReserveUsd > 0 && p.reserveUsd > 2 * tokenReserveUsd) fails.push("claims more liquidity than the token has");
    if (!p.createdAt || now - p.createdAt < MIN_POOL_AGE_DAYS * 86400e3) fails.push("less than a week old");
    if (fails.length) rejected.push({ address: p.address, name: p.name, why: fails.join(", ") });
    else ok.push(p);
  }
  ok.sort((a, b) => b.reserveUsd - a.reserveUsd);
  return { pool: ok[0] ?? null, rejected };
}

/** Candles from GET .../pools/{pool}/ohlcv/hour, oldest first. */
export function readCandles(json) {
  const list = json?.data?.attributes?.ohlcv_list ?? [];
  return list
    .map(([t, o, h, l, c, v]) => ({ t: Number(t), o: Number(o), h: Number(h), l: Number(l), c: Number(c), v: Number(v) }))
    .filter((k) => Number.isFinite(k.t) && Number.isFinite(k.c) && k.c > 0)
    .sort((a, b) => a.t - b.t);
}

/**
 * Peg stats for the last 7 days of hourly candles.
 * Thin hours (under $1,000 traded) are counted but kept out of the worst price
 * and off-peg hours: one $3 trade can print 0.96 in a quiet pool, and that is
 * not a depeg anyone could have traded at.
 */
export function pegStats(candles, { band = BAND, minVolume = MIN_VOLUME, hours = WINDOW_HOURS } = {}) {
  if (!candles?.length) return null;
  const end = candles[candles.length - 1].t;
  const win = candles.filter((k) => k.t > end - hours * 3600);
  const traded = win.filter((k) => k.v >= minVolume);
  const dev = (k) => k.c - 1;
  const worstOf = (list) => list.reduce((w, k) => (!w || Math.abs(dev(k)) > Math.abs(w.dev) ? { dev: dev(k), price: k.c, t: k.t } : w), null);
  const vol = traded.reduce((s, k) => s + k.v, 0);
  const vwDev = vol > 0 ? traded.reduce((s, k) => s + k.v * Math.abs(dev(k)), 0) / vol : null;
  return {
    hours,
    hoursWithTrades: win.length,
    tradedHours: traded.length,
    thinShare: 1 - traded.length / hours,
    rawWorst: worstOf(win),
    worst: worstOf(traded),
    offPegHours: traded.filter((k) => Math.abs(dev(k)) > band).length,
    vwDev,
    lastClose: win[win.length - 1].c,
    volumeUsd: win.reduce((s, k) => s + k.v, 0),
    end,
  };
}

/**
 * 0 to 100. Starts at 100 and loses:
 *  up to 40 for the worst traded price (all 40 at a 2% miss),
 *  up to 40 for the share of traded hours outside ±0.5%,
 *  20 for under $1M of DEX liquidity, 10 for under $10M.
 * Fewer than 24 traded hours in a week gives no score, because there is too little to judge.
 */
export function pegScore(stats, reserveUsd) {
  if (!stats || stats.tradedHours < 24 || !stats.worst) return null;
  const worst = Math.min(1, Math.abs(stats.worst.dev) / 0.02) * 40;
  const off = (stats.offPegHours / stats.tradedHours) * 40;
  const liq = !(reserveUsd >= 1e6) ? 20 : reserveUsd < 1e7 ? 10 : 0;
  return Math.max(0, Math.round(100 - worst - off - liq));
}

export function grade(score) {
  if (score === null || score === undefined) return "Too thin to judge";
  if (score >= 90) return "Holding";
  if (score >= 70) return "Wobbly";
  return "Under stress";
}

/** SVG path for a sparkline between lo and hi (default 0.98 to 1.02), clamped. */
export function sparkPath(candles, w = 240, h = 48, lo = 0.98, hi = 1.02) {
  if (!candles?.length) return "";
  const t0 = candles[0].t;
  const span = Math.max(1, candles[candles.length - 1].t - t0);
  const y = (p) => h - ((Math.min(hi, Math.max(lo, p)) - lo) / (hi - lo)) * h;
  return candles
    .map((k, i) => `${i ? "L" : "M"}${(((k.t - t0) / span) * w).toFixed(1)},${y(k.c).toFixed(1)}`)
    .join(" ");
}

/** y position of a price on the same scale, for drawing the ±0.5% band. */
export function sparkY(p, h = 48, lo = 0.98, hi = 1.02) {
  return h - ((Math.min(hi, Math.max(lo, p)) - lo) / (hi - lo)) * h;
}

export const pct = (x, digits = 2) => (x === null || x === undefined ? "–" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(digits)}%`);

export function usd(x) {
  if (x === null || x === undefined) return "–";
  const a = Math.abs(x);
  if (a >= 1e9) return `$${(x / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(x / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `$${(x / 1e3).toFixed(0)}K`;
  return `$${x.toFixed(0)}`;
}
