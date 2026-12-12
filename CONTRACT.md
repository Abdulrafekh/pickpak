# PickPak API contract

The agreement between the engine (Member A) and the frontend (Member B).
Change it only when both members agree, and log every change at the bottom.

Base URL: `http://localhost:8080` locally; the hosted engine URL in production
(frontend env var `VITE_ENGINE_URL`). All bodies are JSON. CORS is enabled.

Status legend: ✅ implemented in the engine · 🕓 planned (shape agreed, not built yet)

---

## ✅ `GET /health`

```json
{"ok": true, "dataset": "pk-major", "nodes": 123456, "edges": 300000, "lab": "pk-cities"}
```
`lab` is `null` when no Lab-mode graph is loaded.

## ✅ `GET /meta`

```json
{
  "main": {"name": "pk-major", "nodes": 123456, "edges": 300000, "shape_points": 999999,
           "bbox": [min_lat, min_lon, max_lat, max_lon], "max_speed_kmh": 110.0,
           "road_km": 54321.0, "edges_by_class": {"motorway": 1200, "...": 0},
           "built_at": "2026-12-01T10:00:00+00:00", "attribution": "Map data (c) OpenStreetMap contributors, ODbL"},
  "lab": { "...same fields...": "" }
}
```

## ✅ `GET /snap?lat=..&lon=..[&graph=main|lab]`

Nearest point on any road (grid road index); on the Lab graph, nearest junction (KD-tree).
```json
{"node": 4211, "lat": 33.5869, "lon": 71.4414, "distance_m": 12.4, "on_road": true, "edge": 90211, "fraction": 0.37}
```
`lat`/`lon` = the snapped point on the road (where the rider stops). `edge` + `fraction` = which road and how far along
it (0 = its start junction, 1 = its end). `node` = the nearer end junction. `on_road: false` means it snapped to a junction.

## ✅ `POST /route`

Request:
```json
{
  "from": {"lat": 33.5869, "lon": 71.4429},
  "to":   {"lat": 24.8607, "lon": 67.0011},
  "algorithm": "dijkstra",
  "weight": "time",
  "detail": "wave",
  "graph": "main",
  "closed": [1234, 5678],
  "maxWavePoints": 300000,
  "maxEvents": 50000
}
```
| Field | Values | Default |
| --- | --- | --- |
| `from`, `to` | `{"lat","lon"}` (snapped onto the nearest road, partway along it) or `{"node": id}` | required |
| `algorithm` | `bfs`, `dijkstra`, `astar`, `bidijkstra` | `dijkstra` |
| `weight` | `time` (fastest) or `distance` (shortest) | `time` |
| `detail` | `wave` (Map mode) or `full` (Lab mode: every event) | `wave` |
| `graph` | `main` or `lab` | `main` |
| `closed` | forward edge ids of closed roads (frontend keeps this list) | `[]` |
| `maxWavePoints` | cap on wave points sent (min 1000) | 300000 |
| `maxEvents` | cap on events in `full` mode (max 500000) | 50000 |

Response:
```json
{
  "found": true,
  "algorithm": "dijkstra", "graph": "main", "weight": "time",
  "snapped": {"from": {"node": 12, "lat": .., "lon": .., "distance_m": 8.1},
              "to":   {"node": 98, "lat": .., "lon": .., "distance_m": 3.0}},
  "path": {"nodes": [12, 40, 98], "edges": [301, 877], "edge_starts": [0, 14], "coords": [[33.58, 71.44], [33.57, 71.43]]},
  "stats": {"cost": 75612.4, "distance_km": 1423.6, "time_min": 1260.2, "segments": 2,
            "nodes_settled": 182334, "edges_relaxed": 401223, "heap_pushes": 210554,
            "heap_pops": 182334, "decrease_keys": 9876, "engine_ms": 184.3},
  "wave": {"encoding": "base64-float32", "count": 182334, "sent": 182334, "stride": 1, "latlon": "..."},
  "wave_backward": null,
  "events": null
}
```
- `path.coords` includes every shape point: draw it directly as a line. It starts and ends exactly at the
  snapped points (`snapped.from` / `snapped.to`), partway along their roads. Draw a dashed line from each
  click to them so users see where the rider stops.
- `path.nodes` = the junctions crossed; `path.edges` = every road used, including the partial roads at both
  ends. When start and end are on the same road, `path.edges` has just that road and `path.nodes` is empty.
- `path.edge_starts[i]` = index in `path.coords` where road `path.edges[i]` begins. Use it to map a click
  on the drawn route back to a road id (for closing that road: send its id in `closed`).
- `path` is `null` and `found` is `false` when no route exists (not an error).
- `stats.cost` is in the chosen weight: seconds for `time`, metres for `distance`.
  `distance_km` and `time_min` are always the real totals of the returned path.
  For BFS, `cost` is the real time/distance of its fewest-segments route.
- **wave**: settled nodes in settle order, as base64 of float32 pairs `[lat, lon, lat, lon, ...]`.
  Decode: `new Float32Array(Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer)`.
  `count` = true number settled; `sent` = points in the array; `stride` = every k-th point kept when
  `count > maxWavePoints` (the last point is always included).
- `wave_backward` is only set for `bidijkstra` (the search from the target).
- With `detail: "full"`: `wave` and `wave_backward` are `null`, and the response adds
  `events`, `events_truncated` (bool) and `pseudocode` (array of lines; `line` events index it, 1-based).

### Events (`detail: "full"`)

Every event has `type` and `t` (step number, from 0). Bidirectional events also carry `side`: `"f"` or `"b"`.

| `type` | Fields | Meaning |
| --- | --- | --- |
| `line` | `n` | Pseudocode line `n` (1-based) is now running |
| `push` | `node`, `key` (+ `g`, `h` for A*) | Node inserted into the heap |
| `pop` | `node`, `key` | Smallest node removed from the heap |
| `decrease` | `node`, `key` (+ `g`, `h` for A*) | Node's priority lowered inside the heap |
| `heap` | `items`: `[[node, key], ...]` | Whole heap array after a change. Index i's children are 2i+1 and 2i+2: draw the tree from this |
| `settle` | `node`, `dist` | Node's distance is final (BFS: `dist` = hop count) |
| `relax` | `from`, `to`, `edge`, `weight`, `newDist`, `improved` | Edge checked; distance improved or not |
| `enqueue` / `dequeue` | `node` | BFS queue operations |
| `meet` | `node`, `best` | Bidirectional: the two searches found a better meeting point |
| `path` | `nodes` | Final path (last event) |

## ✅ `POST /rider`

Plans a round: the rider leaves the depot (warehouse), visits every stop once, and returns.
Used for pickup rounds (stops = senders) and delivery rounds (stops = receivers).

Request:
```json
{"depot": {"lat": 33.58, "lon": 71.44}, "stops": [{"lat": .., "lon": ..}, {"node": 123}], "weight": "time", "closed": []}
```
1–25 stops. Response (`unit` is `min` for time, `km` for distance; stops are numbered 1..n in request order, 0 = depot):
```json
{
  "unit": "min", "matrix_ms": 0.2, "searches": 5, "nodes_settled": 1234,
  "matrix": [[0, 4.1, ...], ...],
  "nn":     {"order": [2, 1, 3], "cost": 25.3, "ms": 0.01},
  "twoopt": {"order": [2, 3, 1], "cost": 23.0, "ms": 0.01, "swaps": [{"i": 1, "j": 2, "gain": 2.3, "order": [2, 3, 1]}]},
  "exact":  {"order": [3, 2, 1], "cost": 21.9, "ms": 0.05},
  "gap_pct": 5.0, "best": "exact",
  "order": [3, 2, 1],
  "legs": [{"from": 0, "to": 3, "coords": [[..], ..], "distance_km": 4.2, "time_min": 5.1}, ...],
  "totals": {"distance_km": 27.8, "time_min": 22.0},
  "points": [ {snapped depot}, {snapped stop 1}, ... ]
}
```
- `matrix`: travel time/distance table, one one-to-many Dijkstra per point.
- `nn` → `twoopt` → `exact` (Held–Karp, only when ≤ 12 stops, else `null`). `order` / `legs` use the best one.
- `swaps` replays 2-opt: each entry is the round after reversing positions `i..j` of the order.
- Error `unreachable_stop` if some stop can't be reached by road; `too_many_stops` above 25.

## ✅ `GET /lab/graph`

```json
{"name": "pk-cities",
 "nodes": [{"id": 0, "lat": 33.58, "lon": 71.44, "name": "Kohat"}],
 "edges": [{"id": 0, "from": 0, "to": 1, "length_m": 63000.0, "time_s": 3900.0}]}
```
Edges are directed; the lab graph has both directions for every link.

## ✅ `GET /pseudocode?algorithm=dijkstra`

`{"lines": ["for each node v: dist[v] = INF", "..."]}`

## Errors

HTTP 400 with `{"error": "<code>", "message": "<plain words>"}`.
Codes: `bad_request`, `bad_point`, `bad_node`, `outside_bounds`, `bad_algorithm`, `bad_weight`,
`bad_detail`, `bad_graph`, `lab_not_loaded`. HTTP 500 → `{"error": "internal", ...}`.

---

## 🕓 Planned endpoints (shapes from the blueprint, section 8)

- `GET /warehouses`: branches, warehouses, hubs with node ids
- `POST /journey`: `{"from", "to", "weight", "closed"}` → `{"found", "stops": [...], "legs": [{"from", "to", "coords", "distance_km", "time_min"}], "totals"}`
- `POST /mst`: `{"algorithm": "prim" | "kruskal"}` → `{"events", "total_km", "edges"}` with `mst_add`, `mst_skip`, `union` events
- `POST /bench`: timing experiments for the Benchmark Lab

---

## Change log

| Date | Change | Agreed by |
| --- | --- | --- |
| 2026-11-30 | Road closures are sent per request as `closed: [edge ids]`; the `POST/DELETE /closures` endpoints are dropped (stateless engine) | A |
| 2026-12-02 | Added `POST /rider` (round planning: one-to-many Dijkstra table, nearest neighbour, 2-opt, Held–Karp) | A |
| 2026-12-01 | Clicks snap onto the nearest ROAD (not junction); routes start/end partway along roads. `snapped.*` gains `on_road`, `edge`, `fraction`. Closing a road closes both directions | A |
| 2026-12-01 | Added `path.edge_starts` (click on route -> road id, for closures) | A |
| 2026-11-30 | Added: `heap` snapshot event, `meet` event, `pseudocode` in full responses + `GET /pseudocode`, `snapped`, `path.edges`, `stats.cost/segments/decrease_keys`, `wave.sent/stride`, `events_truncated` | A |
