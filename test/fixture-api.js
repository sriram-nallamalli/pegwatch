// A fake api that answers from the fixtures, for the load, note and page tests.
import { readFileSync } from "node:fs";

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url)));
const BY_MINT = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: "usdc",
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo": "pyusd",
  DEkqHyPN7GMRJ5cArtQFAWefqbZb33Hyf6s5iCwjEonT: "usde",
};

export function fixtureApi(log = []) {
  return {
    async cg(path, query) {
      log.push({ path, query });
      if (path.startsWith("onchain/networks/solana/tokens/multi/")) return fx("cg-multi-stables.json");
      if (path === "simple/price") return fx("cg-simple-price.json");
      const pools = path.match(/^onchain\/networks\/solana\/tokens\/(\w+)\/pools$/);
      if (pools) {
        if (BY_MINT[pools[1]] === "usdc") return fx("cg-pools-usdc.json");
        return { data: [] };
      }
      const ohlcv = path.match(/^onchain\/networks\/solana\/pools\/\w+\/ohlcv\/hour$/);
      if (ohlcv) {
        const name = BY_MINT[query.token];
        if (name === "pyusd" || name === "usde") return fx(`cg-ohlcv-${name}.json`);
        throw new Error("HTTP 404"); // no USDC candles were captured
      }
      throw new Error(`unexpected path ${path}`);
    },
    async rpc(method, params) {
      log.push({ method, params });
      const name = BY_MINT[params[0]];
      if (!name) throw new Error("HTTP 429");
      return fx(`rpc-supply-${name}.json`);
    },
  };
}
