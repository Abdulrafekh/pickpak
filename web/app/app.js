// PickPak test app. Sections:
//   1 basics · 2 saved data · 3 map · 4 top tabs & panel · 5 Send parcel
//   6 Warehouse: pickups · 7 Warehouse: transfers, deliveries · 7b live riders · 7c Riders manager
//   7d Rider tab · 8 Admin: fare, warehouses
//   9 Admin: route, compare, lab (engine tools)
"use strict";

// =====================================================================
// 1. Basics
// =====================================================================
const CITIES = [["Kohat",33.5869,71.4414],["Peshawar",34.0151,71.5249],["Islamabad",33.6844,73.0479],["Rawalpindi",33.5651,73.0169],["Lahore",31.5204,74.3587],["Faisalabad",31.4504,73.1350],["Multan",30.1575,71.5249],["Sukkur",27.7052,68.8574],["Hyderabad",25.3960,68.3578],["Karachi",24.8607,67.0011],["Quetta",30.1798,66.9750],["Gujranwala",32.1877,74.1945],["Sialkot",32.4945,74.5229],["Abbottabad",34.1688,73.2215],["Dera Ismail Khan",31.8314,70.9019],["Bahawalpur",29.3544,71.6911],["Sargodha",32.0836,72.6711],["Mardan",34.1989,72.0231],["Bannu",32.9889,70.6056],["Mingora",34.7717,72.3600],["Gilgit",35.9208,74.3089],["Muzaffarabad",34.3700,73.4711],["Jhelum",32.9425,73.7257],["Gujrat",32.5731,74.0789],["Sahiwal",30.6682,73.1114],["Okara",30.8138,73.4534],["Rahim Yar Khan",28.4202,70.2952],["Dera Ghazi Khan",30.0561,70.6348],["Larkana",27.5570,68.2264],["Nawabshah",26.2442,68.4100],["Mirpur Khas",25.5276,69.0111],["Gwadar",25.1264,62.3225],["Turbat",26.0023,63.0440],["Khuzdar",27.8000,66.6167],["Chitral",35.8518,71.7864],["Zhob",31.3417,69.4486]];
const DEFAULT_WH_CITIES = ["Kohat","Peshawar","Islamabad","Rawalpindi","Lahore","Faisalabad","Multan","Sukkur","Hyderabad","Karachi","Quetta","Gujranwala","Sialkot","Abbottabad","Dera Ismail Khan"];
const SLOTS = [[10, 12], [12, 14], [14, 16], [16, 18], [18, 20], [20, 22], [22, 24]];  // pickup slots, hours
const SIZES = [["Envelope", "✉️"], ["Small box", "📦"], ["Large box", "🧳"]];
const sizeIcon = z => SIZES.find(x => x[0] === z)?.[1] || "📦";

// ---- Parcel details: the sender gives contents, L×W×H (cm) and weight (kg); the class
// (Envelope / Small box / Large box) follows from them and sets the fare multiplier.
// Billable weight = max(actual, volumetric), volumetric = L×W×H / 5000 (the courier standard).
const PRESETS = { "Envelope": { l: 35, w: 25, h: 2, kg: 0.3 }, "Small box": { l: 30, w: 25, h: 20, kg: 2 }, "Large box": { l: 60, w: 45, h: 40, kg: 12 } };
const volKg = p => (p.l * p.w * p.h) / 5000;
const billKg = p => Math.max(p.kg, volKg(p));
function classify(p) {
  const [a, b, c] = [p.l, p.w, p.h].sort((x, y) => y - x);
  if (c <= 3 && a <= 40 && b <= 30 && p.kg <= 0.5) return "Envelope";
  if (a <= 50 && billKg(p) <= 5) return "Small box";
  if (a <= 120 && billKg(p) <= 30) return "Large box";
  return null;  // too big for a rider: freight, not courier
}
// Orders booked before parcel details existed get their class's typical measurements.
const parcelOf = o => o.parcel || { ...(PRESETS[o.size] || PRESETS["Small box"]), contents: "", fragile: false, estimated: true };
const fmtKg = k => (k < 10 ? +k.toFixed(1) : Math.round(k)) + " kg";
const dimText = p => `${p.l}×${p.w}×${p.h} cm · ${fmtKg(p.kg)}${p.estimated ? " (typical)" : ""}`;
const litres = p => (p.l * p.w * p.h) / 1000;
// What a set of parcels needs from a vehicle.
const loadOf = list => list.reduce((a, o) => { const p = parcelOf(o); return { n: a.n + 1, kg: a.kg + p.kg, litres: a.litres + litres(p), side: Math.max(a.side, p.l, p.w, p.h), fragile: a.fragile || !!p.fragile }; },
  { n: 0, kg: 0, litres: 0, side: 0, fragile: false });
// Why a vehicle type can't take this load ("" = it can).
function wontFit(type, load) {
  const v = VEHICLE_TYPES[type];
  return load.n > v.cap ? `more than ${v.cap} parcels` : load.kg > v.kg ? `over ${v.kg} kg` : load.litres > v.litres ? `over ${v.litres} L of space`
    : load.side > v.side ? `an item longer than ${v.side} cm` : "";
}
const loadText = L => `${L.n} parcel(s) · ${fmtKg(L.kg)} · ${Math.round(L.litres)} L · longest ${L.side} cm${L.fragile ? ' · <span class="fragile">fragile inside</span>' : ""}`;
const fitsChips = L => `<div class="fits">${Object.entries(VEHICLE_TYPES).map(([t, v]) => { const why = wontFit(t, L);
  return `<span class="${why ? "no" : "ok"}" title="${why ? "too much: " + why : "fits"}">${v.icon} ${t}</span>`; }).join("")}</div>`;
// Hover card for a parcel on the map. who = "sender" or "receiver" (the person at this stop).
function parcelTip(o, who) {
  const p = parcelOf(o), c = o[who];
  return `<b class="id">${o.id}</b> · <span class="fare">Rs ${o.fare.toLocaleString()}</span><br>
    ${sizeIcon(o.size)} ${o.size}${p.contents ? " · " + esc(p.contents) : ""}<br>${dimText(p)}${p.fragile ? '<br><span class="fragile">⚠️ Fragile</span>' : ""}
    ${c ? `<br>👤 ${esc(c.name)} · ${fmtPhone(c.phone)}` : ""}<br><span class="muted small">${esc(o.from.city)} → ${esc(o.to.city)} · click for details</span>`;
}
const tipOpts = { className: "ptip", direction: "auto", offset: [12, 0] };  // beside the stop, so the top bar never hides it

const $ = id => document.getElementById(id);
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const IS_HOSTED = location.protocol.startsWith("http") && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const NO_ENGINE_MSG = "This is the online preview, so there's no routing engine here. To book, route and track parcels, run start-engine.bat on your computer and open http://localhost:8080/ui/app/.";
const engineBase = () => (location.protocol.startsWith("http") ? location.origin : "http://localhost:8080");
const localDate = d => d.toLocaleDateString("en-CA");  // YYYY-MM-DD in local time
const hhmm = mins => `${String(Math.floor(mins / 60) % 24).padStart(2, "0")}:${String(Math.round(mins % 60)).padStart(2, "0")}`;
const slotLabel = i => `${hhmm(SLOTS[i][0] * 60)}–${hhmm(SLOTS[i][1] * 60)}`;
const fmtMin = m => (m < 90 ? `${m.toFixed(0)} min` : `${(m / 60).toFixed(1)} h`);
const fmtMs = ms => (ms < 0.1 ? "<0.1 ms" : `${ms.toFixed(1)} ms`);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

async function api(path, body) {
  const opt = body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {};
  let res;
  try { res = await fetch(engineBase() + path, opt); }
  catch (e) { throw new Error(IS_HOSTED ? NO_ENGINE_MSG : "Can't reach the engine. Start it with start-engine.bat, then try again."); }
  if (IS_HOSTED && !res.ok) throw new Error(NO_ENGINE_MSG);
  let data = null;
  try { data = await res.json(); } catch (e) { /* not JSON: handled below */ }
  if (res.status === 404 && !data)
    throw new Error("The running engine doesn't know this request yet. Close the engine window and start it again with start-engine.bat to load the newest version.");
  if (!data) throw new Error(`The engine sent an empty answer (HTTP ${res.status}). Check the engine window for errors.`);
  if (!res.ok) throw new Error(data.message || data.error);
  return data;
}
function showErr(e) { $("panelErr").textContent = e ? (e.message || String(e)) : ""; }

function haversine(a, b) {
  const R = 6371008.8, toR = x => x * Math.PI / 180;
  const dp = toR(b[0] - a[0]), dl = toR(b[1] - a[1]);
  const h = Math.sin(dp / 2) ** 2 + Math.cos(toR(a[0])) * Math.cos(toR(b[0])) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
const nearestCity = p => CITIES.reduce((best, c) => (haversine(p, [c[1], c[2]]) < haversine(p, [best[1], best[2]]) ? c : best))[0];

function decodeWave(w) {
  if (!w) return null;
  const bin = atob(w.latlon), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

// =====================================================================
// 2. Saved data (in this browser): fare settings, warehouses, orders
// =====================================================================
const DEFAULT_SETTINGS = { base: 150, perKm: 10, mult: { "Envelope": 1, "Small box": 1.5, "Large box": 2.5 }, capacity: 6, demoSpeed: 10 };
function defaultWarehouses() {
  return DEFAULT_WH_CITIES.map((name, i) => { const c = CITIES.find(x => x[0] === name); return { id: "W" + (i + 1), name: `${name} warehouse`, lat: c[1], lon: c[2] }; });
}
function load(key, fallback) { try { const v = JSON.parse(localStorage.getItem("pickpak." + key)); return v ?? fallback; } catch (e) { return fallback; } }
function save(key, v) { try { localStorage.setItem("pickpak." + key, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }
let settings, warehouses, orders, rounds, riders, trucks;
function loadAll() {
  settings = { ...DEFAULT_SETTINGS, ...load("settings", {}) };
  warehouses = load("warehouses", defaultWarehouses());
  orders = load("orders", []);
  trucks = load("trucks", []);  // warehouse-to-warehouse trucks with their manifests, see section 7
  rounds = load("rounds", []);  // rider rounds (pickup or delivery), see section 7b
  riders = load("riders", null) ?? riders ?? null;  // each warehouse's riders; first run seeds them in section 7c
}
loadAll();
const saveAll = () => {
  save("settings", settings); save("warehouses", warehouses); save("orders", orders); save("rounds", rounds); save("riders", riders); save("trucks", trucks);
  const open = document.querySelector("#parcelCard:not([hidden]) h3");
  if (open && typeof showParcel === "function") showParcel(open.textContent.replace("📦 ", ""));  // keep the card up to date
};

const whById = id => warehouses.find(w => w.id === id);
function nearestWarehouse(p) {
  let best = null, bd = Infinity;
  for (const w of warehouses) { const d = haversine(p, [w.lat, w.lon]); if (d < bd) { bd = d; best = w; } }
  return best;
}
// An order's warehouses: the one stored at booking, or the nearest if it was removed since.
const pickupWh = o => whById(o.pickupWh) || nearestWarehouse([o.from.lat, o.from.lon]);
const destWh = o => whById(o.destWh) || nearestWarehouse([o.to.lat, o.to.lon]);
const fareFor = (km, size) => Math.round(((settings.base + settings.perKm * km) * (settings.mult[size] ?? 1)) / 10) * 10;

// =====================================================================
// 3. Map
// =====================================================================
// Manual zoom (wheel, +/-, double-click) uses Leaflet's quick zoom animation (~0.25 s), in half-level
// steps so the wheel feels fine-grained. Pins are HTML markers, so they keep their size while it plays.
// The app's own moves (flying to a city, fitting a route) glide with flyTo, and the vectors are redrawn
// on each of its frames (see the "zoom" handler below).
// fadeAnimation off: when the zoom crosses a level, new tiles would fade in from transparent while the old
// ones are already removed, so the dark page behind the map flashed through.
const map = L.map("map", { zoomControl: false, preferCanvas: true, fadeAnimation: false,
  zoomSnap: 0.5, zoomDelta: 0.5, wheelPxPerZoomLevel: 120, wheelDebounceTime: 30 })
  .fitBounds([[23.6, 60.9], [37.1, 77.9]]);
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
const ESRI_ATTR = "Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors";
// Default: Esri's light grey canvas, which matches the story site's survey-paper look.
// The dark styles are CSS filters on Esri tiles (app.css: .tiles-vivid, .tiles-night) and stay in the layer menu.
const bases = {
  "Light": L.tileLayer(ESRI + "Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, maxNativeZoom: 16, attribution: ESRI_ATTR }),
  "Streets": L.tileLayer(ESRI + "World_Street_Map/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, attribution: ESRI_ATTR }),
  "OpenStreetMap": L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }),
  "Dark (vivid roads)": L.tileLayer(ESRI + "Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, maxNativeZoom: 16, className: "tiles-vivid", attribution: ESRI_ATTR }),
  "Night streets": L.tileLayer(ESRI + "World_Street_Map/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, className: "tiles-night", attribution: ESRI_ATTR }),
};
// Behind the tiles, show each style's own ground colour: a tile still downloading then
// looks like empty land instead of a hole.
// City and place names: Esri's label-only layers, drawn above the map but under routes and pins.
// Light and dark styles each get their own names layer (Streets and OSM already have names in the tiles).
map.createPane("labels").style.zIndex = 350;
map.getPane("labels").style.pointerEvents = "none";
const NAME_LAYERS = {
  light: L.tileLayer(ESRI + "Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, maxNativeZoom: 16, pane: "labels", attribution: ESRI_ATTR }),
  dark: L.tileLayer(ESRI + "Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, maxNativeZoom: 16, pane: "labels", className: "tiles-labels", attribution: ESRI_ATTR }),
};
const placeNames = L.layerGroup();
const LABELLED = { "Light": "light", "Dark (vivid roads)": "dark" };
let showNames = load("placeNames", true), syncingNames = false;
const syncNames = base => {
  syncingNames = true;  // the app hiding names for a style that has its own is not the user turning them off
  placeNames.clearLayers();
  if (LABELLED[base]) placeNames.addLayer(NAME_LAYERS[LABELLED[base]]);
  if (showNames && LABELLED[base]) placeNames.addTo(map); else map.removeLayer(placeNames);
  syncingNames = false;
};
const GROUND = { "Light": "#E8E8E8", "Streets": "#ece8dd", "OpenStreetMap": "#f2efe9", "Dark (vivid roads)": "#171e26", "Night streets": "#070707" };
const setGround = name => { map.getContainer().style.background = GROUND[name] || "#E8E8E8"; };
let baseName = bases[load("basemap2", null)] ? load("basemap2", null) : "Light";
bases[baseName].addTo(map); setGround(baseName); syncNames(baseName);
map.on("baselayerchange", e => { baseName = e.name; save("basemap2", e.name); setGround(e.name); syncNames(e.name); });
L.control.layers(bases, { "City names": placeNames }, { position: "bottomright" }).addTo(map);
map.on("overlayadd overlayremove", e => { if (e.layer === placeNames && !syncingNames) { showNames = e.type === "overlayadd"; save("placeNames", showNames); } });

// +/- (buttons and keyboard) zoom around the last spot the cursor was on the map, not the centre.
// Moving onto the buttons themselves doesn't count, so the anchor stays where you were looking.
let zoomAnchor = null;  // container point
map.getContainer().addEventListener("mousemove", e => {
  if (e.target.closest(".leaflet-control")) return;
  zoomAnchor = map.mouseEventToContainerPoint(e);
});
map.getContainer().addEventListener("mouseleave", () => { zoomAnchor = null; });  // off the map: use the centre
const zoomStep = dir => {
  const z = map._limitZoom(map.getZoom() + dir * map.options.zoomDelta);
  if (zoomAnchor) map.setZoomAround(zoomAnchor, z); else map.setZoom(z);
};
const AnchoredZoom = L.Control.Zoom.extend({
  _zoomIn(e) { if (!this._disabled && this._map._zoom < this._map.getMaxZoom()) zoomStep(+1); },
  _zoomOut(e) { if (!this._disabled && this._map._zoom > this._map.getMinZoom()) zoomStep(-1); },
});
new AnchoredZoom({ position: "bottomright" }).addTo(map);
map.keyboard._zoomKeys = {};  // Leaflet's own +/- keys zoom at the centre; ours below use the cursor
document.addEventListener("keydown", e => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input, select, textarea")) return;
  if (e.key === "+" || e.key === "=") { zoomStep(+1); e.preventDefault(); }
  if (e.key === "-" || e.key === "_") { zoomStep(-1); e.preventDefault(); }
});
// Redraw routes and circles at their true size on every zoom frame of flyTo, instead of
// letting the canvas be stretched until the zoom ends.
map.on("zoom", () => { if (!map._animatingZoom) map.eachLayer(l => { if (l instanceof L.Renderer && l._map) l._reset(); }); });

// Canvas layer that draws hundreds of thousands of search points quickly.
const WaveLayer = L.Layer.extend({
  onAdd(m) {
    this._m = m; this.sets = this.sets || [];
    this._c = L.DomUtil.create("canvas", "leaflet-zoom-hide");
    Object.assign(this._c.style, { position: "absolute", pointerEvents: "none" });
    m.getPanes().overlayPane.appendChild(this._c);
    m.on("moveend zoomend resize", this.redraw, this);
    m.on("zoomstart", this.hide, this);  // its points are redrawn when the zoom ends
    this.redraw();
  },
  onRemove(m) { this._c.remove(); m.off("moveend zoomend resize", this.redraw, this); m.off("zoomstart", this.hide, this); },
  hide() { if (this._c) this._c.style.visibility = "hidden"; },
  setSets(sets) { this.sets = sets; if (this._m) this.redraw(); },
  redraw() {
    const m = this._m, size = m.getSize();
    L.DomUtil.setPosition(this._c, m.containerPointToLayerPoint([0, 0]));
    this._c.style.visibility = "";
    this._c.width = size.x; this._c.height = size.y;
    for (const s of this.sets) this.draw(s, 0, s.upto, s.trail);
  },
  draw(s, from, to, color) {
    const ctx = this._c.getContext("2d"), m = this._m;
    ctx.fillStyle = color;
    for (let i = from; i < to; i++) {
      const p = m.latLngToContainerPoint([s.pts[2 * i], s.pts[2 * i + 1]]);
      ctx.fillRect(p.x - 1, p.y - 1, 2.2, 2.2);
    }
  },
});
const wave = new WaveLayer().addTo(map);
const layers = {
  wh: L.layerGroup(), send: L.layerGroup(), plan: L.layerGroup(), requests: L.layerGroup(),
  route: L.layerGroup(), closed: L.layerGroup(), lab: L.layerGroup(),
  live: L.layerGroup(),  // riders on the road (section 7b)
};
const focusLayer = L.layerGroup().addTo(map);  // the parcel shown in the info card
function scene(names) {
  for (const [k, l] of Object.entries(layers)) { if (names.includes(k)) l.addTo(map); else map.removeLayer(l); }
  stopAnimation();
  wave.setSets([]);
}
// Fit the map to a set of points, leaving room for the panel on the left and the top bar.
const fitPad = () => ({ paddingTopLeft: [($("panel").hidden ? 40 : 440) + ($("flyout").hidden ? 0 : 346), 130], paddingBottomRight: [$("parcelCard").hidden ? 60 : 380, 40] });
// The app's own zooms always glide (eased); only the user's manual zoom is instant.
const fit = pts => map.flyToBounds(L.latLngBounds(pts), { ...fitPad(), duration: 0.8 });
// Pins are small HTML markers, not canvas circles, so they keep their size exactly while the map zooms.
const pinIcon = color => L.divIcon({ html: `<div class="pin" style="--c:${color}"></div>`, className: "", iconSize: [18, 18], iconAnchor: [9, 9], tooltipAnchor: [0, -8] });
const pin = (latlng, color) => L.marker(latlng, { icon: pinIcon(color) });
const numIcon = (n, drop) => L.divIcon({ html: `<div class="stop-num${drop ? " drop" : ""}">${n}</div>`, className: "", iconSize: [22, 22], iconAnchor: [11, 11] });

// Animate a /route response: the search wave, then the route.
// pins = {from, to} (clicked spots): dashed lines join them to where the route
// really starts / ends on the road.
let animId = 0;
const stopAnimation = () => { animId++; };
function animateRoute(r, layer, pins, seconds, keep) {
  const id = ++animId;
  if (!keep) layer.clearLayers();
  const fwd = decodeWave(r.wave), back = decodeWave(r.wave_backward), sets = [];
  if (fwd) sets.push({ pts: fwd, n: fwd.length / 2, upto: 0, trail: css("--settled"), head: css("--frontier") });
  if (back) sets.push({ pts: back, n: back.length / 2, upto: 0, trail: "#6A4FC8", head: css("--end") });
  const drawPath = () => {
    if (!r.path) return;
    const c = r.path.coords, dash = { color: "#5C677D", weight: 2, dashArray: "4 6" };
    if (pins && pins.from) L.polyline([pins.from, c[0]], dash).addTo(layer);
    if (pins && pins.to) L.polyline([c[c.length - 1], pins.to], dash).addTo(layer);
    L.polyline(c, { color: css("--path"), weight: 9, opacity: 0.25 }).addTo(layer);
    L.polyline(c, { color: css("--path"), weight: 3.5 }).addTo(layer);
  };
  if (!seconds || sets.length === 0) { sets.forEach(s => (s.upto = s.n)); wave.setSets(sets); drawPath(); return Promise.resolve(); }
  wave.setSets(sets);
  const dur = seconds * 1000, t0 = performance.now();
  return new Promise(resolve => {
    const frame = now => {
      if (id !== animId) return resolve();
      const f = Math.max(0, Math.min(1, (now - t0) / dur));  // rAF time can be a hair before t0
      for (const s of sets) {
        const target = Math.floor(f * s.n);
        if (s.prevFrom !== undefined) wave.draw(s, s.prevFrom, s.upto, s.trail);
        wave.draw(s, s.upto, target, s.head);
        s.prevFrom = s.upto; s.upto = target;
      }
      if (f < 1) requestAnimationFrame(frame); else { wave.redraw(); drawPath(); resolve(); }
    };
    requestAnimationFrame(frame);
  });
}

// Warehouse markers (draggable only in Admin › Warehouses).
function renderWarehouseMarkers(editable) {
  layers.wh.clearLayers();
  for (const w of warehouses) {
    const m = L.marker([w.lat, w.lon], { draggable: !!editable,
      icon: L.divIcon({ html: '<div class="wh-icon" title="warehouse"></div>', className: "", iconSize: [24, 24], iconAnchor: [12, 12] }) })
      .bindTooltip(w.name, { direction: "top" }).addTo(layers.wh);
    m.on("dragend", () => { const p = m.getLatLng(); w.lat = p.lat; w.lon = p.lng; saveAll(); renderWarehouseList(); });
  }
}

// =====================================================================
// 4. Top tabs, floating panel, map clicks
// =====================================================================
let activeTab = null, adminSub = "fare", whSub = "pickups", sendSub = "new";
let clickMode = null;  // what a map click does: sendFrom | sendTo | addWh | route
function setHint(text) { $("hint").hidden = !text; $("hint").textContent = text || ""; }
function setClickMode(mode, hint) { clickMode = mode; setHint(hint); map.getContainer().style.cursor = mode ? "crosshair" : ""; }

const TITLES = { send: "Send a parcel", warehouse: "Warehouse", rider: "Rider", admin: "Admin" };
function openTab(tab) {
  if (activeTab === tab) { closePanel(); return; }
  activeTab = tab;
  document.querySelectorAll("#mainTabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === tab));
  $("panel").hidden = false;
  $("panelTitle").textContent = TITLES[tab];
  document.querySelectorAll("#panel section").forEach(s => (s.hidden = s.dataset.panel !== tab));
  closeFlyout();
  showErr(null);
  setClickMode(null);
  $("ridersBtn").hidden = tab !== "warehouse";
  if (tab === "send") { renderWarehouseMarkers(false); openSendSub(sendSub); }
  if (tab === "warehouse") { renderWarehouseMarkers(false); openWhSub(whSub); }
  if (tab === "rider") { renderWarehouseMarkers(false); openRiderSub(rdrSub); }
  if (tab === "admin") openAdminSub(adminSub);
}
function closePanel() {
  closeFlyout();
  activeTab = null;
  $("panel").hidden = true;
  document.querySelectorAll("#mainTabs button").forEach(b => b.classList.remove("on"));
  setClickMode(null);
}
document.querySelectorAll("#mainTabs button").forEach(b => (b.onclick = () => openTab(b.dataset.tab)));
$("panelClose").onclick = closePanel;

function wireSubtabs(barId, onOpen) {
  document.querySelectorAll(`#${barId} button`).forEach(b => (b.onclick = () => onOpen(b.dataset.sub)));
}
function showSub(barId, sectionSel, sub) {
  document.querySelectorAll(`#${barId} button`).forEach(b => b.classList.toggle("on", b.dataset.sub === sub));
  document.querySelectorAll(`${sectionSel} [data-subpanel]`).forEach(p => (p.hidden = p.dataset.subpanel !== sub));
}

map.on("click", e => {
  const p = e.latlng;
  if (clickMode === "sendFrom" || clickMode === "sendTo") return placeSendPin(clickMode === "sendFrom" ? "from" : "to", p);
  if (clickMode === "addWh") return addWarehouseAt(p);
  if (clickMode === "route") { if (e.originalEvent.shiftKey) return closeRoadAt(p); return setRoutePoint(p); }
});

// Engine status in the top bar.
async function checkEngine() {
  const dot = document.querySelector("#engineStatus .dot");
  try {
    const h = await api("/health");
    dot.className = "dot ok";
    $("engineText").textContent = `${h.dataset} · ${(h.nodes / 1e6).toFixed(2)}M junctions`;
  } catch (e) {
    dot.className = "dot bad";
    $("engineText").textContent = "engine offline: run start-engine.bat";
    // On the shared website there is no engine: say how to get the live version instead of failing quietly.
    if (IS_HOSTED && !$("hostedNote")) {
      const n = document.createElement("div");
      n.id = "hostedNote";
      n.innerHTML = `<b>This app needs the PickPak engine.</b> The routing engine is a C++ server that runs on your own computer. Get the project, run <code>start-engine.bat</code>, then open <code>http://localhost:8080/ui/app/</code>. <button type="button">OK</button>`;
      n.querySelector("button").onclick = () => n.remove();
      document.body.appendChild(n);
    }
  }
}
$("engineStatus").onclick = checkEngine;

// =====================================================================
// 5. Send parcel
// =====================================================================
const send = { from: null, to: null, size: "Envelope", sizeChosen: false, slot: null, route: null, fromMk: null, toMk: null };
const cityOptions = label => `<option value="">${label}</option>` + CITIES.map((c, i) => `<option value="${i}">${c[0]}</option>`).join("");
$("sendFromCity").innerHTML = cityOptions("Choose pickup city…");
$("sendToCity").innerHTML = cityOptions("Choose destination city…");
$("sendSize").innerHTML = SIZES.map(([s, icon]) => `<button data-size="${s}" class="${s === send.size ? "on" : ""}">${icon} ${s}</button>`).join("");
const today = new Date();
for (const id of ["sendDate", "pkDate"]) { $(id).value = localDate(today); }
$("sendDate").min = localDate(today);
$("sendDate").max = localDate(new Date(today.getTime() + 6 * 864e5));

function chooseCity(which) {
  const sel = $(which === "from" ? "sendFromCity" : "sendToCity"), c = CITIES[sel.value];
  if (!c) return;
  map.flyTo([c[1], c[2]], 13, { duration: 1.2 });
  setClickMode(which === "from" ? "sendFrom" : "sendTo", `Click the exact ${which === "from" ? "pickup" : "drop-off"} spot in ${c[0]}`);
  $(which === "from" ? "sendFromInfo" : "sendToInfo").textContent = "click the map…";
}
$("sendFromCity").onchange = () => chooseCity("from");
$("sendToCity").onchange = () => chooseCity("to");
$("sendFromPin").onclick = () => chooseCity("from");
$("sendToPin").onclick = () => chooseCity("to");

async function placeSendPin(which, p) {
  const sel = $(which === "from" ? "sendFromCity" : "sendToCity");
  const city = CITIES[sel.value] ? CITIES[sel.value][0] : nearestCity([p.lat, p.lng]);
  const key = which === "from" ? "fromMk" : "toMk";
  if (send[key]) send[key].remove();
  send[key] = pin(p, css(which === "from" ? "--start" : "--end")).bindTooltip(which === "from" ? "pickup" : "drop-off").addTo(layers.send);
  send[which] = { city, lat: p.lat, lon: p.lng };
  setClickMode(null);
  const info = $(which === "from" ? "sendFromInfo" : "sendToInfo");
  info.textContent = `${city}: pin set`;
  try {
    const s = await api(`/snap?lat=${p.lat}&lon=${p.lng}`);
    info.textContent = `${city}: rider stops ${s.distance_m.toFixed(0)} m away, on the road`;
  } catch (e) { showErr(e); }
  if (which === "from") renderSlots();
  nextStep(which);
  quote();
}

// Type buttons fill in typical measurements; the class then follows the numbers.
const readParcel = () => ({ contents: $("pContents").value.trim().replace(/\s+/g, " "), l: +$("pL").value, w: +$("pW").value, h: +$("pH").value,
  kg: +$("pKg").value, fragile: $("pFragile").checked });
function parcelErr() {
  const p = readParcel();
  if (!p.contents) return "Say what's inside (it helps the rider handle it).";
  if (![p.l, p.w, p.h].every(x => x > 0 && x <= 300) || !(p.kg > 0)) return "Enter the size in cm and the weight in kg.";
  if (!classify(p)) return "Too big for a rider: the limit is 120 cm on the longest side and 30 kg (billable).";
  return "";
}
function renderParcel() {
  const p = readParcel(), ok = [p.l, p.w, p.h].every(x => x > 0) && p.kg > 0, cls = ok ? classify(p) : null;
  if (cls) send.size = cls;
  document.querySelectorAll("#sendSize button").forEach(x => x.classList.toggle("on", x.dataset.size === cls));
  $("pClass").innerHTML = !ok ? "Fill in the size and weight." : !cls ? '<span class="fragile">Too big for a rider</span> (max 120 cm, 30 kg billable).'
    : `Billed as <b>${sizeIcon(cls)} ${cls}</b> · billable ${fmtKg(billKg(p))} (volumetric ${fmtKg(volKg(p))})` + fitsChips(loadOf([{ parcel: p }]));
}
document.querySelectorAll("#sendSize button").forEach(b => (b.onclick = () => {
  const d = PRESETS[b.dataset.size];
  $("pL").value = d.l; $("pW").value = d.w; $("pH").value = d.h; $("pKg").value = d.kg;
  renderParcel(); renderQuote();
  if (!$("pContents").value) $("pContents").focus();
}));
for (const id of ["pContents", "pL", "pW", "pH", "pKg", "pFragile"]) $(id).oninput = () => { $("pErr").textContent = ""; renderParcel(); renderQuote(); };
$("pNext").onclick = () => { const e = parcelErr(); $("pErr").textContent = e; if (!e) { send.sizeChosen = true; nextStep("size"); } };
$("pContents").onkeydown = e => { if (e.key === "Enter") $("pNext").onclick(); };
renderParcel();
$("sendDate").onchange = () => { send.slot = null; renderSlots(); renderQuote(); };

wireSubtabs("sendTabs", openSendSub);
function openSendSub(sub) {
  sendSub = sub;
  showSub("sendTabs", '[data-panel="send"]', sub);
  showErr(null);
  setClickMode(null);
  if (sub === "new") { scene(["wh", "send"]); renderSlots(); }
  if (sub === "track") { scene(["wh", "live"]); renderTrack(); }
}

// Slots fill up per pickup warehouse: each slot is one rider round.
function renderSlots() {
  const date = $("sendDate").value, now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
  const wh = send.from ? nearestWarehouse([send.from.lat, send.from.lon]) : null;
  $("sendSlots").innerHTML = "";
  SLOTS.forEach((sl, i) => {
    const taken = wh ? orders.filter(o => o.date === date && o.slot === i && pickupWh(o)?.id === wh.id).length : 0;
    const closed = date === localDate(now) && nowMin > sl[0] * 60 - 60;
    const full = taken >= settings.capacity;
    const b = document.createElement("button");
    b.className = send.slot === i ? "on" : "";
    b.disabled = closed || full;
    b.innerHTML = `${slotLabel(i)}<small>${closed ? "closed" : full ? "full" : `${settings.capacity - taken} left`}</small>`;
    b.onclick = () => { send.slot = i; renderSlots(); nextStep("time"); renderQuote(); };
    $("sendSlots").appendChild(b);
  });
  if (send.slot !== null && $("sendSlots").children[send.slot].disabled) send.slot = null;
  $("slotNote").textContent = wh ? `Riders leave from ${wh.name}. Slots starting within the next hour are closed.` : "Place the pickup pin to see free slots.";
  renderSteps();
}

// ---- Booking steps: one open at a time, a finished step folds up with a summary ----
// "Fill sample" buttons: realistic made-up details for demos (each press picks another one).
const pickOne = a => a[Math.floor(Math.random() * a.length)];
const SAMPLE_PARCELS = [
  { contents: "Documents", l: 35, w: 25, h: 2, kg: 0.3 }, { contents: "Shoes", l: 30, w: 20, h: 12, kg: 1.2 },
  { contents: "Mobile phone", l: 20, w: 12, h: 8, kg: 0.6, fragile: true }, { contents: "Books", l: 35, w: 25, h: 20, kg: 6 },
  { contents: "Clothes", l: 40, w: 30, h: 10, kg: 1.5 }, { contents: "Kitchen set", l: 50, w: 40, h: 35, kg: 9, fragile: true },
  { contents: "Laptop", l: 45, w: 35, h: 10, kg: 3, fragile: true }, { contents: "Dry fruit box", l: 30, w: 25, h: 15, kg: 2.5 },
];
const SAMPLE_NAMES = ["Ahmed Khan", "Ayesha Siddiqui", "Bilal Hussain", "Fatima Noor", "Hamza Qureshi", "Sana Malik", "Usman Tariq",
  "Zainab Abbasi", "Imran Shah", "Hira Javed", "Faisal Iqbal", "Mehwish Raza"];
const samplePhone = () => "03" + Math.floor(Math.random() * 5) + Math.floor(Math.random() * 10) + "-" + Math.floor(1000000 + Math.random() * 9000000);
function fillSampleParcel() {
  const p = pickOne(SAMPLE_PARCELS);
  $("pContents").value = p.contents; $("pL").value = p.l; $("pW").value = p.w; $("pH").value = p.h; $("pKg").value = p.kg;
  $("pFragile").checked = !!p.fragile; $("pErr").textContent = "";
  renderParcel(); renderQuote();
}
function fillSampleContacts() {
  const a = pickOne(SAMPLE_NAMES); let b = pickOne(SAMPLE_NAMES); while (b === a) b = pickOne(SAMPLE_NAMES);
  $("cSenderName").value = a; $("cSenderPhone").value = samplePhone();
  $("cRecvName").value = b; $("cRecvPhone").value = samplePhone();
  $("cErr").textContent = "";
  renderSteps(); renderQuote();
}
$("pSample").onclick = fillSampleParcel;
$("cSample").onclick = fillSampleContacts;
const STEPS = ["from", "to", "size", "time", "contacts"];
const STEP_NAMES = { from: "pickup", to: "destination", size: "parcel details", time: "pickup time", contacts: "contacts" };
let openStepName = "from";
const phoneDigits = v => String(v || "").replace(/\D/g, "");
const fmtPhone = d => d.slice(0, 4) + "-" + d.slice(4);
const readContacts = () => ({ sender: { name: $("cSenderName").value.trim(), phone: phoneDigits($("cSenderPhone").value) },
  receiver: { name: $("cRecvName").value.trim(), phone: phoneDigits($("cRecvPhone").value) } });
// Only checks that each box is filled in: any phone number format is accepted.
function contactErr() {
  const c = readContacts();
  return !c.sender.name ? "Enter your name." : !c.sender.phone ? "Enter your phone number."
    : !c.receiver.name ? "Enter the receiver's name." : !c.receiver.phone ? "Enter the receiver's phone number." : "";
}
const stepDone = { from: () => !!send.from, to: () => !!send.to, size: () => send.sizeChosen && !parcelErr(), time: () => send.slot !== null, contacts: () => !contactErr() };
function renderSteps() {
  document.querySelectorAll('[data-panel="send"] .acc').forEach(a => {
    const n = a.dataset.step;
    a.classList.toggle("open", n === openStepName);
    a.classList.toggle("done", stepDone[n]());
  });
  const c = readContacts();
  $("sumFrom").textContent = send.from ? `${send.from.city} · pin set` : "";
  $("sumTo").textContent = send.to ? `${send.to.city} · pin set` : "";
  { const p = readParcel(); $("sumSize").textContent = stepDone.size() ? `${send.size} · ${p.l}×${p.w}×${p.h} · ${fmtKg(p.kg)}` : ""; }
  $("sumTime").textContent = send.slot !== null ? `${$("sendDate").value.slice(5).split("-").reverse().join("/")} · ${slotLabel(send.slot)}` : "";
  $("sumContacts").textContent = stepDone.contacts() ? `${c.sender.name} → ${c.receiver.name}` : "";
}
function openStep(name) { openStepName = openStepName === name ? null : name; renderSteps(); }
// After a step is finished: open the next unfinished one (or fold everything for the review).
function nextStep(after) {
  const rest = [...STEPS.slice(STEPS.indexOf(after) + 1), ...STEPS];
  openStepName = rest.find(n => !stepDone[n]()) || null;
  renderSteps();
  if (!openStepName) $("sendQuote").scrollIntoView({ behavior: "smooth", block: "nearest" });
}
document.querySelectorAll('[data-panel="send"] .acc-head').forEach(h => (h.onclick = () => openStep(h.parentElement.dataset.step)));
for (const id of ["cSenderName", "cSenderPhone", "cRecvName", "cRecvPhone"]) $(id).oninput = () => { $("cErr").textContent = ""; renderSteps(); renderQuote(); };
$("cRecvPhone").onkeydown = e => { if (e.key === "Enter") $("cNext").onclick(); };
$("cNext").onclick = () => { const e = contactErr(); $("cErr").textContent = e; if (!e) nextStep("contacts"); };
{ const me = load("sender", null); if (me) { $("cSenderName").value = me.name; $("cSenderPhone").value = fmtPhone(me.phone); } }  // remember the sender

async function quote() {
  send.route = null;
  renderQuote();
  if (!send.from || !send.to) return;
  showErr(null);
  try {
    const r = await api("/route", { from: { lat: send.from.lat, lon: send.from.lon }, to: { lat: send.to.lat, lon: send.to.lon },
      algorithm: "astar", weight: "time", maxWavePoints: 150000 });
    if (!r.found) throw new Error("No road route between these two points.");
    send.route = r;
    renderQuote();
    const pins = { from: [send.from.lat, send.from.lon], to: [send.to.lat, send.to.lon] };
    fit([...r.path.coords, pins.from, pins.to]);
    layers.send.eachLayer(l => { if (l !== send.fromMk && l !== send.toMk) layers.send.removeLayer(l); });
    await animateRoute(r, layers.send, pins, 1.5, true);
  } catch (e) { showErr(e); }
}

function renderQuote() {
  const box = $("sendQuote");
  const missing = STEPS.filter(n => !stepDone[n]());
  $("sendConfirm").disabled = !(send.route && !missing.length);
  $("sendConfirm").textContent = missing.length ? `Next: ${STEP_NAMES[missing[0]]}` : "Confirm booking";
  renderSteps();
  if (!send.route) { box.innerHTML = send.from && send.to ? '<div class="card muted">Finding the route…</div>' : ""; return; }
  const s = send.route.stats, fare = fareFor(s.distance_km, send.size);
  const whFrom = nearestWarehouse([send.from.lat, send.from.lon]), whTo = nearestWarehouse([send.to.lat, send.to.lon]);
  const sameWh = whFrom && whTo && whFrom.id === whTo.id;
  const eta = send.slot === null ? "choose a pickup time"
    : sameWh ? (SLOTS[send.slot][1] * 60 + 60 + s.time_min > 22 * 60 ? "tomorrow morning (no late-night deliveries)"
      : `same day, around ${hhmm(SLOTS[send.slot][1] * 60 + 60 + s.time_min)}`)
    : `next day (via ${esc(whFrom.name)} → ${esc(whTo.name)})`;
  box.innerHTML = `<div class="card">
    <div class="muted small">Fare</div><div class="fare">Rs ${fare.toLocaleString()}</div>
    <div class="muted small">${s.distance_km.toFixed(1)} km by road · ${send.size} × ${settings.mult[send.size]} · base Rs ${settings.base} + Rs ${settings.perKm}/km</div>
    <div style="margin-top:8px">🚚 Delivery: ${eta}</div>
    <div class="muted small" style="margin-top:6px">Route by A* in ${s.engine_ms.toFixed(0)} ms (${s.nodes_settled.toLocaleString()} junctions explored)</div>
  </div>`;
}

$("sendConfirm").onclick = () => {
  if (!send.route || send.slot === null || contactErr() || parcelErr()) return;
  const s = send.route.stats, c = readContacts();
  const id = "PK-" + String(Date.now()).slice(-6);
  const o = { id, created: new Date().toISOString(), status: "requested", size: send.size,
    from: send.from, to: send.to, date: $("sendDate").value, slot: send.slot,
    km: +s.distance_km.toFixed(1), min: Math.round(s.time_min), fare: fareFor(s.distance_km, send.size),
    pickupWh: nearestWarehouse([send.from.lat, send.from.lon])?.id, destWh: nearestWarehouse([send.to.lat, send.to.lon])?.id,
    sender: c.sender, receiver: c.receiver, parcel: readParcel(),
    history: [{ t: new Date().toISOString(), text: "Booked" }] };
  orders.push(o);
  saveAll();
  $("sendMsg").innerHTML = `<div class="card good"><h4>✅ Booked: ${pidButton(id)}</h4>A rider from ${esc(pickupWh(o).name)} will collect it on
    ${o.date} between ${slotLabel(o.slot)}. Fare: <b>Rs ${o.fare.toLocaleString()}</b>.
    <div class="muted small" style="margin-top:6px">Keep this order number: you need it to track the parcel and see your rider.</div>
    <div class="row"><button id="sendTrack" class="ghost" style="flex:1">🛵 Track this order</button><button id="sendAnother" class="ghost" style="flex:1">＋ Send another</button></div></div>`;
  $("sendAnother").onclick = () => { $("sendMsg").innerHTML = ""; openStepName = "from"; renderSteps(); $("panel").scrollTop = 0; };
  $("sendTrack").onclick = () => { $("trkId").value = id; track.id = id; openSendSub("track"); };
  save("sender", c.sender);
  // Fresh form for the next parcel (the sender's own details stay filled in).
  Object.assign(send, { from: null, to: null, size: "Envelope", sizeChosen: false, slot: null, route: null });
  send.fromMk?.remove(); send.toMk?.remove(); send.fromMk = send.toMk = null;
  layers.send.clearLayers(); wave.setSets([]);
  $("sendFromCity").value = $("sendToCity").value = "";
  $("sendFromInfo").textContent = $("sendToInfo").textContent = "choose a city first";
  $("cRecvName").value = $("cRecvPhone").value = "";
  for (const id of ["pContents", "pL", "pW", "pH", "pKg"]) $(id).value = "";
  $("pFragile").checked = false; renderParcel();
  openStepName = null;
  renderSlots(); renderQuote();
  $("sendMsg").scrollIntoView({ behavior: "smooth", block: "nearest" });
};


// =====================================================================
// Parcel info card: click any parcel ID (or a stop on the map) to open it
// =====================================================================
const STATUS_TEXT = { requested: "Waiting for pickup", collected: "At pickup warehouse", in_transit: "On a truck",
  arrived: "At destination warehouse", delivered: "Delivered", cancelled: "Cancelled", returned: "Returned to sender" };
// Small tags for exceptions, used in lists and cards.
const issueTags = o => [
  overdue(o) ? '<span class="tag bad">overdue</span>' : "",
  o.reattempt ? `<span class="tag warn">attempt ${o.reattempt}${o.lastFail ? " · last: " + esc(o.lastFail.toLowerCase()) : ""}</span>` : "",
  o.returning && !["returned"].includes(o.status) ? '<span class="tag warn">↩ return to sender</span>' : "",
  o.hold ? '<span class="tag bad">held for collection</span>' : "",
].join("");
const pidButton = id => `<button class="pid" data-pid="${id}">${id}</button>`;
const fmtWhen = iso => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function showParcel(id) {
  const o = orders.find(x => x.id === id);
  if (!o) return;
  const from = [o.from.lat, o.from.lon], to = [o.to.lat, o.to.lon];
  const pr = activeRound(o.pRound), dr = activeRound(o.dRound);
  const where = pr ? `rider ${pr.rider.name} is on the pickup round` : dr ? `out for delivery with ${dr.rider.name}`
    : o.status === "delivered" ? "with the receiver" : o.status === "requested" ? "with the sender"
    : o.missing ? `⚠️ missing (not found when truck ${o.missing} was unloaded)`
    : o.status === "in_transit" ? (truckOf(o) ? `on truck ${truckOf(o).id} to ${destWh(o).name}, ${truckState(truckOf(o))}` : `on the road to ${destWh(o).name}`) : atWarehouse(o).name;
  $("parcelCard").innerHTML = `
    <div class="top"><h3>📦 ${o.id}</h3><button id="pcClose" title="close">✕</button></div>
    <span class="badge ${o.status}">${STATUS_TEXT[o.status] || o.status}</span> ${issueTags(o)}
    <dl>
      <dt>Size</dt><dd>${sizeIcon(o.size)} ${o.size}</dd>
      <dt>Contents</dt><dd>${esc(parcelOf(o).contents || "—")}${parcelOf(o).fragile ? ' <span class="fragile">⚠️ Fragile</span>' : ""}</dd>
      <dt>Measures</dt><dd>${dimText(parcelOf(o))}</dd>
      <dt>Fare</dt><dd><b>Rs ${o.fare.toLocaleString()}</b></dd>
      <dt>Sender</dt><dd>${o.sender ? `${esc(o.sender.name)} · <a href="tel:${o.sender.phone}" style="color:var(--start)">${fmtPhone(o.sender.phone)}</a>` : "—"}</dd>
      <dt>Receiver</dt><dd>${o.receiver ? `${esc(o.receiver.name)} · <a href="tel:${o.receiver.phone}" style="color:var(--start)">${fmtPhone(o.receiver.phone)}</a>` : "—"}</dd>
      <dt>From</dt><dd>${esc(o.from.city)} <span class="muted small">(${o.from.lat.toFixed(4)}, ${o.from.lon.toFixed(4)})</span></dd>
      <dt>To</dt><dd>${esc(o.to.city)} <span class="muted small">(${o.to.lat.toFixed(4)}, ${o.to.lon.toFixed(4)})</span></dd>
      <dt>Road distance</dt><dd>${o.km} km · about ${fmtMin(o.min)} driving</dd>
      <dt>Pickup</dt><dd>${o.date}, ${slotLabel(o.slot)}</dd>
      ${o.attempts && (o.attempts.pickup || o.attempts.delivery) ? `<dt>Failed tries</dt><dd>${o.attempts.pickup} pickup · ${o.attempts.delivery} delivery (max ${MAX_ATTEMPTS})</dd>` : ""}
      <dt>Pickup warehouse</dt><dd>${esc(pickupWh(o).name)}</dd>
      <dt>Destination warehouse</dt><dd>${esc(destWh(o).name)}</dd>
      <dt>Now</dt><dd>${esc(where)}</dd>
    </dl>
    <b>History</b>
    <div class="timeline">${o.history.map(h => `<div>${esc(h.text)}<small>${fmtWhen(h.t)}</small></div>`).join("")}</div>
    <button id="pcShow" class="ghost wide">Show pickup and drop-off on map</button>`;
  $("parcelCard").hidden = false;
  $("pcClose").onclick = hideParcel;
  document.querySelectorAll("#flyout .prow").forEach(r => r.classList.toggle("on", r.dataset.pid === id));
  $("pcShow").onclick = () => {
    focusLayer.clearLayers();
    pin(from, css("--start")).bindTooltip(`${o.id} pickup`, { permanent: true, direction: "top" }).addTo(focusLayer);
    pin(to, css("--end")).bindTooltip(`${o.id} drop-off`, { permanent: true, direction: "top" }).addTo(focusLayer);
    L.polyline([from, to], { color: "#5C677D", weight: 2, dashArray: "4 8" }).addTo(focusLayer);
    fit([from, to]);
  };
}
function hideParcel() { $("parcelCard").hidden = true; focusLayer.clearLayers(); }

// Flyout: the parcels of one group, in a list to the right of the panel.
function openFlyout(title, parcels, key) {
  const f = $("flyout");
  if (!f.hidden && f.dataset.key === key) return closeFlyout();  // second click closes it
  f.dataset.key = key;
  f.innerHTML = `<div class="top"><h3>${title}</h3><button id="flyClose" title="close">✕</button></div>
    <div class="muted small">${parcels.length} parcel(s). Click one for details.</div>` +
    parcels.map(o => `<div class="prow" data-pid="${o.id}"><div><b>${o.id}</b><small>${sizeIcon(o.size)} ${o.size} · ${esc(o.from.city)} → ${esc(o.to.city)}</small></div>
      <div style="text-align:right"><b>Rs ${o.fare.toLocaleString()}</b><small>${o.km} km</small></div></div>`).join("");
  f.hidden = false;
  $("flyClose").onclick = closeFlyout;
  document.querySelectorAll("button.count").forEach(b => b.classList.toggle("on", b.dataset.key === key));
}
function closeFlyout() {
  $("flyout").hidden = true;
  $("flyout").dataset.key = "";
  document.querySelectorAll("button.count").forEach(b => b.classList.remove("on"));
}
// One handler for every parcel ID on the page (lists are re-rendered often).
document.addEventListener("click", e => {
  const b = e.target.closest("[data-pid]");
  if (!b) return;
  e.preventDefault();  // inside a <label>: don't toggle its checkbox
  showParcel(b.dataset.pid);
});

// =====================================================================
// 6. Warehouse › Pickups: plan a collection round (engine /rider: TSP)
// =====================================================================
wireSubtabs("whTabs", openWhSub);
function openWhSub(sub) {
  whSub = sub;
  closeFlyout();
  showSub("whTabs", '[data-panel="warehouse"]', sub);
  $("ridersBtn").classList.toggle("on", sub === "riders");
  scene(["wh", "plan", "requests", "live"]);
  layers.plan.clearLayers();
  layers.live.clearLayers();  // drop the customer view's pins; riders are redrawn by tickLive
  if (sub === "pickups") renderPickups();
  if (sub === "transfers") renderTransfers();
  if (sub === "deliveries") renderDeliveries();
  if (sub === "riders") renderRiders();
}
// keep = stay on the warehouse already chosen (once the user picked one), even when it has nothing left.
function warehouseOptions(sel, count, keep) {
  const prev = sel.value;
  sel.innerHTML = warehouses.map(w => `<option value="${w.id}">${esc(w.name)} (${count(w)})</option>`).join("");
  const busiest = [...warehouses].sort((a, b) => count(b) - count(a))[0];
  sel.value = warehouses.some(w => w.id === prev) && (keep || count(whById(prev))) ? prev : (busiest ? busiest.id : "");
}

function renderPickups() {
  const date = $("pkDate").value;
  // Viewing today also lists overdue requests from earlier days, so nothing slips through.
  const isReq = o => o.status === "requested" && !activeRound(o.pRound) && (o.date === date || (date === localDate(new Date()) && overdue(o)));
  warehouseOptions($("pkWarehouse"), w => orders.filter(o => isReq(o) && pickupWh(o)?.id === w.id).length);
  const wh = whById($("pkWarehouse").value);
  const rank = o => (overdue(o) ? 0 : o.reattempt ? 1 : 2);  // problems first, then by slot
  const list = wh ? orders.filter(o => isReq(o) && pickupWh(o).id === wh.id).sort((a, b) => rank(a) - rank(b) || a.date.localeCompare(b.date) || a.slot - b.slot) : [];
  layers.requests.clearLayers();
  $("pkList").innerHTML = list.map(o => `<label class="item ${overdue(o) ? "issue" : ""}"><input type="checkbox" value="${o.id}" checked>
    <div class="grow"><b>${pidButton(o.id)} · ${o.date !== date ? o.date.slice(5) + " " : ""}${slotLabel(o.slot)}</b>${issueTags(o) ? `<span>${issueTags(o)}</span>` : ""}<span class="muted small">${sizeIcon(o.size)} ${esc(parcelOf(o).contents || o.size)} · ${dimText(parcelOf(o))}${parcelOf(o).fragile ? ' · <span class="fragile">fragile</span>' : ""}</span>
      <span class="muted small">${esc(o.from.city)} → ${esc(o.to.city)} · Rs ${o.fare}</span></div>
      ${overdue(o) ? `<button class="ghost" data-resched="${o.id}" title="move to the next free slot">Reschedule</button>` : ""}</label>`).join("")
    || '<div class="muted">No pickup requests for this warehouse on this date. Book one in “Send parcel”.</div>';
  for (const o of list) pin([o.from.lat, o.from.lon], css("--frontier")).bindTooltip(parcelTip(o, "sender"), tipOpts)
    .on("click", () => showParcel(o.id)).addTo(layers.requests);
  $("pkPlan").disabled = list.length === 0;
  $("pkResult").innerHTML = "";
  $("pkList").querySelectorAll("[data-resched]").forEach(b => (b.onclick = e => {
    e.preventDefault();
    const o = orders.find(x => x.id === b.dataset.resched);
    reschedule(o, "Missed slot, no rider sent");
    saveAll(); renderPickups();
  }));
  wireLoad("pkList", "pkLoad");
  renderRoundList("pickup", wh, "pkRounds");
  if (wh && list.length) fit([[wh.lat, wh.lon], ...list.map(o => [o.from.lat, o.from.lon])]);
}
$("pkWarehouse").onchange = renderPickups;
$("pkDate").onchange = renderPickups;
$("pkAll").onclick = () => { const boxes = [...document.querySelectorAll("#pkList input")]; const all = boxes.every(b => b.checked); boxes.forEach(b => (b.checked = !all)); wireLoad("pkList", "pkLoad"); };
// Live total of the ticked parcels, and which vehicle types can carry them in one round.
function wireLoad(listId, boxId) {
  const upd = () => {
    const chosen = [...document.querySelectorAll(`#${listId} input:checked`)].map(b => orders.find(o => o.id === b.value)).filter(Boolean);
    $(boxId).innerHTML = chosen.length ? `<div class="loadbox"><b>Selected:</b> ${loadText(loadOf(chosen))}${fitsChips(loadOf(chosen))}</div>` : "";
  };
  document.querySelectorAll(`#${listId} input`).forEach(b => (b.onchange = upd));
  upd();
}

// Draw a planned round: real road legs + numbered stops.
// stops[i].pin = the clicked spot; r.points[i+1] = where the rider stops on the road.
function drawRound(r, stops, color, drop) {
  const who = drop ? "receiver" : "sender";
  const dash = { color: "#5C677D", weight: 2, dashArray: "4 6" };
  r.points.slice(1).forEach((p, i) => L.polyline([stops[i].pin, [p.lat, p.lon]], dash).addTo(layers.plan));
  for (const leg of r.legs) {
    L.polyline(leg.coords, { color, weight: 9, opacity: 0.2 }).addTo(layers.plan);
    L.polyline(leg.coords, { color, weight: 3.5 }).addTo(layers.plan);
  }
  r.order.forEach((stopIdx, k) => {
    const p = r.points[stopIdx];
    const o = orders.find(x => x.id === stops[stopIdx - 1].id);
    L.marker([p.lat, p.lon], { icon: numIcon(k + 1, drop) }).bindTooltip(`<b>Stop ${k + 1}</b><br>` + parcelTip(o, who), tipOpts)
      .on("click", () => showParcel(stops[stopIdx - 1].id)).addTo(layers.plan);
  });
}

function roundCard(title, r, n) {
  const ex = r.exact;
  return `<div class="card">
    <h4>${title}</h4>
    <div class="big">${r.totals.distance_km.toFixed(1)} km · ${fmtMin(r.totals.time_min)}</div>
    <div class="muted small">${n} stop(s), visiting order shown on the map (1, 2, 3…)</div>
    <table class="stats">
      <tr><th>method</th><th>round</th><th>time to plan</th></tr>
      <tr><td>nearest neighbour</td><td>${r.nn.cost.toFixed(1)} min</td><td>${fmtMs(r.nn.ms)}</td></tr>
      <tr><td>2-opt (${r.twoopt.swaps.length} swaps)</td><td>${r.twoopt.cost.toFixed(1)} min</td><td>${fmtMs(r.twoopt.ms)}</td></tr>
      <tr><td>optimal (Held–Karp)</td><td>${ex ? ex.cost.toFixed(1) + " min" : "—"}</td><td>${ex ? fmtMs(ex.ms) : "over 12 stops"}</td></tr>
    </table>
    <div class="muted small" style="margin-top:6px">${ex ? `2-opt was ${r.gap_pct.toFixed(1)}% above optimal. ` : ""}Travel-time table: ${r.searches} Dijkstra searches in ${fmtMs(r.matrix_ms)}.</div>
  </div>`;
}

// Replay how the round was planned: nearest neighbour, each 2-opt swap, then
// the optimum, drawn as straight lines between stops.
async function replayPlanning(r) {
  const P = r.points.map(p => [p.lat, p.lon]);
  const stages = [{ label: `Nearest neighbour: ${r.nn.cost.toFixed(1)} min`, order: r.nn.order }];
  let cost = r.nn.cost;
  r.twoopt.swaps.forEach((s, k) => { cost -= s.gain; stages.push({ label: `2-opt swap ${k + 1}: reverse stops ${s.i + 1}–${s.j + 1}, saves ${s.gain.toFixed(1)} min → ${cost.toFixed(1)} min`, order: s.order }); });
  if (r.exact) stages.push({ label: `Optimal (Held–Karp): ${r.exact.cost.toFixed(1)} min`, order: r.exact.order });
  const id = ++animId;
  const sketch = L.layerGroup().addTo(map);
  for (const st of stages) {
    if (id !== animId) break;
    sketch.clearLayers();
    L.polyline([P[0], ...st.order.map(i => P[i]), P[0]], { color: css("--frontier"), weight: 3, dashArray: "6 6" }).addTo(sketch);
    setHint(st.label);
    await new Promise(res => setTimeout(res, 1300));
  }
  map.removeLayer(sketch);
  setHint(null);
}

$("pkPlan").onclick = async () => {
  showErr(null);
  const wh = whById($("pkWarehouse").value);
  const chosen = [...document.querySelectorAll("#pkList input:checked")].map(b => orders.find(o => o.id === b.value));
  if (!wh || !chosen.length) return showErr("Select at least one pickup request.");
  if (chosen.length > 25) return showErr("At most 25 stops per round.");
  $("pkPlan").disabled = true;
  try {
    const r = await api("/rider", { depot: { lat: wh.lat, lon: wh.lon }, stops: chosen.map(o => ({ lat: o.from.lat, lon: o.from.lon })) });
    layers.plan.clearLayers();
    drawRound(r, chosen.map(o => ({ id: o.id, pin: [o.from.lat, o.from.lon] })), css("--path"), false);
    fit(r.legs.flatMap(l => l.coords));
    $("pkResult").innerHTML = roundCard(`Pickup round from ${esc(wh.name)}`, r, chosen.length) +
      `<button id="pkReplay" class="ghost wide" style="margin-top:10px">▶ Show how it was planned</button>` + riderPicker("pk", wh, chosen);
    $("pkReplay").onclick = () => replayPlanning(r);
    $("pkStart").onclick = () => {
      const R = startRound("pickup", wh, r, chosen, $("pkRider").value);
      renderPickups();
      $("pkResult").innerHTML = startedCard(R);
    };
  } catch (e) { showErr(e); }
  $("pkPlan").disabled = false;
};

// =====================================================================
// 7. Warehouse › Transfers and Deliveries
//
// A parcel's journey (o.status):
//   requested  → booked, waiting for the pickup round
//   collected  → at its pickup warehouse (o.at)
//   in_transit → on a truck to its destination warehouse
//   arrived    → at its destination warehouse, waiting for a delivery round
//   delivered  → done
// A same-city parcel (pickup warehouse = destination warehouse) goes straight
// from "collected" to the delivery list.
// =====================================================================
const atWarehouse = o => whById(o.at) || (o.status === "arrived" ? destWh(o) : pickupWh(o));
const readyForDelivery = (o, w) => !activeRound(o.dRound) && !o.hold &&
  (o.status === "arrived" || (o.status === "collected" && pickupWh(o).id === destWh(o).id && atWarehouse(o).id === w.id)) && destWh(o).id === w.id;
const outgoing = (o, w) => o.status === "collected" && atWarehouse(o).id === w.id && destWh(o).id !== w.id;

// ---- Transfers: trucks between warehouses ----
// A truck: { id, from, to, parcels: [order ids] (its manifest), driver, plate, start, speed, min, km,
//            coords (A* road route), received: null | { t, got: [ids], missing: [ids] } }.
// On the road until its arrival time (demo clock), then "arrived, waiting to unload" until the
// receiving warehouse ticks the parcels off. Only ticked parcels become ready for delivery.
const DRIVER_NAMES = ["Gul Khan", "Sher Ali", "Akbar Jan", "Riaz Ahmed", "Noor Muhammad", "Tariq Mehmood", "Javed Iqbal", "Fazal Rabbi"];
let trSub = "out";
const truckById = id => trucks.find(T => T.id === id);
const truckMinutes = T => (Date.now() - Date.parse(T.start)) / 60000 * T.speed;
const truckArrived = T => T.forced || truckMinutes(T) >= T.min;
const truckEta = T => new Date(Date.parse(T.start) + T.min / T.speed * 60000);
const hm = d => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const truckOf = o => o.status === "in_transit" ? trucks.find(T => !T.received && T.parcels.includes(o.id)) : null;
function truckState(T) {
  if (T.received) return `✅ received ${fmtWhen(T.received.t)}`;
  if (truckArrived(T)) return "🟢 arrived, waiting to unload";
  const left = (T.min - truckMinutes(T)) / T.speed;
  return `on the road · ETA ${hm(truckEta(T))} (in ${left < 1 ? "under a minute" : fmtMin(left)})`;
}
const truckIcon = () => L.divIcon({ html: '<div class="rider-dot" style="border-color:var(--haul);box-shadow:0 0 14px var(--haul)">🚚</div>', className: "", iconSize: [30, 30], iconAnchor: [15, 15] });

document.querySelectorAll("#trTabs button").forEach(b => (b.onclick = () => { trSub = b.dataset.tr; renderTransfers(); }));
$("trWarehouse").onchange = renderTransfers;

function renderTransfers() {
  const inCount = w => trucks.filter(T => T.to === w.id && !T.received).length;
  warehouseOptions($("trWarehouse"), w => orders.filter(o => outgoing(o, w)).length + inCount(w), true);
  const wh = whById($("trWarehouse").value);
  document.querySelectorAll("#trTabs button").forEach(b => b.classList.toggle("on", b.dataset.tr === trSub));
  document.querySelectorAll("[data-trpanel]").forEach(p => (p.hidden = p.dataset.trpanel !== trSub));
  const nIn = wh ? inCount(wh) : 0, nMiss = wh ? orders.filter(o => o.missing && destWh(o).id === wh.id).length : 0;
  $("trTabs").querySelector('[data-tr="in"]').textContent = `Incoming${nIn + nMiss ? ` (${nIn}${nMiss ? ` · ⚠️${nMiss}` : ""})` : ""}`;
  layers.requests.clearLayers(); layers.plan.clearLayers(); layers.live.clearLayers();
  closeFlyout();
  $("trResult").innerHTML = "";
  if (!wh) return;
  if (trSub === "out") renderOutgoing(wh);
  if (trSub === "in") renderIncoming(wh);
  if (trSub === "log") renderTruckLog(wh);
}

const truckRow = (T, extra = "") => {
  const other = whById(T.from === $("trWarehouse").value ? T.to : T.from);
  return `<div class="roundrow" data-truck="${T.id}" style="cursor:pointer"><div class="grow"><b>🚚 ${T.id} · ${T.from === $("trWarehouse").value ? "to" : "from"} ${esc(other?.name || "?")}</b>
    <small>${T.parcels.length} parcel(s) · ${esc(T.driver.name)} · ${T.plate} · ${T.km.toFixed(0)} km</small>
    ${T.received ? "" : `<div class="bar"><div data-tprog="${T.id}" style="width:0%"></div></div>`}<small data-tstate="${T.id}">${truckState(T)}</small></div>${extra}</div>`;
};
// Click a truck: its road route, live position, and the manifest in the flyout.
function wireTruckRows(box) {
  box.querySelectorAll("[data-truck]").forEach(r => (r.onclick = e => {
    if (e.target.closest("button")) return;
    const T = truckById(r.dataset.truck);
    showTruck(T);
    openFlyout(`🚚 ${T.id} manifest`, T.parcels.map(id => orders.find(o => o.id === id)).filter(Boolean), "truck-" + T.id);
  }));
}
function showTruck(T) {
  layers.plan.clearLayers();
  L.polyline(T.coords, { color: css("--haul"), weight: 10, opacity: 0.2 }).addTo(layers.plan);
  L.polyline(T.coords, { color: css("--haul"), weight: 4, dashArray: "10 8" }).addTo(layers.plan);
  fit(T.coords);
}

function renderOutgoing(wh) {
  const list = orders.filter(o => outgoing(o, wh));
  const groups = {};
  for (const o of list) (groups[destWh(o).id] ||= []).push(o);
  $("trList").innerHTML = `<div class="listhead"><span>Waiting to go</span></div>` + (Object.entries(groups).map(([dId, os]) => `<div class="item grouprow">
      <div class="grow"><b>→ ${esc(whById(dId).name)}</b>
      <button class="count" data-key="tr-${dId}" data-group="${dId}">${os.length} parcel${os.length > 1 ? "s" : ""} ›</button>
      <span class="muted small">${loadText(loadOf(os))}</span></div>
      <button class="primary" data-dest="${dId}">Dispatch truck</button></div>`).join("")
    || '<div class="muted">No outgoing parcels here. Collect some in the Pickups tab first.</div>');
  document.querySelectorAll("#trList button[data-dest]").forEach(b => (b.onclick = () => dispatchTruck(wh, whById(b.dataset.dest), groups[b.dataset.dest], b)));
  document.querySelectorAll("#trList button[data-group]").forEach(b => (b.onclick = () =>
    openFlyout(`${esc(wh.name)} → ${esc(whById(b.dataset.group).name)}`, groups[b.dataset.group], b.dataset.key)));
  const road = trucks.filter(T => T.from === wh.id && !T.received);
  $("trOnRoad").innerHTML = road.length ? `<div class="listhead"><span>Sent from here, not yet received</span></div>` + road.map(T => truckRow(T)).join("") : "";
  wireTruckRows($("trOnRoad"));
}

async function dispatchTruck(origin, dest, parcels, btn) {
  showErr(null);
  btn.disabled = true;
  try {
    const haul = await api("/route", { from: { lat: origin.lat, lon: origin.lon }, to: { lat: dest.lat, lon: dest.lon }, algorithm: "astar", weight: "time", maxWavePoints: 1000 });
    if (!haul.found) throw new Error("No road route between these warehouses.");
    const s = haul.stats, T = {
      id: "TR-" + String(Date.now()).slice(-5), from: origin.id, to: dest.id, parcels: parcels.map(o => o.id),
      driver: { name: DRIVER_NAMES[Math.floor(Math.random() * DRIVER_NAMES.length)], phone: `03${digits(2)}-${digits(7)}` },
      plate: `${cityCode(origin)}-T${digits(3)}`, start: new Date().toISOString(), speed: settings.demoSpeed || 10,
      min: s.time_min, km: s.distance_km, coords: haul.path.coords.map(([a, b]) => [+a.toFixed(5), +b.toFixed(5)]), received: null,
    };
    trucks.push(T);
    for (const o of parcels) { o.status = "in_transit"; o.history.push({ t: T.start, text: `Loaded on truck ${T.id} (${T.plate}) ${origin.name} → ${dest.name}` }); }
    saveAll();
    renderTransfers();
    showTruck(T);
    $("trResult").innerHTML = `<div class="card good"><h4>🚚 ${T.id} left for ${esc(dest.name)}</h4>
      <div class="big">${s.distance_km.toFixed(0)} km · ${fmtMin(s.time_min)}</div>
      <div class="muted small">${parcels.length} parcel(s) on the manifest · driver ${esc(T.driver.name)} (${T.driver.phone}) · ${T.plate}<br>
      Fastest road route by A* in ${s.engine_ms.toFixed(0)} ms (${s.nodes_settled.toLocaleString()} junctions explored). ETA ${hm(truckEta(T))} on the ${T.speed}× demo clock.<br>
      ${esc(dest.name)} will see it under <b>Incoming</b>.</div></div>`;
  } catch (e) { showErr(e); btn.disabled = false; }
}

function renderIncoming(wh) {
  const list = trucks.filter(T => T.to === wh.id && !T.received).sort((a, b) => truckEta(a) - truckEta(b));
  $("trIncoming").innerHTML = list.map(T => truckRow(T, `<div style="display:flex;flex-direction:column;gap:4px">
      <button class="primary" data-unload="${T.id}" ${truckArrived(T) ? "" : "hidden"}>Unload</button>
      <button class="link" data-force="${T.id}" ${truckArrived(T) ? "hidden" : ""} title="demo: skip the drive">⏩ arrive now</button></div>`)).join("")
    || '<div class="muted">No trucks on the way here.</div>';
  wireTruckRows($("trIncoming"));
  $("trIncoming").querySelectorAll("[data-force]").forEach(b => (b.onclick = () => { const T = truckById(b.dataset.force); T.forced = true; saveAll(); renderTransfers(); }));
  $("trIncoming").querySelectorAll("[data-unload]").forEach(b => (b.onclick = () => openUnload(truckById(b.dataset.unload))));
  // Parcels that were on a truck's manifest but not found when it was unloaded.
  const missing = orders.filter(o => o.missing && destWh(o).id === wh.id);
  $("trMissing").innerHTML = missing.length ? `<div class="listhead"><span class="fragile">⚠️ Missing from trucks</span></div>` + missing.map(o => `<div class="item">
      <div class="grow"><b>${pidButton(o.id)}</b><span class="muted small">${esc(parcelOf(o).contents || o.size)} · on manifest of ${o.missing}, not found when unloaded</span></div>
      <button class="ghost" data-found="${o.id}">Found it</button></div>`).join("") : "";
  // Parcels sent before trucks had records (older test data): let the warehouse receive them by hand.
  const legacy = orders.filter(o => o.status === "in_transit" && !o.missing && !truckOf(o) && destWh(o).id === wh.id);
  if (legacy.length) $("trMissing").innerHTML += `<div class="listhead"><span>On a truck (sent before truck records)</span></div>` + legacy.map(o => `<div class="item">
      <div class="grow"><b>${pidButton(o.id)}</b><span class="muted small">${esc(parcelOf(o).contents || o.size)} · from ${esc(o.from.city)}</span></div>
      <button class="ghost" data-found="${o.id}">Receive</button></div>`).join("");
  $("trMissing").querySelectorAll("[data-found]").forEach(b => (b.onclick = () => {
    const o = orders.find(x => x.id === b.dataset.found);
    receiveParcel(o, wh, o.missing ? `Found and received at ${wh.name} (missing from ${o.missing})` : `Received at ${wh.name}`);
    delete o.missing; saveAll(); renderTransfers();
  }));
}

function receiveParcel(o, wh, text) {
  o.status = "arrived"; o.at = wh.id;
  o.history.push({ t: new Date().toISOString(), text });
}

// Unloading: tick each parcel as it comes off the truck; unticked ones are reported missing.
function openUnload(T) {
  const wh = whById(T.to), list = T.parcels.map(id => orders.find(o => o.id === id)).filter(Boolean);
  showTruck(T);
  $("trResult").innerHTML = `<div class="card"><h4>📋 Unload ${T.id} · from ${esc(whById(T.from)?.name || "?")}</h4>
    <div class="muted small">Tick each parcel as it comes off the truck (check the order number on the label).</div>
    <div class="listhead"><span>Manifest: ${list.length} parcel(s)</span><button id="unAll" class="link">tick all</button></div>
    <div class="list">${list.map(o => `<label class="item"><input type="checkbox" value="${o.id}">
      <div class="grow"><b>${pidButton(o.id)} · ${sizeIcon(o.size)} ${esc(parcelOf(o).contents || o.size)}</b><span class="muted small">${dimText(parcelOf(o))}${parcelOf(o).fragile ? ' · <span class="fragile">fragile: check for damage</span>' : ""}</span>
      <span class="muted small">to ${esc(o.receiver?.name || "")} ${esc(o.to.city)}</span></div></label>`).join("")}</div>
    <button id="unConfirm" class="primary wide">Confirm received (0 of ${list.length})</button></div>`;
  const boxes = () => [...$("trResult").querySelectorAll("input[type=checkbox]")];
  const upd = () => { const n = boxes().filter(b => b.checked).length; $("unConfirm").textContent = `Confirm received (${n} of ${list.length})`; };
  boxes().forEach(b => (b.onchange = upd));
  $("unAll").onclick = () => { boxes().forEach(b => (b.checked = true)); upd(); };
  $("unConfirm").onclick = () => {
    const got = boxes().filter(b => b.checked).map(b => b.value), missing = T.parcels.filter(id => !got.includes(id));
    if (!got.length && !confirm("Nothing is ticked. Mark the whole truck as missing?")) return;
    if (missing.length && got.length && !confirm(`${missing.length} parcel(s) not ticked will be reported missing. Continue?`)) return;
    const t = new Date().toISOString();
    for (const id of got) receiveParcel(orders.find(o => o.id === id), wh, `Received at ${wh.name} off truck ${T.id}`);
    for (const id of missing) { const o = orders.find(x => x.id === id); if (!o) continue; o.missing = T.id; o.history.push({ t, text: `Missing: not found when truck ${T.id} was unloaded at ${wh.name}` }); }
    T.received = { t, got, missing };
    saveAll();
    renderTransfers();
    $("trResult").innerHTML = `<div class="card good"><h4>✅ ${T.id} unloaded</h4>${got.length} parcel(s) received and ready for delivery from ${esc(wh.name)}.
      ${missing.length ? `<div class="fragile" style="margin-top:6px">⚠️ ${missing.length} missing: listed under Incoming until found.</div>` : ""}
      <button id="goDeliver" class="primary wide">Plan their delivery round ›</button></div>`;
    $("goDeliver").onclick = () => { openWhSub("deliveries"); $("dlWarehouse").value = wh.id; renderDeliveries(); };
  };
}

function renderTruckLog(wh) {
  const list = trucks.filter(T => (T.to === wh.id || T.from === wh.id) && T.received).sort((a, b) => b.received.t.localeCompare(a.received.t));
  $("trLog").innerHTML = list.map(T => truckRow(T, `<small style="text-align:right">${T.received.got.length}/${T.parcels.length} received${T.received.missing.length ? `<br><span class="fragile">${T.received.missing.length} missing</span>` : ""}</small>`)).join("")
    || '<div class="muted">No trucks received yet.</div>';
  wireTruckRows($("trLog"));
}

// Live: trucks on the road (to or from this warehouse) move on the map; rows show progress.
function tickTrucks() {
  const wh = $("trWarehouse").value, road = trucks.filter(T => !T.received && (T.to === wh || T.from === wh));
  layers.live.eachLayer(l => { if (l._tid && !road.some(T => T.id === l._tid)) layers.live.removeLayer(l); });
  for (const T of road) {
    const f = Math.min(1, truckArrived(T) ? 1 : truckMinutes(T) / T.min), pos = along(T.coords, f).pos;
    let mk = null; layers.live.eachLayer(l => { if (l._tid === T.id) mk = l; });
    if (!mk) { mk = L.marker(pos, { icon: truckIcon(), zIndexOffset: 900 }).bindTooltip(`🚚 ${T.id} · ${T.parcels.length} parcel(s)`); mk._tid = T.id; mk.addTo(layers.live); }
    mk.setLatLng(pos);
    const bar = document.querySelector(`[data-tprog="${T.id}"]`), st = document.querySelector(`[data-tstate="${T.id}"]`);
    if (bar) bar.style.width = (f * 100).toFixed(1) + "%";
    if (st) st.textContent = truckState(T);
    const ub = document.querySelector(`[data-unload="${T.id}"]`);
    if (ub && ub.hidden && truckArrived(T)) {  // just arrived: swap "arrive now" for Unload
      ub.hidden = false;
      const fb = document.querySelector(`[data-force="${T.id}"]`); if (fb) fb.hidden = true;
    }
  }
}

// ---- Deliveries: the receiving warehouse plans a round to the receivers (engine /rider) ----
function renderDeliveries() {
  warehouseOptions($("dlWarehouse"), w => orders.filter(o => readyForDelivery(o, w)).length);
  const wh = whById($("dlWarehouse").value);
  const list = wh ? orders.filter(o => readyForDelivery(o, wh)).sort((a, b) => (b.reattempt || 0) - (a.reattempt || 0) || !!b.returning - !!a.returning) : [];
  layers.requests.clearLayers();
  $("dlList").innerHTML = list.map(o => `<label class="item"><input type="checkbox" value="${o.id}" checked>
    <div class="grow"><b>${pidButton(o.id)} · ${sizeIcon(o.size)} ${esc(parcelOf(o).contents || o.size)}</b>${issueTags(o) ? `<span>${issueTags(o)}</span>` : ""}<span class="muted small">${dimText(parcelOf(o))}${parcelOf(o).fragile ? ' · <span class="fragile">fragile</span>' : ""}</span>
      <span class="muted small">from ${esc(o.from.city)} → ${esc(o.to.city)} · ${o.reattempt || o.returning ? "back from a failed delivery" : o.status === "arrived" ? "arrived by truck" : "same-city parcel"}</span></div></label>`).join("")
    || '<div class="muted">Nothing to deliver from this warehouse yet. Parcels appear here after they arrive (Transfers) or, for same-city parcels, after pickup.</div>';
  for (const o of list) pin([o.to.lat, o.to.lon], css("--end")).bindTooltip(parcelTip(o, "receiver"), tipOpts)
    .on("click", () => showParcel(o.id)).addTo(layers.requests);
  $("dlPlan").disabled = list.length === 0;
  $("dlResult").innerHTML = "";
  // Parcels nobody could receive (3 failed returns): waiting at the counter for the sender.
  const held = wh ? orders.filter(o => o.hold && o.status === "arrived" && o.at === wh.id) : [];
  if (held.length) $("dlList").innerHTML += `<div class="listhead"><span class="fragile">Held for collection</span></div>` + held.map(o => `<div class="item">
    <div class="grow"><b>${pidButton(o.id)}</b><span class="muted small">${esc(o.sender?.name || "sender")} ${o.sender ? fmtPhone(o.sender.phone) : ""} to collect</span></div>
    <button class="ghost" data-handed="${o.id}">Collected by sender</button></div>`).join("");
  $("dlList").querySelectorAll("[data-handed]").forEach(b => (b.onclick = () => {
    const o = orders.find(x => x.id === b.dataset.handed);
    o.status = "returned"; delete o.hold;
    o.history.push({ t: new Date().toISOString(), text: `Collected by the sender at ${wh.name}` });
    saveAll(); renderDeliveries();
  }));
  wireLoad("dlList", "dlLoad");
  renderRoundList("delivery", wh, "dlRounds");
  if (wh && list.length) fit([[wh.lat, wh.lon], ...list.map(o => [o.to.lat, o.to.lon])]);
}
$("dlWarehouse").onchange = renderDeliveries;
$("dlAll").onclick = () => { const boxes = [...document.querySelectorAll("#dlList input")]; const all = boxes.every(b => b.checked); boxes.forEach(b => (b.checked = !all)); wireLoad("dlList", "dlLoad"); };

$("dlPlan").onclick = async () => {
  showErr(null);
  const wh = whById($("dlWarehouse").value);
  const chosen = [...document.querySelectorAll("#dlList input:checked")].map(b => orders.find(o => o.id === b.value));
  if (!wh || !chosen.length) return showErr("Select at least one parcel to deliver.");
  if (chosen.length > 25) return showErr("At most 25 stops per round.");
  $("dlPlan").disabled = true;
  try {
    const r = await api("/rider", { depot: { lat: wh.lat, lon: wh.lon }, stops: chosen.map(o => ({ lat: o.to.lat, lon: o.to.lon })) });
    layers.plan.clearLayers();
    drawRound(r, chosen.map(o => ({ id: o.id, pin: [o.to.lat, o.to.lon] })), css("--end"), true);
    fit(r.legs.flatMap(l => l.coords));
    $("dlResult").innerHTML = roundCard(`Delivery round from ${esc(wh.name)}`, r, chosen.length) +
      `<button id="dlReplay" class="ghost wide" style="margin-top:10px">▶ Show how it was planned</button>` + riderPicker("dl", wh, chosen);
    $("dlReplay").onclick = () => replayPlanning(r);
    $("dlStart").onclick = () => {
      const R = startRound("delivery", wh, r, chosen, $("dlRider").value);
      renderDeliveries();
      $("dlResult").innerHTML = startedCard(R);
    };
  } catch (e) { showErr(e); }
  $("dlPlan").disabled = false;
};

// =====================================================================
// 7b. Riders and live tracking
// A started round = one rider driving the planned /rider legs. Nothing moves
// on a server: the rider's spot is worked out from the clock, so every tab
// (warehouse, customer) sees the same place. Demo clock: settings.demoSpeed
// minutes of round time pass per real minute.
// =====================================================================
const STOP_MIN = 3;  // minutes the rider spends at each door
const RIDER_NAMES = ["Bilal Ahmed", "Usman Ali", "Hamza Khan", "Faisal Shah", "Zubair Iqbal", "Kashif Mehmood",
  "Naveed Akhtar", "Sajid Hussain", "Waqas Anwar", "Adnan Raza", "Junaid Tariq", "Imran Yousaf"];
const digits = n => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join("");
const activeRound = id => rounds.find(R => R.id === id && !R.done) || null;
const roundById = id => rounds.find(R => R.id === id) || null;
const normId = v => { v = String(v || "").trim().toUpperCase(); return /^\d+$/.test(v) ? "PK-" + v : v; };

function startRound(kind, wh, r, chosen, riderId) {
  const rd = riders.find(x => x.id === riderId);
  const R = {
    id: "R-" + String(Date.now()).slice(-6), kind, wh: wh.id, start: new Date().toISOString(),
    speed: settings.demoSpeed || 10, stopMin: STOP_MIN, done: false, km: r.totals.distance_km,
    riderId: rd.id, rider: riderSnapshot(rd),  // snapshot kept for history if the rider is later edited or removed
    legs: r.legs.map(l => ({ c: l.coords.map(([a, b]) => [+a.toFixed(5), +b.toFixed(5)]), min: l.time_min })),
    stops: r.order.map(i => chosen[i - 1].id),  // order IDs in visiting order
  };
  const t = R.start;
  R.stops.forEach((id, k) => {
    const o = orders.find(x => x.id === id);
    o[kind === "pickup" ? "pRound" : "dRound"] = R.id;
    o.history.push({ t, text: kind === "pickup" ? `Rider ${R.rider.name} is on the way to collect it (stop ${k + 1} of ${R.stops.length})`
      : `Out for delivery with ${R.rider.name} (stop ${k + 1} of ${R.stops.length})` });
  });
  rounds.push(R);
  saveAll();
  return R;
}

// ---- Round ends: the warehouse confirms what really happened at each stop ----
// The rider reports each stop (R.outcomes[id] = { ok, reason, t }); the warehouse confirms with a checklist.
// A failed pickup is rescheduled to the next free slot (3 failures → cancelled, fare refunded).
// A failed delivery goes back on the warehouse's delivery list as a re-attempt (3 failures → returned to sender).
const PICKUP_REASONS = ["Customer not home", "No answer on phone", "Parcel not ready", "Parcel bigger than booked", "Customer refused"];
const DELIVERY_REASONS = ["Receiver not home", "No answer on phone", "Wrong address", "Receiver refused", "Parcel damaged"];
const MAX_ATTEMPTS = 3;
const reasonsFor = kind => (kind === "pickup" ? PICKUP_REASONS : DELIVERY_REASONS);

// Default confirmation: what the rider reported; stops with no report count as done.
function riderResult(R) {
  const ok = [], failed = {};
  for (const id of R.stops) { const oc = R.outcomes?.[id]; if (oc && !oc.ok) failed[id] = oc.reason; else ok.push(id); }
  return { ok, failed };
}

function finishRound(id, result) {
  const R = roundById(id);
  if (!R || R.done) return;
  const wh = whById(R.wh), t = new Date().toISOString(), res = result || riderResult(R);
  for (const pid of R.stops) {
    const o = orders.find(x => x.id === pid);
    if (!o) continue;
    o.attempts ||= { pickup: 0, delivery: 0 };
    if (res.failed[pid]) { (R.kind === "pickup" ? pickupFailed : deliveryFailed)(o, res.failed[pid], R, wh, t); continue; }
    delete o.reattempt; delete o.lastFail;
    if (R.kind === "pickup") { o.status = "collected"; o.at = R.wh; o.history.push({ t, text: `Collected by ${R.rider.name}, now at ${wh ? wh.name : "the warehouse"}` }); }
    else if (o.returning) { o.status = "returned"; o.history.push({ t, text: `Returned to the sender by ${R.rider.name}` }); }
    else { o.status = "delivered"; o.history.push({ t, text: `Delivered by ${R.rider.name}` }); }
  }
  R.done = true;
  R.result = res;
  saveAll();
  if (activeTab === "warehouse" && whSub === "riders" && !rdEdit) renderRiders();
  if (activeTab === "rider") renderRiderApp();
}

function pickupFailed(o, reason, R, wh, t) {
  const n = ++o.attempts.pickup;
  o.history.push({ t, text: `Pickup attempt ${n} failed: ${reason} (rider ${R.rider.name})` });
  o.lastFail = reason;
  delete o.pRound;
  if (n >= MAX_ATTEMPTS) {
    o.status = "cancelled";
    o.history.push({ t, text: `Cancelled after ${n} missed pickups · Rs ${o.fare.toLocaleString()} to be refunded` });
    return;
  }
  const nx = nextFreeSlot(o);
  Object.assign(o, { status: "requested", date: nx.date, slot: nx.slot, reattempt: n + 1 });
  o.history.push({ t, text: `Rescheduled: new pickup ${nx.date}, ${slotLabel(nx.slot)}` });
}

function deliveryFailed(o, reason, R, wh, t) {
  const n = ++o.attempts.delivery;
  o.history.push({ t, text: `Delivery attempt ${n} failed: ${reason} (rider ${R.rider.name})` });
  o.lastFail = reason;
  delete o.dRound;
  if (n >= MAX_ATTEMPTS && !o.returning) return startReturn(o, wh, t, n);
  if (n >= MAX_ATTEMPTS) {  // even the sender couldn't be reached: keep it at the warehouse for collection
    Object.assign(o, { status: "arrived", at: wh.id, hold: true });
    o.history.push({ t, text: `Held at ${wh.name}: the sender can collect it there` });
    return;
  }
  Object.assign(o, { status: "arrived", at: wh.id, reattempt: n + 1 });
  o.history.push({ t, text: `Back at ${wh.name}; delivery will be tried again on the next round` });
}

// Return to sender: the parcel's destination becomes the sender's address and pickup warehouse.
// It takes a truck back if it's in another city, then a delivery round to the sender.
function startReturn(o, wh, t, n) {
  o.original = { to: o.to, receiver: o.receiver, destWh: destWh(o).id };
  Object.assign(o, { returning: true, to: o.from, receiver: o.sender, destWh: pickupWh(o).id, at: wh.id });
  o.attempts.delivery = 0;
  delete o.reattempt;
  o.status = wh.id === o.destWh ? "arrived" : "collected";  // "collected" at another warehouse = waiting for a truck back
  o.history.push({ t, text: `Returning to the sender after ${n} failed deliveries` });
}

// First slot from now (at least an hour ahead) with room at the order's pickup warehouse; up to a week out.
function nextFreeSlot(o) {
  const wh = pickupWh(o), now = new Date();
  for (let d = 0; d < 7; d++) {
    const day = new Date(now.getTime() + d * 864e5), date = localDate(day);
    for (let i = 0; i < SLOTS.length; i++) {
      if (d === 0 && now.getHours() * 60 + now.getMinutes() > SLOTS[i][0] * 60 - 60) continue;
      const taken = orders.filter(x => x !== o && x.status === "requested" && x.date === date && x.slot === i && pickupWh(x)?.id === wh.id).length;
      if (taken < settings.capacity) return { date, slot: i };
    }
  }
  return { date: localDate(new Date(now.getTime() + 864e5)), slot: 0 };
}

// A pickup whose slot has ended with no rider sent.
function overdue(o) {
  if (o.status !== "requested" || activeRound(o.pRound)) return false;
  const [y, m, d] = o.date.split("-").map(Number);
  return new Date(y, m - 1, d, SLOTS[o.slot][1]) < new Date();
}
function reschedule(o, why) {
  const nx = nextFreeSlot(o), t = new Date().toISOString();
  Object.assign(o, { date: nx.date, slot: nx.slot });
  o.history.push({ t, text: `${why}: moved to ${nx.date}, ${slotLabel(nx.slot)}` });
}

// Warehouse confirmation checklist for a round (opens under the planner).
function openConfirmRound(R, boxId) {
  const pickup = R.kind === "pickup", rr = riderResult(R);
  const late = roundMinutes(R) < roundEnd(R);
  $(boxId).innerHTML = `<div class="card"><h4>📋 Confirm ${esc(R.rider.name)}'s ${R.kind} round</h4>
    <div class="muted small">Ticked = ${pickup ? "collected and handed in" : "delivered"}. Untick a stop that didn't happen and pick why.
      The rider's own reports are filled in.${late ? ' <span class="fragile">The rider is still on the road.</span>' : ""}</div>
    <div class="list">${R.stops.map(id => {
      const o = orders.find(x => x.id === id); if (!o) return "";
      const failed = rr.failed[id], rep = R.outcomes?.[id];
      return `<div class="item" data-cf="${id}"><input type="checkbox" ${failed ? "" : "checked"}>
        <div class="grow"><b>${pidButton(id)} · ${esc((pickup ? o.sender : o.receiver)?.name || "")}</b>
        <span class="muted small">${rep ? (rep.ok ? "rider: done ✓" : `rider: couldn't (${esc(rep.reason)})`) : "rider didn't report"}</span>
        <select ${failed ? "" : "hidden"}>${reasonsFor(R.kind).map(r => `<option ${r === failed ? "selected" : ""}>${r}</option>`).join("")}</select></div></div>`;
    }).join("")}</div>
    <button class="primary wide" data-cfgo>Confirm round</button></div>`;
  $(boxId).scrollIntoView({ behavior: "smooth", block: "start" });
  const rows = [...$(boxId).querySelectorAll("[data-cf]")];
  rows.forEach(r => (r.querySelector("input").onchange = e => { r.querySelector("select").hidden = e.target.checked; }));
  $(boxId).querySelector("[data-cfgo]").onclick = () => {
    const res = { ok: [], failed: {} };
    for (const r of rows) { if (r.querySelector("input").checked) res.ok.push(r.dataset.cf); else res.failed[r.dataset.cf] = r.querySelector("select").value; }
    finishRound(R.id, res);
    pickup ? renderPickups() : renderDeliveries();
    const f = Object.keys(res.failed).map(id => orders.find(o => o.id === id)).filter(Boolean);
    $(boxId).innerHTML = `<div class="card good"><h4>✅ Round confirmed</h4>${res.ok.length} ${pickup ? `collected, now at ${esc(whById(R.wh)?.name || "")}` : "delivered"}.
      ${f.map(o => `<div style="margin-top:6px">❌ ${pidButton(o.id)}: ${esc(res.failed[o.id])} → ${o.status === "cancelled" ? '<span class="fragile">cancelled after 3 attempts, refund due</span>'
        : o.returning && o.attempts.delivery === 0 ? '<span class="fragile">returning to sender</span>' : o.hold ? "held at the warehouse"
        : pickup ? `rescheduled to ${o.date}, ${slotLabel(o.slot)}` : `back on the delivery list (attempt ${o.reattempt})`}</div>`).join("")}</div>`;
  };
}

const startedCard = R => `<div class="card good"><h4>${R.rider.icon || "🛵"} ${esc(R.rider.name)} has started the round</h4>
  ${R.stops.length} stop(s). Customers can now follow the rider live in <b>Send parcel › Track order</b> with their order number.
  <div class="muted small" style="margin-top:6px">Demo clock: ${R.speed}× (a ${fmtMin(roundEnd(R))} round takes ${fmtMin(roundEnd(R) / R.speed)} of real time).</div></div>`;

// ---- Timeline of a round, in round minutes from the start ----
// leg k ends at stop k; the last leg drives back to the warehouse.
function roundTimes(R) {
  if (R._t) return R._t;
  const out = []; let m = 0;
  R.legs.forEach((l, k) => { out.push({ dep: m, arr: m + l.min }); m += l.min + (k < R.stops.length ? R.stopMin : 0); });
  Object.defineProperty(R, "_t", { value: out });  // not saved
  return out;
}
const roundEnd = R => roundTimes(R).at(-1).arr;
// Delays: the rider reports "running late" → R.delays = [{ at, min }] (at = plan minute when reported).
// The plan pauses there for `min` minutes, so every later stop moves back by that much.
// roundMinutes = where the rider is in the PLAN; realTimeAt = clock time of a plan minute.
const elapsedMinutes = R => (Date.now() - Date.parse(R.start)) / 60000 * R.speed;
function roundMinutes(R) {
  let p = elapsedMinutes(R);
  for (const d of R.delays || []) if (p > d.at) p = Math.max(d.at, p - d.min);
  return p;
}
const delayBefore = (R, m) => (R.delays || []).reduce((a, d) => a + (d.at <= m ? d.min : 0), 0);
const realTimeAt = (R, m) => new Date(Date.parse(R.start) + (m + delayBefore(R, m)) / R.speed * 60000);
const minsUntil = (R, m) => Math.max(0, (realTimeAt(R, m) - Date.now()) / 60000);  // real minutes from now

// Point at fraction f (0–1) along a polyline, by distance; also the index of the segment it is on.
function along(c, f) {
  if (!c._cum) { let d = 0; const cum = [0]; for (let i = 1; i < c.length; i++) cum.push(d += haversine(c[i - 1], c[i])); Object.defineProperty(c, "_cum", { value: cum }); }
  const cum = c._cum, goal = f * cum.at(-1);
  let i = 1;
  while (i < c.length - 1 && cum[i] < goal) i++;
  const seg = cum[i] - cum[i - 1], t = seg > 0 ? Math.min(1, Math.max(0, (goal - cum[i - 1]) / seg)) : 0;
  return { pos: [c[i - 1][0] + (c[i][0] - c[i - 1][0]) * t, c[i - 1][1] + (c[i][1] - c[i - 1][1]) * t], seg: i };
}

// Where the rider is at round minute m.
// leg: the leg being driven (or the next one while stopped); stopped: index of the stop being served, else -1.
function riderAt(R, m) {
  const T = roundTimes(R);
  if (m <= 0) return { pos: R.legs[0].c[0], leg: 0, seg: 1, stopped: -1, done: false };
  for (let k = 0; k < T.length; k++) {
    if (m < T[k].dep) { const c = R.legs[k].c; return { pos: c[0], leg: k, seg: 1, stopped: k - 1, done: false }; }
    if (m <= T[k].arr) {
      const a = along(R.legs[k].c, T[k].arr > T[k].dep ? (m - T[k].dep) / (T[k].arr - T[k].dep) : 1);
      return { pos: a.pos, leg: k, seg: a.seg, stopped: -1, done: false };
    }
  }
  return { pos: R.legs.at(-1).c.at(-1), leg: T.length - 1, seg: 1, stopped: -1, done: true };
}

const riderIcon = R => L.divIcon({ html: `<div class="rider-dot${R.kind === "delivery" ? " drop" : ""}">${R.rider.icon || "🛵"}</div>`, className: "", iconSize: [30, 30], iconAnchor: [15, 15] });

// ---- Warehouse view: riders out now ----
function renderRoundList(kind, wh, elId) {
  const list = wh ? rounds.filter(R => !R.done && R.kind === kind && R.wh === wh.id) : [];
  $(elId).innerHTML = list.length ? `<div class="listhead"><span>Riders out now</span></div>` + list.map(R => `
    <div class="roundrow"><div class="grow"><b>${R.rider.icon || "🛵"} ${esc(R.rider.name)}</b><small>${R.stops.length} stop(s) · ${R.rider.vehicle} ${R.rider.plate}</small>
      <div class="bar"><div data-rprog="${R.id}" style="width:0%"></div></div><small data-rtext="${R.id}"></small></div>
      <button class="ghost" data-rshow="${R.id}" title="show on map">👁</button>
      <button class="primary" data-rdone="${R.id}">Confirm…</button></div>`).join("") : "";
  document.querySelectorAll(`#${elId} [data-rshow]`).forEach(b => (b.onclick = () => {
    const R = roundById(b.dataset.rshow);
    layers.plan.clearLayers();
    const color = css(R.kind === "pickup" ? "--path" : "--end");
    for (const l of R.legs) { L.polyline(l.c, { color, weight: 9, opacity: 0.2 }).addTo(layers.plan); L.polyline(l.c, { color, weight: 3.5 }).addTo(layers.plan); }
    R.stops.forEach((pid, k) => L.marker(R.legs[k].c.at(-1), { icon: numIcon(k + 1, R.kind === "delivery") })
      .bindTooltip(orders.find(x => x.id === pid) ? `<b>Stop ${k + 1}</b><br>` + parcelTip(orders.find(x => x.id === pid), R.kind === "pickup" ? "sender" : "receiver") : pid, tipOpts)
      .on("click", () => showParcel(pid)).addTo(layers.plan));
    fit(R.legs.flatMap(l => l.c));
  }));
  document.querySelectorAll(`#${elId} [data-rdone]`).forEach(b => (b.onclick = () => {
    openConfirmRound(roundById(b.dataset.rdone), kind === "pickup" ? "pkResult" : "dlResult");
  }));
}

// ---- Customer view: Send parcel › Track order ----
const track = { id: "", roundId: null, marker: null, remain: null, follow: true, fitted: false };
const JOURNEY = ["Booked", "Picked up", "In transit", "Out for delivery", "Delivered"];

// Which rider (if any) the customer should see, and how far along the journey the parcel is.
function journeyOf(o) {
  const pr = activeRound(o.pRound), dr = activeRound(o.dRound);
  if (o.status === "delivered" || o.status === "returned") return { step: 4 };
  if (o.status === "cancelled") return { step: 0 };
  if (dr) { const k = dr.stops.indexOf(o.id), at = riderAt(dr, roundMinutes(dr)); return { step: at.leg > k && at.stopped !== k ? 4 : 3, round: dr }; }
  if (pr) { const k = pr.stops.indexOf(o.id), at = riderAt(pr, roundMinutes(pr)); return { step: at.leg > k && at.stopped !== k ? 1 : 0, round: pr }; }
  if (o.status === "requested") return { step: 0 };
  if (o.status === "collected") return { step: pickupWh(o).id === destWh(o).id ? 2 : 1 };
  return { step: 2 };
}

$("trkGo").onclick = () => { track.id = normId($("trkId").value); $("trkId").value = track.id; renderTrack(); };
$("trkId").onkeydown = e => { if (e.key === "Enter") $("trkGo").onclick(); };

function renderTrack() {
  layers.live.clearLayers();
  track.marker = track.remain = null; track.roundId = null; track.fitted = false;
  const box = $("trkResult");
  if (!track.id) { box.innerHTML = ""; return; }
  const o = orders.find(x => x.id === track.id);
  if (!o) { box.innerHTML = `<div class="card">No order <b>${esc(track.id)}</b> found. Check the number on your booking.
    <div class="muted small" style="margin-top:6px">Test app: orders are saved in this browser, so track from the same browser you booked in.</div></div>`; return; }
  const j = journeyOf(o), R = j.round;
  const steps = JOURNEY.map((_, i) => `<div class="${i <= j.step ? "on" : ""}"></div>`).join("");
  const labels = JOURNEY.map((t, i) => `<span class="${i === j.step ? "on" : ""}">${t}</span>`).join("");
  box.innerHTML = `<div class="card">
      <div class="top" style="display:flex;justify-content:space-between;align-items:center"><h4 style="margin:0">📦 ${o.id}</h4><button class="pid" data-pid="${o.id}">full details</button></div>
      <div class="muted small">${sizeIcon(o.size)} ${o.size} · ${esc(o.from.city)} → ${esc(o.to.city)} · Rs ${o.fare.toLocaleString()}</div>
      <div class="progress">${steps}</div><div class="progress-labels">${labels}</div>
    </div>
    ${R ? `<div class="card">
      <div class="rider"><div class="avatar">🧑🏽</div><div class="grow"><b>${esc(R.rider.name)}</b>
        <span class="muted small">${R.kind === "pickup" ? "Your pickup rider" : "Your delivery rider"} · ${R.rider.vehicle} · ${R.rider.plate}</span></div>
        <a class="call" href="tel:${R.rider.phone}" title="call the rider">📞</a></div>
      <div class="muted small" style="margin-top:6px">📞 ${R.rider.phone}</div>
      <div class="live-status" id="trkStatus"></div>
      <div class="muted small" id="trkSub"></div>
      <label class="inline" style="margin-top:8px"><input id="trkFollow" type="checkbox" ${track.follow ? "checked" : ""}> follow the rider</label>
      <div class="muted small" style="margin-top:6px">Demo clock ${R.speed}× real time.</div>
    </div>` : `<div class="card muted">${noRiderText(o)}</div>`}
    <div class="card"><b>History</b><div class="timeline">${o.history.map(h => `<div>${esc(h.text)}<small>${fmtWhen(h.t)}</small></div>`).join("")}</div></div>`;

  // Map: the customer's own pins, plus the rider's round when one is live.
  const mine = R && R.kind === "delivery" ? [o.to.lat, o.to.lon] : [o.from.lat, o.from.lon];
  pin([o.from.lat, o.from.lon], css("--start")).bindTooltip("pickup").addTo(layers.live);
  pin([o.to.lat, o.to.lon], css("--end")).bindTooltip("drop-off").addTo(layers.live);
  if (!R) { fit([[o.from.lat, o.from.lon], [o.to.lat, o.to.lon]]); return; }
  track.roundId = R.id;
  const color = css(R.kind === "pickup" ? "--path" : "--end");
  for (const l of R.legs) L.polyline(l.c, { color: "#5C677D", weight: 3, opacity: 0.35 }).addTo(layers.live);
  const k = R.stops.indexOf(o.id);
  L.polyline([mine, R.legs[k].c.at(-1)], { color: "#5C677D", weight: 2, dashArray: "4 6" }).addTo(layers.live);
  L.marker(R.legs[k].c.at(-1), { icon: numIcon("📍", R.kind === "delivery") }).bindTooltip("your stop", { permanent: true, direction: "top" }).addTo(layers.live);
  track.remain = L.polyline([], { color, weight: 5 }).addTo(layers.live);
  track.marker = L.marker(mine, { icon: riderIcon(R), zIndexOffset: 1000 }).bindTooltip(R.rider.name).addTo(layers.live);
  $("trkFollow").onchange = e => { track.follow = e.target.checked; };
  tickTrack();
  const at = riderAt(R, roundMinutes(R));
  fit([at.pos, R.legs[k].c.at(-1), mine]);
}

function noRiderText(o) {
  if (o.status === "cancelled") return `❌ Cancelled after ${MAX_ATTEMPTS} missed pickups${o.lastFail ? ` (last: ${esc(o.lastFail.toLowerCase())})` : ""}. Your fare of <b>Rs ${o.fare.toLocaleString()}</b> will be refunded.`;
  if (o.status === "returned") return "↩️ Returned to the sender.";
  if (o.hold) return `🏭 We couldn't deliver it, even back to the sender. It's held at ${esc(atWarehouse(o).name)} for the sender to collect.`;
  if (o.status === "requested" && overdue(o)) return `⏱ Sorry, we're running late: your ${slotLabel(o.slot)} pickup slot has passed and no rider was sent yet. ${esc(pickupWh(o).name)} will reschedule it shortly.`;
  if (o.status === "requested" && o.reattempt) return `😕 We missed you${o.lastFail ? ` (${esc(o.lastFail.toLowerCase())})` : ""}. New pickup time: <b>${o.date}, ${slotLabel(o.slot)}</b> (attempt ${o.reattempt} of ${MAX_ATTEMPTS}).`;
  if (o.status === "requested") return `🕒 No rider yet. ${esc(pickupWh(o).name)} assigns a rider when it starts the pickup round for <b>${o.date}, ${slotLabel(o.slot)}</b>. Check back then.`;
  if (o.returning && o.status !== "arrived") return `↩️ Delivery failed ${MAX_ATTEMPTS} times, so it's on its way back to the sender.`;
  if (o.reattempt && o.status === "arrived") return `😕 Delivery attempt failed${o.lastFail ? ` (${esc(o.lastFail.toLowerCase())})` : ""}. It's back at ${esc(atWarehouse(o).name)} and goes out again on the next round (attempt ${o.reattempt} of ${MAX_ATTEMPTS}).`;
  if (o.status === "collected" && pickupWh(o).id !== destWh(o).id) return `🏭 Your parcel is at ${esc(atWarehouse(o).name)}, waiting for the truck to ${esc(destWh(o).name)}.`;
  if (o.missing) return `We're locating your parcel at ${esc(destWh(o).name)}. Sorry for the delay.`;
  if (o.status === "in_transit") { const T = truckOf(o); return T ? `🚚 On truck ${T.id} to ${esc(destWh(o).name)}: ${truckArrived(T) ? "arrived, being unloaded" : `arriving around ${hm(truckEta(T))}`}.` : `🚚 On a truck to ${esc(destWh(o).name)}.`; }
  if (o.status === "delivered") return "✅ Delivered.";
  return `🏭 At ${esc(destWh(o).name)}. A delivery rider is assigned when the warehouse starts its delivery round.`;
}

// Live update: the tracked rider (customer view) and all riders out (warehouse view).
function tickTrack() {
  const R = track.roundId && roundById(track.roundId);
  if (!R || !track.marker || !$("trkStatus")) return;
  const o = orders.find(x => x.id === track.id), k = R.stops.indexOf(o.id), m = roundMinutes(R), at = riderAt(R, m);
  track.marker.setLatLng(at.pos);
  if (track.follow && !map.getBounds().pad(-0.25).contains(at.pos)) map.panTo(at.pos, { animate: true });
  const T = roundTimes(R), etaM = T[k].arr, word = R.kind === "pickup" ? "collect" : "deliver";
  // Bright line: what is left to drive until the customer's stop.
  if (at.leg <= k && !R.done) {
    const pts = [at.pos, ...R.legs[at.leg].c.slice(at.seg)];
    for (let i = at.leg + 1; i <= k; i++) pts.push(...R.legs[i].c);
    track.remain.setLatLngs(pts);
  } else track.remain.setLatLngs([]);
  let status, sub;
  const oc = R.outcomes?.[o.id], late = delayBefore(R, etaM);
  if (oc && !oc.ok) { status = `❌ ${R.kind === "pickup" ? "We missed you" : "Delivery attempt failed"}: ${esc(oc.reason)}`;
    sub = R.kind === "pickup" ? "We'll give you a new pickup time once the rider's round is checked in." : "We'll try again on the next delivery round."; }
  else if (R.done || at.done) { status = R.kind === "pickup" ? "✅ Collected, back at the warehouse" : "✅ Delivered"; sub = ""; }
  else if (at.stopped === k) { status = `<span class="pulse"></span>${esc(R.rider.name)} is at your door`; sub = `Here to ${word} your parcel.`; }
  else if (at.leg > k || (at.stopped > k)) { status = R.kind === "pickup" ? "✅ Parcel collected" : "✅ Delivered"; sub = R.kind === "pickup" ? `${esc(R.rider.name)} is finishing the round, then your parcel goes to ${esc(whById(R.wh)?.name || "the warehouse")}.` : ""; }
  else {
    const before = k - (at.stopped >= 0 ? at.stopped + 1 : at.leg);
    const left = minsUntil(R, etaM), when = realTimeAt(R, etaM);
    status = `<span class="pulse"></span>On the way to ${word} your parcel`;
    sub = `Arrives around ${when.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} (in ${left < 1 ? "under a minute" : fmtMin(left)}) · ${before > 0 ? `${before} stop(s) before you` : "you are next"}${late ? ` · <span class="fragile">running about ${late} min late, sorry</span>` : ""}`;
  }
  $("trkStatus").innerHTML = status;
  const step = journeyOf(o).step;  // keep the journey bar in step with the rider
  document.querySelectorAll("#trkResult .progress div").forEach((d, i) => d.classList.toggle("on", i <= step));
  document.querySelectorAll("#trkResult .progress-labels span").forEach((d, i) => d.classList.toggle("on", i === step));
  $("trkSub").innerHTML = sub;
}

function tickLive() {
  if (activeTab === "send" && sendSub === "track") tickTrack();
  if (activeTab === "warehouse" && whSub === "transfers") tickTrucks();
  if (activeTab === "rider") tickRider();
  if (activeTab !== "warehouse" || whSub === "transfers") return;
  const out = rounds.filter(R => !R.done), seen = new Set();
  layers.live.eachLayer(l => { if (l._rid && !out.some(R => R.id === l._rid)) layers.live.removeLayer(l); });
  for (const R of out) {
    const m = roundMinutes(R), at = riderAt(R, m);
    let mk = null;
    layers.live.eachLayer(l => { if (l._rid === R.id) mk = l; });
    if (!mk) { mk = L.marker(at.pos, { icon: riderIcon(R), zIndexOffset: 1000 }).bindTooltip(`${R.rider.name} · ${R.kind} round`); mk._rid = R.id; mk.addTo(layers.live); }
    mk.setLatLng(at.pos);
    const pct = Math.min(100, (m / roundEnd(R)) * 100);
    const bar = document.querySelector(`[data-rprog="${R.id}"]`), txt = document.querySelector(`[data-rtext="${R.id}"]`);
    if (bar) bar.style.width = pct.toFixed(1) + "%";
    if (txt) txt.textContent = at.done ? "back at the warehouse: confirm the parcels" : at.stopped >= 0 ? `at stop ${at.stopped + 1}` : `driving to ${at.leg < R.stops.length ? "stop " + (at.leg + 1) : "the warehouse"}`;
    seen.add(R.id);
  }
}
setInterval(tickLive, 500);

// Another tab (say, the warehouse) changed the data: reload it here.
window.addEventListener("storage", e => {
  if (!e.key || !e.key.startsWith("pickpak.")) return;
  loadAll();
  if (activeTab === "send" && sendSub === "track") renderTrack();
  if (activeTab === "warehouse") { if (whSub === "pickups") renderRoundList("pickup", whById($("pkWarehouse").value), "pkRounds");
    if (whSub === "deliveries") renderRoundList("delivery", whById($("dlWarehouse").value), "dlRounds");
    if (whSub === "riders" && !rdEdit) renderRiders();
    if (whSub === "transfers" && !$("unConfirm")) renderTransfers(); }
  if (activeTab === "rider") renderRiderApp();
});

// =====================================================================
// 7c. Warehouse › Riders: each warehouse manages its own riders
// A rider: { id, wh, name, phone, vehicle (type), model, plate, shift, onDuty, joined }.
// Status is worked out, not stored: on a round (an unfinished round has their id),
// else available (on duty) or off duty.
// =====================================================================
const VEHICLE_TYPES = {
  // cap = parcels per round, kg = payload, litres = cargo space (box carrier / bed), side = longest item (cm)
  "Motorbike": { icon: "🛵", cap: 8, kg: 25, litres: 120, side: 60, models: ["Honda CD-70", "Honda CG-125", "Suzuki GD-110", "Yamaha YBR-125"] },
  "Loader rickshaw": { icon: "🛺", cap: 15, kg: 300, litres: 1500, side: 150, models: ["Sazgar loader", "New Asia loader", "Tez Raftar loader"] },
  "Van": { icon: "🚐", cap: 25, kg: 700, litres: 4000, side: 250, models: ["Suzuki Bolan", "Suzuki Every", "Toyota Hiace"] },
};
const SHIFTS = ["Morning 08:00–16:00", "Evening 12:00–20:00", "Night 16:00–00:00", "Full day 08:00–20:00"];
const cityCode = wh => wh.name.replace(/ warehouse$/i, "").slice(0, 3).toUpperCase();

// First run: two riders per warehouse so the demo works straight away.
function seedRiders() {
  let n = 0;
  return warehouses.flatMap(w => [["Motorbike", 0], ["Loader rickshaw", 0]].map(([type]) => {
    const name = RIDER_NAMES[n++ % RIDER_NAMES.length], v = VEHICLE_TYPES[type];
    return { id: "RD-" + n, wh: w.id, name, phone: `03${digits(2)}-${digits(7)}`, vehicle: type, model: v.models[n % v.models.length],
      plate: `${cityCode(w)}-${digits(4)}`, shift: SHIFTS[n % 2], onDuty: true, joined: localDate(new Date()) };
  }));
}
const riderSnapshot = rd => ({ name: rd.name, phone: rd.phone, vehicle: `${rd.model}`, plate: rd.plate, icon: VEHICLE_TYPES[rd.vehicle]?.icon || "🛵" });
const riderRound = rd => rounds.find(R => !R.done && R.riderId === rd.id) || null;
const riderStatus = rd => riderRound(rd) ? "busy" : rd.onDuty ? "available" : "off";
const STATUS_LABEL = { busy: "On a round", available: "Available", off: "Off duty" };
const capOf = rd => VEHICLE_TYPES[rd.vehicle]?.cap ?? 8;
function riderStats(rd) {
  const mine = rounds.filter(R => R.riderId === rd.id);
  const done = mine.filter(R => R.done);
  const ok = done.reduce((a, R) => a + (R.result ? R.result.ok.length : R.stops.length), 0);
  const failed = done.reduce((a, R) => a + (R.result ? Object.keys(R.result.failed).length : 0), 0);
  return { rounds: done.length, parcels: ok, failed, success: ok + failed ? Math.round(100 * ok / (ok + failed)) : null,
    km: done.reduce((a, R) => a + (R.km || 0), 0), list: mine };
}

const vehicleLimits = type => { const v = VEHICLE_TYPES[type] || VEHICLE_TYPES.Motorbike; return `${v.cap} parcels · ${v.kg} kg · ${v.litres} L · items up to ${v.side} cm`; };
// Rider choice under a planned round: only available riders of this warehouse whose vehicle can carry the
// whole load (count, weight, space, longest item). Smallest suitable vehicle first.
function riderPicker(prefix, wh, chosen) {
  const load = loadOf(chosen), order = Object.keys(VEHICLE_TYPES);
  const free = riders.filter(rd => rd.wh === wh.id && riderStatus(rd) === "available");
  const fits = free.filter(rd => !wontFit(rd.vehicle, load)).sort((a, b) => order.indexOf(a.vehicle) - order.indexOf(b.vehicle));
  const head = `<div class="loadbox"><b>Load:</b> ${loadText(load)}${fitsChips(load)}</div>`;
  if (!fits.length) return head + `<div class="card">${free.length ? `None of the available riders' vehicles can carry this load (${free.map(rd => `${VEHICLE_TYPES[rd.vehicle].icon} ${esc(rd.name)}: ${wontFit(rd.vehicle, load)}`).join("; ")}). Untick some parcels or put a bigger vehicle on duty.`
    : "No rider is available at this warehouse right now."} <button class="link" onclick="openWhSub('riders')">Manage riders ›</button>
    <button id="${prefix}Start" hidden></button><select id="${prefix}Rider" hidden></select></div>`;
  return head + `<div class="rpick"><select id="${prefix}Rider">${fits.map(rd => `<option value="${rd.id}">${VEHICLE_TYPES[rd.vehicle].icon} ${esc(rd.name)} · ${esc(rd.model)}</option>`).join("")}</select>
    <button id="${prefix}Start" class="primary">Start round</button></div>`;
}

if (!riders) { riders = seedRiders(); save("riders", riders); }
$("ridersBtn").onclick = () => openWhSub(whSub === "riders" ? "pickups" : "riders");
$("rdWarehouse").onchange = () => { rdEdit = null; renderRiders(); };
$("rdAdd").onclick = () => { rdEdit = "new"; renderRiders(); };
let rdEdit = null;  // null | "new" | rider id being edited

function renderRiders() {
  warehouseOptions($("rdWarehouse"), w => riders.filter(rd => rd.wh === w.id).length);
  const wh = whById($("rdWarehouse").value);
  const mine = wh ? riders.filter(rd => rd.wh === wh.id) : [];
  const count = st => mine.filter(rd => riderStatus(rd) === st).length;
  $("rdSummary").innerHTML = `<div class="stat"><b>${mine.length}</b><small>riders</small></div>
    <div class="stat"><b style="color:var(--path)">${count("available")}</b><small>available</small></div>
    <div class="stat"><b style="color:var(--frontier)">${count("busy")}</b><small>on a round</small></div>
    <div class="stat"><b>${count("off")}</b><small>off duty</small></div>`;
  $("rdForm").innerHTML = rdEdit ? riderForm(wh, rdEdit === "new" ? null : riders.find(r => r.id === rdEdit)) : "";
  if (rdEdit) wireRiderForm(wh);
  $("rdList").innerHTML = mine.map(rd => {
    const st = riderStatus(rd), s = riderStats(rd), v = VEHICLE_TYPES[rd.vehicle] || VEHICLE_TYPES.Motorbike;
    return `<div class="rcard ${st === "off" ? "off" : ""}" data-rider="${rd.id}">
      <div class="head"><div class="avatar">${v.icon}</div>
        <div class="grow"><b>${esc(rd.name)}</b><span class="muted small">${esc(rd.model)} · ${esc(rd.plate)}</span><span class="muted small">📞 ${esc(rd.phone)}</span></div>
        <span class="rbadge ${st}">${STATUS_LABEL[st]}</span></div>
      <div class="muted small" style="margin-top:6px">Carries ${vehicleLimits(rd.vehicle)}</div>
      <div class="muted small">${esc(rd.shift)}${s.success !== null ? ` · <b style="color:${s.success >= 90 ? "var(--path)" : "var(--frontier)"}">${s.success}% success</b>` : ""} · ${s.rounds} round(s) · ${s.parcels} parcel(s) · ${s.km.toFixed(0)} km</div>
      <div class="acts">
        ${st === "busy" ? `<button class="ghost" data-rlocate="${rd.id}">📍 Locate</button>` : `<button class="ghost" data-rduty="${rd.id}">${rd.onDuty ? "Set off duty" : "Set on duty"}</button>`}
        <button class="ghost" data-redit="${rd.id}">✏️ Edit</button>
        <button class="ghost" data-rdel="${rd.id}" ${st === "busy" ? "disabled title='on a round'" : ""}>🗑 Remove</button>
      </div></div>`;
  }).join("") || '<div class="muted">No riders at this warehouse yet. Click “＋ add rider”.</div>';

  const stop = e => e.stopPropagation();
  document.querySelectorAll("#rdList [data-rduty]").forEach(b => (b.onclick = e => { stop(e); const rd = riders.find(r => r.id === b.dataset.rduty); rd.onDuty = !rd.onDuty; saveAll(); renderRiders(); }));
  document.querySelectorAll("#rdList [data-redit]").forEach(b => (b.onclick = e => { stop(e); rdEdit = b.dataset.redit; renderRiders(); $("panel").querySelector(".rform input")?.focus(); }));
  document.querySelectorAll("#rdList [data-rdel]").forEach(b => (b.onclick = e => {
    stop(e);
    const rd = riders.find(r => r.id === b.dataset.rdel);
    if (!confirm(`Remove ${rd.name} from ${whById(rd.wh)?.name}? Their past rounds stay in the parcel histories.`)) return;
    riders = riders.filter(r => r.id !== rd.id); saveAll(); closeFlyout(); renderRiders();
  }));
  document.querySelectorAll("#rdList [data-rlocate]").forEach(b => (b.onclick = e => {
    stop(e);
    const R = riderRound(riders.find(r => r.id === b.dataset.rlocate));
    if (R) map.flyTo(riderAt(R, roundMinutes(R)).pos, 15, { duration: 0.8 });
  }));
  document.querySelectorAll("#rdList .rcard").forEach(c => (c.onclick = () => openRiderFlyout(c.dataset.rider)));
  if (wh && !mine.some(rd => riderRound(rd))) map.flyTo([wh.lat, wh.lon], 12, { duration: 0.8 });
}

function riderForm(wh, rd) {
  const v = rd || { name: "", phone: "", vehicle: "Motorbike", model: VEHICLE_TYPES.Motorbike.models[0], plate: wh ? cityCode(wh) + "-" : "", shift: SHIFTS[0], onDuty: true };
  return `<div class="card"><h4>${rd ? "Edit rider" : "New rider at " + esc(wh?.name || "")}</h4>
    <div class="rform">
      <label>Full name</label><input id="rfName" value="${esc(v.name)}" placeholder="e.g. Ahmed Raza">
      <label>Phone</label><input id="rfPhone" value="${esc(v.phone)}" placeholder="03XX-XXXXXXX">
      <label>Vehicle</label><select id="rfType">${Object.entries(VEHICLE_TYPES).map(([t, x]) => `<option value="${t}" ${t === v.vehicle ? "selected" : ""}>${x.icon} ${t} (${x.cap} parcels, ${x.kg} kg)</option>`).join("")}</select>
      <label>Model</label><input id="rfModel" value="${esc(v.model)}" list="rfModels"><datalist id="rfModels"></datalist>
      <label>Plate</label><input id="rfPlate" value="${esc(v.plate)}" placeholder="KOH-1234">
      <label>Shift</label><select id="rfShift">${SHIFTS.map(s => `<option ${s === v.shift ? "selected" : ""}>${s}</option>`).join("")}</select>
      ${rd && riderRound(rd) ? "" : `<label>On duty</label><label class="inline"><input id="rfDuty" type="checkbox" ${v.onDuty ? "checked" : ""}> can take rounds</label>`}
    </div>
    <div id="rfErr" class="err"></div>
    <div class="row" style="margin-top:8px"><button id="rfSave" class="primary">${rd ? "Save changes" : "Add rider"}</button><button id="rfCancel" class="ghost">Cancel</button></div></div>`;
}
function wireRiderForm(wh) {
  const models = () => { $("rfModels").innerHTML = VEHICLE_TYPES[$("rfType").value].models.map(m => `<option value="${m}">`).join(""); };
  models();
  $("rfType").onchange = () => { models(); $("rfModel").value = VEHICLE_TYPES[$("rfType").value].models[0]; };
  $("rfCancel").onclick = () => { rdEdit = null; renderRiders(); };
  $("rfSave").onclick = () => {
    const f = { name: $("rfName").value.trim().replace(/\s+/g, " "), phone: $("rfPhone").value.trim(), vehicle: $("rfType").value,
      model: $("rfModel").value.trim(), plate: $("rfPlate").value.trim().toUpperCase(), shift: $("rfShift").value };
    if ($("rfDuty")) f.onDuty = $("rfDuty").checked;
    const digitsOnly = f.phone.replace(/\D/g, "");
    const err = f.name.length < 3 ? "Enter the rider's full name."
      : !/^03\d{9}$/.test(digitsOnly) ? "Phone must be a Pakistani mobile number: 03XX-XXXXXXX."
      : !f.model ? "Enter the vehicle model."
      : !/^[A-Z]{2,4}-?\d{1,4}$/.test(f.plate) ? "Plate looks wrong, e.g. KOH-1234."
      : riders.some(r => r.id !== rdEdit && r.plate === f.plate) ? "Another rider already has this plate."
      : riders.some(r => r.id !== rdEdit && r.phone.replace(/\D/g, "") === digitsOnly) ? "Another rider already has this phone number." : "";
    if (err) { $("rfErr").textContent = err; return; }
    f.phone = digitsOnly.slice(0, 4) + "-" + digitsOnly.slice(4);
    if (rdEdit === "new") {
      riders.push({ id: "RD-" + Date.now().toString(36).toUpperCase(), wh: wh.id, joined: localDate(new Date()), onDuty: true, ...f });
    } else {
      const rd = riders.find(r => r.id === rdEdit);
      Object.assign(rd, f);
      const R = riderRound(rd);
      if (R) R.rider = riderSnapshot(rd);  // customers tracking this rider see the new details
    }
    rdEdit = null;
    saveAll();
    renderRiders();
  };
}

// Rider details and round history, slid out to the right of the panel.
function openRiderFlyout(id) {
  const rd = riders.find(r => r.id === id);
  if (!rd) return;
  const f = $("flyout");
  if (!f.hidden && f.dataset.key === "rider:" + id) return closeFlyout();
  const s = riderStats(rd), st = riderStatus(rd), R = riderRound(rd), v = VEHICLE_TYPES[rd.vehicle];
  f.dataset.key = "rider:" + id;
  f.innerHTML = `<div class="top"><h3>${v.icon} ${esc(rd.name)}</h3><button id="flyClose" title="close">✕</button></div>
    <span class="rbadge ${st}">${STATUS_LABEL[st]}</span>
    <dl>
      <dt>Rider ID</dt><dd>${rd.id}</dd>
      <dt>Phone</dt><dd><a href="tel:${rd.phone}" style="color:var(--start)">${esc(rd.phone)}</a></dd>
      <dt>Vehicle</dt><dd>${rd.vehicle} · ${esc(rd.model)} · ${esc(rd.plate)}</dd>
      <dt>Carries</dt><dd>${vehicleLimits(rd.vehicle)}</dd>
      <dt>Shift</dt><dd>${esc(rd.shift)}</dd>
      <dt>Warehouse</dt><dd>${esc(whById(rd.wh)?.name || "removed")}</dd>
      <dt>Joined</dt><dd>${rd.joined}</dd>
      <dt>Done</dt><dd>${s.rounds} round(s) · ${s.parcels} parcel(s) · ${s.km.toFixed(1)} km</dd>
      <dt>Success</dt><dd>${s.success !== null ? `${s.success}% (${s.failed} failed stop(s))` : "no rounds yet"}</dd>
    </dl>
    ${R ? `<div class="card good" style="margin-top:8px">Now: ${R.kind} round, ${R.stops.length} stop(s), started ${fmtWhen(R.start)}</div>` : ""}
    <b style="display:block;margin-top:10px">Rounds</b>` +
    (s.list.slice().reverse().map(x => `<div class="prow"><div><b>${x.kind === "pickup" ? "Pickup" : "Delivery"} · ${x.stops.length} stop(s)</b>
      <small>${fmtWhen(x.start)} · ${(x.km || 0).toFixed(1)} km</small><small>${x.stops.map(pidButton).join(" ")}</small></div>
      <div style="text-align:right"><small>${x.done ? "finished" : "on the road"}</small></div></div>`).join("") || '<div class="muted small">No rounds yet.</div>');
  f.hidden = false;
  $("flyClose").onclick = closeFlyout;
  document.querySelectorAll("#rdList .rcard").forEach(c => c.classList.toggle("on", c.dataset.rider === id));
}

// =====================================================================
// 7d. Rider tab: the rider's own app
// Pick who you are, then see the active round (route, every stop with the
// customer's name and number, live position) and the rounds already done.
// =====================================================================
let me = load("me", null), rdrSub = "active";
const rdrOpen = new Set();               // stop rows the rider has expanded ("roundId:k")
const rdrMap = { roundId: null, legs: [], marker: null };
wireSubtabs("rdrTabs", openRiderSub);
function openRiderSub(sub) { rdrSub = sub; showSub("rdrTabs", '[data-panel="rider"]', sub); renderRiderApp(); }
const meRider = () => riders.find(r => r.id === me) || null;
const contactOf = (o, kind) => (kind === "pickup" ? o.sender : o.receiver) || { name: "(no name given)", phone: "" };
const telLink = (ph, label = "📞 Call") => ph ? `<a class="callbtn" href="tel:${ph}">${label} ${fmtPhone(ph)}</a>` : '<span class="muted small">no number on this order</span>';

$("meWh").onchange = () => { me = riders.find(r => r.wh === $("meWh").value)?.id || null; save("me", me); rdrOpen.clear(); renderRiderApp(); };
$("meRider").onchange = () => { me = $("meRider").value || null; save("me", me); rdrOpen.clear(); renderRiderApp(); };

function renderRiderApp() {
  const whId = meRider()?.wh ?? ($("meWh").value || warehouses[0]?.id);
  $("meWh").innerHTML = warehouses.map(w => `<option value="${w.id}">${esc(w.name)}</option>`).join("");
  $("meWh").value = whId;
  const list = riders.filter(r => r.wh === whId);
  if (!list.some(r => r.id === me)) { me = list[0]?.id || null; save("me", me); }
  $("meRider").innerHTML = list.map(r => `<option value="${r.id}">${VEHICLE_TYPES[r.vehicle]?.icon || "🛵"} ${esc(r.name)} · ${esc(r.plate)}</option>`).join("")
    || '<option value="">no riders at this warehouse</option>';
  $("meRider").value = me || "";
  const rd = meRider();
  $("meIcon").textContent = rd ? VEHICLE_TYPES[rd.vehicle]?.icon || "🛵" : "🛵";
  const st = rd ? riderStatus(rd) : null;
  $("meDuty").innerHTML = rd ? `<div class="duty"><span><span class="rbadge ${st}">${STATUS_LABEL[st]}</span> <span class="muted small">${esc(rd.shift)}</span></span>
    ${st === "busy" ? "" : `<button class="ghost" id="meDutyBtn">${rd.onDuty ? "Go off duty" : "Go on duty"}</button>`}</div>` : "";
  if ($("meDutyBtn")) $("meDutyBtn").onclick = () => { rd.onDuty = !rd.onDuty; saveAll(); renderRiderApp(); };
  scene(["wh", "plan", "live"]);
  layers.plan.clearLayers(); layers.live.clearLayers();
  rdrMap.roundId = null; rdrMap.legs = []; rdrMap.marker = null;
  if (rdrSub === "active") renderRiderActive(rd); else renderRiderHistory(rd);
}

// Draw a round for the rider: legs (kept so the live tick can grey out finished ones) and numbered stops.
function drawRiderRound(R) {
  layers.plan.clearLayers();
  const color = css(R.kind === "pickup" ? "--path" : "--end");
  rdrMap.legs = R.legs.map(l => { L.polyline(l.c, { color, weight: 9, opacity: 0.15 }).addTo(layers.plan); return L.polyline(l.c, { color, weight: 4 }).addTo(layers.plan); });
  R.stops.forEach((pid, k) => {
    const o = orders.find(x => x.id === pid);
    L.marker(R.legs[k].c.at(-1), { icon: numIcon(k + 1, R.kind === "delivery") })
      .bindTooltip(o ? `<b>Stop ${k + 1}</b><br>` + parcelTip(o, R.kind === "pickup" ? "sender" : "receiver") : pid, tipOpts).on("click", () => toggleStop(R.id, k, true)).addTo(layers.plan);
  });
  fit(R.legs.flatMap(l => l.c));
}

function renderRiderActive(rd) {
  const box = $("rdrActive");
  if (!rd) { box.innerHTML = '<div class="card muted">No riders at this warehouse. Add one in Warehouse › 🛵 Riders.</div>'; return; }
  const R = riderRound(rd);
  if (!R) {
    const wh = whById(rd.wh);
    box.innerHTML = `<div class="card muted">☕ No active round. When ${esc(wh?.name || "your warehouse")} starts a pickup or delivery round with you,
      the route and every stop show up here.${rd.onDuty ? "" : "<br><br>You are <b>off duty</b>, so you won't get rounds."}</div>`;
    if (wh) map.flyTo([wh.lat, wh.lon], 12, { duration: 0.8 });
    return;
  }
  const pickup = R.kind === "pickup";
  box.innerHTML = `<div class="card">
      <h4>${pickup ? "📦 Pickup round" : "🏠 Delivery round"} · ${R.stops.length} stop(s)</h4>
      <div class="muted small">${R.km.toFixed(1)} km · about ${fmtMin(roundEnd(R))} with ${R.stopMin} min per stop · started ${fmtWhen(R.start)}</div>
      <div class="muted small">Load: ${loadText(loadOf(R.stops.map(id => orders.find(x => x.id === id)).filter(Boolean)))}</div>
      <div class="muted small">Parcel value of this round: <b>Rs ${R.stops.reduce((a, id) => a + (orders.find(x => x.id === id)?.fare || 0), 0).toLocaleString()}</b> in fares</div>
      <div class="bar"><div id="rdrBar" style="width:0%"></div></div>
      <div class="live-status" id="rdrNow"></div><div class="muted small" id="rdrNowSub"></div>
      <div class="row late" id="rdrLate"></div>
    </div>
    <div class="listhead"><span>Stops in order</span><span class="muted small">tap a stop for details</span></div>` +
    R.stops.map((pid, k) => {
      const o = orders.find(x => x.id === pid);
      if (!o) return `<div class="stoprow" data-stop="${k}"><div class="sh"><span class="n">${k + 1}</span><div class="grow"><b>${pid}</b><small>order removed</small></div><span class="sbadge" data-sbadge="${k}"></span></div></div>`;
      const c = contactOf(o, R.kind), other = pickup ? o.receiver : o.sender, place = pickup ? o.from : o.to;
      return `<div class="stoprow ${pickup ? "" : "drop"} ${rdrOpen.has(R.id + ":" + k) ? "open" : ""}" data-stop="${k}">
        <div class="sh"><span class="n">${k + 1}</span><div class="grow"><b>${esc(c.name)}${parcelOf(o).fragile ? ' <span class="fragile">⚠️</span>' : ""}</b><small>${o.id} · ${sizeIcon(o.size)} ${esc(parcelOf(o).contents || o.size)} · Rs ${o.fare.toLocaleString()}</small></div><span class="sbadge" data-sbadge="${k}"></span></div>
        <div class="sb"><dl>
          <dt>${pickup ? "Collect from" : "Deliver to"}</dt><dd>${esc(c.name)}</dd>
          <dt>Phone</dt><dd>${c.phone ? fmtPhone(c.phone) : "—"}</dd>
          <dt>Address</dt><dd>${esc(place.city)} <span class="muted small">(${place.lat.toFixed(5)}, ${place.lon.toFixed(5)})</span></dd>
          <dt>Fare</dt><dd><b style="color:var(--path)">Rs ${o.fare.toLocaleString()}</b></dd>
          <dt>Parcel</dt><dd>${pidButton(o.id)} · ${sizeIcon(o.size)} ${o.size}${parcelOf(o).contents ? " · " + esc(parcelOf(o).contents) : ""}</dd>
          <dt>Measures</dt><dd>${dimText(parcelOf(o))}${parcelOf(o).fragile ? ' <span class="fragile">⚠️ Fragile</span>' : ""}</dd>
          <dt>${pickup ? "Going to" : "Sent by"}</dt><dd>${other ? esc(other.name) + ", " : ""}${esc(pickup ? o.to.city : o.from.city)}</dd>
          <dt>Arrive</dt><dd data-seta="${k}"></dd>
        </dl><div class="row">${telLink(c.phone)}<button class="ghost" data-sgo="${k}">📍 Show on map</button></div>
        <div class="outcome" data-oc="${k}"></div></div></div>`;
    }).join("") +
    `<div class="stoprow" data-stop="${R.stops.length}"><div class="sh"><span class="n">🏭</span><div class="grow"><b>Back to ${esc(whById(R.wh)?.name || "the warehouse")}</b>
      <small>${pickup ? "hand the parcels in" : "return undelivered parcels, if any"}</small></div><span class="sbadge" data-sbadge="${R.stops.length}"></span></div></div>`;
  box.querySelectorAll(".stoprow .sh").forEach(h => (h.onclick = e => { if (!e.target.closest("[data-pid]")) toggleStop(R.id, +h.parentElement.dataset.stop); }));
  box.querySelectorAll("[data-sgo]").forEach(b => (b.onclick = () => map.flyTo(R.legs[+b.dataset.sgo].c.at(-1), 17, { duration: 0.8 })));
  R.stops.forEach((_, k) => paintOutcome(R, k));
  const late = (R.delays || []).reduce((a, d) => a + d.min, 0);
  $("rdrLate").innerHTML = `<span class="muted small">${late ? `⏱ Running ${late} min late.` : "Held up?"} Add delay:</span>` +
    [5, 10, 15, 30].map(n => `<button class="ghost" data-late="${n}">+${n} min</button>`).join("");
  $("rdrLate").querySelectorAll("[data-late]").forEach(b => (b.onclick = () => {
    (R.delays ||= []).push({ at: roundMinutes(R), min: +b.dataset.late });
    saveAll(); renderRiderApp();  // every later stop (and each customer's tracking) moves back
  }));
  drawRiderRound(R);
  rdrMap.roundId = R.id;
  rdrMap.marker = L.marker(R.legs[0].c[0], { icon: riderIcon(R), zIndexOffset: 1000 }).bindTooltip("you").addTo(layers.live);
  tickRider();
}
// The rider's report for one stop: done, or couldn't (with a reason). Can be undone until the round is confirmed.
function paintOutcome(R, k) {
  const box = document.querySelector(`#rdrActive [data-oc="${k}"]`), id = R.stops[k];
  if (!box) return;
  const oc = R.outcomes?.[id], pickup = R.kind === "pickup";
  box.innerHTML = oc ? `<div class="ocdone ${oc.ok ? "ok" : "bad"}">${oc.ok ? `✅ ${pickup ? "Collected" : "Delivered"}` : `❌ Couldn't ${pickup ? "collect" : "deliver"}: ${esc(oc.reason)}`}
      <button class="link" data-undo>undo</button></div>`
    : `<div class="row"><button class="primary" data-ok>✓ ${pickup ? "Collected" : "Delivered"}</button>
      <select data-why>${reasonsFor(R.kind).map(r => `<option>${r}</option>`).join("")}</select><button class="danger" data-fail>✗ Couldn't</button></div>`;
  const set = v => { R.outcomes ||= {}; if (v) R.outcomes[id] = { ...v, t: new Date().toISOString() }; else delete R.outcomes[id]; saveAll(); paintOutcome(R, k); tickRider(); };
  box.querySelector("[data-ok]")?.addEventListener("click", () => set({ ok: true }));
  box.querySelector("[data-fail]")?.addEventListener("click", () => set({ ok: false, reason: box.querySelector("[data-why]").value }));
  box.querySelector("[data-undo]")?.addEventListener("click", () => set(null));
}
function toggleStop(rid, k, fromMap) {
  const key = rid + ":" + k, row = document.querySelector(`#rdrActive .stoprow[data-stop="${k}"]`);
  if (!row || k >= (roundById(rid)?.stops.length ?? 0)) return;
  if (fromMap) rdrOpen.add(key); else if (rdrOpen.has(key)) rdrOpen.delete(key); else rdrOpen.add(key);
  row.classList.toggle("open", rdrOpen.has(key));
  if (fromMap) row.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// Live: rider marker, finished legs greyed, each stop's state and time.
function tickRider() {
  const R = rdrMap.roundId && roundById(rdrMap.roundId);
  if (!R || !$("rdrNow")) return;
  const m = roundMinutes(R), at = R.done ? { done: true, leg: R.legs.length, stopped: -1, pos: R.legs.at(-1).c.at(-1) } : riderAt(R, m), T = roundTimes(R);
  rdrMap.marker?.setLatLng(at.pos);
  $("rdrBar").style.width = Math.min(100, m / roundEnd(R) * 100).toFixed(1) + "%";
  const state = k => k === R.stops.length ? (at.done ? "done" : at.leg === k ? "next" : "upcoming")
    : at.done || (at.leg > k && at.stopped !== k) ? "done" : at.stopped === k ? "here" : "todo";
  let nextSet = false;
  const hm = d => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  for (let k = 0; k <= R.stops.length; k++) {
    let st = state(k);
    if (st === "todo") { st = nextSet ? "upcoming" : "next"; nextSet = true; } else if (st === "here") nextSet = true;
    const row = document.querySelector(`#rdrActive .stoprow[data-stop="${k}"]`), badge = document.querySelector(`[data-sbadge="${k}"]`);
    row?.classList.toggle("done", st === "done"); row?.classList.toggle("here", st === "here");
    const oc = k < R.stops.length ? R.outcomes?.[R.stops[k]] : null;
    if (badge) {
      if (oc) { badge.className = "sbadge " + (oc.ok ? "done" : "fail"); badge.textContent = oc.ok ? "done ✓" : "failed ✗"; }
      else { badge.className = "sbadge " + st; badge.textContent = { done: "not reported", here: "you're here", next: "next", upcoming: "" }[st] || hm(realTimeAt(R, T[k].arr)); }
    }
    const eta = document.querySelector(`[data-seta="${k}"]`);
    if (eta) eta.textContent = st === "done" ? "done" : `${hm(realTimeAt(R, T[k].arr))}${st === "here" ? " (now)" : ""}`;
    const line = rdrMap.legs[k];
    if (line) line.setStyle(st === "done" || st === "here" ? { color: "#8B95A7", opacity: 0.5 } : { color: css(R.kind === "pickup" ? "--path" : "--end"), opacity: 1 });
  }
  const o = k => orders.find(x => x.id === R.stops[k]), name = k => o(k) ? contactOf(o(k), R.kind).name : R.stops[k];
  let now, sub = "";
  if (at.done) { now = "✅ Round finished"; sub = `Hand the parcels to ${esc(whById(R.wh)?.name || "the warehouse")}; they confirm it there.`; }
  else if (at.stopped >= 0) { const left = minsUntil(R, T[at.stopped + 1].dep); now = `<span class="pulse"></span>Stop ${at.stopped + 1}: ${esc(name(at.stopped))}`; sub = `${R.kind === "pickup" ? "Collect" : "Hand over"} the parcel · leave in ${left < 1 ? "under a minute" : fmtMin(left)}`; }
  else {
    const k = at.leg, home = k >= R.stops.length, left = minsUntil(R, T[k].arr);
    now = `<span class="pulse"></span>Driving to ${home ? "the warehouse" : `stop ${k + 1}: ${esc(name(k))}`}`;
    sub = `Arrive ${hm(realTimeAt(R, T[k].arr))} (in ${left < 1 ? "under a minute" : fmtMin(left)})`;
  }
  $("rdrNow").innerHTML = now; $("rdrNowSub").innerHTML = sub;
}

function renderRiderHistory(rd) {
  const box = $("rdrHistory");
  if (!rd) { box.innerHTML = '<div class="card muted">No riders at this warehouse.</div>'; return; }
  const done = rounds.filter(R => R.riderId === rd.id && R.done).sort((a, b) => b.start.localeCompare(a.start)), s = riderStats(rd);
  box.innerHTML = `<div class="chips"><div class="stat"><b>${s.rounds}</b><small>rounds</small></div><div class="stat"><b>${s.parcels}</b><small>parcels</small></div>
    <div class="stat"><b>${s.km.toFixed(0)}</b><small>km</small></div><div class="stat"><b>${s.success ?? "–"}${s.success !== null ? "%" : ""}</b><small>success</small></div></div>` +
    (done.map(R => `<div class="stoprow ${R.kind === "pickup" ? "" : "drop"}" data-hround="${R.id}">
      <div class="sh"><span class="n">${R.kind === "pickup" ? "📦" : "🏠"}</span><div class="grow"><b>${R.kind === "pickup" ? "Pickup" : "Delivery"} · ${R.stops.length} stop(s)</b>
        <small>${fmtWhen(R.start)} · ${(R.km || 0).toFixed(1)} km · ${esc(whById(R.wh)?.name || "")}</small></div><span class="sbadge">finished</span></div>
      <div class="sb">${R.stops.map((pid, k) => { const o = orders.find(x => x.id === pid), c = o ? contactOf(o, R.kind) : null;
        return `<div style="margin-top:6px"><b>${k + 1}.</b> ${pidButton(pid)} · ${c ? esc(c.name) : "order removed"}${c?.phone ? ` · ${fmtPhone(c.phone)}` : ""}${o ? ` · Rs ${o.fare.toLocaleString()}` : ""}
          <span class="muted small">${o ? esc((R.kind === "pickup" ? o.from : o.to).city) : ""}</span>${R.result?.failed[pid] ? ` <span class="tag bad">failed: ${esc(R.result.failed[pid].toLowerCase())}</span>` : ""}</div>`; }).join("")}</div></div>`).join("")
    || '<div class="card muted">No finished rounds yet.</div>');
  box.querySelectorAll("[data-hround] .sh").forEach(h => (h.onclick = e => {
    if (e.target.closest("[data-pid]")) return;
    const row = h.parentElement, open = !row.classList.contains("open");
    box.querySelectorAll("[data-hround]").forEach(r => r.classList.remove("open"));
    row.classList.toggle("open", open);
    if (open) drawRiderRound(roundById(row.dataset.hround)); else layers.plan.clearLayers();
  }));
}

// =====================================================================
// 8. Admin › Fare, Warehouses
// =====================================================================
wireSubtabs("adTabs", openAdminSub);
function openAdminSub(sub) {
  adminSub = sub;
  showSub("adTabs", '[data-panel="admin"]', sub);
  showErr(null);
  setClickMode(null);
  if (sub === "fare") { scene(["wh"]); renderWarehouseMarkers(false); fillFare(); }
  if (sub === "warehouses") { scene(["wh"]); renderWarehouseMarkers(true); renderWarehouseList(); }
  if (sub === "route" || sub === "compare") { scene(["route", "closed"]); routeMarkers(); setClickMode("route", sub === "route" ? "Click a start, then an end. Shift+click the route to close a road." : null); }
  if (sub === "lab") { scene(["lab"]); loadLab(); }
}

const FARE_FIELDS = [["fBase", "base"], ["fPerKm", "perKm"], ["fCapacity", "capacity"], ["fSpeed", "demoSpeed"]];
const MULT_FIELDS = [["fEnvelope", "Envelope"], ["fSmall", "Small box"], ["fLarge", "Large box"]];
function fillFare() {
  for (const [id, k] of FARE_FIELDS) $(id).value = settings[k];
  for (const [id, k] of MULT_FIELDS) $(id).value = settings.mult[k];
  fareExample();
}
function readFare() {
  const s = { base: +$("fBase").value, perKm: +$("fPerKm").value, capacity: Math.max(1, Math.round(+$("fCapacity").value)),
    demoSpeed: Math.min(120, Math.max(1, +$("fSpeed").value || 10)), mult: {} };
  for (const [id, k] of MULT_FIELDS) s.mult[k] = +$(id).value;
  return s;
}
function fareExample() {
  const s = readFare(), f = (km, size) => Math.round(((s.base + s.perKm * km) * s.mult[size]) / 10) * 10;
  $("fExample").innerHTML = `<b>Examples</b><table class="stats"><tr><th></th><th>15 km</th><th>190 km</th><th>1,370 km</th></tr>` +
    SIZES.map(([z]) => `<tr><td>${z}</td><td>Rs ${f(15, z)}</td><td>Rs ${f(190, z)}</td><td>Rs ${f(1370, z)}</td></tr>`).join("") +
    `</table><div class="muted small">Roughly: inside a city · Kohat→Islamabad · Kohat→Karachi</div>`;
}
document.querySelectorAll("#panel .form input").forEach(i => (i.oninput = fareExample));
$("fSave").onclick = () => { settings = readFare(); saveAll(); $("fExample").insertAdjacentHTML("beforeend", '<div style="color:var(--path)">Saved.</div>'); };
$("adClearOrders").onclick = () => { if (confirm("Delete all orders?")) { orders = []; rounds = []; trucks = []; saveAll(); showErr(null); } };

function renderWarehouseList() {
  $("whList").innerHTML = warehouses.map(w => {
    const n = orders.filter(o => o.status !== "delivered" && (pickupWh(o)?.id === w.id || destWh(o)?.id === w.id)).length;
    return `<div class="item"><div class="grow"><input data-id="${w.id}" value="${esc(w.name)}" style="width:100%">
      <span class="muted small">${w.lat.toFixed(4)}, ${w.lon.toFixed(4)} · near ${nearestCity([w.lat, w.lon])} · ${n} active order(s)</span></div>
      <button class="link" data-fly="${w.id}">view</button><button class="danger" data-del="${w.id}">✕</button></div>`;
  }).join("");
  document.querySelectorAll("#whList input[data-id]").forEach(i => (i.onchange = () => { whById(i.dataset.id).name = i.value; saveAll(); renderWarehouseMarkers(true); }));
  document.querySelectorAll("#whList [data-fly]").forEach(b => (b.onclick = () => { const w = whById(b.dataset.fly); map.flyTo([w.lat, w.lon], 14, { duration: 0.8 }); }));
  document.querySelectorAll("#whList [data-del]").forEach(b => (b.onclick = () => {
    if (warehouses.length <= 1) return showErr("Keep at least one warehouse.");
    warehouses = warehouses.filter(w => w.id !== b.dataset.del);
    saveAll(); renderWarehouseMarkers(true); renderWarehouseList();
  }));
}
$("whAdd").onclick = () => setClickMode("addWh", "Click the map where the new warehouse should be");
$("whReset").onclick = () => { if (confirm("Replace all warehouses with the 15 default ones?")) { warehouses = defaultWarehouses(); saveAll(); renderWarehouseMarkers(true); renderWarehouseList(); } };
function addWarehouseAt(p) {
  const city = nearestCity([p.lat, p.lng]);
  const id = "W" + Date.now();
  warehouses.push({ id, name: `${city} warehouse ${warehouses.filter(w => w.name.startsWith(city)).length + 1}`, lat: p.lat, lon: p.lng });
  saveAll(); setClickMode(null); renderWarehouseMarkers(true); renderWarehouseList();
}

// =====================================================================
// 9. Admin › Route, Compare, Lab (engine tools)
// =====================================================================
let rStart = null, rEnd = null, rNextStart = true, lastRoute = null;
const closedRoads = new Map();
function routeMarkers() {
  layers.route.clearLayers();
  if (rStart) pin(rStart, css("--start")).addTo(layers.route);
  if (rEnd) pin(rEnd, css("--end")).addTo(layers.route);
}
function setRoutePoint(p) { if (rNextStart) rStart = p; else rEnd = p; rNextStart = !rNextStart; lastRoute = null; routeMarkers(); }
$("rDur").oninput = () => ($("rDurLabel").textContent = $("rDur").value + " s");

async function runRoute() {
  showErr(null);
  if (!rStart || !rEnd) return showErr("Click a start and an end on the map first.");
  const t0 = performance.now();
  try {
    const r = await api("/route", { from: { lat: rStart.lat, lon: rStart.lng }, to: { lat: rEnd.lat, lon: rEnd.lng },
      algorithm: $("rAlgo").value, weight: $("rWeight").value, closed: [...closedRoads.keys()], maxWavePoints: 300000 });
    const ms = performance.now() - t0;
    lastRoute = r; $("rSave").disabled = false;
    const s = r.stats;
    $("rStats").innerHTML = [["found", r.found], ["distance", s.distance_km.toFixed(1) + " km"], ["travel time", fmtMin(s.time_min)],
      ["road segments", s.segments.toLocaleString()], ["nodes settled", s.nodes_settled.toLocaleString()], ["edges relaxed", s.edges_relaxed.toLocaleString()],
      ["heap pushes / pops", `${s.heap_pushes.toLocaleString()} / ${s.heap_pops.toLocaleString()}`], ["decrease-keys", s.decrease_keys.toLocaleString()],
      ["engine time", s.engine_ms.toFixed(1) + " ms"], ["round trip", ms.toFixed(0) + " ms"],
      ["start snapped", r.snapped.from.distance_m.toFixed(0) + " m"], ["end snapped", r.snapped.to.distance_m.toFixed(0) + " m"],
      ["closed roads", closedRoads.size]].map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("");
    routeMarkers();
    await animateRoute(r, layers.route, { from: rStart, to: rEnd }, $("rAnimate").checked ? +$("rDur").value : 0, true);
  } catch (e) { showErr(e); }
}
$("rRun").onclick = runRoute;
function closeRoadAt(p) {
  if (!lastRoute || !lastRoute.path) return;
  const P = lastRoute.path, click = map.latLngToContainerPoint(p);
  let best = -1, bestD = 1e9;
  P.coords.forEach((c, i) => { const d = map.latLngToContainerPoint(c).distanceTo(click); if (d < bestD) { bestD = d; best = i; } });
  if (bestD > 20) return;
  let k = 0;
  while (k + 1 < P.edge_starts.length && P.edge_starts[k + 1] <= best) k++;
  const edgeId = P.edges[k];
  if (closedRoads.has(edgeId)) return;
  closedRoads.set(edgeId, L.marker(P.coords[P.edge_starts[k]], { icon: L.divIcon({ html: '<b style="color:#D92D20;font-size:20px;text-shadow:0 0 3px #fff">✕</b>', className: "", iconSize: [20, 20], iconAnchor: [10, 10] }) }).addTo(layers.closed));
  $("rClosed").textContent = closedRoads.size;
  runRoute();
}
$("rReopen").onclick = () => { closedRoads.clear(); layers.closed.clearLayers(); $("rClosed").textContent = 0; if (lastRoute) runRoute(); };
$("rSave").onclick = () => {
  if (!lastRoute) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(lastRoute)], { type: "application/json" }));
  a.download = `route_${lastRoute.algorithm}_${lastRoute.weight}.json`;
  a.click();
};

$("cRun").onclick = async () => {
  showErr(null);
  if (!rStart || !rEnd) return showErr("Set a start and an end in the Route tab first.");
  $("cTable").innerHTML = "<tr><td>running…</td></tr>";
  const rows = [];
  try {
    for (const algo of ["bfs", "dijkstra", "astar", "bidijkstra"]) {
      rows.push([algo, await api("/route", { from: { lat: rStart.lat, lon: rStart.lng }, to: { lat: rEnd.lat, lon: rEnd.lng },
        algorithm: algo, weight: $("cWeight").value, closed: [...closedRoads.keys()], maxWavePoints: 1000 })]);
    }
  } catch (e) { return showErr(e); }
  const minS = Math.min(...rows.map(([, r]) => r.stats.nodes_settled));
  $("cTable").innerHTML = "<tr><th>algorithm</th><th>km</th><th>time</th><th>settled</th><th>ms</th></tr>" + rows.map(([a, r]) =>
    `<tr><td>${a}</td><td>${r.stats.distance_km.toFixed(1)}</td><td>${fmtMin(r.stats.time_min)}</td>` +
    `<td style="color:${r.stats.nodes_settled === minS ? css("--path") : "inherit"}">${r.stats.nodes_settled.toLocaleString()}</td><td>${r.stats.engine_ms.toFixed(1)}</td></tr>`).join("");
};

// --- Lab: step through every event on the 36-city graph -------------------
let lab = null, labRun = null, labI = -1, labTimer = null, nodeMk = [], labFlash = null, labPath = null;
async function loadLab() {
  if (lab) { fit(lab.nodes.map(n => [n.lat, n.lon])); return; }
  try { lab = await api("/lab/graph"); } catch (e) { return showErr("Could not load the lab graph: " + e.message); }
  const seen = new Set();
  for (const e of lab.edges) {
    const key = Math.min(e.from, e.to) + "-" + Math.max(e.from, e.to);
    if (seen.has(key)) continue;
    seen.add(key);
    const a = lab.nodes[e.from], b = lab.nodes[e.to];
    L.polyline([[a.lat, a.lon], [b.lat, b.lon]], { color: "#AEB8C6", weight: 2 }).addTo(layers.lab)
      .bindTooltip(`${a.name} – ${b.name}: ${(e.length_m / 1000).toFixed(0)} km, ${(e.time_s / 3600).toFixed(1)} h`, { sticky: true });
  }
  for (const n of lab.nodes) {
    nodeMk[n.id] = L.circleMarker([n.lat, n.lon], { radius: 7, color: "#fff", weight: 2, fillColor: "#8B95A7", fillOpacity: 1 })
      .addTo(layers.lab).bindTooltip(n.name, { permanent: true, direction: "right", opacity: 0.85 });
  }
  const opts = lab.nodes.map(n => `<option value="${n.id}">${n.name}</option>`).join("");
  $("labFrom").innerHTML = opts; $("labTo").innerHTML = opts;
  $("labFrom").value = lab.nodes.find(n => n.name === "Kohat")?.id ?? 0;
  $("labTo").value = lab.nodes.find(n => n.name === "Karachi")?.id ?? 1;
  fit(lab.nodes.map(n => [n.lat, n.lon]));
}
$("labRun").onclick = async () => {
  showErr(null); stopPlay();
  try {
    labRun = await api("/route", { graph: "lab", from: { node: +$("labFrom").value }, to: { node: +$("labTo").value },
      algorithm: $("labAlgo").value, weight: $("labWeight").value, detail: "full" });
  } catch (e) { return showErr(e); }
  $("pseudo").innerHTML = labRun.pseudocode.map((l, i) => `<div data-n="${i + 1}">${String(i + 1).padStart(2)}  ${esc(l)}</div>`).join("");
  gotoEvent(-1);
};
const nameOf = id => lab.nodes[id]?.name ?? id;
const fmtKey = k => ($("labWeight").value === "distance" ? (k / 1000).toFixed(0) + " km" : (k / 3600).toFixed(2) + " h");
function describe(e) {
  const side = e.side ? `[${e.side === "f" ? "forward" : "backward"}] ` : "";
  switch (e.type) {
    case "push": return `${side}push ${nameOf(e.node)} with key ${fmtKey(e.key)}`;
    case "pop": return `${side}pop ${nameOf(e.node)} (smallest key ${fmtKey(e.key)})`;
    case "decrease": return `${side}decrease-key ${nameOf(e.node)} to ${fmtKey(e.key)}`;
    case "settle": return `${side}settle ${nameOf(e.node)}: final distance ${$("labAlgo").value === "bfs" ? e.dist + " hops" : fmtKey(e.dist)}`;
    case "relax": return `${side}check road ${nameOf(e.from)} → ${nameOf(e.to)}: ${e.improved ? "shorter! update" : "no improvement"}`;
    case "enqueue": return `enqueue ${nameOf(e.node)}`;
    case "dequeue": return `dequeue ${nameOf(e.node)}`;
    case "meet": return `searches meet at ${nameOf(e.node)}: best so far ${fmtKey(e.best)}`;
    case "path": return `route: ${e.nodes.map(nameOf).join(" → ")}`;
    case "heap": return `${side}heap now has ${e.items.length} entries`;
    case "line": return `${side}line ${e.n}`;
    default: return JSON.stringify(e);
  }
}
function gotoEvent(i) {
  if (!labRun) return;
  const ev = labRun.events;
  labI = Math.max(-1, Math.min(i, ev.length - 1));
  const settledBy = new Map(), inQueue = new Map(), lastHeap = { f: [], b: [], "": [] };
  let line = 0, current = null, lastAct = null, path = null;
  for (let k = 0; k <= labI; k++) {
    const e = ev[k], side = e.side || "";
    if (e.type === "line") line = e.n;
    else if (e.type === "settle") settledBy.set(e.node, side || "f");
    else if (e.type === "pop") current = e.node;
    else if (e.type === "dequeue") { current = e.node; inQueue.delete(e.node); }
    else if (e.type === "heap") lastHeap[side] = e.items;
    else if (e.type === "enqueue") inQueue.set(e.node, true);
    else if (e.type === "path") path = e.nodes;
    if (e.type !== "line" && e.type !== "heap") lastAct = e;
  }
  const relax = lastAct && lastAct.type === "relax" ? lastAct : null;
  const frontier = new Set([...lastHeap.f, ...lastHeap.b, ...lastHeap[""]].map(x => x[0]));
  for (const id of inQueue.keys()) if (!settledBy.has(id)) frontier.add(id);
  nodeMk.forEach((mk, id) => {
    let c = "#8B95A7";
    if (frontier.has(id)) c = css("--frontier");
    if (settledBy.has(id)) c = settledBy.get(id) === "b" ? "#6A4FC8" : css("--settled");
    if (id === current) c = "#16224A";
    mk.setStyle({ fillColor: c, radius: id === current ? 10 : 7 });
  });
  if (labFlash) { labFlash.remove(); labFlash = null; }
  if (relax) { const a = lab.nodes[relax.from], b = lab.nodes[relax.to]; labFlash = L.polyline([[a.lat, a.lon], [b.lat, b.lon]], { color: relax.improved ? css("--path") : "#5C677D", weight: 5 }).addTo(layers.lab); }
  if (labPath) { labPath.remove(); labPath = null; }
  if (path) labPath = L.polyline(path.map(id => [lab.nodes[id].lat, lab.nodes[id].lon]), { color: css("--path"), weight: 5 }).addTo(layers.lab);
  document.querySelectorAll("#pseudo div").forEach(d => d.classList.toggle("hl", +d.dataset.n === line));
  const rows = [...lastHeap.f.map(x => ["f", ...x]), ...lastHeap.b.map(x => ["b", ...x]), ...lastHeap[""].map(x => ["", ...x])];
  $("heapTable").innerHTML = "<tr><th>i</th><th>node</th><th>key</th></tr>" + rows.map((x, j) => `<tr><td>${x[0] ? x[0] + ":" : ""}${j}</td><td>${nameOf(x[1])}</td><td>${fmtKey(x[2])}</td></tr>`).join("");
  $("labPos").textContent = `event ${labI + 1} / ${ev.length}` + (labRun.events_truncated ? " (truncated)" : "");
  $("labEvent").textContent = labI >= 0 ? describe(ev[labI]) : "press ▶ or ▶| to start";
}
function stopPlay() { clearInterval(labTimer); labTimer = null; $("labPlay").textContent = "▶ Play"; }
$("labFirst").onclick = () => { stopPlay(); gotoEvent(-1); };
$("labLast").onclick = () => { stopPlay(); gotoEvent(1e9); };
$("labBack").onclick = () => { stopPlay(); gotoEvent(labI - 1); };
$("labStep").onclick = () => { stopPlay(); gotoEvent(labI + 1); };
$("labPlay").onclick = () => {
  if (labTimer) return stopPlay();
  $("labPlay").textContent = "⏸ Pause";
  labTimer = setInterval(() => { if (!labRun || labI >= labRun.events.length - 1) return stopPlay(); gotoEvent(labI + 1); }, 1000 / +$("labSpeed").value);
};
$("labSpeed").oninput = () => { if (labTimer) { stopPlay(); $("labPlay").onclick(); } };

// =====================================================================
// Start
// =====================================================================
// The page itself must never scroll (only the panels do); undo any scroll the browser restored.
window.scrollTo(0, 0);
window.addEventListener("scroll", () => window.scrollTo(0, 0));
checkEngine();
scene(["wh"]);
renderWarehouseMarkers(false);
openTab("send");
// A link like http://localhost:8080/ui/#track=PK-123456 opens the tracking view.
if (location.hash.startsWith("#track=")) { track.id = normId(decodeURIComponent(location.hash.slice(7))); $("trkId").value = track.id; openSendSub("track"); }
