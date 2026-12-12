#!/usr/bin/env python3
"""
Day-3 gate (blueprint section 5): can the engine handle the full Pakistan graph?

Starts the engine with DATASET=pk-full, then checks:
  1. load time            (target: under 60 s)
  2. memory used          (target: under 2 GB)
  3. Kohat -> Karachi     (target: Dijkstra under 5 s), with every algorithm
  4. 100 random routes    A* and bidirectional must give exactly Dijkstra's cost

Writes everything to day3-log.txt. Uses only the Python standard library.
Usage:  python verify/day3_check.py [dataset]
"""
import json
import os
import random
import subprocess
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATASET = sys.argv[1] if len(sys.argv) > 1 else "pk-full"
PORT = 8099
URL = f"http://127.0.0.1:{PORT}"
LOG = open(os.path.join(ROOT, "day3-log.txt"), "w", encoding="utf-8")


def log(msg=""):
    print(msg, flush=True)
    LOG.write(msg + "\n")
    LOG.flush()


def get(path):
    with urllib.request.urlopen(URL + path, timeout=120) as r:
        return json.loads(r.read())


def route(body):
    req = urllib.request.Request(URL + "/route", data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=300) as r:
        return json.loads(r.read())


def memory_mb(pid):
    """Working-set memory of a process in MB (Windows tasklist, Linux /proc)."""
    try:
        if os.name == "nt":
            out = subprocess.check_output(["tasklist", "/fi", f"PID eq {pid}", "/fo", "csv", "/nh"], text=True)
            kb = out.strip().split('","')[-1].replace('"', "").replace(",", "").replace(".", "").split()[0]
            return int(kb) / 1024
        with open(f"/proc/{pid}/status") as f:
            for line in f:
                if line.startswith("VmRSS"):
                    return int(line.split()[1]) / 1024
    except Exception as e:  # noqa: BLE001
        log(f"  (could not read memory: {e})")
    return -1


def main():
    exe = os.path.join(ROOT, "engine", "bin", "pickpak-engine.exe" if os.name == "nt" else "pickpak-engine")
    if not os.path.exists(exe):
        exe = os.path.join(ROOT, "engine", "build", "pickpak-engine")
    env = dict(os.environ, DATA_DIR=os.path.join(ROOT, "data", "out"), DATASET=DATASET,
               PORT=str(PORT), HOST="127.0.0.1")
    log(f"PickPak Day-3 check, dataset {DATASET}")
    log(f"engine: {exe}")
    t0 = time.time()
    proc = subprocess.Popen([exe], env=env, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    health = None
    while time.time() - t0 < 300:
        if proc.poll() is not None:
            log("ENGINE EXITED:\n" + proc.stdout.read())
            return 1
        try:
            health = get("/health")
            break
        except Exception:  # noqa: BLE001
            time.sleep(0.5)
    load_s = time.time() - t0
    results = {}
    try:
        log(f"\n1. Load time: {load_s:.1f} s   ({health['nodes']:,} nodes, {health['edges']:,} edges)")
        results["load"] = load_s < 60
        mem = memory_mb(proc.pid)
        log(f"2. Memory: {mem:,.0f} MB")
        results["memory"] = 0 < mem < 2048

        log("\n3. Kohat -> Karachi (fastest route)")
        kohat, karachi = {"lat": 33.5869, "lon": 71.4414}, {"lat": 24.8607, "lon": 67.0011}
        dijkstra_ms = None
        for algo in ["dijkstra", "astar", "bidijkstra", "bfs"]:
            t = time.time()
            r = route({"from": kohat, "to": karachi, "algorithm": algo, "weight": "time", "maxWavePoints": 1000})
            wall = (time.time() - t) * 1000
            s = r["stats"]
            log(f"   {algo:11s} found={r['found']}  {s['distance_km']:8.1f} km  {s['time_min'] / 60:5.1f} h  "
                f"settled {s['nodes_settled']:>9,}  engine {s['engine_ms']:8.1f} ms  (request {wall:7.0f} ms)")
            if algo == "dijkstra":
                dijkstra_ms = s["engine_ms"]
        results["kohat_karachi"] = dijkstra_ms is not None and dijkstra_ms < 5000

        log("\n   Kohat -> Islamabad and Kohat -> Lahore (sanity check of distances)")
        for name, dest in [("Islamabad", {"lat": 33.6844, "lon": 73.0479}), ("Lahore", {"lat": 31.5204, "lon": 74.3587})]:
            r = route({"from": kohat, "to": dest, "algorithm": "astar", "weight": "time", "maxWavePoints": 1000})
            s = r["stats"]
            log(f"   Kohat -> {name:9s} {s['distance_km']:7.1f} km, {s['time_min'] / 60:4.1f} h")

        log("\n4. 100 random routes: A* and bidirectional must equal Dijkstra")
        random.seed(2026)
        n = health["nodes"]
        bad, total_ms = 0, {"dijkstra": 0.0, "astar": 0.0, "bidijkstra": 0.0}
        settled = {"dijkstra": 0, "astar": 0, "bidijkstra": 0}
        for i in range(100):
            a, b = random.randrange(n), random.randrange(n)
            costs = {}
            for algo in total_ms:
                r = route({"from": {"node": a}, "to": {"node": b}, "algorithm": algo, "weight": "time", "maxWavePoints": 1000})
                costs[algo] = r["stats"]["cost"]
                total_ms[algo] += r["stats"]["engine_ms"]
                settled[algo] += r["stats"]["nodes_settled"]
            if (i + 1) % 10 == 0:
                print(f"   ... {i + 1}/100 routes checked", flush=True)
            ref = costs["dijkstra"]
            if any(abs(c - ref) > 1e-3 * max(1.0, abs(ref)) for c in costs.values()):
                bad += 1
                log(f"   MISMATCH {a}->{b}: {costs}")
        for algo in total_ms:
            log(f"   {algo:11s} avg {total_ms[algo] / 100:7.1f} ms, avg settled {settled[algo] // 100:>9,}")
        log(f"   mismatches: {bad} / 100")
        results["random_routes"] = bad == 0
    except Exception as e:  # noqa: BLE001
        log(f"\nERROR during the check: {e!r}")
        if proc.poll() is not None:
            log("The engine stopped. Its output:\n" + proc.stdout.read())
        return 1
    finally:
        proc.terminate()

    log("\nRESULT")
    for k, ok in results.items():
        log(f"   {'PASS' if ok else 'FAIL'}  {k}")
    verdict = "PASS: use pk-full" if all(results.values()) else "FAIL: use the fallback (pk-major + isb-streets)"
    log(f"\nDAY-3 GATE: {verdict}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
