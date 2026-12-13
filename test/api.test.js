import test from "node:test";
import assert from "node:assert/strict";
import { buildCoingeckoRequest, buildRpcRequest, BadRequest } from "../api/_lib.js";

const env = { COINGECKO_API_KEY: "k", COINGECKO_PLAN: "pro" };
const M = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const POOL = "9tXiuRRw7kbejLhZXtxDxYs2REe43uH2e7k1kocgdM9B";

test("allowed Coingecko requests", () => {
  const multi = buildCoingeckoRequest(`onchain/networks/solana/tokens/multi/${M},${M}`, { include: "top_pools" }, env);
  assert.equal(multi.url, `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/multi/${M},${M}?include=top_pools`);
  assert.equal(multi.headers["x-cg-pro-api-key"], "k");
  const o = buildCoingeckoRequest(`/onchain/networks/solana/pools/${POOL}/ohlcv/hour`, { aggregate: "1", limit: "168", token: M, currency: "usd" }, env);
  assert.match(o.url, /ohlcv\/hour\?aggregate=1&limit=168&token=EPjF/);
  assert.equal(o.cacheSeconds, 300);
  const s = buildCoingeckoRequest("simple/price", { ids: "usd-coin,paypal-usd", vs_currencies: "usd" }, { COINGECKO_API_KEY: "d", COINGECKO_PLAN: "demo" });
  assert.equal(s.url, "https://api.coingecko.com/api/v3/simple/price?ids=usd-coin%2Cpaypal-usd&vs_currencies=usd");
  assert.equal(s.headers["x-cg-demo-api-key"], "d");
  assert.ok(buildCoingeckoRequest(`onchain/networks/solana/tokens/${M}/pools`, {}, env).url.endsWith("/pools"));
});

test("everything else is refused", () => {
  const bad = [
    ["coins/list", {}],
    [`onchain/networks/eth/tokens/multi/${M}`, {}],
    [`onchain/networks/solana/tokens/multi/${M}`, { include: "everything" }],
    [`onchain/networks/solana/pools/${POOL}/ohlcv/hour`, { limit: "5000" }],
    [`onchain/networks/solana/pools/${POOL}/ohlcv/hour`, { token: "../../x" }],
    [`onchain/networks/solana/pools/${POOL}/ohlcv/day`, {}],
    ["simple/price", { ids: "usd-coin", vs_currencies: "eur" }],
    ["simple/price", { ids: "usd-coin", x_cg_pro_api_key: "steal" }],
    ["simple/price/../../key", {}],
  ];
  for (const [p, q] of bad) assert.throws(() => buildCoingeckoRequest(p, q, env), BadRequest, p);
});

test("rpc proxy only forwards getTokenSupply", () => {
  const r = buildRpcRequest({ method: "getTokenSupply", params: [M, { commitment: "processed", evil: 1 }] }, {});
  assert.equal(r.url, "https://api.mainnet-beta.solana.com");
  assert.deepEqual(JSON.parse(r.body).params, [M, { commitment: "confirmed" }]);
  assert.equal(buildRpcRequest({ method: "getTokenSupply", params: [M] }, { SOLANA_RPC_URL: "https://rpc.example" }).url, "https://rpc.example");
  assert.throws(() => buildRpcRequest({ method: "sendTransaction", params: [] }, {}), BadRequest);
  assert.throws(() => buildRpcRequest({ method: "getTokenSupply", params: ["nope"] }, {}), BadRequest);
  assert.throws(() => buildRpcRequest(null, {}), BadRequest);
});

test("without a key, on-chain calls go to the keyless GeckoTerminal API", () => {
  const r = buildCoingeckoRequest(`onchain/networks/solana/tokens/multi/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`, {}, {});
  assert.equal(r.url, "https://api.geckoterminal.com/api/v2/networks/solana/tokens/multi/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
  assert.deepEqual(r.headers, { accept: "application/json" });
  assert.throws(() => buildCoingeckoRequest("coins/list", {}, {}), BadRequest);
});
