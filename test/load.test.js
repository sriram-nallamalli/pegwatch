import test from "node:test";
import assert from "node:assert/strict";
import { loadBoard, sortRows } from "../src/load.js";
import { buildNote } from "../src/note.js";
import { fixtureApi } from "./fixture-api.js";

const NOW = Date.parse("2026-12-11T18:10:00Z");

test("board loads all 7 rows and keeps going when some calls fail", async () => {
  const log = [];
  const { rows } = await loadBoard(fixtureApi(log), { now: NOW });
  assert.equal(rows.length, 7);
  const by = Object.fromEntries(rows.map((r) => [r.symbol, r]));
  assert.equal(by.PYUSD.score, 80);
  assert.equal(by.USDe.score, 21);
  assert.equal(by.PYUSD.pool.name, "PYUSD / USDC");
  assert.equal(by.PYUSD.supplyOnChain, 670934960);
  assert.equal(by.PYUSD.globalPrice, 0.9996);
  assert.equal(by.PYUSD.candles.length, 168);
  // USDC: top pools rejected, fallback found the real pair, but no candles in the fixtures
  assert.equal(by.USDC.rejected.length, 3);
  assert.equal(by.USDC.pool.address, "9tXiuRRw7kbejLhZXtxDxYs2REe43uH2e7k1kocgdM9B");
  assert.equal(by.USDC.score, null);
  assert.match(by.USDC.errors.join(" "), /Price history failed/);
  // Mints with no fixture data
  assert.equal(by.USDT.token, null);
  assert.match(by.USDT.errors[0], /no on-chain data/);
  // One multi call, one price call, one fallback pool list, two candle reads that matched + one that failed
  assert.equal(log.filter((l) => l.path?.includes("/tokens/multi/")).length, 1);
  assert.equal(log.filter((l) => l.path === "simple/price").length, 1);
  assert.equal(log.filter((l) => l.path?.endsWith("/pools")).length, 1);
  const candleCalls = log.filter((l) => l.path?.endsWith("/ohlcv/hour"));
  assert.equal(candleCalls.length, 3);
  assert.deepEqual(candleCalls[0].query, { aggregate: "1", limit: "168", token: candleCalls[0].query.token, currency: "usd" });
  assert.equal(log.filter((l) => l.method === "getTokenSupply").length, 3);
});

test("sortRows puts the weakest scored coin first and unscored last", async () => {
  const { rows } = await loadBoard(fixtureApi(), { now: NOW });
  const order = sortRows(rows).map((r) => r.symbol);
  assert.deepEqual(order.slice(0, 2), ["USDe", "PYUSD"]);
  assert.equal(order.length, 7);
});

test("daily note says only what the rows show", async () => {
  const { rows } = await loadBoard(fixtureApi(), { now: NOW });
  const note = buildNote(rows, NOW);
  const lines = note.split("\n");
  assert.equal(lines[0], "Solana stablecoin peg check, 2026-12-11, last 7 days of hourly DEX prices.");
  assert.match(note, /0 of 2 scored USD stablecoins stayed within ±0.5%/);
  assert.match(note, /Weakest: USDe \(score 21\), traded at 1\.0537 on 9 Dec, 14:00 UTC, 43 of 60 traded hours off peg\./);
  assert.match(note, /Deepest DEX liquidity: PYUSD at \$15\.7M\./);
  assert.match(note, /Not scored \(too little trading or no trusted pool\): USDT, USDG, USD1, USDS\./);
  // The fixture has no pool list for USDC, so its row failed to load rather than being thin.
  assert.match(note, /Not loaded this time \(data source busy\): USDC\./);
  assert.match(lines.at(-1), /CoinGecko/);
  assert.ok(note.length < 1000, "fits in a newsletter blurb");
});

test("note with nothing scored", () => {
  const note = buildNote([{ symbol: "USDC", score: null }], NOW);
  assert.match(note, /Not enough trading data/);
});

test("note flags charts that look worse than the market", () => {
  const row = (symbol, score, stats, reserveUsd) => ({ symbol, score, stats, token: { reserveUsd }, globalPrice: 1 });
  const rows = [
    row("AAA", 99, { offPegHours: 0, tradedHours: 100, thinShare: 0.7, worst: { dev: 0.001, price: 1.001, t: 0 }, rawWorst: { dev: -0.04, price: 0.96, t: 0 }, lastClose: 1.004 }, 2e6),
    row("BBB", 100, { offPegHours: 0, tradedHours: 160, thinShare: 0.05, worst: { dev: 0, price: 1, t: 0 }, rawWorst: { dev: 0, price: 1, t: 0 }, lastClose: 1 }, 9e8),
  ];
  const note = buildNote(rows, NOW);
  assert.match(note, /2 of 2 scored/);
  assert.doesNotMatch(note, /Weakest/);
  assert.match(note, /Careful with AAA charts: 70% of hours had under \$1K traded, and those quiet hours printed 0\.9600\./);
  assert.match(note, /Biggest gap to the global price: AAA, \+0\.40%/);
});
