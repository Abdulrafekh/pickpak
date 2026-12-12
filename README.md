# PickPak: routing Pakistan, one algorithm at a time

DSA project: a routing engine written from scratch in C++ on Pakistan's real
OpenStreetMap road network, plus a React app that animates every algorithm.
Full plan: `docs/BLUEPRINT.md`. API: `CONTRACT.md`.

```
start-engine.bat   double-click: start the engine server
build-data.bat     double-click: build the graph files from the map
run-tests.bat      double-click: run the engine's unit tests
open-test-ui.bat   double-click: open the engine test bench (engine must be running)
day3-check.bat     double-click: measure the engine on the full Pakistan map
data/              Python pipeline: OSM .osm.pbf -> graph files        (Member A)
engine/            C++17 routing engine + HTTP server + unit tests      (Member A)
engine/bin/        ready-built Windows .exe files
frontend/          React + MapLibre + deck.gl                            (Member B)
fixtures/          saved engine responses for frontend work              (A creates, B uses)
docs/              blueprint, report, slides
```

---

## Windows quick start

### 1. Build the graph (once, after downloading the map)

1. Install **Python for Windows** from python.org. Tick **"Add python.exe to PATH"** in the installer.
2. Open Command Prompt and run once:
   ```
   pip install osmium numpy scipy networkx
   ```
3. Put `pakistan-latest.osm.pbf` (from https://download.geofabrik.de/asia/pakistan.html) in `data\raw\`
   or in the project folder itself.
4. Double-click **`build-data.bat`**. It writes four datasets to `data\out\`:

| Dataset | Contents |
| --- | --- |
| `pk-full` | every drivable road in Pakistan |
| `pk-major` | motorway, trunk, primary, secondary roads |
| `isb-streets` | every drivable road in Islamabad |
| `pk-cities` | 36 cities joined by real road distances (Lab mode) |

### 2. Start the engine

Double-click **`start-engine.bat`**. Wait for `listening on http://0.0.0.0:8080`, then open
http://localhost:8080/health in your browser. Close the window to stop the server.

- Default dataset is `pk-major`. For all roads, run `start-engine.bat pk-full` from Command Prompt.
- If Windows Firewall asks, allow access on **private networks**.
- The frontend talks to it at `http://localhost:8080`.

Quick test (Command Prompt, Kohat to Karachi with A*):
```
curl -X POST http://localhost:8080/route -d "{\"from\":{\"lat\":33.5869,\"lon\":71.4414},\"to\":{\"lat\":24.8607,\"lon\":67.0011},\"algorithm\":\"astar\"}"
```

### 3. Try it in the test bench

With the engine running, double-click **`open-test-ui.bat`** (it opens http://localhost:8080/ui/).
Top tabs (each opens the panel on the left):
- **Send parcel**: two tabs.
  - *Send parcel*: five folding steps, one open at a time (pickup pin, drop-off pin, parcel details — contents, L×W×H, weight, fragile; the size class and fare follow from them — pickup slot,
    sender and receiver names and phone numbers), then the live fare (formula set in Admin) → confirm → order number.
  - *Track order*: enter the order number → journey bar, history, and once a round has started, the rider
    (name, phone, bike) moving live on the map with an arrival time for your stop.
- **Warehouse**: the **🛵 Riders** button manages each warehouse's riders (add, edit, remove, on/off duty, vehicle
  and capacity, live status, stats and round history). *Pickups* (select requests → engine plans the best round with nearest neighbour, 2-opt and
  Held–Karp → pick an available rider whose vehicle fits → **Start round** → **Collected** when the rider is back), *Transfers* (Outgoing: dispatch a truck per destination,
  each with an ID, driver and manifest; Incoming: trucks heading here move live, then *Unload* and tick each parcel off
  the manifest, unticked ones are reported missing until found; Received log) and *Deliveries* (same flow as Pickups, to the receivers).
- Vehicles have limits (motorbike 8 parcels / 25 kg / 120 L / 60 cm, loader rickshaw 15 / 300 kg / 1500 L / 150 cm,
  van 25 / 700 kg / 4000 L / 250 cm); a round can only go to a rider whose vehicle carries the whole load.
  Hover any parcel on the map for its details.
- **When things go wrong**: the rider marks each stop ✓ done or ✗ couldn't (with a reason) and can report
  running late (+5…+30 min; later stops and every customer's tracking time move back). The warehouse confirms a
  round with a checklist. Failed pickup → rescheduled to the next free slot (3rd failure → cancelled, fare refunded).
  Failed delivery → back on the delivery list as a re-attempt, listed first (3rd failure → returned to sender, by
  truck if needed; if that fails too, held at the warehouse for collection). Pickups whose slot passed with no
  rider are flagged *overdue* with a Reschedule button. Riders get a success rate.
- **Rider**: the rider's own app. Pick warehouse and rider; *Active round* shows the route, the rider moving live,
  every stop in order with the customer's name, number (tap to call) and parcel, and greys out finished stops;
  *History* lists finished rounds (tap one to see its route). Riders can go on or off duty here.
- **Admin**: *Fare* formula and demo clock, *Warehouses* (drag to move, add, remove), and the engine tools *Route*, *Compare*, *Lab*.
Map styles (layers button, bottom right): *Dark (vivid roads)* (default), *Night streets* (with place names), *Dark (plain)*,
*Streets*, *OpenStreetMap*, plus a *City names* switch for the dark styles; your choices are remembered.
Manual zoom (wheel, +/−, double-click) is instant; the app's own moves (flying to a city, fitting a route) glide.
Orders, rider rounds, warehouses and fare settings are saved in your browser. Riders move on a demo clock
(default 10× real time, set in Admin › Fare): their position is worked out from the start time, so every tab agrees.

### 4. Run the tests

Double-click **`run-tests.bat`**. Expected last line: `All tests passed`.

---

## Rebuilding the engine after changing C++ code

The `.exe` files in `engine\bin\` are pre-built. After editing anything in `engine\src\`, rebuild:

**Visual Studio 2022 (recommended on Windows)**
1. Install Visual Studio Community 2022 with the **"Desktop development with C++"** workload.
2. File → Open → Folder → pick the `engine` folder. Visual Studio reads `CMakeLists.txt` automatically.
3. Choose the **x64-Release** configuration, then Build → Build All.
4. Copy `pickpak-engine.exe` and `pickpak-tests.exe` from `engine\out\build\x64-Release\` to `engine\bin\`.

**Or with the command line** (Developer Command Prompt for VS):
```
cmake -S engine -B engine/build
cmake --build engine/build --config Release
```

---

## Engine settings (environment variables)

| Variable | Meaning | Default |
| --- | --- | --- |
| `DATA_DIR` | folder with the datasets | `data/out` |
| `DATASET` | main graph | `pk-major` |
| `LAB_DATASET` | small Lab-mode graph | `pk-cities` |
| `PORT` | port | `8080` |
| `CORS_ORIGIN` | allowed browser origin | `*` |

## Hosting (later)

Vercel hosts only the **frontend**: it can't keep a C++ server with a large graph loaded in memory.
The engine goes on a Docker host (Render, Railway or Fly.io) using `engine/Dockerfile`;
see blueprint section 15. Linux / Docker commands:

```
cmake -S engine -B engine/build -DCMAKE_BUILD_TYPE=Release && cmake --build engine/build -j
DATA_DIR=data/out DATASET=pk-major ./engine/build/pickpak-engine
docker compose up engine
```

---

Map data © OpenStreetMap contributors, available under the Open Database License (ODbL).

---

## Working together (GitHub + Vercel)

Repo: https://github.com/Abdulrafekh/pickpak · branch `master`.
The website in `web/` is hosted on Vercel and updates by itself about 30 seconds after
anyone pushes to `master`. Only changed files are sent: Git uploads just the edits, and
Vercel skips the deploy entirely when a push doesn't touch `web/` (see `web/vercel.json`).

### How the pieces fit
```
your laptop  --push-->  GitHub (the shared copy)  --auto deploy-->  Vercel (the live website)
your laptop  <--fetch + merge--  GitHub          (get everyone else's changes)
```
- **Commit** = save a snapshot on your own laptop.
- **Push** = upload your snapshots to GitHub.
- **Fetch + Merge** = download everyone else's snapshots and combine them with yours.

### One-time setup (each person)
1. Accept the collaborator invite from GitHub (check your email or github.com/notifications).
2. Install Git for Windows (git-scm.com). It includes **Git GUI**.
3. Git GUI → **Clone Existing Repository**
   - Source: `https://github.com/Abdulrafekh/pickpak.git`
   - Target: an empty folder name, e.g. `D:/pickpak`
4. Edit → Options → **Global**: your name, and your GitHub email
   (or your private one from github.com/settings/emails, like `12345+name@users.noreply.github.com`).
5. Optional, for the live engine: put `pakistan-latest.osm.pbf` in the folder and double-click
   `build-data.bat` once. The map files are too big for GitHub, so everyone builds their own.

### Every time you work
1. **Get the latest first:** Remote → Fetch from → origin, then Merge → Local Merge → `origin/master`.
2. Edit files. Preview the site: run `python -m http.server 8000` inside `web/` and open
   http://localhost:8000 (or `start-engine.bat` → http://localhost:8080/ui/ for the live engine).
3. Git GUI → **Rescan** → **Stage Changed** → write what you changed → **Commit** → **Push**.
4. If Push is rejected, someone pushed before you: do step 1 again, then Push.

### Avoiding clashes
Git merges changes to different files, or different parts of a file, automatically. It only stops
("conflict") when two people change the same lines. So each person owns an area:
- `web/index.html`, `web/site.css`, `web/site.js`: the story site
- `web/app/`: the booking app (Send parcel, Warehouse, Rider, Admin)
- `engine/`: the C++ routing engine

Tell the group before editing someone else's area, and push small changes often.

On the shared website the engine is offline, so the story site shows recorded results and the
booking app asks you to run the engine locally.
