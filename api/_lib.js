// Request builders for the two serverless proxies. Pure, so they are tested
// without network. Keys only ever come from env and never reach the browser.
// Vercel skips files in /api whose names start with "_".

const B58 = "[1-9A-HJ-NP-Za-km-z]{32,44}";
const ADDR = new RegExp(`^${B58}$`);

// Each allowed path lists the query keys it takes and how to check each value.
const CG_ROUTES = [
  { re: new RegExp(`^onchain/networks/solana/tokens/multi/${B58}(,${B58}){0,29}$`), query: { include: /^top_pools$/ }, cache: 60 },
  { re: new RegExp(`^onchain/networks/solana/tokens/${B58}/pools$`), query: { page: /^[1-3]$/, sort: /^(h24_volume_usd_desc|h24_tx_count_desc)$/ }, cache: 300 },
  {
    re: new RegExp(`^onchain/networks/solana/pools/${B58}/ohlcv/hour$`),
    query: { aggregate: /^(1|4|12)$/, limit: /^([1-9]\d{0,2}|1000)$/, token: ADDR, currency: /^(usd|token)$/ },
    cache: 300,
  },
  { re: /^simple\/price$/, query: { ids: /^[a-z0-9-]{1,60}(,[a-z0-9-]{1,60}){0,19}$/, vs_currencies: /^usd$/ }, cache: 60 },
];

export class BadRequest extends Error {}

/**
 * Where a Coingecko request goes. With COINGECKO_API_KEY set: the Pro or Demo API.
 * Without a key: Coingecko's keyless endpoints. On-chain paths go to GeckoTerminal's
 * public API (Coingecko's on-chain data, same JSON, 30 calls a minute), because
 * api.coingecko.com refuses on-chain calls without a key.
 */
export function cgUpstream(clean, env) {
  const key = env.COINGECKO_API_KEY;
  if (!key) {
    if (clean.startsWith("onchain/")) return { url: `https://api.geckoterminal.com/api/v2/${clean.slice(8)}`, headers: { accept: "application/json" } };
    return { url: `https://api.coingecko.com/api/v3/${clean}`, headers: { accept: "application/json" } };
  }
  const demo = (env.COINGECKO_PLAN ?? "pro").toLowerCase() === "demo";
  const base = demo ? "https://api.coingecko.com/api/v3" : "https://pro-api.coingecko.com/api/v3";
  return { url: `${base}/${clean}`, headers: { accept: "application/json", [demo ? "x-cg-demo-api-key" : "x-cg-pro-api-key"]: key } };
}

export function buildCoingeckoRequest(path, query, env) {
  const clean = String(path ?? "").replace(/^\/+/, "");
  const route = CG_ROUTES.find((r) => r.re.test(clean));
  if (!route) throw new BadRequest("Path not allowed");
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) {
    const check = route.query[k];
    if (!check) throw new BadRequest(`Query parameter not allowed: ${k}`);
    if (!check.test(String(v))) throw new BadRequest(`Bad value for ${k}`);
    params.set(k, String(v));
  }
  const qs = params.toString();
  const up = cgUpstream(clean, env);
  return {
    url: `${up.url}${qs ? `?${qs}` : ""}`,
    headers: up.headers,
    cacheSeconds: route.cache,
  };
}

/** Only getTokenSupply is forwarded, and its params are rebuilt. */
export function buildRpcRequest(body, env) {
  const { method, params } = body ?? {};
  if (method !== "getTokenSupply") throw new BadRequest("Method not allowed");
  if (!Array.isArray(params) || !ADDR.test(params[0])) throw new BadRequest("Bad mint address");
  return {
    url: env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com",
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: [params[0], { commitment: "confirmed" }] }),
  };
}

/** Send an upstream response back without the key or upstream URL. */
export async function relay(res, upstream, cacheSeconds) {
  const text = await upstream.text();
  res.statusCode = upstream.status;
  res.setHeader("content-type", "application/json");
  if (upstream.ok && cacheSeconds) res.setHeader("cache-control", `s-maxage=${cacheSeconds}, stale-while-revalidate=${cacheSeconds}`);
  res.end(text);
}

export function fail(res, err) {
  const bad = err instanceof BadRequest;
  res.statusCode = bad ? 400 : 500;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ error: bad ? err.message : "Server error. Check the function logs and env vars." }));
  if (!bad) console.error(err);
}
