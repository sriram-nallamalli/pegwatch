import "./direct.js";
// Page logic. DOM only; the maths lives in peg.js, the fetching in load.js.
import { STABLES, BAND, MIN_VOLUME, readTokens, sparkPath, sparkY, pct, usd } from "./peg.js";
import { loadBoard, loadRow, sortRows } from "./load.js";
import { buildNote, when } from "./note.js";

export function httpApi(fetchFn = globalThis.fetch.bind(globalThis)) {
  const check = async (r) => {
    if (!r.ok) {
      let msg = `HTTP ${r.status}`;
      try {
        const e = (await r.json()).error;
        msg = typeof e === "string" ? e : e?.message ?? msg;
      } catch {}
      throw new Error(msg);
    }
    return r.json();
  };
  return {
    cg: (path, query = {}) => fetchFn(`/api/cg?${new URLSearchParams({ path, ...query })}`).then(check),
    rpc: (method, params) =>
      fetchFn("/api/rpc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ method, params }) }).then(check),
  };
}

const SVG = "http://www.w3.org/2000/svg";

function el(d, tag, attrs = {}, ...kids) {
  const n = d.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else n.setAttribute(k, v);
  }
  for (const k of kids) if (k !== null && k !== undefined) n.append(k);
  return n;
}

/** Sparkline with the ±0.5% band shaded. Returns an <svg> element. */
export function spark(d, candles, w = 160, h = 40) {
  const s = d.createElementNS(SVG, "svg");
  s.setAttribute("viewBox", `0 0 ${w} ${h}`);
  s.setAttribute("width", w);
  s.setAttribute("height", h);
  s.setAttribute("class", "spark");
  s.setAttribute("role", "img");
  const band = d.createElementNS(SVG, "rect");
  const top = sparkY(1 + BAND, h);
  band.setAttribute("x", 0);
  band.setAttribute("y", top.toFixed(1));
  band.setAttribute("width", w);
  band.setAttribute("height", (sparkY(1 - BAND, h) - top).toFixed(1));
  band.setAttribute("class", "band");
  s.append(band);
  const mid = d.createElementNS(SVG, "line");
  for (const [k, v] of Object.entries({ x1: 0, x2: w, y1: sparkY(1, h), y2: sparkY(1, h), class: "par" })) mid.setAttribute(k, v);
  s.append(mid);
  if (candles?.length) {
    const p = d.createElementNS(SVG, "path");
    p.setAttribute("d", sparkPath(candles, w, h));
    p.setAttribute("class", "line");
    s.append(p);
  }
  s.setAttribute("aria-label", candles?.length ? "7-day hourly price, band shows ±0.5%" : "No price history");
  return s;
}

const gradeClass = (r) => (r.score === null ? "g-none" : r.score >= 90 ? "g-ok" : r.score >= 70 ? "g-warn" : "g-bad");

function rowEl(d, r, origin) {
  const s = r.stats;
  const t = r.token;
  const details = el(d, "details", { class: "more" }, el(d, "summary", { text: "Details" }));
  const info = [];
  if (r.pool) info.push(`Price from pool ${r.pool.name} (${usd(r.pool.reserveUsd)} liquidity), the deepest pair against SOL or another stablecoin.`);
  for (const x of r.rejected) info.push(`Skipped ${x.name || x.address}: ${x.why}.`);
  if (s && s.rawWorst && s.rawWorst.price !== s.worst?.price) info.push(`Quiet hours (under ${usd(MIN_VOLUME)} traded) printed as far as ${s.rawWorst.price.toFixed(4)}; those are left out of the score.`);
  if (t?.supply && r.supplyOnChain) info.push(`Supply read from Solana: ${usd(r.supplyOnChain).replace("$", "")} tokens.`);
  for (const e of r.errors) info.push(e + ".");
  info.push(`Badge for your site: <iframe src="${origin}/embed.html?mint=${r.mint}" width="320" height="120" style="border:0"></iframe>`);
  details.append(el(d, "div", { class: "more-body" }, ...info.map((line) => el(d, "p", { text: line }))));

  return el(
    d,
    "tr",
    { "data-mint": r.mint },
    el(d, "th", { scope: "row" }, el(d, "span", { class: "sym", text: r.symbol }), el(d, "span", { class: "name", text: r.name })),
    el(d, "td", {}, el(d, "span", { class: `grade ${gradeClass(r)}`, text: r.score === null ? r.grade : `${r.score} · ${r.grade}` })),
    el(d, "td", { class: "num", text: s ? s.lastClose.toFixed(4) : t?.priceUsd ? t.priceUsd.toFixed(4) : "–" }),
    el(d, "td", { class: "num", text: r.globalPrice ? r.globalPrice.toFixed(4) : "–" }),
    el(d, "td", { class: "num", text: s?.worst ? `${s.worst.price.toFixed(4)} (${pct(s.worst.dev)})` : "–" }),
    el(d, "td", { class: "num", text: s ? `${s.offPegHours} of ${s.tradedHours}` : "–" }),
    el(d, "td", { class: "num", text: s ? `${Math.round(s.thinShare * 100)}%` : "–" }),
    el(d, "td", { class: "num", text: usd(t?.reserveUsd ?? null) }),
    el(d, "td", { class: "num", text: r.supplyOnChain ? usd(r.supplyOnChain).replace("$", "") : t?.supply ? usd(t.supply).replace("$", "") : "–" }),
    el(d, "td", {}, spark(d, r.candles)),
    el(d, "td", {}, details),
  );
}

// A GitHub Action reads the board every hour and saves it to data/board.json,
// so the page opens at once without spending the visitor's data allowance.
export const SNAPSHOT_MAX_AGE = 3 * 3600 * 1000;
export async function readSnapshot(w, now = Date.now()) {
  try {
    const r = await w.fetch(new URL("data/board.json", w.location.href).href, { cache: "no-cache" });
    if (!r.ok) return null;
    const j = await r.json();
    if (!Array.isArray(j?.rows) || !Number.isFinite(j?.at) || now - j.at > SNAPSHOT_MAX_AGE) return null;
    return j;
  } catch {
    return null;
  }
}

export async function start(d, w, { api = httpApi(), now = () => Date.now(), loadSnapshot = () => readSnapshot(w) } = {}) {
  const status = d.getElementById("status");
  const body = d.getElementById("rows");
  const noteBox = d.getElementById("note");
  // Base of this page, so the badge link works under a subpath like /pegwatch/.
  const origin = new URL(".", w.location.href).href.replace(/\/$/, "");

  function show(rows, at, source) {
    body.replaceChildren(...sortRows(rows).map((r) => rowEl(d, r, origin)));
    const scored = rows.filter((r) => r.score !== null);
    d.getElementById("k-scored").textContent = `${scored.length} of ${rows.length}`;
    d.getElementById("k-holding").textContent = String(scored.filter((r) => r.score >= 90).length);
    const weakest = sortRows(scored)[0];
    d.getElementById("k-weakest").textContent = weakest ? `${weakest.symbol} (${weakest.score})` : "–";
    const deep = [...rows].filter((r) => r.token?.reserveUsd).sort((a, b) => b.token.reserveUsd - a.token.reserveUsd)[0];
    d.getElementById("k-deepest").textContent = deep ? `${deep.symbol} ${usd(deep.token.reserveUsd)}` : "–";
    noteBox.value = buildNote(rows, at);
    const time = `${new Date(at).toISOString().slice(11, 16)} UTC`;
    status.textContent = source === "snapshot"
      ? `Updated ${time} by the hourly check. Prices are hourly closes on Solana DEXs for the last 7 days. Press Refresh for a live read.`
      : `Updated ${time}. Prices are hourly closes on Solana DEXs for the last 7 days.`;
    status.className = "status";
  }

  async function run() {
    status.textContent = "Reading prices…";
    status.className = "status";
    try {
      const at = now();
      const onProgress = (done, total) => {
        status.textContent = `Reading prices live… ${done} of ${total} coins. The free data source allows only a few calls a minute, so this can take a minute.`;
      };
      const { rows } = await loadBoard(api, { now: at, onProgress });
      show(rows, at, "live");
    } catch (e) {
      status.textContent = `Couldn't load prices: ${e.message}`;
      status.className = "status error";
    }
  }

  d.getElementById("refresh").addEventListener("click", run);
  d.getElementById("copy-note").addEventListener("click", async () => {
    const b = d.getElementById("copy-note");
    try {
      await w.navigator.clipboard.writeText(noteBox.value);
      b.textContent = "Copied";
    } catch {
      noteBox.select();
      b.textContent = "Press Ctrl+C to copy";
    }
    w.setTimeout(() => (b.textContent = "Copy note"), 2000);
  });
  const snap = await loadSnapshot();
  if (snap) show(snap.rows, snap.at, "snapshot");
  else await run();
}

/** embed.html?mint=<mint>: one coin as a small badge. */
export async function startEmbed(d, w, { api = httpApi(), now = () => Date.now(), loadSnapshot = () => readSnapshot(w) } = {}) {
  const box = d.getElementById("badge");
  const mint = new URL(w.location.href).searchParams.get("mint");
  const stable = STABLES.find((s) => s.mint === mint);
  if (!stable) {
    box.replaceChildren(el(d, "p", { class: "error", text: "Unknown stablecoin. Use one of the mints listed on the main page." }));
    return;
  }
  try {
    const snap = await loadSnapshot();
    let r = snap?.rows.find((x) => x.mint === mint);
    if (!r) {
      const tokens = readTokens(await api.cg(`onchain/networks/solana/tokens/multi/${mint}`, { include: "top_pools" }));
      r = await loadRow(api, stable, tokens[mint], now());
    }
    const s = r.stats;
    box.replaceChildren(
      el(d, "div", { class: "b-head" }, el(d, "strong", { text: r.symbol }), el(d, "span", { class: `grade ${gradeClass(r)}`, text: r.score === null ? r.grade : `${r.score} · ${r.grade}` })),
      spark(d, r.candles, 280, 44),
      el(d, "p", { class: "b-foot", text: s?.worst ? `Worst traded hour ${s.worst.price.toFixed(4)} on ${when(s.worst.t)}. 7 days, Solana DEXs.` : "Not enough trading in the last 7 days." }),
      el(d, "p", { class: "b-foot" }, "Data: ", el(d, "a", { href: "https://www.coingecko.com/en/api", target: "_blank", rel: "noopener", text: "CoinGecko" }), " · Peg Watch"),
    );
  } catch (e) {
    box.replaceChildren(el(d, "p", { class: "error", text: `Couldn't load: ${e.message}` }));
  }
}
