# PickPak — DSA Project Blueprint

Nov 30, 2026 · @Abdulrafe Naseem

## 1. Overview

PickPak is a visual routing lab built on Pakistan's real road network. You click any two points in the country and watch hand-written graph algorithms race across the map in 3D. Then you follow a parcel's whole journey, street by street and city by city, from a sender's door to a receiver's door.

**Context for any AI assistant reading this:** this is a university **Data Structures and Algorithms (DSA)** group project by two students working remotely: Abdulrafe (Member A) and his teammate (Member B). The final presentation is around **Dec 10–12, 2026**. Development starts Dec 1, so there are about 9 working days. The teacher has set no limits on languages or tools; the only requirement is that the result is very solid. The team is building with AI coding tools (Member B uses Antigravity + Gemini) and will study the code afterwards to present it. Code you write should therefore be clean, well commented, and explain *why*, not only *what*.

### The story

PickPak is an imagined courier service that both **picks up** and **delivers**. A rider drives a route at set times. Senders book a time slot, and the rider collects the parcel from their door. The parcel then moves through a hub-and-spoke network:

**sender's door → local branch → city warehouse → inter-city hubs → destination warehouse → destination branch → receiver's door**

The story is the theme. The project itself is about the **graph algorithms and data structures** that make such a service work, and about making them *visible*.

### What the finished project does

- Loads Pakistan's real road network from OpenStreetMap into a graph engine the team wrote in C++
- Finds routes with BFS, Dijkstra, A\* and bidirectional Dijkstra, and animates each search as a glowing wave on a dark 3D map
- Races algorithms side by side, so the audience sees A\* head toward the goal while Dijkstra spreads in every direction
- Shows the data structures working live: the min-heap as a tree, the distance table, the visited set
- Plays a parcel's journey through the fixed warehouses with a camera that follows it
- Plans a rider's daily pickup route (an NP-hard problem) with heuristics, and compares them against an exact algorithm
- Designs the cheapest network connecting all warehouses with Prim and Kruskal
- Proves its own correctness against an independent library and plots measured speed against Big-O theory

### One-line pitch for the presentation

*"We built a routing engine from scratch on Pakistan's real roads, and made every algorithm visible."*

## 2. Locked decisions

These choices are final. Don't reopen them unless something is truly blocked; a team of two with 9 days can't afford to rethink the stack mid-way.

| Topic | Decision | Notes |
| --- | --- | --- |
| Course focus | Pure DSA. No business features (login, payments, real bookings) | An entrepreneurship deck may come later, separately |
| Map data | Real OpenStreetMap data for Pakistan, with a fallback | Goal: street level for all of Pakistan. Decision gate on Day 3 (see section 5) |
| Fallback map | Pakistan major roads nationwide + **Islamabad** at full street level | Islamabad has the best OSM coverage in Pakistan |
| Engine language | **C++17**, written by the team, running as a small HTTP server | The algorithms are the team's own code, not library calls |
| Other languages | TypeScript (frontend), Python (one-time data preparation) | Each language does what it is best at |
| Developer machines | Both **Windows** | All C++ and Python work runs inside **Docker**, so builds are identical |
| Visual style | **Dark neon**: dark map, glowing algorithm waves | Looks best on a projector |
| Hosting | Frontend on **Vercel**; C++ engine on a Docker host (Render, Railway or Fly.io) | Vercel can't run a long-lived C++ server (see section 15) |
| Work split | **Member A (Abdulrafe): data + engine. Member B: frontend + visuals** | Connected through a frozen contract (section 8) |
| Deadline | Presentation around Dec 10–12, 2026 | Feature freeze end of Dec 7 |

## 3. Scope

The project has four tiers. **MUST** is the project: if it isn't done by the end of Day 6, everything else gets dropped. Each item has a test for "done", so nobody argues about it later.

### MUST (done by end of Day 6, Dec 6)

| Feature | Done when… |
| --- | --- |
| Real road graph | The engine loads the Pakistan graph (or the fallback) at startup and logs node and edge counts |
| Click-to-snap | Clicking anywhere on the map snaps to the nearest road junction (KD-tree) in under 5 ms |
| BFS, Dijkstra, A\*, bidirectional Dijkstra | All four return correct paths and a recorded step list; results match NetworkX on 1,000 random pairs |
| Wave animation | The search spreads as a glowing wave on the map; play, pause, step, speed and restart all work |
| Algorithm Race | Two algorithms run side by side on the same start and end, with live counters |
| Data-structure inspector | In Lab mode the min-heap is drawn as a tree, plus the distance table and visited set, all updating each step |
| Parcel Journey | Door → branch → warehouses → destination door, routed by chained Dijkstra, with an animated parcel and camera follow |
| Stats panel | Each run shows nodes settled, edges relaxed, heap pushes and pops, path length (km), travel time (min) and engine time (ms) |

### SHOULD (Days 7–8)

| Feature | Done when… |
| --- | --- |
| Rider Day Planner | Nearest-neighbour + 2-opt route animated (lines visibly untangle); Held–Karp exact answer for ≤ 12 stops; gap % shown |
| Network Designer | Prim and Kruskal animated over the warehouse network; Kruskal shows union-find groups merging |
| Road closure | Clicking a road blocks it, and the current route recalculates instantly |
| Benchmark Lab | Charts of measured engine time against graph size, with the theoretical Big-O curve on top |
| Pseudocode panel | The current line of pseudocode is highlighted in step with the animation |
| Fastest / Shortest toggle | Switches edge weights between travel time and distance |
| Live link | Frontend on Vercel, engine hosted, reachable from any browser |

### COULD (only if ahead of schedule)

- Yen's K-shortest paths: three alternative routes, like Google Maps
- Rider zones by multi-source Dijkstra (each address belongs to its nearest branch)
- Time-slot simulation: senders pick slots, the rider route respects them
- Mobile-friendly layout

### OUT (not in this project)

- Login, accounts, payments, real bookings, live GPS tracking
- A native mobile app
- Live traffic data
- Our own map tiles (we use free basemap styles)

## 4. System architecture

Three parts, each in the language that suits it: a Python pipeline that runs once to build the graph files, a C++ engine that serves routes, and a React app that draws everything. They only talk through files and HTTP, so each member works without waiting for the other.



(Architecture diagram: OpenStreetMap file -> Python data pipeline -> C++ engine <-> React frontend over HTTP; the engine also saves fixtures that the frontend can run from.)

Only the engine runs algorithms; the frontend replays what the engine recorded, from the live API or from fixtures.

### Components

1. **Data pipeline** (`data/`, Python, runs in Docker, once): downloads Pakistan from Geofabrik, keeps drivable roads, builds the graph, writes compact binary files to `data/out/`.
2. **Engine** (`engine/`, C++17, Docker): loads the binary graph into memory at startup and serves an HTTP API on port 8080. All algorithms live here, written by the team. Each algorithm returns its result **plus a recording of its steps**.
3. **Frontend** (`frontend/`, React + TypeScript + Vite): MapLibre GL draws the dark basemap, and deck.gl draws the graph, waves, paths and parcel on the GPU. It calls the engine, then **plays back** the recorded steps as animation.
4. **Fixtures** (`fixtures/`): saved engine responses (JSON and binary). The frontend can run entirely from these with no engine, so Member B is never blocked.

### Data flow for one route request

1. The user clicks two points. The frontend sends their latitude/longitude to the engine.
2. The engine snaps each point to the nearest graph node (KD-tree).
3. The engine runs the chosen algorithm and records every step.
4. The engine returns: the path (as coordinates), stats, and the step recording.
5. The frontend animates the recording frame by frame, then draws the final path.

### Two display modes (this solves the scale problem)

A search across Pakistan can settle **hundreds of thousands** of nodes. You can't show a heap tree with 300,000 entries, and you can't send a JSON event for every single heap operation at that scale. So the app has two modes that share the same engine code:

|  | **Map mode** | **Lab mode** |
| --- | --- | --- |
| Graph | The real Pakistan network (huge) | A small graph: the \~35-city inter-city network, or a small neighbourhood cut from a real city |
| What is recorded | The *order* in which nodes are settled, plus the final path (compact binary arrays) | **Every** event: heap push/pop, edge relaxation, distance update, node settled |
| What is shown | The glowing wave, the final path, counters | Everything in Map mode **plus** the heap tree, distance table, visited set and highlighted pseudocode |
| Purpose | The "wow": real scale, real roads | The "teaching": exactly how the data structures change |

The engine decides the recording level from a `detail` parameter: `"wave"` for Map mode, `"full"` for Lab mode.

## 5. Map data pipeline

The pipeline turns OpenStreetMap's Pakistan file into a routing graph in four steps, all inside Docker, with one command: `docker compose run pipeline`. Member A owns it, and it must be finished or switched to the fallback by the **end of Day 3 (Dec 3)**.

### Source

- **File:** `pakistan-latest.osm.pbf` from Geofabrik's free download server (`download.geofabrik.de`, under Asia → Pakistan). It is updated daily and licensed under the Open Database License (credit "© OpenStreetMap contributors" in the app).
- **Download it once** into `data/raw/`. **Never commit it to Git**: it is large. Add `data/raw/` to `.gitignore`.

### Steps

1. **Filter roads** with `osmium-tool`: keep ways tagged `highway=` motorway, trunk, primary, secondary, tertiary, unclassified, residential, living\_street, and their `_link` variants. Drop footways, paths, tracks, service roads and construction.
2. **Build the graph** with `pyosmium` (streams the file, low memory):
   - A node = an OSM node used by 2+ ways (a junction) or a way's endpoint.
   - An edge = the road between two junctions. Keep its intermediate points as **shape points** so the final path draws along the real curve of the road.
   - Edge length = sum of haversine distances along its shape (metres).
   - Edge travel time = length ÷ speed. Use OSM `maxspeed` when present, otherwise the road-type default below.
   - Respect `oneway=yes` (one direction only) and `oneway=-1` (reverse direction only). Everything else becomes two directed edges.
3. **Clean** the graph: keep only the **largest strongly connected component**, so every node can reach every other. Remove duplicate edges, keeping the shorter one.
4. **Write** binary files to `data/out/<dataset>/` in the format in section 6, plus a small `meta.json` (counts, bounding box, build date).

### Default speeds (km/h) when OSM has no maxspeed

| Road type | Speed |
| --- | --- |
| motorway | 110 |
| trunk | 90 |
| primary | 70 |
| secondary | 55 |
| tertiary | 45 |
| unclassified | 35 |
| residential / living\_street | 25 |
| \*\_link | 40 |

### Datasets the pipeline produces

| Dataset | Contents | Used for |
| --- | --- | --- |
| `pk-full` | All drivable roads in Pakistan (stretch goal) | Map mode, if the Day-3 gate passes |
| `pk-major` | Motorway, trunk, primary, secondary only | Map mode nationwide (fallback, and lighter for hosting) |
| `isb-streets` | All drivable roads inside Islamabad's bounding box | City-level legs of the Parcel Journey (fallback) |
| `pk-cities` | \~35 hand-listed cities as nodes, with highway distances between them taken from `pk-major` | Lab mode, Network Designer |
| `warehouses.json` | Fixed PickPak branches, warehouses and inter-city hubs: name, type, city, lat/lon | Parcel Journey, Network Designer, Rider Planner |

### Day-3 decision gate

At the end of Dec 3, Member A checks `pk-full` against four tests:

1. The build finishes without crashing on his laptop.
2. The engine loads it in under 60 seconds and uses under 2 GB of RAM.
3. A Kohat → Karachi Dijkstra finishes in under 5 seconds.
4. 100 random routes look sensible on the map.

**All four pass:** use `pk-full` everywhere. **Any fails:** switch to `pk-major` + `isb-streets` and **don't look back**. Every feature still works on the fallback.

### Warehouse network (fixed)

At least these cities get a PickPak warehouse: Kohat, Peshawar, Islamabad, Rawalpindi, Lahore, Faisalabad, Multan, Sukkur, Hyderabad, Karachi, Quetta, Gujranwala, Sialkot, Abbottabad, Dera Ismail Khan. Kohat, Islamabad and Lahore also get 2–3 local branches each, so the city legs of a journey are visible. Hubs: Islamabad (north), Lahore (centre), Karachi (south).

## 6. Graph format and engine internals

The graph is stored in **CSR (compressed sparse row)** form: a few flat arrays, no pointers. It loads in seconds, uses little memory and is cache-friendly, and the viva can explain it in two sentences. All files are little-endian binary.

### Files in `data/out/<dataset>/`

| File | Type, length | Meaning |
| --- | --- | --- |
| `nodes.bin` | float32 × 2N | Latitude, longitude of node *i* at index 2i, 2i+1 |
| `offsets.bin` | uint32 × (N+1) | Outgoing edges of node *i* are at indices `offsets[i]` … `offsets[i+1]-1` |
| `targets.bin` | uint32 × E | Destination node of each edge |
| `length_m.bin` | float32 × E | Edge length in metres |
| `time_s.bin` | float32 × E | Edge travel time in seconds |
| `road_class.bin` | uint8 × E | 0 motorway … 7 residential (for colouring and filters) |
| `shape_offsets.bin` | uint32 × (E+1) | Shape points of edge *e* are at `shape_offsets[e]` … `shape_offsets[e+1]-1` |
| `shapes.bin` | float32 × 2S | Intermediate lat/lon points along roads |
| `meta.json` | JSON | N, E, S, bounding box, source date, build time |

The frontend never downloads these files. It only receives what the engine sends back.

### Engine structure (`engine/src/`)

| File | Responsibility |
| --- | --- |
| `graph.hpp/.cpp` | Loads CSR files; neighbour iteration; edge-weight selector (time or distance) |
| `min_heap.hpp` | **Our own** binary min-heap with `push`, `pop`, `decrease_key` and a position index. No `std::priority_queue` |
| `kdtree.hpp/.cpp` | **Our own** 2-D KD-tree over node coordinates for nearest-node snapping |
| `recorder.hpp` | Step recorder. Mode `wave` stores the settle order; mode `full` stores every event (section 8) |
| `algorithms/bfs.cpp` | Breadth-first search (fewest road segments) |
| `algorithms/dijkstra.cpp` | Dijkstra with our min-heap |
| `algorithms/astar.cpp` | A\* with an admissible heuristic (straight-line distance ÷ max speed for time weights) |
| `algorithms/bidijkstra.cpp` | Bidirectional Dijkstra with a correct stopping rule |
| `algorithms/via.cpp` | Chained routing through fixed must-visit stops |
| `algorithms/tsp.cpp` | Nearest-neighbour, 2-opt, Held–Karp |
| `algorithms/mst.cpp` | Prim (with our heap), Kruskal + union-find (path compression + union by rank) |
| `algorithms/yen.cpp` | Yen's K-shortest paths (COULD) |
| `server.cpp` | HTTP routes with **cpp-httplib**, JSON with **nlohmann/json**, CORS headers for the Vercel domain |
| `main.cpp` | Reads `DATASET` and `PORT` from environment variables, loads graph + KD-tree, starts the server |

### Rules for engine code

- C++17, CMake, compiled with `-O2`. Libraries come in by CMake `FetchContent` or as single headers in `engine/third_party/`, so there are no system installs.
- Per-query arrays (`dist`, `parent`, `visited`) are allocated per request, or reused with a **generation counter**, so concurrent requests never share state.
- Unreachable distance = `+infinity`. A missing path returns HTTP 200 with `"found": false`, never a crash.
- Every algorithm comes with a short comment block at the top: what it does, time and space complexity, and why it is correct.

## 7. Algorithms catalogue

Twelve algorithms (two of them optional) and six data structures, each with a clear job in the PickPak story. V = nodes, E = edges, n = stops. This table is also the backbone of the presentation.

### Data structures (all hand-written)

| Structure | Where it's used | Key operations and cost |
| --- | --- | --- |
| Graph (CSR adjacency) | Everything | Neighbours of a node: O(degree); memory O(V + E) |
| Binary min-heap with position index | Dijkstra, A\*, bidirectional, Prim | push / pop O(log V); decrease-key O(log V); peek O(1) |
| KD-tree (2-D) | Snapping a click to the nearest node | Build O(V log V); nearest query about O(log V) |
| Union-find (disjoint set) | Kruskal | find / union nearly O(1) (inverse Ackermann) with path compression + union by rank |
| Hash map | Warehouse ID → node, closed-road set, result cache | O(1) average |
| Queue | BFS | enqueue / dequeue O(1) |

### Algorithms

| # | Algorithm | PickPak job | Time | What the audience sees |
| --- | --- | --- | --- | --- |
| 1 | BFS | Route with the fewest road segments (ignores length) | O(V + E) | An even, ring-shaped wave; the path is often long in km |
| 2 | Dijkstra | Shortest or fastest route | O((V + E) log V) | A wave spreading in every direction, faster along motorways when weighting by time |
| 3 | A\* | Same answer as Dijkstra, faster | Same worst case; far fewer nodes in practice | A narrow beam heading toward the destination |
| 4 | Bidirectional Dijkstra | Same answer, roughly half the search | O((V + E) log V) | Two waves, one from each end, meeting in the middle |
| 5 | Chained Dijkstra (via-points) | Door → branch → warehouses → door | Sum of k Dijkstra runs | The journey drawn leg by leg in different colours |
| 6 | Multi-source Dijkstra (COULD) | Assign every address to its nearest branch (rider zones) | O((V + E) log V) | The city splits into coloured zones |
| 7 | Nearest-neighbour | First rider route through n pickups | O(n²) | A greedy, tangled route |
| 8 | 2-opt | Improve the rider route | O(n²) per pass | Crossing lines untangle, one swap at a time |
| 9 | Held–Karp DP | Exact best rider route (n ≤ 12) | O(n² · 2ⁿ) | The optimal route, and a chart of its run time exploding |
| 10 | Prim | Cheapest network joining all warehouses | O(E log V) | The tree grows outward from one city |
| 11 | Kruskal | Same network, a different way | O(E log E) | Edges added cheapest-first; coloured groups merge |
| 12 | Yen's K-shortest (COULD) | Three alternative routes, like Google Maps | O(K · V · (E + V log V)) | Up to 3 alternative routes in different shades |

### Correctness notes the code must follow

- **Dijkstra / A\*:** skip a popped node that is already settled (lazy deletion), or use decrease-key. Never relax from a settled node twice.
- **A\* heuristic:** must never overestimate. For distance weights use straight-line (haversine) distance. For time weights use straight-line distance ÷ the **highest speed anywhere in the graph**. With that, A\* returns exactly the same cost as Dijkstra, and the tests check this.
- **Bidirectional:** forward search on the graph, backward search on the **reverse graph** (build reverse CSR at load time). Stop when the smallest key in the forward heap + the smallest key in the backward heap ≥ the best meeting cost found so far.
- **Via-points:** the order of stops is fixed by the warehouse network. Run Dijkstra (or A\*) for each consecutive pair and join the legs. If any leg is unreachable, report which leg.
- **Rider route:** build an n × n travel-time matrix with one Dijkstra from each stop, then run nearest-neighbour, then 2-opt until no swap improves the route. Run Held–Karp only when n ≤ 12. Report `heuristic cost / optimal cost − 1` as the gap %.
- **Kruskal / Prim:** run on the warehouse network, where edge weight = road distance between warehouses (from Dijkstra on the road graph).

### Why NP-hard matters (presentation point)

The rider route is the Travelling Salesman Problem. No known algorithm solves it exactly in polynomial time. Held–Karp is exact but exponential: 12 stops is about 600,000 states, while 25 stops would be over 20 billion. Real courier software therefore uses heuristics like nearest-neighbour and 2-opt. The Rider Planner shows this trade-off live.

## 8. API and step-event contract

This section is the **contract** between Member A and Member B. Copy it into `CONTRACT.md` at the root of the repo on Day 1. After that, change it only when both members agree, and record each change at the bottom of the file. Base URL: `http://localhost:8080` locally, the hosted engine URL in production (an environment variable `VITE_ENGINE_URL` in the frontend).

### Endpoints

| Method + path | Purpose |
| --- | --- |
| `GET /health` | `{"ok":true,"dataset":"pk-major","nodes":N,"edges":E}` |
| `GET /meta` | Bounding box, counts, dataset name, OSM date |
| `GET /warehouses` | List of branches, warehouses and hubs, with node ids |
| `GET /snap?lat=&lon=` | Nearest node: `{"node":123,"lat":..,"lon":..,"distance_m":..}` |
| `POST /route` | One shortest-path query (below) |
| `POST /journey` | Parcel Journey through warehouses (chained) |
| `POST /rider` | Rider Day Planner (NN, 2-opt, Held–Karp) |
| `POST /mst` | Prim or Kruskal over the warehouse network |
| `POST /closures` | `{"edges":[...]}`: set the closed roads for this session; `DELETE /closures` clears them |
| `GET /lab/graph` | The small Lab-mode graph: nodes (id, name, lat, lon) and edges (from, to, weight) |
| `POST /bench` | Runs timing experiments; returns sizes and times for the Benchmark Lab |

### `POST /route` request

```json
{
  "from": {"lat": 33.5869, "lon": 71.4429},
  "to":   {"lat": 24.8607, "lon": 67.0011},
  "algorithm": "dijkstra",
  "weight": "time",
  "detail": "wave",
  "graph": "main",
  "maxWavePoints": 300000
}
```

- `algorithm` is one of `bfs`, `dijkstra`, `astar`, `bidijkstra`. `weight` is `time` or `distance`. `detail` is `wave` or `full`. `graph` is `main` or `lab`.
- `from` and `to` may be `{"node": 123}` instead of coordinates.

### `POST /route` response

```json
{
  "found": true,
  "algorithm": "dijkstra",
  "path": {"nodes": [12, 98, 455], "coords": [[33.58, 71.44], [33.57, 71.43]]},
  "stats": {
    "distance_km": 1423.6, "time_min": 1260.2,
    "nodes_settled": 182334, "edges_relaxed": 401223,
    "heap_pushes": 210554, "heap_pops": 210554, "engine_ms": 184.3
  },
  "wave": {"encoding": "base64-float32", "count": 182334, "latlon": "..."},
  "wave_backward": null,
  "events": null
}
```

- `path.coords` already includes the road shape points, so the frontend draws it directly.
- `wave.latlon` holds the settled nodes **in settle order** as base64 float32 pairs (lat, lon). The frontend decodes it into a `Float32Array`. If there are more points than `maxWavePoints`, the engine keeps every k-th one, and the counts still report the true numbers.
- For `bidijkstra`, `wave` is the forward search and `wave_backward` the backward one.
- With `detail: "full"`, `events` holds the event list below and `wave` is null.

### Event types (Lab mode, `detail: "full"`)

Each event is a small JSON object. `t` is the step number. The frontend replays them in order.

| `type` | Fields | Meaning | Visual |
| --- | --- | --- | --- |
| `push` | `node`, `key` | Node inserted into the heap with priority `key` | Node turns amber; new heap-tree node bubbles up |
| `pop` | `node`, `key` | Smallest node removed from the heap | Heap root removed and sifted down |
| `settle` | `node`, `dist` | Node's shortest distance is final | Node turns blue (finalised) |
| `relax` | `from`, `to`, `weight`, `newDist`, `improved` | Edge checked; distance improved or not | Edge flashes; green if improved, grey if not |
| `decrease` | `node`, `key` | Priority lowered inside the heap | Heap node moves up |
| `enqueue` / `dequeue` | `node` | BFS queue operations | Queue strip updates |
| `line` | `n` | Pseudocode line now running | Line highlighted |
| `path` | `nodes` | Final path | Bright green path drawn |
| `swap` | `i`, `j`, `gain` | 2-opt reversed the segment i..j | Route redraws, segment flashes |
| `mst_add` / `mst_skip` | `from`, `to`, `weight` | Edge accepted into / rejected from the tree | Edge glows / fades |
| `union` | `a`, `b`, `root` | Union-find merged two groups | Both groups take one colour |

### `POST /journey`

Request: `{"from": {...}, "to": {...}, "weight": "time"}`. The engine picks the nearest branch to each address, then the fixed chain of warehouses and hubs between the two cities.

Response: `{"found": true, "stops": [{"name":"Kohat Branch 1","type":"branch","node":..}, ...], "legs": [{"from":0,"to":1,"coords":[...],"distance_km":..,"time_min":..}, ...], "totals": {...}}`

### `POST /rider`

Request: `{"depot": {"node": 1}, "stops": [{"node": 5, "slot": "10-12"}, ...], "exact": true}` (at most 12 stops when `exact` is true).

Response: `{"matrix_ms": .., "nn": {"order": [...], "cost_min": .., "ms": ..}, "twoopt": {"order": [...], "cost_min": .., "ms": .., "swaps": [ {"i":..,"j":..,"gain":..} ]}, "exact": {"order": [...], "cost_min": .., "ms": ..}, "gap_pct": 3.8, "legs": [...]}`

### `POST /mst`

Request: `{"algorithm": "kruskal"}` or `"prim"`. Response: the full `events` list plus `{"total_km": .., "edges": [...]}`.

### Errors

HTTP 400 with `{"error": "<code>", "message": "<plain words>"}` for bad input, for example `too_many_stops` or `outside_bounds`. A route with no path is **not** an error: it returns `found: false`.

## 9. Frontend spec

One single-page app with a fixed top bar and six screens, all sharing one full-screen map and one playback system. Member B owns all of it.

### Layout (every screen)

- **Top bar:** PickPak logo (left), screen tabs (centre), dataset badge + engine status dot (right: green connected, amber loading, red offline).
- **Map:** fills the window behind everything. Dark basemap, the road network drawn faintly by road class.
- **Left panel** (glass card, \~360 px wide): inputs and controls for the current screen.
- **Right panel** (glass card, \~380 px wide): stats, data-structure inspector, pseudocode.
- **Bottom bar:** playback controls: restart, step back, play/pause, step forward, speed (0.25× to 16×), and a scrubber showing progress through the steps.

### Screens

**0. Intro (landing).** A full-screen dark map of Pakistan with the warehouse network pulsing gently. The title "PickPak: routing Pakistan, one algorithm at a time" and a button "Enter the lab". A sample wave loops in the background.

**1. Route Finder.** Click to set start (cyan pin) and end (magenta pin), or pick a city from a dropdown. Choose an algorithm and Fastest / Shortest. Press Run: the wave animates, then the path glows. The right panel shows the stats and, in Lab mode, the heap tree, distance table and pseudocode. A switch flips between Map mode and Lab mode.

**2. Algorithm Race.** The map splits into two synced panes (same camera). Pick two algorithms, press Race, and both play at the same speed. Big live counters (nodes settled, ms) under each pane. When both finish, a result card: "A\* explored 7.4× fewer nodes and found the same route." (Numbers are from the actual run.)

**3. Parcel Journey.** Pick a sender (e.g. a Kohat street) and receiver (e.g. a Lahore street). The journey draws leg by leg, each leg in its own colour. A glowing parcel icon travels along it while the camera flies to follow (MapLibre `flyTo` / `easeTo`, tilted 45°). A timeline under the map lists each stop, with ETA and distance; the current stop is highlighted.

**4. Rider Day Planner.** One city zoomed in. Click to drop 5–12 pickup pins (or press "Random 10"), each with a time slot. Run: nearest-neighbour draws its route, then 2-opt untangles it swap by swap, then the Held–Karp optimum appears as a dashed outline. A chart shows cost and time for all three, plus the gap %. A second chart plots Held–Karp time against n, rising steeply.

**5. Network Designer.** The \~35-city warehouse network. Choose Prim or Kruskal. Prim grows one tree from a chosen city. Kruskal adds edges cheapest-first, and each union-find group has its own colour until all merge into one. Shows total km at the end.

**6. Benchmark Lab.** Charts from `POST /bench`: run time against graph size for each algorithm, with the theoretical curve dashed on top; nodes explored by Dijkstra vs A\* vs bidirectional on the same 100 random routes; the correctness badge "1,000 / 1,000 routes match NetworkX".

### Interactions everywhere

- **Road closure** (SHOULD): hold Shift and click a road to close it. It turns red with a dashed line, and the current route re-runs automatically.
- **Keyboard:** Space play/pause, ←/→ step, R restart, 1–6 switch screens.
- **Tooltips** on every stat explain it in one line, for example "Heap pops: how many times we removed the closest unsettled node".

### How the wave animation must work (performance-critical)

- Decode `wave.latlon` once into a `Float32Array`. Give each point its index as a "settle time" attribute.
- Draw all points in one deck.gl `ScatterplotLayer` with the **`DataFilterExtension`**, filtering on settle time ≤ current step. Animation then means changing **one number per frame**, and the GPU does the rest. This keeps 300,000 points smooth.
- Newest points (the last \~2% before the current step) render larger and brighter, to look like a glowing frontier. Older points fade to a dim trail.
- The `requestAnimationFrame` loop advances the step by `speed × pointsPerSecond × dt`. Default: the whole wave plays in about 6 seconds at 1×.
- Lab mode replays `events` instead, one per tick, at a slower default (about 4 events per second at 1×).

## 10. Design system: dark neon

The look: near-black map, quiet grey roads, and algorithms that glow. Colour always means the same thing on every screen, so the audience learns it once. Glow is reserved for the algorithm; everything else stays calm.

### Colour tokens (put these in `frontend/src/theme.ts` and Tailwind config)

| Token | Hex | Meaning (never reuse for anything else) |
| --- | --- | --- |
| `bg` | #07090F | App background |
| `panel` | #0E1320 at 72% opacity + 16 px backdrop blur | Glass panels |
| `panelBorder` | #1E2A44 | Panel and card borders |
| `text` | #E6EDF7 | Main text |
| `textMuted` | #8A97B1 | Labels, secondary text |
| `road` | #2A3550 | Road network (motorways slightly brighter, #3B4A6E) |
| `start` | #22D3EE (cyan) | Start pin, forward search wave |
| `end` | #F472B6 (magenta) | End pin, backward search wave |
| `frontier` | #FBBF24 (amber) | Nodes in the heap / queue right now |
| `settled` | #3B82F6 (blue) | Finalised nodes (trail) |
| `path` | #39FF88 (neon green) | The final route |
| `closed` | #EF4444 (red) | Closed roads, errors |
| `warehouse` | #A78BFA (violet) | Warehouses, hubs, branches |
| Journey legs | cyan → violet → amber → magenta | Each leg of the Parcel Journey in order |

### Basemap

Use a free dark vector style in MapLibre, for example CARTO "Dark Matter" (`https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json`), or MapTiler "Dataviz Dark" with a free API key. Check the provider's current usage terms. Turn the basemap's own road labels down so our graph and waves stand out. Show the attribution "© OpenStreetMap contributors" and the basemap provider's credit at the bottom-right.

### Typography

- **Inter** for the interface (600 for headings, 400 body). **JetBrains Mono** for numbers, stats, pseudocode and the heap tree.
- Sizes: 28 page titles, 18 panel titles, 14 body, 12 labels. Counters in the Race screen: 40, monospace.

### Glow and motion

- Glow = the same colour at 2–3 sizes with falling opacity (deck.gl: draw a wider, faint layer under the sharp one). For SVG/HTML elements use `drop-shadow` filters. Don't put glow on panels or text.
- The path draws itself with a moving dash (deck.gl `PathLayer` + a `TripsLayer`-style trail) over about 1.2 s after the wave ends.
- Panels slide in with Framer Motion (200 ms, ease-out). No bouncing, no spinning.
- Heap tree: nodes move between positions over 250 ms, so the audience sees sift-up and sift-down.
- Respect `prefers-reduced-motion`: jump straight to the final state.

### Components

Use **shadcn/ui** (Radix-based) for buttons, tabs, sliders, selects, tooltips and dialogs, restyled with the tokens above. Use **lucide-react** icons. Panel corners 16 px, button corners 10 px, spacing on an 8 px grid.

### Projector check

On Day 8, connect a laptop to a projector or big TV and test: dim blues can disappear on projectors. If they do, raise `settled` brightness and road contrast.

## 11. Tech stack and dev environment (Windows)

Both laptops run Windows, so all C++ and Python work runs on Linux: inside **WSL2** for fast day-to-day work, and inside **Docker** for builds that must match production exactly. Only the frontend runs natively on Windows. This removes the classic "it compiles on my laptop but not yours" problem.

### Full stack

| Layer | Tools |
| --- | --- |
| Frontend | React 18+, TypeScript, Vite, MapLibre GL JS, deck.gl (with `@deck.gl/mapbox` overlay for MapLibre), Tailwind CSS, shadcn/ui, Framer Motion, Zustand (state), TanStack Query (API calls), Recharts (charts), lucide-react (icons) |
| Engine | C++17, CMake, cpp-httplib (HTTP server, single header), nlohmann/json, Catch2 (tests), g++ on Linux |
| Data pipeline | Python 3.11+, osmium-tool, pyosmium, numpy |
| Verification | Python NetworkX script comparing engine results on random pairs |
| Infra | Docker + docker compose, GitHub (repo, Issues, Projects board, Actions), Vercel (frontend), Render / Railway / Fly.io (engine) |

Use the latest stable versions on Day 1 and **pin them** (`package-lock.json`, exact versions in CMake `FetchContent`). Don't upgrade anything during the 9 days.

### One-time setup (both members, Day 0 evening or Day 1 morning)

1. Install **Git for Windows**, **Node.js LTS**, **Docker Desktop** (WSL2 backend enabled) and VS Code or Antigravity.
2. Member A also installs **WSL2 with Ubuntu** (`wsl --install`), then inside Ubuntu: `sudo apt install build-essential cmake git python3-pip osmium-tool` and `pip install osmium numpy networkx`.
3. Clone the repo. Member A clones **inside the WSL2 file system** (e.g. `~/pickpak`), not under `C:\`, because builds there are much faster.
4. Check: `docker run hello-world` works; `node -v` prints a version.

### Running things

| What | Command | Who |
| --- | --- | --- |
| Build the graph | `docker compose run --rm pipeline` (or `python data/build.py` in WSL2) | A |
| Engine, fast dev loop | In WSL2: `cmake -S engine -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build -j && ./build/pickpak-engine` | A |
| Engine, production-identical | `docker compose up engine` (port 8080) | A and B |
| Engine tests | `ctest --test-dir build` | A |
| Frontend | `cd frontend && npm install && npm run dev` (port 5173) | B |
| Frontend without engine | `VITE_USE_FIXTURES=true npm run dev` (reads `fixtures/`) | B |

### `docker-compose.yml` services

- `engine`: built from `engine/Dockerfile` (multi-stage: compile in a GCC image, run in a slim Debian image). Mounts `data/out` read-only. Env: `DATASET=pk-major`, `PORT=8080`, `CORS_ORIGIN=http://localhost:5173`.
- `pipeline`: built from `data/Dockerfile` (Python + osmium-tool). Mounts `data/`.

### Built graph files: sharing without Git

The `data/raw/` and `data/out/` folders are in `.gitignore`. After each successful build, Member A uploads the `data/out/<dataset>.zip` files as assets on a **GitHub Release** named `data-v1`, `data-v2`, and so on. `scripts/fetch-data.ps1` (Windows) and `scripts/fetch-data.sh` download the latest release into `data/out/`. Member B only needs this when testing against the real engine.

## 12. Repo structure and remote collaboration

One GitHub repo, split by folder ownership, so the two members almost never edit the same file. The contract plus saved fixtures let both work in parallel from different homes, and one 15-minute call a day keeps them in sync.

### Folder tree

```
pickpak/
├── CONTRACT.md            # API + events (section 8). Both. Change only together.
├── README.md              # Setup + run commands (section 11)
├── docker-compose.yml
├── data/                  # Member A
│   ├── Dockerfile
│   ├── build.py           # OSM → CSR binary files
│   ├── cities.json        # ~35 cities for the lab graph
│   ├── warehouses.json    # fixed PickPak network
│   ├── raw/               # (gitignored) pakistan-latest.osm.pbf
│   └── out/               # (gitignored) built datasets
├── engine/                # Member A
│   ├── CMakeLists.txt
│   ├── Dockerfile
│   ├── src/               # see section 6
│   ├── tests/             # Catch2 unit tests
│   └── third_party/
├── verify/                # Member A: NetworkX comparison + benchmarks
├── fixtures/              # Member A creates, Member B uses
│   ├── route_dijkstra_wave.json
│   ├── route_astar_wave.json
│   ├── route_lab_full.json
│   ├── journey.json
│   ├── rider.json
│   └── mst_kruskal.json
├── frontend/              # Member B
│   └── src/
│       ├── api/           # typed client; switches engine ↔ fixtures
│       ├── map/           # MapLibre + deck.gl layers
│       ├── playback/      # the step player (shared by all screens)
│       ├── inspector/     # heap tree, distance table, pseudocode
│       ├── screens/       # Intro, RouteFinder, Race, Journey, Rider, Network, Bench
│       └── theme.ts
├── docs/                  # report, slides, diagrams
└── scripts/               # fetch-data, helpers
```

### How the fixtures unblock Member B

1. **Day 1:** Member A hand-writes small fake fixtures in the exact contract format (a 20-node wave, a 3-leg journey), so Member B can start in hour one.
2. **Day 2 onwards:** whenever an algorithm works, Member A saves a real engine response into `fixtures/` and pushes it.
3. Member B's API client reads fixtures when `VITE_USE_FIXTURES=true`, and the real engine otherwise. Flipping one variable connects them on Day 4.

### Git workflow

- `main` must always run. Work happens on short branches: `a/dijkstra`, `b/race-screen`.
- Merge to `main` through a pull request at least once a day. The other member doesn't have to review in depth, but takes a quick look at every PR touching `CONTRACT.md`.
- Commit messages: `engine: add bidirectional dijkstra`, `frontend: heap tree animation`, `contract: add mst events`.
- **Push every evening**, even half-finished work (on the branch).
- GitHub Actions on every push: build the engine, run its tests, run `npm run build` for the frontend. A red build gets fixed first.

### Communication

- **Daily call, 15 minutes, fixed time** (e.g. 10 pm on Google Meet): what I finished, what I'm doing tomorrow, what's blocking me. Share the screen and show it running.
- **GitHub Projects board** with columns To do / Doing / Done. One issue per task in section 13, labelled `A` or `B` and `MUST` / `SHOULD` / `COULD`.
- **WhatsApp** for quick questions. Anything decided there that changes the contract is copied into `CONTRACT.md` the same day.
- **Stuck for more than 45 minutes?** Message the other member. Stuck for more than 2 hours? Bring it to the call, or cut the feature.

### Working with AI coding tools

- Give the AI **this whole document** at the start of every new session, plus the current `CONTRACT.md`.
- Ask for one module at a time, with tests. Never let it change files in the other member's folder.
- After each generated piece, ask the AI to explain it in plain words and add that explanation as a comment. You'll need it in the viva.

## 13. Day-by-day plan

Nine working days, Nov 30 evening to Dec 9, with four checkpoints: **data gate Dec 3, Route Finder end to end Dec 4, all of MUST + live link Dec 6, feature freeze Dec 7**. Dec 8–9 are for fixing, the report and rehearsal only. Presentation Dec 10–12.

| Day | Member A: data + engine | Member B: frontend + visuals | Checkpoint |
| --- | --- | --- | --- |
| **0** Sun Nov 30 (evening) | Install tools (section 11). Create the GitHub repo + folder tree. Paste section 8 into `CONTRACT.md`. Start downloading the Pakistan `.osm.pbf` | Install tools. Clone the repo. Read this whole document | Both can run `docker run hello-world` |
| **1** Mon Dec 1 | Pipeline: filter roads, build `pk-major` and `isb-streets`. Write `cities.json` and `warehouses.json`. Hand-write fake fixtures in contract format | Vite + React + TS + Tailwind + shadcn setup. Dark MapLibre basemap + deck.gl overlay. Top bar, glass panels, bottom bar layout. API client with fixture switch | Map on screen; first graph files built |
| **2** Tue Dec 2 | Engine: CMake, CSR loader, **own min-heap** + tests, **KD-tree** + `/snap`, Dijkstra + wave recorder, `/route`, `/health`, Dockerfile. Start the `pk-full` build in the background | Playback system: Zustand store, animation loop, play/pause/step/speed/scrubber. Wave layer (DataFilterExtension), glowing frontier, path draw-in | First real Dijkstra response saved as a fixture |
| **3** Wed Dec 3 | A\*, BFS, bidirectional Dijkstra (+ reverse CSR). NetworkX check script. **Run the Day-3 gate on `pk-full`** and decide. Save real fixtures for all four algorithms | Route Finder screen on fixtures: pins, city dropdown, algorithm + Fastest/Shortest selectors, stats panel | **Data gate decided** |
| **4** Thu Dec 4 | Full-detail recorder (Lab mode events), `/lab/graph`, `/journey` (chained Dijkstra), CORS. GitHub Actions build + tests | Switch to the live engine. Lab mode: heap tree, distance table, pseudocode panel. Algorithm Race split view | **Route Finder end to end, live engine** |
| **5** Fri Dec 5 | Journey stitching: address → nearest branch → warehouses → branch → address. `/mst` (Prim, Kruskal, union-find) on the warehouse network | Parcel Journey screen: coloured legs, parcel icon, camera follow, stop timeline | Kohat → Lahore journey plays |
| **6** Sat Dec 6 | `/rider`: travel-time matrix, nearest-neighbour, 2-opt with swap log, Held–Karp. **Deploy the engine** to the host | Network Designer screen. **Deploy the frontend** to Vercel. Intro screen | **All MUST done + live link works** |
| **7** Sun Dec 7 | `/closures`, `/bench`. Run the 1,000-route verification. Speed tuning | Rider Day Planner screen (untangling animation + charts). Benchmark Lab screen. Road-closure UI | **Feature freeze at night** |
| **8** Mon Dec 8 | Bug fixes only. Write report sections: data, engine, algorithms, complexity, verification | Bug fixes and polish only. Projector check. Write report sections: interface, visual design. Build the slides | Report draft + slides done |
| **9** Tue Dec 9 | Rehearse the demo 3 times together. **Record a backup demo video.** Final deploy, tag `v1.0` | Same | Ready to present |

### If you fall behind

- **Dec 3, data gate fails:** switch to the fallback datasets immediately. No more time on `pk-full`.
- **Dec 4 evening, Route Finder not working end to end:** drop all COULD items and the Network Designer.
- **Dec 6 evening, MUST not done:** drop the Rider Planner's Held–Karp chart and the Benchmark Lab; use Dec 7 to finish MUST.
- **Anything still broken on Dec 8:** hide it from the menu. A missing screen is better than a crash on stage.

## 14. Testing and verification

Every algorithm is checked against a simpler, obviously-correct version (an *oracle*), and the whole engine is checked against NetworkX. "1,000 out of 1,000 routes match" is a powerful sentence in a presentation, and it catches bugs early.

### Unit tests (Catch2, `engine/tests/`)

| Test | How |
| --- | --- |
| Min-heap | 100,000 random push / pop / decrease-key operations, compared against `std::priority_queue` (allowed as a *test* oracle). Heap property checked after every operation |
| KD-tree | 10,000 random points; nearest neighbour must equal brute-force search |
| Dijkstra | Random graphs of 50–200 nodes; distances must equal Bellman–Ford |
| A\*, bidirectional | Same random graphs and 500 random pairs on the real graph; path cost must equal Dijkstra's to within 0.001 |
| BFS | Hop count must equal Dijkstra with all weights set to 1 |
| Held–Karp | n ≤ 8: equals trying every permutation |
| 2-opt | Never worse than nearest-neighbour; result is always a valid tour visiting each stop once |
| Kruskal / Prim | Both give the same total weight; the tree has V − 1 edges and no cycle |
| Union-find | Random unions; `find` agrees with a naive labelling |
| Recorder | Number of `settle` events = `nodes_settled`; last `path` event equals the returned path |

### Whole-engine verification (`verify/check_networkx.py`)

1. Load the same dataset into NetworkX (from the binary files).
2. Pick 1,000 random node pairs with a fixed random seed.
3. Call the engine's `/route` with Dijkstra, A\* and bidirectional for each pair.
4. Compare against `networkx.dijkstra_path_length`. Pass if all costs agree to within 0.1%.
5. Write `verify/report.json`. The Benchmark Lab reads it for the correctness badge.

### Performance targets (on `pk-major`, laptop)

| Operation | Target |
| --- | --- |
| Engine startup (load + KD-tree build) | < 10 s |
| `/snap` | < 5 ms |
| Dijkstra, Kohat → Karachi | < 1 s |
| A\* same route | noticeably fewer settled nodes than Dijkstra |
| Frontend wave animation | 60 fps with 300,000 points on a mid-range laptop |

### Demo checklist (run on Dec 8 and Dec 9)

- [ ] Live link opens; engine status dot is green within 60 s
- [ ] Route Finder: all four algorithms on Kohat → Karachi
- [ ] Lab mode: heap tree animates on the 35-city graph
- [ ] Race: Dijkstra vs A\* finishes; result card shows correct numbers
- [ ] Parcel Journey: Kohat street → Lahore street, camera follows
- [ ] Rider Planner: 10 random stops, 2-opt untangles, gap % shown
- [ ] Network Designer: Kruskal groups merge into one
- [ ] Road closure re-routes
- [ ] Backup video plays offline

## 15. Deployment

Yes, Vercel works, but only for the **frontend**. The C++ engine has to live on a host that runs a Docker container all the time. Vercel's serverless functions are short-lived, and the engine needs to keep a large graph loaded in memory between requests. So the live setup is: frontend on Vercel, engine on Render, Railway or Fly.io, and they talk over HTTPS.

### Frontend on Vercel

1. Import the GitHub repo in Vercel. Set **Root Directory** to `frontend`.
2. Framework preset: Vite. Build command: `npm run build`. Output: `dist`.
3. Environment variable: `VITE_ENGINE_URL=https://<engine-host-url>`.
4. Every push to `main` redeploys automatically. Pull requests get preview links, which are useful for showing each other work.

### Engine on a Docker host

1. Create a web service from `engine/Dockerfile` (Render: "New Web Service → Docker").
2. The Dockerfile downloads the dataset from the GitHub Release during the build (`ARG DATA_URL`), so the image contains the graph.
3. Environment variables: `DATASET=pk-major`, `PORT` (the host sets it), `CORS_ORIGIN=https://<your-app>.vercel.app`.
4. Health check path: `/health`.

### Memory and sleeping: plan for them

- Free tiers usually have little RAM (often around 512 MB) and **sleep after some idle time**, so the first request after a pause can take 30–60 seconds. Check the host's current limits on Day 6.
- Therefore the **hosted** engine serves `pk-major` + `isb-streets` (light). The **laptop** runs `pk-full` if the Day-3 gate passed. The frontend shows which dataset it is connected to in the top bar.
- **On presentation day:** open the live link 10 minutes before to wake the engine. Keep the laptop engine running as plan B (`docker compose up engine`, frontend pointed at `localhost`), and the recorded video as plan C.

### Attribution

The app footer shows "Map data © OpenStreetMap contributors", as the Open Database License requires, plus the basemap provider's credit.

## 16. Risks and fallbacks

The biggest risk is the full-Pakistan street data, not the algorithms. Every risk below has a fallback decided in advance, so nobody has to think under pressure.

| Risk | Likelihood | Early sign | Fallback |
| --- | --- | --- | --- |
| `pk-full` too big or slow (memory, load time, build crashes) | High | Build runs over 1 hour, or the engine uses over 2 GB RAM | Day-3 gate → `pk-major` + `isb-streets` |
| OSM data gaps (missing roads, disconnected islands, wrong one-ways) | Medium | Odd detours in the 100-route visual check | Keep the largest connected component; pick demo routes that look right; mention it honestly as a data limitation |
| C++ build breaks on one laptop | Medium | "Works for me" messages | Always build through Docker; Member B only ever runs the Docker image |
| Wave animation stutters | Medium | Below 30 fps on Member B's laptop | Lower `maxWavePoints` to 100,000; turn off the glow underlayer |
| Contract drift (engine and frontend disagree) | Medium | Frontend shows empty or NaN values | One `CONTRACT.md`; fixtures generated from the real engine; TypeScript types written from the contract on Day 1 |
| Hosted engine asleep or out of memory on demo day | Medium | Slow first request; crashes on big routes | Wake it 10 minutes early; laptop engine as plan B; video as plan C |
| AI-generated code nobody understands | High | Can't answer "why" in the daily call | Each member explains one algorithm to the other every call; Day 8 teach-back |
| Scope creep | High | New ideas after Dec 4 | Write them in a "Later" issue; touch nothing outside this document before the freeze |
| One member gets sick or unavailable | Low | Missed daily call | Fixtures + contract let the other member continue alone; MUST tier is sized for that |

## 17. Presentation outline

About 15 minutes, built around a live demo: show first, explain second. Each member presents the half they built, and both must be able to answer questions on either half.

1. **Hook (1 min):** open the live app. Click Kohat, click Karachi, press Race. Let the two waves play in silence for 6 seconds.
2. **The problem (1 min):** courier pickup and delivery is a graph problem. Show the hub-and-spoke chain from section 1.
3. **The data (1.5 min):** real OpenStreetMap roads → our pipeline → a CSR graph. Show node and edge counts. Explain CSR in two sentences.
4. **Data structures (2 min):** Lab mode. Step through Dijkstra slowly while the heap tree sifts up and down. Show the KD-tree snapping a click.
5. **Shortest paths (2.5 min):** BFS vs Dijkstra vs A\* vs bidirectional. Show the nodes explored by each. Explain why A\*'s heuristic keeps answers exact.
6. **The parcel journey (1.5 min):** Kohat street → Lahore street through warehouses (chained Dijkstra), camera following.
7. **NP-hard (2 min):** Rider Planner. 2-opt untangles the route; Held–Karp proves the optimum; the run-time chart shows why industry uses heuristics.
8. **Network design (1 min):** Kruskal merging groups with union-find.
9. **Proof (1 min):** Benchmark Lab: measured time vs Big-O curves; "1,000 / 1,000 routes match NetworkX".
10. **Limits and next steps (1 min):** no live traffic, OSM data gaps, heuristics aren't optimal; next: contraction hierarchies, live traffic weights, a real courier pilot.
11. **Questions.**

### Report structure (`docs/report`)

Title and team · Abstract · Problem statement · System architecture · Data pipeline · Data structures (with complexity) · Algorithms (one section each: idea, pseudocode, complexity, screenshot) · Verification and benchmarks · Interface · Limitations · Future work · References.

## 18. Using this document with Gemini / Antigravity

Give the AI the **whole document** at the start of every new session, then one focused task. AI tools do much better with one module and clear "done when" tests than with "build the app". Export this doc as Markdown and save it in the repo as `docs/BLUEPRINT.md`, so the AI can read it from the project.

### Session-start prompt (paste first, every time)

```
You are helping build PickPak, a DSA university project. The full blueprint is in docs/BLUEPRINT.md and the API contract in CONTRACT.md. Read both completely before writing code. Rules: follow the contract exactly; only edit files inside frontend/ (Member B) or data/, engine/, verify/ (Member A); write clean, commented code that explains WHY; use the design tokens in section 10; don't add features outside section 3. Before coding, summarise the task back to me in 5 bullet points and list the files you will create or change.
```

### Member B: task prompts, in order

1. *"Set up `frontend/` with Vite + React + TypeScript + Tailwind + shadcn/ui. Add MapLibre with a dark basemap centred on Pakistan and a deck.gl overlay. Build the layout from section 9: top bar, left and right glass panels, bottom playback bar, using the colour tokens from section 10."*
2. *"Create `src/api/` with TypeScript types generated from CONTRACT.md and a client that reads from `fixtures/` when `VITE_USE_FIXTURES=true`, otherwise from `VITE_ENGINE_URL`."*
3. *"Build the playback system from section 9 ('How the wave animation must work'): a Zustand store with step, speed, playing; an animation loop; a wave ScatterplotLayer with DataFilterExtension; a glowing frontier; the path drawing itself after the wave."*
4. *"Build the Route Finder screen (section 9, screen 1) with the stats panel."*
5. *"Build Lab mode: replay `events` from section 8. Draw the min-heap as an animated binary tree, the distance table and the pseudocode panel with the current line highlighted."*
6. *"Build the Algorithm Race screen"*, then *Parcel Journey*, *Network Designer*, *Rider Day Planner*, *Benchmark Lab*, *Intro*, each from section 9.
7. *"Deploy `frontend/` to Vercel as described in section 15."*

### Member A: task prompts, in order

1. *"Write `data/build.py` following section 5 exactly: filter, build graph with shape points, keep the largest strongly connected component, write the CSR files from section 6. Add a Dockerfile."*
2. *"Create the C++ engine skeleton from section 6: CMake, CSR loader, our own binary min-heap with decrease-key, Catch2 tests for the heap from section 14."*
3. *"Add the KD-tree and `/snap`, then Dijkstra with the step recorder (wave and full modes) and `/route`, matching section 8 exactly."*
4. *"Add A\*, BFS and bidirectional Dijkstra following the correctness notes in section 7, with tests comparing each to Dijkstra."*
5. Then `/journey`, `/mst`, `/rider`, `/closures`, `/bench`, the NetworkX script and the Dockerfile, each from sections 7, 8, 14 and 15.

### Habits that prevent trouble

- If the AI suggests changing the contract, **stop** and agree with the other member first.
- After each task, ask: *"Explain this code to me like I'm presenting it to my DSA teacher, then add that explanation as comments."*
- Commit after every working step, so a bad AI edit is one `git revert` away.

## 19. Glossary

| Term | Meaning |
| --- | --- |
| Node / vertex | A road junction or road end in the graph |
| Edge | A road segment between two junctions, with length and travel time |
| CSR | Compressed sparse row: a graph stored as flat arrays (offsets + targets) |
| Settled node | A node whose shortest distance is final |
| Relaxation | Checking if going through one node gives a shorter way to its neighbour |
| Frontier | Nodes waiting in the heap or queue |
| Heuristic (A\*) | An estimate of the remaining cost; must never overestimate |
| Admissible | A heuristic that never overestimates, which keeps A\* exact |
| Via-points | Fixed stops a route must pass through, in order |
| KD-tree | A tree that splits space alternately by latitude and longitude for fast nearest-point search |
| Union-find (DSU) | A structure tracking which items are in the same group, with near-constant merge and lookup |
| TSP | Travelling Salesman Problem: the shortest tour through all stops; NP-hard |
| NP-hard | No known algorithm solves every case exactly in polynomial time |
| 2-opt | Improve a tour by reversing a segment whenever that makes it shorter |
| Held–Karp | Exact dynamic-programming TSP solver, O(n² · 2ⁿ) |
| MST | Minimum spanning tree: the cheapest set of edges connecting every node |
| OSM | OpenStreetMap, the free, community-built world map |
| `.osm.pbf` | OpenStreetMap's compressed binary file format |
| Fixture | A saved engine response used to build the frontend without the engine running |
| Wave / Lab mode | Map-scale animation vs full step-by-step teaching view (section 4) |
| Day-3 gate | The Dec 3 check that decides full-Pakistan streets vs the fallback |
