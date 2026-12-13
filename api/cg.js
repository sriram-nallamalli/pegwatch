// GET /api/cg?path=<allowed Coingecko path>&<allowed query>
// Allowed paths: onchain tokens/multi, tokens/{mint}/pools, pools/{pool}/ohlcv/hour, simple/price.
// Adds the Coingecko key on the server.
import { buildCoingeckoRequest, relay, fail } from "./_lib.js";

export default async function handler(req, res) {
  try {
    const { path, ...query } = req.query ?? {};
    const { url, headers, cacheSeconds } = buildCoingeckoRequest(path, query, process.env);
    await relay(res, await fetch(url, { headers }), cacheSeconds);
  } catch (err) {
    fail(res, err);
  }
}
