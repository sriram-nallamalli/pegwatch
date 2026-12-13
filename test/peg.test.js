// Fixtures are GeckoTerminal data captured on 11 Dec 2026. See test/fixtures/README.md.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readTokens, readPools, choosePool, readCandles, pegStats, pegScore, grade, sparkPath, sparkY, pct, usd, STABLES } from "../src/peg.js";

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url)));
const NOW = Date.parse("2026-12-11T18:10:00Z");
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const PYUSD = "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo";
const USDE = "DEkqHyPN7GMRJ5cArtQFAWefqbZb33Hyf6s5iCwjEonT";

test("stable list has 7 unique mints", () => {
  assert.equal(STABLES.length, 7);
  assert.equal(new Set(STABLES.map((s) => s.mint)).size, 7);
});

test("readTokens joins top pools to their tokens", () => {
  const t = readTokens(fx("cg-multi-stables.json"));
  assert.deepEqual(Object.keys(t).sort(), [PYUSD, USDE, USDC].sort());
  assert.equal(t[USDC].symbol, "USDC");
  assert.equal(t[USDC].reserveUsd, 293328218);
  assert.equal(t[PYUSD].pools.length, 3);
  assert.equal(t[PYUSD].pools[0].base, PYUSD);
  assert.equal(t[PYUSD].pools[0].quote, USDC);
});

test("fake USDC pools are rejected, with every reason", () => {
  const t = readTokens(fx("cg-multi-stables.json"));
  const { pool, rejected } = choosePool(t[USDC].pools, USDC, t[USDC].reserveUsd, NOW);
  assert.equal(pool, null);
  assert.equal(rejected.length, 3);
  assert.match(rejected[0].why, /volatile/);
  assert.match(rejected[0].why, /more liquidity than the token has/);
  assert.match(rejected[0].why, /less than a week old/);
  assert.doesNotMatch(rejected[2].why, /week/); // the Monero pool is old, just paired with a volatile coin
});

test("USDC falls back to a real stable pair from its pool list", () => {
  const t = readTokens(fx("cg-multi-stables.json"));
  const { pool } = choosePool(readPools(fx("cg-pools-usdc.json")), USDC, t[USDC].reserveUsd, NOW);
  assert.equal(pool.address, "9tXiuRRw7kbejLhZXtxDxYs2REe43uH2e7k1kocgdM9B");
});

test("PYUSD and USDe pick their deepest stable pairs", () => {
  const t = readTokens(fx("cg-multi-stables.json"));
  assert.equal(choosePool(t[PYUSD].pools, PYUSD, t[PYUSD].reserveUsd, NOW).pool.name, "PYUSD / USDC");
  assert.equal(choosePool(t[USDE].pools, USDE, t[USDE].reserveUsd, NOW).pool.name, "USDe / PYUSD");
});

test("readCandles sorts oldest first and drops bad rows", () => {
  const c = readCandles({ data: { attributes: { ohlcv_list: [[200, 1, 1, 1, 1.001, 5], [100, 1, 1, 1, 0.999, 9], [300, 1, 1, 1, 0, 1], [400, 1, 1, 1, "x", 1]] } } });
  assert.deepEqual(c.map((k) => k.t), [100, 200]);
  assert.deepEqual(readCandles({}), []);
});

test("PYUSD week: real numbers from 11 Dec", () => {
  const s = pegStats(readCandles(fx("cg-ohlcv-pyusd.json")));
  assert.equal(s.hoursWithTrades, 168);
  assert.equal(s.tradedHours, 141);
  assert.equal(s.offPegHours, 2);
  assert.ok(Math.abs(s.worst.price - 1.00990) < 1e-5);
  assert.ok(s.vwDev > 0.0019 && s.vwDev < 0.002);
  assert.equal(pegScore(s, 15721827), 80);
  assert.equal(grade(80), "Wobbly");
});

test("USDe week: thin and well off peg in its Solana pool", () => {
  const s = pegStats(readCandles(fx("cg-ohlcv-usde.json")));
  assert.equal(s.hoursWithTrades, 156); // 12 hours had no trades at all
  assert.equal(s.tradedHours, 60);
  assert.equal(s.offPegHours, 43);
  assert.ok(s.thinShare > 0.64 && s.thinShare < 0.65);
  assert.equal(pegScore(s, 4365654), 21);
  assert.equal(grade(21), "Under stress");
});

test("thin hours don't set the worst price", () => {
  const k = (t, c, v) => ({ t: t * 3600, o: c, h: c, l: c, c, v });
  const candles = [];
  for (let i = 0; i < 48; i++) candles.push(k(i, 1.0005, 50000));
  candles.push(k(48, 0.96, 3)); // a $3 trade at 0.96
  const s = pegStats(candles);
  assert.equal(s.rawWorst.price, 0.96);
  assert.equal(s.worst.price, 1.0005);
  assert.equal(s.offPegHours, 0);
  assert.equal(pegScore(s, 5e7), 99);
});

test("window keeps only the last 7 days", () => {
  const k = (h, c) => ({ t: h * 3600, o: c, h: c, l: c, c, v: 5000 });
  const s = pegStats([k(0, 0.9), ...Array.from({ length: 168 }, (_, i) => k(i + 1, 1))]);
  assert.equal(s.hoursWithTrades, 168);
  assert.equal(s.worst.price, 1);
});

test("score rules", () => {
  assert.equal(pegScore(null, 1e9), null);
  const base = { tradedHours: 100, offPegHours: 0, worst: { dev: 0 } };
  assert.equal(pegScore({ ...base, tradedHours: 23 }, 1e9), null);
  assert.equal(pegScore(base, 1e9), 100);
  assert.equal(pegScore(base, 5e6), 90);
  assert.equal(pegScore(base, 5e5), 80);
  assert.equal(pegScore(base, null), 80);
  assert.equal(pegScore({ ...base, worst: { dev: -0.03 } }, 1e9), 60);
  assert.equal(pegScore({ ...base, offPegHours: 50 }, 1e9), 80);
  assert.equal(pegScore({ tradedHours: 100, offPegHours: 100, worst: { dev: 0.5 } }, 0), 0);
  assert.equal(grade(null), "Too thin to judge");
  assert.equal(grade(90), "Holding");
});

test("sparkline scale and helpers", () => {
  const p = sparkPath([{ t: 0, c: 1 }, { t: 10, c: 1.05 }, { t: 20, c: 0.98 }], 100, 40);
  assert.equal(p, "M0.0,20.0 L50.0,0.0 L100.0,40.0");
  assert.equal(sparkPath([]), "");
  assert.ok(Math.abs(sparkY(1.005, 40) - 15) < 1e-9);
  assert.equal(pct(-0.0123), "-1.23%");
  assert.equal(pct(0.005, 1), "+0.5%");
  assert.equal(usd(293328218), "$293.3M");
  assert.equal(usd(1812400000), "$1.81B");
  assert.equal(usd(null), "–");
});
