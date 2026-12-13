// Page test of the board and the badge in jsdom, with fixture API answers.
// Run from the project folder: npm i --no-save jsdom && node test/ui.jsdom.mjs .
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const require = createRequire(import.meta.url);
const { JSDOM } = require("jsdom");
const dir = resolve(process.argv[2] ?? ".");
const { start, startEmbed } = await import(pathToFileURL(dir + "/src/app.js"));
const { fixtureApi } = await import(pathToFileURL(dir + "/test/fixture-api.js"));
const strip = (f) => readFileSync(`${dir}/${f}`, "utf8").replace(/<script[\s\S]*?<\/script>/g, "");
const assert = (c, m) => { if (!c) { console.error("FAIL:", m); process.exitCode = 1; } else console.log("ok -", m); };
const NOW = () => Date.parse("2026-12-11T18:10:00Z");

{
  const dom = new JSDOM(strip("index.html"), { url: "https://pegwatch.example/", pretendToBeVisual: true });
  const { document: d, window: w } = dom.window;
  let copied = null;
  Object.defineProperty(w.navigator, "clipboard", { value: { writeText: async (t) => { copied = t; } } });
  await start(d, w, { api: fixtureApi(), now: NOW });
  const rows = [...d.querySelectorAll("#rows tr")];
  assert(rows.length === 7, `7 rows (got ${rows.length})`);
  assert(rows[0].querySelector(".sym").textContent === "USDe", "weakest coin is first");
  assert(/21 · Under stress/.test(rows[0].textContent), "USDe shows score 21");
  assert(rows[0].querySelector(".grade").classList.contains("g-bad"), "USDe grade is red");
  assert(/80 · Wobbly/.test(rows[1].textContent), "PYUSD shows score 80");
  assert(/2 of 141/.test(rows[1].textContent), "PYUSD off-peg hours shown");
  assert(rows[1].querySelector("svg.spark path.line")?.getAttribute("d").startsWith("M0.0,"), "PYUSD has a sparkline");
  assert(rows[1].querySelector("svg.spark rect.band"), "sparkline has the ±0.5% band");
  const usdc = rows.find((r) => r.querySelector(".sym").textContent === "USDC");
  assert(/Couldn.t load, press Refresh/.test(usdc.textContent), "USDC whose history failed asks for a refresh");
  assert(/Skipped Stellar \/ USDC: paired with a volatile token, claims more liquidity than the token has, less than a week old/.test(usdc.textContent), "fake USDC pools explained");
  assert(/Price history failed/.test(usdc.textContent), "USDC error shown");
  assert(/embed\.html\?mint=EPjF/.test(usdc.textContent), "badge snippet shown");
  const usdt = rows.find((r) => r.querySelector(".sym").textContent === "USDT");
  assert(/no on-chain data/.test(usdt.textContent), "missing mint explained");
  assert(d.getElementById("k-scored").textContent === "2 of 7", "KPI: scored");
  assert(d.getElementById("k-holding").textContent === "0", "KPI: holding");
  assert(d.getElementById("k-weakest").textContent === "USDe (21)", "KPI: weakest");
  assert(d.getElementById("k-deepest").textContent === "USDC $293.3M", "KPI: deepest");
  const note = d.getElementById("note").value;
  assert(note.startsWith("Solana stablecoin peg check, 2026-12-11"), "note filled");
  d.getElementById("copy-note").click();
  await new Promise((r) => setTimeout(r, 10));
  assert(copied === note, "copy button copies the note");
  assert(/Updated 18:10 UTC/.test(d.getElementById("status").textContent), "status shows update time");
  assert(/CoinGecko/.test(d.querySelector("footer").textContent), "CoinGecko attribution in footer");

  // A failing API shows an error instead of a blank page
  const dom2 = new JSDOM(strip("index.html"), { url: "https://pegwatch.example/", pretendToBeVisual: true });
  await start(dom2.window.document, dom2.window, { api: { cg: async () => { throw new Error("COINGECKO_API_KEY is not set"); }, rpc: async () => ({}) }, now: NOW });
  assert(/Couldn't load prices: COINGECKO_API_KEY/.test(dom2.window.document.getElementById("status").textContent), "API failure is shown");
}

{
  const dom = new JSDOM(strip("embed.html"), { url: "https://pegwatch.example/embed.html?mint=2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo" });
  const { document: d, window: w } = dom.window;
  await startEmbed(d, w, { api: fixtureApi(), now: NOW });
  const t = d.getElementById("badge").textContent;
  assert(/PYUSD/.test(t) && /80 · Wobbly/.test(t), "badge shows PYUSD score");
  assert(/Worst traded hour 1\.0099/.test(t), "badge shows worst hour");
  assert(/CoinGecko/.test(t), "badge carries CoinGecko attribution");
  const dom2 = new JSDOM(strip("embed.html"), { url: "https://pegwatch.example/embed.html?mint=nope" });
  await startEmbed(dom2.window.document, dom2.window, { api: fixtureApi(), now: NOW });
  assert(/Unknown stablecoin/.test(dom2.window.document.getElementById("badge").textContent), "unknown mint handled");
}

{
  // Opens from the hourly snapshot without calling the API.
  const live = fixtureApi();
  const { loadBoard } = await import(pathToFileURL(dir + "/src/load.js"));
  const snap = JSON.parse(JSON.stringify(await loadBoard(live, { now: NOW() })));
  const dom = new JSDOM(strip("index.html"), { url: "https://pegwatch.example/", pretendToBeVisual: true });
  const { document: d, window: w } = dom.window;
  let calls = 0;
  const api = { cg: async () => { calls++; throw new Error("no"); }, rpc: async () => { calls++; throw new Error("no"); } };
  await start(d, w, { api, now: NOW, loadSnapshot: async () => snap });
  assert(d.querySelectorAll("#rows tr").length === 7, "snapshot: 7 rows");
  assert(calls === 0, "snapshot: no API calls");
  assert(/hourly check/.test(d.getElementById("status").textContent), "snapshot: status says hourly check");
  const { readSnapshot } = await import(pathToFileURL(dir + "/src/app.js"));
  const old = { location: { href: "https://x.example/" }, fetch: async () => new Response(JSON.stringify({ at: 0, rows: [] })) };
  assert((await readSnapshot(old, NOW())) === null, "snapshot: stale file ignored");
  const fresh = { location: { href: "https://x.example/" }, fetch: async () => new Response(JSON.stringify({ at: NOW(), rows: [] })) };
  assert((await readSnapshot(fresh, NOW()))?.rows.length === 0, "snapshot: fresh file read");
}
