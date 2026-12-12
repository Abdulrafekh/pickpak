"use strict";
// PickPak story site. Every demo asks the C++ engine (same origin, or ?engine=http://host:8080);
// when the engine isn't running, the default demos replay results recorded from it (data/demo/).

const $ = id => document.getElementById(id);
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const ENGINE = (new URLSearchParams(location.search).get("engine") || "").replace(/\/$/, "");
const C = { search: "#D6246E", search2: "#6A4FC8", found: "#0E6B4E", ink: "#16224A", slate: "#5C677D", go: "#F2B705", white: "#FBFCFD", paper: "#EEF1F4" };
const fmt = n => Math.round(n).toLocaleString("en-US");
const fmtTime = min => { const h = Math.floor(min / 60), m = Math.round(min % 60); return h ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`; };
const fmtMs = ms => (ms < 1 ? "under 1 ms" : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`);
let LIVE = false, HEALTH = null;

// ---------- engine ----------
async function api(path, body, timeout = 20000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(ENGINE + path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctl.signal } : { signal: ctl.signal });
    const j = await r.json();
    if (!r.ok) throw new Error(j.message || j.error || r.statusText);
    return j;
  } finally { clearTimeout(t); }
}
const demo = name => fetch(`data/demo/${name}.json`).then(r => r.json());
const decode = s => new Float32Array(Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer);

async function checkEngine() {
  const el = $("engineState");
  try {
    HEALTH = await api("/health", null, 2500);
    LIVE = true;
    el.textContent = `Live engine on ${fmt(HEALTH.nodes)} junctions`;
    el.className = "engine live";
  } catch {
    HEALTH = await demo("health");
    el.textContent = "Engine offline: showing recorded results";
    el.className = "engine demo";
  }
}

// ---------- road maps ----------
async function loadRoads(url) {
  const buf = await (await fetch(url)).arrayBuffer(), dv = new DataView(buf);
  const n = dv.getUint32(0, true), np = dv.getUint32(4, true);
  const bbox = [0, 1, 2, 3].map(i => dv.getFloat32(8 + i * 4, true));
  let o = 24;
  const starts = new Uint32Array(buf, o, n + 1); o += (n + 1) * 4;
  const cls = new Uint8Array(buf, o, n); o += n + ((4 - (n % 4)) % 4);
  const pts = new Uint16Array(buf, o, np * 2);
  return { n, bbox, starts, cls, pts };
}

// A canvas showing roads in a lat/lon box, with drawing helpers for overlays.
class MapView {
  constructor(canvas, roads, view, opts = {}) {
    this.c = canvas; this.ctx = canvas.getContext("2d"); this.roads = roads; this.view = view; this.opts = opts;
    this.back = document.createElement("canvas");
    this.overlay = () => {};
    new ResizeObserver(() => this.resize()).observe(canvas);
  }
  setView(view) { this.view = view; this.resize(); }
  resize() {
    const r = this.c.getBoundingClientRect(); if (!r.width) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.w = r.width; this.h = r.height; this.dpr = dpr;
    for (const cv of [this.c, this.back]) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
    const [a, b, c, d] = this.view, k = Math.cos(((a + c) / 2) * Math.PI / 180), pad = this.opts.pad ?? 16;
    const sx = (this.w - 2 * pad) / ((d - b) * k), sy = (this.h - 2 * pad) / (c - a);
    this.s = Math.min(sx, sy); this.k = k;
    this.ox = (this.w - (d - b) * k * this.s) / 2 - b * k * this.s;
    this.oy = (this.h - (c - a) * this.s) / 2 + c * this.s;
    this.drawBackdrop();
    this.render();
  }
  xy(lat, lon) { return [this.ox + lon * this.k * this.s, this.oy - lat * this.s]; }
  ll(x, y) { return [(this.oy - y) / this.s, (x - this.ox) / (this.k * this.s)]; }
  drawBackdrop() {
    const g = this.back.getContext("2d"), R = this.roads, [la0, lo0, la1, lo1] = R.bbox;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.clearRect(0, 0, this.w, this.h);
    const style = this.opts.roadStyle || ROAD_STYLE, dla = (la1 - la0) / 65535, dlo = (lo1 - lo0) / 65535;
    let cur = -1;
    g.lineCap = "round"; g.lineJoin = "round";
    for (let i = 0; i < R.n; i++) {
      const cl = R.cls[i];
      if (cl !== cur) { if (cur >= 0) g.stroke(); const st = style[cl] || style[7]; g.strokeStyle = st[0]; g.lineWidth = st[1]; g.beginPath(); cur = cl; }
      for (let j = R.starts[i]; j < R.starts[i + 1]; j++) {
        const [x, y] = this.xy(la0 + R.pts[2 * j] * dla, lo0 + R.pts[2 * j + 1] * dlo);
        j === R.starts[i] ? g.moveTo(x, y) : g.lineTo(x, y);
      }
    }
    if (cur >= 0) g.stroke();
  }
  render() {
    const g = this.ctx; if (!this.w) return;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.c.width, this.c.height);
    g.drawImage(this.back, 0, 0);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.overlay(g, this);
  }
  // helpers
  line(g, coords, color, width, upto = 1) {
    const n = Math.max(2, Math.ceil(coords.length * upto)); if (coords.length < 2) return;
    g.strokeStyle = color; g.lineWidth = width; g.lineCap = "round"; g.lineJoin = "round"; g.beginPath();
    for (let i = 0; i < Math.min(n, coords.length); i++) { const [x, y] = this.xy(coords[i][0], coords[i][1]); i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  }
  dots(g, f32, upto, color, size = 1.6, alpha = 0.55) {
    g.fillStyle = color; g.globalAlpha = alpha;
    for (let i = 0; i < upto; i++) { const [x, y] = this.xy(f32[2 * i], f32[2 * i + 1]); g.fillRect(x - size / 2, y - size / 2, size, size); }
    g.globalAlpha = 1;
  }
  pin(g, lat, lon, color, label, side = 1) {
    const [x, y] = this.xy(lat, lon);
    g.fillStyle = C.white; g.beginPath(); g.arc(x, y, 8, 0, 7); g.fill();
    g.fillStyle = color; g.beginPath(); g.arc(x, y, 5.5, 0, 7); g.fill();
    if (label) {
      g.font = "700 14px Overpass, sans-serif"; g.textBaseline = "middle"; g.textAlign = side > 0 ? "left" : "right";
      g.lineWidth = 4; g.strokeStyle = "rgba(238,241,244,.9)"; g.strokeText(label, x + side * 13, y + 1); g.fillStyle = C.ink; g.fillText(label, x + side * 13, y + 1);
    }
  }
}
// [colour, width] by road class: motorway, trunk, primary, secondary, tertiary, unclassified, residential, living street
const ROAD_STYLE = [["rgba(22,34,74,.55)", 1.5], ["rgba(22,34,74,.36)", 1.1], ["rgba(92,103,125,.36)", .8], ["rgba(92,103,125,.26)", .6],
  ["rgba(92,103,125,.3)", .6], ["rgba(92,103,125,.22)", .5], ["rgba(92,103,125,.2)", .5], ["rgba(92,103,125,.16)", .4]];
const STREET_STYLE = [["rgba(22,34,74,.5)", 2.2], ["rgba(22,34,74,.42)", 1.8], ["rgba(22,34,74,.34)", 1.4], ["rgba(92,103,125,.4)", 1.1],
  ["rgba(92,103,125,.34)", .9], ["rgba(92,103,125,.26)", .7], ["rgba(92,103,125,.2)", .55], ["rgba(92,103,125,.16)", .5]];
const boxOf = (pts, padFrac = 0.15) => {
  let a = 90, b = 180, c = -90, d = -180;
  for (const [la, lo] of pts) { a = Math.min(a, la); c = Math.max(c, la); b = Math.min(b, lo); d = Math.max(d, lo); }
  const pa = (c - a) * padFrac + 0.02, po = (d - b) * padFrac + 0.02;
  return [a - pa, b - po, c + pa, d + po];
};
// ---- Rolling counters (odometer) ----
// Each digit is its own column of 0–9 that rolls like a mechanical counter, sized for the final
// number up front, so the text around it never moves. Unused leading digits show as faint zeros.
class Odo {
  constructor(el) { this.el = el; el.classList.add("odo"); }
  setup(final) {
    const s = fmt(final), strip = "0123456789".split("").concat("0").map(d => `<i>${d}</i>`).join("");
    this.el.innerHTML = [...s].map(ch => (/\d/.test(ch) ? `<span class="od-d"><span class="od-s">${strip}</span></span>` : `<span class="od-c">${ch}</span>`)).join("");
    let place = 0;
    this.cols = [...this.el.children].reverse().map(k => ({ k, s: k.firstChild, p: k.classList.contains("od-d") ? place++ : -1, pos: 0, target: 0 })).reverse();
    // read the final number aloud, not the digit strips
    this.el.setAttribute("aria-label", s); [...this.el.children].forEach(k => k.setAttribute("aria-hidden", "true"));
    this.final = final; this.raf = 0; this.set(0);
    return this;
  }
  // Each digit column chases its target count of turns (always forward, eased), so slow digits
  // roll visibly, fast ones spin, and every column lands exactly on its digit.
  set(v) {
    v = Math.max(0, Math.min(Math.floor(v), this.final));
    const sig = String(v).length;
    for (const c of this.cols) if (c.p >= 0) c.target = Math.floor(v / 10 ** c.p);
    let lead = true;
    for (const c of this.cols) {
      if (c.p < 0) { c.k.classList.toggle("dim", lead); continue; }
      lead = c.p >= sig && c.p > 0; c.k.classList.toggle("dim", lead);
    }
    if (REDUCED) { for (const c of this.cols) if (c.p >= 0) c.pos = c.target; this.paint(); return; }
    if (!this.raf) this.raf = requestAnimationFrame(() => this.tick());
  }
  tick() {
    let moving = false;
    for (const c of this.cols) {
      if (c.p < 0) continue;
      const gap = c.target - c.pos;
      if (gap > 0.002) { c.pos += Math.max(gap * 0.32, 0.002); moving = true; } else c.pos = c.target;
    }
    this.paint();
    this.raf = moving ? requestAnimationFrame(() => this.tick()) : 0;
  }
  paint() { for (const c of this.cols) if (c.p >= 0) c.s.style.transform = `translateY(${-(c.pos % 10) * 1.15}em)`; }
}
// Roll an element's number from 0 to `to` over `dur` seconds.
function rollTo(el, to, dur = 1) {
  const o = new Odo(el).setup(Math.round(to));
  if (REDUCED || !window.gsap) { o.set(o.final); return; }
  const st = { v: 0 }; gsap.to(st, { v: o.final, duration: dur, ease: "power2.out", onUpdate: () => o.set(st.v), onComplete: () => o.set(o.final) });
}
// Driving time as two rolling numbers: hours and minutes.
function rollTime(el, min, dur = 1) {
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  el.innerHTML = h ? `<span></span> h <span></span> min` : `<span></span> min`;
  const spans = el.querySelectorAll("span");
  if (h) { rollTo(spans[0], h, dur); rollTo(spans[1], m, dur); } else rollTo(spans[0], m, dur);
}
// One animation loop helper: calls step(progress 0..1) for `ms` milliseconds.
function play(ms, step) {
  return new Promise(res => {
    if (REDUCED || ms <= 0) { step(1); return res(); }
    const t0 = performance.now();
    const f = now => { const p = Math.min(1, (now - t0) / ms); step(p); p < 1 ? requestAnimationFrame(f) : res(); };
    requestAnimationFrame(f);
  });
}

// ---------- shared data ----------
let PK, ISB, LAB, CITIES;  // road files, lab graph, city list
const cityByName = n => CITIES.find(c => c.name === n);
function fillCitySelect(sel, def) {
  sel.innerHTML = CITIES.map(c => `<option${c.name === def ? " selected" : ""}>${c.name}</option>`).join("");
  if (!LIVE) { sel.disabled = true; sel.title = "Start the engine (start-engine.bat) to choose other cities"; }
}

// ---------- 1. hero ----------
const hero = { data: null, wave: null, upto: 0, route: 0, view: null };
async function heroLoad(from, to) {
  if (LIVE) {
    const a = cityByName(from), b = cityByName(to);
    return api("/route", { from: { lat: a.lat, lon: a.lon }, to: { lat: b.lat, lon: b.lon }, algorithm: "dijkstra", weight: "time", maxWavePoints: 70000 });
  }
  return demo("hero");
}
async function heroRun() {
  const btn = $("heroRun"); btn.disabled = true;
  try {
    const from = $("heroFromSel").value, to = $("heroToSel").value;
    const d = await heroLoad(from, to);
    if (!d.found) throw new Error("No road route between these cities.");
    hero.data = d; hero.wave = decode(d.wave.latlon); hero.upto = 0; hero.route = 0;
    $("heroFrom").textContent = from; $("heroTo").textContent = to;
    const s = d.stats;
    // The search: wave points in the order Dijkstra settled them, then the route.
    const total = d.wave.sent;
    const settled = new Odo($("heroSettled")).setup(s.nodes_settled);
    new Odo($("heroMs")).setup(Math.max(1, Math.round(s.engine_ms)));   // reserve its width now too
    await play(Math.min(3600, 1200 + total / 25), p => { hero.upto = Math.floor(total * p); settled.set(s.nodes_settled * p); hero.view.render(); });
    settled.set(s.nodes_settled);
    rollTo($("heroMs"), Math.max(1, Math.round(s.engine_ms)), .7);
    await play(900, p => { hero.route = p; hero.view.render(); });
    rollTo($("hsKm"), s.distance_km);
    rollTime($("hsTime"), s.time_min);
    rollTo($("hsNodes"), HEALTH.nodes);
    rollTo($("hsHeap"), s.heap_pushes + s.heap_pops + s.decrease_keys);
  } catch (e) { $("heroMs").textContent = "–"; console.error(e); }
  btn.disabled = false;
}
function heroInit() {
  hero.view = new MapView($("heroCanvas"), PK, PK.bbox, { pad: 8 });
  hero.view.overlay = (g, v) => {
    const d = hero.data; if (!d) return;
    if (hero.wave) v.dots(g, hero.wave, hero.upto, C.search, 1.7, 0.5);
    if (hero.route > 0) { v.line(g, d.path.coords, C.white, 6.5, hero.route); v.line(g, d.path.coords, C.found, 3.6, hero.route); }
    const sf = d.snapped.from, st = d.snapped.to;
    v.pin(g, sf.lat, sf.lon, C.ink, $("heroFrom").textContent, 1);
    v.pin(g, st.lat, st.lon, C.found, $("heroTo").textContent, 1);
  };
  fillCitySelect($("heroFromSel"), "Islamabad"); fillCitySelect($("heroToSel"), "Karachi");
  $("heroRun").onclick = heroRun;
  $("heroForm").onchange = heroRun;
  heroRun();
}

// ---------- 3. graph and its arrays ----------
const graph = { sel: 0, hover: -1, offsets: null, targets: null, w: null };
function graphInit() {
  const n = LAB.nodes.length, edges = [...LAB.edges].sort((a, b) => a.from - b.from || a.id - b.id);
  const offsets = new Array(n + 1).fill(0);
  for (const e of edges) offsets[e.from + 1]++;
  for (let i = 0; i < n; i++) offsets[i + 1] += offsets[i];
  graph.offsets = offsets; graph.targets = edges.map(e => e.to); graph.edges = edges;
  graph.sel = Math.max(0, LAB.nodes.findIndex(c => c.name === "Kohat"));
  const view = boxOf(LAB.nodes.map(c => [c.lat, c.lon]), 0.06);
  const v = new MapView($("graphCanvas"), PK, view, { pad: 18 });
  graph.v = v;
  const KEEP = new Set(["Karachi", "Lahore", "Islamabad", "Peshawar", "Quetta", "Multan", "Kohat", "Faisalabad", "Hyderabad", "Gilgit", "Gwadar", "Sukkur"]);
  v.overlay = (g, v) => {
    const u = graph.hover >= 0 ? graph.hover : graph.sel, nb = new Set(graph.targets.slice(offsets[u], offsets[u + 1]));
    g.lineCap = "round";
    for (const e of edges) {        // every road once, faint
      if (e.from > e.to) continue;
      const [x1, y1] = v.xy(LAB.nodes[e.from].lat, LAB.nodes[e.from].lon), [x2, y2] = v.xy(LAB.nodes[e.to].lat, LAB.nodes[e.to].lon);
      g.strokeStyle = "rgba(22,34,74,.28)"; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    }
    for (let i = offsets[u]; i < offsets[u + 1]; i++) {   // the selected city's slice of the arrays
      const a = LAB.nodes[u], b = LAB.nodes[graph.targets[i]];
      const [x1, y1] = v.xy(a.lat, a.lon), [x2, y2] = v.xy(b.lat, b.lon);
      g.strokeStyle = C.found; g.lineWidth = 3.4; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    }
    LAB.nodes.forEach((c, i) => {
      const [x, y] = v.xy(c.lat, c.lon), on = i === u, isNb = nb.has(i);
      g.fillStyle = C.white; g.beginPath(); g.arc(x, y, on ? 9 : 6, 0, 7); g.fill();
      g.fillStyle = on ? C.found : isNb ? C.ink : C.slate; g.beginPath(); g.arc(x, y, on ? 6.5 : isNb ? 4.5 : 3.5, 0, 7); g.fill();
      if (on || isNb || KEEP.has(c.name)) {
        g.font = `${on ? 800 : isNb ? 700 : 500} ${on ? 15 : 12}px Overpass, sans-serif`; g.textBaseline = "middle"; g.textAlign = "left";
        g.lineWidth = 4; g.strokeStyle = "rgba(238,241,244,.92)"; g.strokeText(c.name, x + 10, y); g.fillStyle = on || isNb ? C.ink : C.slate; g.fillText(c.name, x + 10, y);
      }
    });
  };
  const pick = (ev, commit) => {
    const r = v.c.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
    let best = -1, bd = 26 * 26;
    LAB.nodes.forEach((c, i) => { const [cx, cy] = v.xy(c.lat, c.lon), d = (cx - x) ** 2 + (cy - y) ** 2; if (d < bd) { bd = d; best = i; } });
    if (commit) { if (best >= 0) graph.sel = best; graph.hover = -1; } else graph.hover = best;
    v.render(); graphPanel();
  };
  v.c.addEventListener("pointermove", e => pick(e, false));
  v.c.addEventListener("pointerleave", () => { graph.hover = -1; v.render(); graphPanel(); });
  v.c.addEventListener("click", e => pick(e, true));
  // arrays as cells
  $("csrOffsets").innerHTML = offsets.map((o, i) => `<span title="offsets[${i}] = ${o}">${o}</span>`).join("");
  $("csrTargets").innerHTML = graph.targets.map((t, i) => `<span title="targets[${i}] = ${t} (${LAB.nodes[t].name})">${t}</span>`).join("");
  graphPanel();
}
function graphPanel() {
  const u = graph.hover >= 0 ? graph.hover : graph.sel, o = graph.offsets, a = o[u], b = o[u + 1];
  $("csrCity").textContent = `${LAB.nodes[u].name} is junction ${u}.`;
  $("csrSummary").textContent = `Its ${b - a} roads are targets[${a}] to targets[${b - 1}], found from offsets[${u}] and offsets[${u + 1}].`;
  [...$("csrOffsets").children].forEach((s, i) => s.className = i === u || i === u + 1 ? "hit" : "");
  const tc = [...$("csrTargets").children];
  tc.forEach((s, i) => s.className = i >= a && i < b ? "slice" : "");
  // scroll each strip sideways to the highlighted cells (never the page itself)
  const centre = (row, cell) => cell && row.scrollTo({ left: cell.offsetLeft - row.offsetLeft - row.clientWidth / 2 + cell.offsetWidth, behavior: REDUCED ? "auto" : "smooth" });
  centre($("csrTargets"), tc[a]); centre($("csrOffsets"), $("csrOffsets").children[u]);
  $("csrList").innerHTML = graph.edges.slice(a, b).map(e => `<li><b>${LAB.nodes[e.to].name}</b> <span>${fmtTime(e.time_s / 60)}, ${fmt(e.length_m / 1000)} km</span></li>`).join("");
}

// ---------- 4. the race ----------
const LANES = [
  { algo: "dijkstra", name: "Dijkstra", how: "Always settles the nearest unsettled junction next, taken from the min-heap." },
  { algo: "astar", name: "A*", how: "Dijkstra plus an estimate of the time left (straight-line distance ÷ top speed), so it leans toward the goal." },
  { algo: "bfs", name: "BFS", how: "Counts roads instead of minutes, using a queue. It finds the fewest road segments, not the fastest trip." },
  { algo: "bidijkstra", name: "Bidirectional", how: "Runs Dijkstra from both ends at once and stops where the two searches meet." },
];
const race = { lanes: [], started: false, running: false };
function raceInit() {
  $("lanes").innerHTML = LANES.map(l => `<article class="lane" id="lane-${l.algo}">
    <h3>${l.name}<span class="badge"></span></h3><p class="how">${l.how}</p>
    <canvas aria-label="${l.name} search map"></canvas>
    <div class="counter"><span class="n">0</span><small>junctions explored</small></div>
    <div class="res"></div></article>`).join("");
  race.lanes = LANES.map(l => {
    const el = $(`lane-${l.algo}`), v = new MapView(el.querySelector("canvas"), PK, PK.bbox, { pad: 10 });
    const lane = { ...l, el, v, d: null, w: null, wb: null, p: 0, rp: 0 };
    v.overlay = (g, v) => {
      if (!lane.d) return;
      if (lane.w) v.dots(g, lane.w, Math.floor(lane.d.wave.sent * lane.p), C.search, 1.6, .5);
      if (lane.wb) v.dots(g, lane.wb, Math.floor(lane.d.wave_backward.sent * lane.p), C.search2, 1.6, .5);
      if (lane.rp > 0) { v.line(g, lane.d.path.coords, C.white, 5, lane.rp); v.line(g, lane.d.path.coords, lane.algo === "bfs" ? C.ink : C.found, 2.8, lane.rp); }
      const a = lane.d.snapped.from, b = lane.d.snapped.to;
      v.pin(g, a.lat, a.lon, C.ink); v.pin(g, b.lat, b.lon, C.found);
    };
    return lane;
  });
  fillCitySelect($("raceFrom"), "Lahore"); fillCitySelect($("raceTo"), "Peshawar");
  $("raceForm").onsubmit = e => { e.preventDefault(); raceRun(); };
  if (window.ScrollTrigger && !REDUCED) ScrollTrigger.create({ trigger: "#lanes", start: "top 70%", once: true, onEnter: () => { if (!race.started) raceRun(); } });
}
async function raceRun() {
  if (race.running) return;
  race.running = race.started = true; $("raceGo").disabled = true;
  try {
    const from = cityByName($("raceFrom").value), to = cityByName($("raceTo").value);
    const ds = LIVE
      ? await Promise.all(LANES.map(l => api("/route", { from: { lat: from.lat, lon: from.lon }, to: { lat: to.lat, lon: to.lon }, algorithm: l.algo, weight: "time", maxWavePoints: 25000 })))
      : await Promise.all(LANES.map(l => demo(`race-${l.algo}`)));
    const view = boxOf([[from.lat, from.lon], [to.lat, to.lon]], 0.28);
    race.lanes.forEach((L, i) => {
      L.d = ds[i]; L.w = decode(ds[i].wave.latlon); L.wb = ds[i].wave_backward ? decode(ds[i].wave_backward.latlon) : null; L.p = 0; L.rp = 0;
      L.el.classList.remove("winner"); L.el.querySelector(".badge").textContent = ""; L.el.querySelector(".res").innerHTML = "";
      L.v.setView(view);
    });
    const most = Math.max(...ds.map(d => d.stats.nodes_settled)), T = 5200;
    const best = Math.min(...ds.filter((d, i) => LANES[i].algo !== "bfs").map(d => d.stats.time_min));
    await Promise.all(race.lanes.map(async L => {
      const s = L.d.stats, n = new Odo(L.el.querySelector(".n")).setup(s.nodes_settled);
      await play(T * s.nodes_settled / most, p => { L.p = p; n.set(s.nodes_settled * p); L.v.render(); });
      n.set(s.nodes_settled);
      await play(600, p => { L.rp = p; L.v.render(); });
      const slower = s.time_min - best;
      L.el.querySelector(".res").innerHTML = `<span>Driving time</span><b>${fmtTime(s.time_min)}</b><span>Distance</span><b>${fmt(s.distance_km)} km</b>
        <span>Engine time</span><b>${fmtMs(s.engine_ms)}</b><span>Heap pushes</span><b>${fmt(s.heap_pushes)}</b>
        ${slower > 1 ? `<span class="warn" style="grid-column:1/-1">${fmtTime(slower)} slower than the fastest route</span>` : ""}`;
    }));
    // Least work among the searches that found the fastest route
    const ok = race.lanes.filter(L => L.d.stats.time_min - best <= 1);
    const win = ok.reduce((a, b) => (b.d.stats.nodes_settled < a.d.stats.nodes_settled ? b : a));
    win.el.classList.add("winner"); win.el.querySelector(".badge").textContent = "Least work";
  } catch (e) { console.error(e); $("lanes").insertAdjacentHTML("beforeend", `<p class="warn">${e.message}</p>`); }
  race.running = false; $("raceGo").disabled = false;
}

// ---------- 5. the round game ----------
// You plan a round by tapping stops; then a step-by-step replay shows how nearest neighbour,
// 2-opt and Held–Karp each build the round, using the engine's real travel-time matrix.
const STOPS = [
  { name: "F-6 Markaz", lat: 33.7253, lon: 73.0763 }, { name: "F-10 Markaz", lat: 33.6956, lon: 73.0128 },
  { name: "G-9 Markaz", lat: 33.6889, lon: 73.0326 }, { name: "Blue Area", lat: 33.7104, lon: 73.0605 },
  { name: "I-8 Markaz", lat: 33.6667, lon: 73.0756 }, { name: "E-11 Markaz", lat: 33.6984, lon: 72.9850 },
  { name: "Faisal Mosque", lat: 33.7295, lon: 73.0372 }, { name: "Saidpur Village", lat: 33.7448, lon: 73.0666 }];
const DEPOT = { name: "the warehouse", lat: 33.6577, lon: 73.0533 };
const tsp = { d: null, you: [] };
const tp = { frames: [], i: -1, p: 1, playing: false, timer: 0 };   // the replay
const PT = i => (i === 0 ? DEPOT : STOPS[i - 1]);
const NAME = i => (i === 0 ? "the warehouse" : STOPS[i - 1].name);
const tourCost = (M, order) => { let c = 0, prev = 0; for (const s of order) { c += M[prev][s]; prev = s; } return c + M[prev][0]; };
const mins = m => (m < 60 ? `${m.toFixed(1)} min` : fmtTime(m));
const edgeKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
const tourEdges = order => { const t = [0, ...order, 0], out = []; for (let i = 0; i + 1 < t.length; i++) out.push([t[i], t[i + 1]]); return out; };
const choose = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - i + 1)) / i; return Math.round(r); };

// ---- drawing pieces ----
function seg(g, v, a, b, color, w, dash = [], p = 1) {
  const [x1, y1] = v.xy(PT(a).lat, PT(a).lon), [x2, y2] = v.xy(PT(b).lat, PT(b).lon);
  g.setLineDash(dash); g.strokeStyle = color; g.lineWidth = w; g.lineCap = "round";
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x1 + (x2 - x1) * p, y1 + (y2 - y1) * p); g.stroke(); g.setLineDash([]);
}
function tag(g, v, a, b, text, color, alpha = 1) {      // a time label on the middle of a road
  const [x1, y1] = v.xy(PT(a).lat, PT(a).lon), [x2, y2] = v.xy(PT(b).lat, PT(b).lon), x = (x1 + x2) / 2, y = (y1 + y2) / 2;
  g.globalAlpha = alpha; g.font = "700 12px Overpass, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  const w = g.measureText(text).width + 12;
  g.fillStyle = C.white; g.strokeStyle = color; g.lineWidth = 1.5;
  g.beginPath(); g.roundRect(x - w / 2, y - 10, w, 20, 10); g.fill(); g.stroke();
  g.fillStyle = color; g.fillText(text, x, y + 1); g.globalAlpha = 1;
}
function stopsLayer(g, v, numbering, col, focus = -1) {
  const [dx, dy] = v.xy(DEPOT.lat, DEPOT.lon);
  g.fillStyle = C.ink; g.fillRect(dx - 11, dy - 11, 22, 22);
  g.fillStyle = C.go; g.font = "800 13px Overpass, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("W", dx, dy + 1);
  STOPS.forEach((s, i) => {
    const [x, y] = v.xy(s.lat, s.lon), k = numbering ? numbering.indexOf(i + 1) : -1, done = k >= 0;
    if (focus === i + 1) { g.strokeStyle = C.found; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 21, 0, 7); g.stroke(); }
    g.fillStyle = done ? col : C.white; g.strokeStyle = done ? col : C.ink; g.lineWidth = 2.5;
    g.beginPath(); g.arc(x, y, 14, 0, 7); g.fill(); g.stroke();
    g.fillStyle = done ? C.white : C.ink; g.font = "800 14px Overpass, sans-serif"; g.textAlign = "center"; g.fillText(done ? String(k + 1) : "", x, y + 1);
    g.font = "600 13px Overpass, sans-serif"; g.textAlign = "left"; g.lineWidth = 4; g.strokeStyle = "rgba(251,252,253,.92)";
    g.strokeText(s.name, x + 19, y + 1); g.fillStyle = C.ink; g.fillText(s.name, x + 19, y + 1);
  });
}
// Held–Karp's memory: one square per group of stops, a row per group size.
function hkPanel(g, v, rows, p) {
  // The map fades back: these steps are about Held–Karp's memory, one square per group of stops.
  g.fillStyle = "rgba(251,252,253,.78)"; g.fillRect(0, 0, v.w, v.h);
  const n = STOPS.length, widest = choose(n, Math.floor(n / 2)), labelW = 92, gap = 2;
  const sz = Math.max(3, Math.min(9, Math.floor((v.w - labelW - 64) / widest) - gap)), rowH = sz + 9;
  const w = labelW + widest * (sz + gap) + 28, h = n * rowH + 52, x0 = (v.w - w) / 2, y0 = (v.h - h) / 2;
  g.fillStyle = C.white; g.strokeStyle = "#CBD3DD"; g.lineWidth = 1.5;
  g.beginPath(); g.roundRect(x0, y0, w, h, 14); g.fill(); g.stroke();
  g.fillStyle = C.ink; g.font = "800 15px Overpass, sans-serif"; g.textAlign = "left"; g.textBaseline = "middle";
  g.fillText("Every group of stops, and the best way through it", x0 + 14, y0 + 20);
  for (let k = 1; k <= n; k++) {
    const y = y0 + 42 + (k - 1) * rowH, cnt = choose(n, k), full = k < rows, cur = k === rows;
    const filled = full ? cnt : cur ? Math.round(cnt * p) : 0;
    g.fillStyle = k <= rows ? C.ink : C.slate; g.font = `${cur ? 800 : 600} 12px Overpass, sans-serif`;
    g.fillText(`${k} stop${k > 1 ? "s" : ""}: ${cnt}`, x0 + 14, y + sz / 2 + 1);
    for (let i = 0; i < cnt; i++) { g.fillStyle = i < filled ? (cur ? C.search : C.found) : "#DDE3EA"; g.fillRect(x0 + labelW + i * (sz + gap), y, sz, sz); }
  }
}
// ---- the replay, as frames ----
function buildFrames() {
  const d = tsp.d, M = d.matrix, n = STOPS.length, F = [];
  // 1. Nearest neighbour: at every stop, look at all unvisited stops and drive to the closest.
  F.push({ ph: 0, dur: 2600, cap: `<b>Nearest neighbour</b> builds the round greedily: from where the rider is, drive to the closest stop not visited yet.`,
    draw: (g, v) => { stopsLayer(g, v, [], C.ink); } });
  let cur = 0, visited = [];
  const un = new Set(STOPS.map((_, i) => i + 1));
  while (un.size) {
    let best = -1; for (const j of un) if (best < 0 || M[cur][j] < M[cur][best]) best = j;
    const from = cur, vis = [...visited], cands = [...un], b = best;
    F.push({ ph: 0, dur: 2300, cap: `From ${NAME(from)}, ${cands.length > 1 ? `${cands.length} stops are left. The closest is` : "the last stop is"} <b>${NAME(b)}</b>, ${mins(M[from][b])} away.`,
      draw: (g, v, p) => {
        tourEdges(vis).slice(0, vis.length).forEach(([a, c]) => seg(g, v, a, c, C.ink, 3.2));
        for (const j of cands) if (j !== b) { seg(g, v, from, j, "rgba(92,103,125,.75)", 2, [6, 5]); }
        seg(g, v, from, b, C.found, 5, [], p);
        stopsLayer(g, v, vis, C.ink, b);
        for (const j of cands) if (j !== b) tag(g, v, from, j, mins(M[from][j]), C.slate);   // times on top of everything
        tag(g, v, from, b, mins(M[from][b]), C.found);
      } });
    visited.push(best); un.delete(best); cur = best;
  }
  const nn = [...visited];
  F.push({ ph: 0, dur: 2600, cap: `No stops left, so back to the warehouse. The nearest-neighbour round takes <b>${fmtTime(tourCost(M, nn))}</b>. Each choice looked good on its own, but some later legs are long.`,
    draw: (g, v, p) => { tourEdges(nn).forEach(([a, c], i, arr) => seg(g, v, a, c, C.ink, 3.2, [], i === arr.length - 1 ? p : 1)); stopsLayer(g, v, nn, C.ink); } });

  // 2. 2-opt: drop two roads, reconnect the other way (reversing the stops between), keep it if shorter.
  let order = d.nn.order;
  const swaps = d.twoopt.swaps || [];
  F.push({ ph: 1, dur: 2600, cap: swaps.length ? `<b>2-opt</b> improves the round: it drops two roads and reconnects the stops the other way, keeping the change only if the round gets shorter. It untangles places where the route crosses itself.`
    : `<b>2-opt</b> tried dropping every pair of roads and reconnecting them: no change makes this round shorter.`,
    draw: (g, v) => { tourEdges(order).forEach(([a, c]) => seg(g, v, a, c, C.ink, 3.2)); stopsLayer(g, v, order, C.ink); } });
  swaps.forEach((sw, k) => {
    const before = order, after = sw.order;
    const bk = new Set(tourEdges(before).map(e => edgeKey(...e))), ak = new Set(tourEdges(after).map(e => edgeKey(...e)));
    const dropped = tourEdges(before).filter(e => !ak.has(edgeKey(...e))), added = tourEdges(after).filter(e => !bk.has(edgeKey(...e)));
    const kept = tourEdges(before).filter(e => ak.has(edgeKey(...e)));
    const dOld = dropped.reduce((a, [x, y]) => a + M[x][y], 0), dNew = added.reduce((a, [x, y]) => a + M[x][y], 0);
    const names = es => es.map(([x, y]) => `${NAME(x).replace("the warehouse", "warehouse")}–${NAME(y).replace("the warehouse", "warehouse")}`).join(" and ");
    F.push({ ph: 1, dur: 3000, cap: `Swap ${k + 1}: drop <span class="bad">${names(dropped)}</span>, connect ${names(added)} instead. The round gets <b>${sw.gain.toFixed(1)} min shorter</b>.`,
      draw: (g, v, p) => {
        kept.forEach(([a, c]) => seg(g, v, a, c, C.ink, 3.2));
        dropped.forEach(([a, c]) => seg(g, v, a, c, C.search, 5));
        added.forEach(([a, c]) => seg(g, v, a, c, C.found, 4, [8, 6], p));
        stopsLayer(g, v, before, C.ink);
        dropped.forEach(([a, c]) => tag(g, v, a, c, mins(M[a][c]), C.search));
        if (p > 0.5) added.forEach(([a, c]) => tag(g, v, a, c, mins(M[a][c]), C.found, (p - 0.5) * 2));
      } });
    F.push({ ph: 1, dur: 1300, cap: `Swap ${k + 1} kept: ${mins(dOld)} of roads replaced by ${mins(dNew)}. Round now <b>${fmtTime(tourCost(M, after))}</b>.`,
      draw: (g, v) => { tourEdges(after).forEach(([a, c]) => seg(g, v, a, c, bk.has(edgeKey(a, c)) ? C.ink : C.found, 3.6)); stopsLayer(g, v, after, C.ink); } });
    order = after;
  });

  // 3. Held–Karp: best way through every group of stops, from groups of 1 up to all 8.
  if (d.exact) {
    const two = order;
    for (let k = 1; k <= n; k++) {
      const cnt = choose(n, k);
      F.push({ ph: 2, dur: k === 1 ? 2800 : 1100,
        cap: k === 1 ? `<b>Held–Karp</b> finds the exact best round. Instead of trying all 40,320 orders, it remembers the quickest way to visit each <i>group</i> of stops, building big groups from small ones.`
          : `Groups of ${k} stops: ${cnt} groups, each built from the best groups of ${k - 1}. ${k === n ? "Every stop is now covered." : ""}`,
        draw: (g, v, p) => { tourEdges(two).forEach(([a, c]) => seg(g, v, a, c, "rgba(22,34,74,.25)", 2.4)); stopsLayer(g, v, null, C.ink); hkPanel(g, v, k, p); } });
    }
    const better = d.exact.cost < d.twoopt.cost - 0.05;
    F.push({ ph: 2, dur: 3000, cap: better ? `The exact best round: <b>${fmtTime(d.exact.cost)}</b>, drawn on the real streets. 2-opt was ${d.gap_pct.toFixed(1)}% over it.`
      : `The exact best round: <b>${fmtTime(d.exact.cost)}</b>, drawn on the real streets. 2-opt had already found it; Held–Karp proves nothing is shorter.`,
      draw: (g, v, p) => { for (const l of d.legs) { v.line(g, l.coords, C.white, 6, p); v.line(g, l.coords, C.found, 3.6, p); } stopsLayer(g, v, d.order, C.found); }, last: true });
  }
  return F;
}

function showFrame(i) {
  tp.i = Math.max(0, Math.min(i, tp.frames.length - 1));
  const f = tp.frames[tp.i];
  $("tspStep").innerHTML = f.cap;
  $("tspPos").textContent = `${tp.i + 1} / ${tp.frames.length}`;
  document.querySelectorAll("#tspPhases li").forEach(li => { const ph = +li.dataset.ph; li.classList.toggle("on", ph === f.ph); li.classList.toggle("done", ph < f.ph); });
  if (f.last) tspBars();
  play(500, p => { tp.p = p; tsp.v.render(); });
}
function stepAuto() {
  clearTimeout(tp.timer);
  if (!tp.playing) return;
  if (tp.i >= tp.frames.length - 1) { setPlaying(false); return; }
  showFrame(tp.i + 1);
  tp.timer = setTimeout(stepAuto, REDUCED ? 2500 : tp.frames[tp.i].dur);
}
function setPlaying(on) {
  tp.playing = on; clearTimeout(tp.timer);
  $("tspWatch").textContent = on ? "Pause" : tp.i >= tp.frames.length - 1 && tp.i >= 0 ? "Watch again" : tp.i >= 0 ? "Resume" : "Watch the algorithms";
}

async function tspInit() {
  tsp.d = LIVE ? await api("/rider", { depot: DEPOT, stops: STOPS, weight: "time" }) : await demo("tsp");
  const v = new MapView($("tspCanvas"), ISB, boxOf([DEPOT, ...STOPS].map(p => [p.lat, p.lon]), 0.14), { pad: 14, roadStyle: STREET_STYLE });
  tsp.v = v;
  v.overlay = (g, v) => {
    if (tp.i >= 0) return tp.frames[tp.i].draw(g, v, tp.p);
    if (tsp.you.length) tourEdges(tsp.you).slice(0, tsp.you.length === STOPS.length ? undefined : tsp.you.length).forEach(([a, c]) => seg(g, v, a, c, C.search, 3.2));
    stopsLayer(g, v, tsp.you, C.search);
  };
  v.c.addEventListener("click", e => {
    if (tp.i >= 0) return;                         // the replay is on screen
    if (tsp.you.length === STOPS.length) return;
    const r = v.c.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best = -1, bd = 30 * 30;
    STOPS.forEach((s, i) => { if (tsp.you.includes(i + 1)) return; const [cx, cy] = v.xy(s.lat, s.lon), d = (cx - x) ** 2 + (cy - y) ** 2; if (d < bd) { bd = d; best = i; } });
    if (best < 0) return;
    tsp.you.push(best + 1);
    const done = tsp.you.length === STOPS.length;
    $("tspYou").textContent = done ? fmtTime(tourCost(tsp.d.matrix, tsp.you)) : `${tsp.you.length} of ${STOPS.length}`;
    $("tspStep").textContent = done ? "Round complete. Now watch how the algorithms plan it." : `Next stop? ${STOPS.length - tsp.you.length} to go.`;
    v.render();
    if (done) tspBars();
  });
  $("tspWatch").onclick = () => {
    if (!tp.frames.length) tp.frames = buildFrames();
    if (tp.playing) return setPlaying(false);
    if (tp.i >= tp.frames.length - 1) tp.i = -1;    // watch again from the start
    setPlaying(true); stepAuto();
  };
  $("tspNext").onclick = () => { if (!tp.frames.length) tp.frames = buildFrames(); setPlaying(false); showFrame(tp.i + 1); };
  $("tspPrev").onclick = () => { if (tp.i <= 0) return; setPlaying(false); showFrame(tp.i - 1); };
  $("tspReset").onclick = () => {
    setPlaying(false); tp.i = -1; tsp.you = []; $("tspPos").textContent = "";
    document.querySelectorAll("#tspPhases li").forEach(li => li.classList.remove("on", "done"));
    $("tspYou").textContent = `0 of ${STOPS.length}`; $("tspBars").hidden = true;
    $("tspStep").textContent = "Tap the stops in the order you'd drive them."; setPlaying(false); v.render();
  };
  $("tspStep").textContent = "Tap the stops in the order you'd drive them, or watch the algorithms plan it.";
}
function tspBars() {
  const d = tsp.d, rows = [];
  if (tsp.you.length === STOPS.length) rows.push(["Your round", tourCost(d.matrix, tsp.you), "you"]);
  rows.push(["Nearest neighbour", d.nn.cost, ""], ["2-opt", d.twoopt.cost, ""]);
  if (d.exact) rows.push(["Held–Karp (best)", d.exact.cost, "best"]);
  const max = Math.max(...rows.map(r => r[1]));
  $("tspBars").innerHTML = rows.map(([l, c, k]) => `<div class="bar ${k}"><span>${l}</span><div class="track"><div class="fill" style="width:${(c / max) * 100}%"></div></div><b>${fmtTime(c)}</b></div>`).join("");
  $("tspBars").hidden = false;
  if (window.gsap && !REDUCED) gsap.from("#tspBars .fill", { width: 0, duration: .8, stagger: .12, ease: "power2.out" });
}

// ---------- 6. which rider ----------
// (a) The load check: every vehicle's four limits against the round's totals; the smallest that fits wins.
const PARCELS = [
  { name: "Documents", kg: 0.3, d: [35, 25, 2] }, { name: "Shoes", kg: 2, d: [30, 25, 20] }, { name: "Phone", kg: 0.8, d: [20, 15, 10] },
  { name: "Books", kg: 6, d: [35, 25, 20] }, { name: "Clothes", kg: 1.5, d: [40, 30, 10] }, { name: "Rolled carpet", kg: 9, d: [90, 30, 30] },
  { name: "Microwave", kg: 14, d: [50, 40, 35] }, { name: "Rice sack", kg: 25, d: [60, 40, 25] }];
const VEHICLES = [
  { name: "Motorbike", cap: 8, kg: 25, litres: 120, side: 60 },
  { name: "Loader rickshaw", cap: 15, kg: 300, litres: 1500, side: 150 },
  { name: "Van", cap: 25, kg: 700, litres: 4000, side: 250 }];
const fit = { on: new Set([0, 1, 2, 3, 4]) };
function fitInit() {
  $("fitParcels").innerHTML = PARCELS.map((q, i) => `<button type="button" class="parcel" data-i="${i}" aria-pressed="${fit.on.has(i)}">${q.name}<small>${q.kg} kg, ${q.d.join("×")} cm</small></button>`).join("");
  $("fitParcels").querySelectorAll(".parcel").forEach(b => (b.onclick = () => {
    const i = +b.dataset.i; fit.on.has(i) ? fit.on.delete(i) : fit.on.add(i);
    b.setAttribute("aria-pressed", fit.on.has(i)); fitRender();
  }));
  $("fitVehicles").innerHTML = VEHICLES.map((v, i) => `<div class="veh" id="veh${i}"><span class="vn">${v.name}</span>
    <div class="gauges">${["parcels", "weight", "space", "longest item"].map(k => `<div class="gauge"><span></span><div class="t"><div class="f"></div></div></div>`).join("")}</div>
    <span class="vs"></span></div>`).join("");
  fitRender();
}
function fitRender() {
  const sel = [...fit.on].map(i => PARCELS[i]);
  const L = { n: sel.length, kg: sel.reduce((a, q) => a + q.kg, 0), litres: sel.reduce((a, q) => a + q.d[0] * q.d[1] * q.d[2] / 1000, 0), side: Math.max(0, ...sel.map(q => Math.max(...q.d))) };
  $("fitLoad").innerHTML = `This round: <b>${L.n}</b> parcels, <b>${L.kg.toFixed(1)} kg</b>, <b>${Math.round(L.litres)} L</b> of space, longest item <b>${L.side} cm</b>.`;
  let picked = -1;
  VEHICLES.forEach((v, i) => {
    const el = $(`veh${i}`), rows = [[L.n, v.cap, `${L.n} of ${v.cap} parcels`, "too many parcels"], [L.kg, v.kg, `${L.kg.toFixed(1)} of ${v.kg} kg`, "too heavy"],
      [L.litres, v.litres, `${Math.round(L.litres)} of ${v.litres} L`, "not enough space"], [L.side, v.side, `${L.side} of ${v.side} cm`, "an item is too long"]];
    const why = [];
    el.querySelectorAll(".gauge").forEach((g, k) => {
      const [val, lim, txt, bad] = rows[k], over = val > lim;
      g.classList.toggle("over", over); g.querySelector("span").textContent = txt;
      g.querySelector(".f").style.width = `${Math.min(100, (val / lim) * 100)}%`;
      if (over) why.push(bad);
    });
    const ok = !why.length && L.n > 0;
    if (ok && picked < 0) picked = i;
    const st = el.querySelector(".vs");
    st.className = `vs ${ok ? "ok" : "no"}`; st.textContent = !L.n ? "Nothing to carry" : ok ? "Fits" : why.join(", ");
  });
  VEHICLES.forEach((v, i) => { $(`veh${i}`).classList.toggle("pick", i === picked); if (i === picked) $(`veh${i}`).querySelector(".vs").textContent = "Fits: smallest vehicle that can take it"; });
}

// (b) The retry queue. Outcomes are scripted so a short demo shows every path: delivered, retried, returned.
const QFAIL = { 2: { 1: "receiver not home", 2: "no answer on the phone", 3: "receiver not home again" }, 6: { 1: "wrong address" }, 9: { 1: "gate locked" } };
const q = { items: [], busy: false, round: 0 };
const qPri = (a, b) => b.tries - a.tries || a.id - b.id;      // more failed tries first, then first come
function qReset() {
  q.items = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, tries: 0, where: "wait" })); q.round = 0;
  qRender(); $("qStep").textContent = "Ten parcels are waiting. A round takes the first four from the front of the queue.";
  $("qRun").disabled = false;
}
function qRender() {
  const box = { wait: $("qWait"), bike: $("qBike"), done: $("qDone"), back: $("qBack") };
  // FLIP: remember where each parcel was, re-render, then animate from there
  const before = new Map([...document.querySelectorAll(".qp")].map(e => [e.dataset.id, e.getBoundingClientRect()]));
  for (const k in box) box[k].innerHTML = "";
  const waiting = q.items.filter(x => x.where === "wait").sort(qPri);
  for (const x of [...waiting, ...q.items.filter(x => x.where !== "wait")]) {
    const e = document.createElement("span");
    e.className = `qp ${x.mark || ""}`; e.dataset.id = x.id;
    e.innerHTML = `P${String(x.id).padStart(2, "0")}${x.mark === "fail" ? " ✗" : x.mark === "ok" ? " ✓" : ""}${x.tries && x.where === "wait" ? `<span class="qbadge">try ${x.tries + 1}</span>` : ""}${x.where === "back" ? `<span class="qbadge">3 tries</span>` : ""}`;
    box[x.where].appendChild(e);
  }
  if (!window.gsap || REDUCED) return;
  document.querySelectorAll(".qp").forEach(e => {
    const b = before.get(e.dataset.id), a = e.getBoundingClientRect();
    if (b) gsap.from(e, { x: b.left - a.left, y: b.top - a.top, duration: .6, ease: "power3.inOut" });
    else gsap.from(e, { opacity: 0, scale: .8, duration: .3 });
  });
}
async function qRun() {
  if (q.busy) return;
  const waiting = q.items.filter(x => x.where === "wait").sort(qPri);
  if (!waiting.length) return;
  q.busy = true; $("qRun").disabled = true; q.round++;
  const wait = ms => new Promise(r => setTimeout(r, REDUCED ? 0 : ms));
  const take = waiting.slice(0, 4);
  take.forEach(x => { x.where = "bike"; x.mark = ""; });
  $("qStep").textContent = `Round ${q.round}: the rider takes ${take.map(x => `P${String(x.id).padStart(2, "0")}`).join(", ")} from the front of the queue.`;
  qRender(); await wait(1300);
  const notes = [];
  for (const x of take) {
    const why = QFAIL[x.id]?.[x.tries + 1];
    x.mark = why ? "fail" : "ok";
    if (why) notes.push(`P${String(x.id).padStart(2, "0")} failed: ${why}`);
  }
  qRender(); $("qStep").textContent = notes.length ? `${notes.join(". ")}.` : "Every stop on this round was delivered."; await wait(1600);
  const back = [], retry = [];
  for (const x of take) {
    if (x.mark === "ok") x.where = "done";
    else { x.tries++; if (x.tries >= 3) { x.where = "back"; back.push(x); } else { x.where = "wait"; retry.push(x); } }
    x.mark = "";
  }
  qRender();
  const name = x => `P${String(x.id).padStart(2, "0")}`;
  $("qStep").textContent = [retry.length ? `${retry.map(name).join(" and ")} jump${retry.length > 1 ? "" : "s"} to the front for the next round.` : "",
    back.length ? `${back.map(name).join(" and ")} failed three times, so it goes back to the sender.` : "",
    !q.items.some(x => x.where === "wait") ? "The queue is empty: every parcel delivered or returned." : ""].filter(Boolean).join(" ") || "Ready for the next round.";
  q.busy = false; $("qRun").disabled = !q.items.some(x => x.where === "wait");
}
function riderInit() { fitInit(); qReset(); $("qRun").onclick = qRun; $("qReset").onclick = () => { if (!q.busy) qReset(); }; }

// ---------- page chrome ----------
function chromeInit() {
  const nav = $("nav"), links = [...document.querySelectorAll(".nav nav a")];
  addEventListener("scroll", () => nav.classList.toggle("scrolled", scrollY > 8), { passive: true });
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) links.forEach(a => a.classList.toggle("on", a.getAttribute("href") === `#${e.target.id}`));
  }), { rootMargin: "-45% 0px -50% 0px" });
  document.querySelectorAll("main > section[id]").forEach(s => io.observe(s));
  if (window.gsap && !REDUCED) {
    gsap.registerPlugin(ScrollTrigger);
    gsap.from("[data-enter]", { y: 22, opacity: 0, duration: .8, stagger: .09, ease: "power3.out" });
    gsap.from("#heroCanvas", { opacity: 0, scale: .97, duration: 1.1, ease: "power2.out" });
  }
}

(async function main() {
  chromeInit();
  await checkEngine();
  [PK, ISB, LAB] = await Promise.all([loadRoads("data/roads-pk.bin"), loadRoads("data/roads-isb.bin"), LIVE ? api("/lab/graph").catch(() => demo("lab")) : demo("lab")]);
  CITIES = [...LAB.nodes].sort((a, b) => a.name.localeCompare(b.name));
  heroInit();
  graphInit();
  raceInit();
  riderInit();
  tspInit().catch(e => { $("tspStep").textContent = `The round planner couldn't run: ${e.message}`; });
})();
