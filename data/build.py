#!/usr/bin/env python3
"""
PickPak data pipeline: OpenStreetMap .osm.pbf  ->  CSR routing graph files.

Run once (or whenever the map is updated):
    python data/build.py data/raw/pakistan-latest.osm.pbf --out data/out

Produces one folder per dataset in --out, each containing the binary files
described in blueprint section 6 (nodes.bin, offsets.bin, targets.bin,
length_m.bin, time_s.bin, road_class.bin, shape_offsets.bin, shapes.bin)
plus meta.json:

    pk-full      every drivable road in Pakistan
    pk-major     motorway, trunk, primary, secondary (+ their links)
    isb-streets  every drivable road inside Islamabad's bounding box
    pk-cities    ~36 cities joined by their real road distances (Lab mode)

How a road network becomes a graph
----------------------------------
In OSM a road is a "way": an ordered list of points. Points shared by two or
more ways are junctions. Our graph keeps only junctions (and way ends) as
nodes; the points in between become "shape points" of the edge, so the route
still draws along the real curve of the road. One OSM way therefore splits
into one edge per stretch between junctions.

Each stretch becomes one or two directed edges depending on one-way rules.
Edge length = sum of great-circle distances along its points.
Edge time   = length / speed (OSM maxspeed if tagged, else a default by road type).

Finally we keep only the largest strongly connected component, so every node
can reach every other one (no dead islands from broken map data).

Everything is vectorised with numpy so all of Pakistan builds in minutes.
"""
import argparse
import datetime as dt
import json
import os
import re
import sys
import time
from array import array

import numpy as np
import osmium
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components
from scipy.sparse.csgraph import dijkstra as sp_dijkstra

# highway tag -> (road class id, default speed km/h). Class ids match road_class.bin:
# 0 motorway, 1 trunk, 2 primary, 3 secondary, 4 tertiary, 5 unclassified,
# 6 residential, 7 living street. Link roads share their parent's class.
ROADS = {
    "motorway": (0, 110), "trunk": (1, 90), "primary": (2, 70), "secondary": (3, 55),
    "tertiary": (4, 45), "unclassified": (5, 35), "residential": (6, 25), "living_street": (7, 25),
    "motorway_link": (0, 40), "trunk_link": (1, 40), "primary_link": (2, 40),
    "secondary_link": (3, 40), "tertiary_link": (4, 40),
}
MAJOR_MAX_CLASS = 3  # motorway..secondary

ISLAMABAD_BBOX = (33.55, 72.85, 33.78, 73.25)  # min_lat, min_lon, max_lat, max_lon

# Lab-mode cities (approximate centres; each is snapped to the nearest road junction).
CITIES = [
    ("Kohat", 33.5869, 71.4414), ("Peshawar", 34.0151, 71.5249), ("Islamabad", 33.6844, 73.0479),
    ("Rawalpindi", 33.5651, 73.0169), ("Lahore", 31.5204, 74.3587), ("Faisalabad", 31.4504, 73.1350),
    ("Multan", 30.1575, 71.5249), ("Sukkur", 27.7052, 68.8574), ("Hyderabad", 25.3960, 68.3578),
    ("Karachi", 24.8607, 67.0011), ("Quetta", 30.1798, 66.9750), ("Gujranwala", 32.1877, 74.1945),
    ("Sialkot", 32.4945, 74.5229), ("Abbottabad", 34.1688, 73.2215), ("Dera Ismail Khan", 31.8314, 70.9019),
    ("Bahawalpur", 29.3544, 71.6911), ("Sargodha", 32.0836, 72.6711), ("Mardan", 34.1989, 72.0231),
    ("Bannu", 32.9889, 70.6056), ("Mingora", 34.7717, 72.3600), ("Gilgit", 35.9208, 74.3089),
    ("Muzaffarabad", 34.3700, 73.4711), ("Jhelum", 32.9425, 73.7257), ("Gujrat", 32.5731, 74.0789),
    ("Sahiwal", 30.6682, 73.1114), ("Okara", 30.8138, 73.4534), ("Rahim Yar Khan", 28.4202, 70.2952),
    ("Dera Ghazi Khan", 30.0561, 70.6348), ("Larkana", 27.5570, 68.2264), ("Nawabshah", 26.2442, 68.4100),
    ("Mirpur Khas", 25.5276, 69.0111), ("Gwadar", 25.1264, 62.3225), ("Turbat", 26.0023, 63.0440),
    ("Khuzdar", 27.8000, 66.6167), ("Chitral", 35.8518, 71.7864), ("Zhob", 31.3417, 69.4486),
]

EARTH_R = 6371008.8


def log(msg):
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def haversine(lat1, lon1, lat2, lon2):
    p1, p2 = np.radians(lat1), np.radians(lat2)
    dp, dl = p2 - p1, np.radians(lon2 - lon1)
    a = np.sin(dp / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(dl / 2) ** 2
    return 2 * EARTH_R * np.arcsin(np.minimum(1.0, np.sqrt(a)))


def parse_maxspeed(v):
    """'60' -> 60, '40 mph' -> 64.4, anything else -> None (use the default)."""
    if not v:
        return None
    m = re.match(r"\s*(\d+(?:\.\d+)?)\s*(mph)?", v.split(";")[0])
    if not m:
        return None
    s = float(m.group(1)) * (1.609 if m.group(2) else 1.0)
    return s if 5 <= s <= 140 else None


def oneway_dir(tags, highway):
    """+1 forward only, -1 backward only, 0 both ways."""
    ow = tags.get("oneway", "")
    if ow in ("yes", "true", "1"):
        return 1
    if ow in ("-1", "reverse"):
        return -1
    if ow == "no":
        return 0
    if tags.get("junction") in ("roundabout", "circular"):
        return 1  # roundabouts are one-way by OSM convention
    if highway == "motorway":
        return 1  # motorways are mapped as two separate one-way carriageways
    return 0


class RoadCollector(osmium.SimpleHandler):
    """Collects every drivable way into flat arrays (compact: no per-way Python objects)."""

    def __init__(self):
        super().__init__()
        self.way_off = array("q", [0])
        self.ref = array("q")
        self.lat = array("d")
        self.lon = array("d")
        self.cls = array("B")
        self.speed = array("f")
        self.dir = array("b")

    def way(self, w):
        hw = w.tags.get("highway")
        if hw not in ROADS:
            return
        if w.tags.get("access") in ("no", "private") or w.tags.get("area") == "yes":
            return
        pts = []
        for n in w.nodes:
            if not n.location.valid():
                return
            pts.append((n.ref, n.location.lat, n.location.lon))
        if len(pts) < 2:
            return
        for r, la, lo in pts:
            self.ref.append(r)
            self.lat.append(la)
            self.lon.append(lo)
        self.way_off.append(len(self.ref))
        c, default = ROADS[hw]
        self.cls.append(c)
        self.speed.append(parse_maxspeed(w.tags.get("maxspeed")) or default)
        self.dir.append(oneway_dir(w.tags, hw))


def read_roads(pbf):
    log(f"reading {pbf} ({os.path.getsize(pbf) / 1e6:.1f} MB)")
    h = RoadCollector()
    try:
        h.apply_file(pbf, locations=True, idx="flex_mem", filters=[osmium.filter.KeyFilter("highway")])
    except TypeError:  # older pyosmium without filters=
        h.apply_file(pbf, locations=True, idx="flex_mem")
    roads = {
        "off": np.frombuffer(h.way_off, dtype=np.int64).copy(),
        "ref": np.frombuffer(h.ref, dtype=np.int64).copy(),
        "lat": np.frombuffer(h.lat, dtype=np.float64).copy(),
        "lon": np.frombuffer(h.lon, dtype=np.float64).copy(),
        "cls": np.frombuffer(h.cls, dtype=np.uint8).copy(),
        "speed": np.frombuffer(h.speed, dtype=np.float32).copy(),
        "dir": np.frombuffer(h.dir, dtype=np.int8).copy(),
    }
    log(f"  {len(roads['cls']):,} road ways, {len(roads['ref']):,} way points")
    return roads


def select_ways(roads, keep):
    """Subset of ways (boolean mask over ways) with re-packed point arrays."""
    off = roads["off"]
    lens = np.diff(off)
    pmask = np.repeat(keep, lens)
    new_off = np.concatenate([[0], np.cumsum(lens[keep])])
    out = {k: roads[k][pmask] for k in ("ref", "lat", "lon")}
    out.update({k: roads[k][keep] for k in ("cls", "speed", "dir")})
    out["off"] = new_off
    return out


def ranges(starts, lengths):
    """Concatenate arange(s, s+l) for every (s, l), vectorised."""
    total = int(lengths.sum())
    if total == 0:
        return np.zeros(0, dtype=np.int64)
    first = np.repeat(np.cumsum(lengths) - lengths, lengths)
    return np.repeat(starts, lengths) + (np.arange(total) - first)


def build_graph(roads):
    """Ways -> directed edge arrays + node coordinates (largest SCC only)."""
    off, ref, lat, lon = roads["off"], roads["ref"], roads["lat"], roads["lon"]
    W, P = len(off) - 1, len(ref)
    lens = np.diff(off)
    way_of = np.repeat(np.arange(W), lens)

    # 1. Junctions: points used twice or more, plus the two ends of every way.
    uniq, inv, cnt = np.unique(ref, return_inverse=True, return_counts=True)
    is_j = cnt[inv] >= 2
    is_j[off[:-1]] = True
    is_j[off[1:] - 1] = True

    # 2. Stretches between consecutive junctions of the same way.
    jpos = np.nonzero(is_j)[0]
    same_way = way_of[jpos[:-1]] == way_of[jpos[1:]]
    a, b = jpos[:-1][same_way], jpos[1:][same_way]
    seg_way = way_of[a]

    # 3. Lengths via a running sum of point-to-point distances.
    step = np.zeros(P)
    step[:-1] = haversine(lat[:-1], lon[:-1], lat[1:], lon[1:])
    cs = np.concatenate([[0.0], np.cumsum(step)])
    seg_len = np.maximum(cs[b] - cs[a], 0.1)

    # 4. Compact node ids for junctions (by OSM id).
    jrefs = np.unique(ref[is_j])
    na = np.searchsorted(jrefs, ref[a])
    nb = np.searchsorted(jrefs, ref[b])
    jpos_of_ref = np.zeros(len(jrefs), dtype=np.int64)
    jpos_of_ref[np.searchsorted(jrefs, ref[jpos])] = jpos
    node_lat, node_lon = lat[jpos_of_ref], lon[jpos_of_ref]

    # 5. Directed edges: forward and/or backward per stretch.
    d = roads["dir"][seg_way]
    fwd, bwd = d >= 0, d <= 0
    seg_idx = np.concatenate([np.nonzero(fwd)[0], np.nonzero(bwd)[0]])
    rev = np.concatenate([np.zeros(fwd.sum(), bool), np.ones(bwd.sum(), bool)])
    src = np.where(rev, nb[seg_idx], na[seg_idx])
    dst = np.where(rev, na[seg_idx], nb[seg_idx])
    length = seg_len[seg_idx]
    speed = roads["speed"][seg_way[seg_idx]].astype(np.float64)
    ttime = length / (speed / 3.6)
    rcls = roads["cls"][seg_way[seg_idx]]

    # 6. Drop self-loops; for parallel edges keep the fastest one.
    keep = src != dst
    src, dst, length, ttime, rcls, seg_idx, rev = (x[keep] for x in (src, dst, length, ttime, rcls, seg_idx, rev))
    order = np.lexsort((ttime, dst, src))
    src, dst, length, ttime, rcls, seg_idx, rev = (x[order] for x in (src, dst, length, ttime, rcls, seg_idx, rev))
    first = np.ones(len(src), bool)
    first[1:] = (src[1:] != src[:-1]) | (dst[1:] != dst[:-1])
    src, dst, length, ttime, rcls, seg_idx, rev = (x[first] for x in (src, dst, length, ttime, rcls, seg_idx, rev))

    # 7. Largest strongly connected component.
    N = len(jrefs)
    mat = csr_matrix((np.ones(len(src), np.int8), (src, dst)), shape=(N, N))
    ncomp, label = connected_components(mat, directed=True, connection="strong")
    big = np.bincount(label).argmax()
    in_big = label == big
    keep = in_big[src] & in_big[dst]
    src, dst, length, ttime, rcls, seg_idx, rev = (x[keep] for x in (src, dst, length, ttime, rcls, seg_idx, rev))
    log(f"  {ncomp:,} strongly connected pieces; keeping the largest: {in_big.sum():,} of {N:,} nodes")

    # 8. Renumber nodes in spatial (Morton / Z-order) order: nodes close on the
    #    map get close ids, so the engine's memory accesses stay local.
    old_ids = np.nonzero(in_big)[0]
    qa = ((node_lat[old_ids] - node_lat[old_ids].min()) / max(1e-9, np.ptp(node_lat[old_ids])) * 65535).astype(np.uint64)
    qo = ((node_lon[old_ids] - node_lon[old_ids].min()) / max(1e-9, np.ptp(node_lon[old_ids])) * 65535).astype(np.uint64)
    order = np.argsort(morton(qa, qo), kind="stable")
    old_ids = old_ids[order]
    new_id = np.full(N, -1, np.int64)
    new_id[old_ids] = np.arange(len(old_ids))
    src, dst = new_id[src], new_id[dst]

    # 9. CSR: sort edges by source node.
    order = np.lexsort((dst, src))
    src, dst, length, ttime, rcls, seg_idx, rev = (x[order] for x in (src, dst, length, ttime, rcls, seg_idx, rev))
    n = len(old_ids)
    offsets = np.zeros(n + 1, np.int64)
    np.add.at(offsets, src + 1, 1)
    offsets = np.cumsum(offsets)

    # 10. Shape points of every edge, in the edge's own direction.
    L = (b - a - 1)[seg_idx]
    first_inner = np.where(rev, b[seg_idx] - 1, a[seg_idx] + 1)
    pos = ranges(np.zeros(len(L), np.int64), L)  # 0..L-1 within each edge
    base = np.repeat(first_inner, L)
    sgn = np.repeat(np.where(rev, -1, 1), L)
    shape_pos = base + sgn * pos
    shape_offsets = np.concatenate([[0], np.cumsum(L)])

    return {
        "lat": node_lat[old_ids], "lon": node_lon[old_ids],
        "offsets": offsets, "targets": dst, "length_m": length, "time_s": ttime, "road_class": rcls,
        "shape_offsets": shape_offsets, "shape_lat": lat[shape_pos], "shape_lon": lon[shape_pos],
    }


def morton(x, y):
    """Interleave the bits of two 16-bit numbers (Z-order curve)."""
    def spread(v):
        v = (v | (v << 8)) & 0x00FF00FF
        v = (v | (v << 4)) & 0x0F0F0F0F
        v = (v | (v << 2)) & 0x33333333
        v = (v | (v << 1)) & 0x55555555
        return v
    return spread(x) | (spread(y) << np.uint64(1))


def write_dataset(g, out_dir, name, description, source, extra_meta=None):
    d = os.path.join(out_dir, name)
    os.makedirs(d, exist_ok=True)
    n, m = len(g["lat"]), len(g["targets"])
    coords = np.empty(2 * n, np.float32)
    coords[0::2], coords[1::2] = g["lat"], g["lon"]
    shapes = np.empty(2 * len(g["shape_lat"]), np.float32)
    shapes[0::2], shapes[1::2] = g["shape_lat"], g["shape_lon"]
    files = {
        "nodes.bin": coords,
        "offsets.bin": g["offsets"].astype(np.uint32),
        "targets.bin": g["targets"].astype(np.uint32),
        "length_m.bin": g["length_m"].astype(np.float32),
        "time_s.bin": g["time_s"].astype(np.float32),
        "road_class.bin": g["road_class"].astype(np.uint8),
        "shape_offsets.bin": g["shape_offsets"].astype(np.uint32),
        "shapes.bin": shapes,
    }
    for fname, arr in files.items():
        arr.tofile(os.path.join(d, fname))
    meta = {
        "name": name,
        "description": description,
        "nodes": n,
        "edges": m,
        "shape_points": len(g["shape_lat"]),
        "source": os.path.basename(source),
        "source_bytes": os.path.getsize(source),
        "built_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "road_km": round(float(g["length_m"].sum()) / 1000, 1),
        "edges_by_class": {k: int(v) for k, v in zip(
            ["motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street"],
            np.bincount(g["road_class"], minlength=8))},
        "attribution": "Map data (c) OpenStreetMap contributors, ODbL",
    }
    if extra_meta:
        meta.update(extra_meta)
    with open(os.path.join(d, "meta.json"), "w") as f:
        json.dump(meta, f, indent=2)
    size = sum(os.path.getsize(os.path.join(d, x)) for x in files)
    log(f"  wrote {name}: {n:,} nodes, {m:,} edges, {meta['shape_points']:,} shape points, {size / 1e6:.1f} MB")
    return meta


def build_cities(major, out_dir, source):
    """Lab graph: cities joined by their real road distance/time over pk-major."""
    n = len(major["lat"])
    src = np.repeat(np.arange(n), np.diff(major["offsets"]))
    dist_mat = csr_matrix((major["length_m"], (src, major["targets"])), shape=(n, n))
    time_mat = csr_matrix((major["time_s"], (src, major["targets"])), shape=(n, n))

    # Snap each city to its nearest major-road junction (brute force: 36 cities).
    city_node = []
    for name, la, lo in CITIES:
        dd = haversine(la, lo, major["lat"], major["lon"])
        city_node.append(int(dd.argmin()))
    city_node = np.array(city_node)
    D = sp_dijkstra(dist_mat, directed=True, indices=city_node)[:, city_node]
    T = sp_dijkstra(time_mat, directed=True, indices=city_node)[:, city_node]
    D = (D + D.T) / 2  # use the average of both directions for a simple undirected lab graph
    T = (T + T.T) / 2
    k = len(CITIES)

    # Connect each city to its 3 nearest cities by road, skipping a link if the
    # road between them effectively passes through a third city (keeps the
    # picture clean: Kohat-Peshawar-Islamabad, not a tangle of long chords).
    links = set()
    for i in range(k):
        for j in np.argsort(D[i])[1:4]:
            if not np.isfinite(D[i, j]):
                continue
            via = any(D[i, c] + D[c, j] <= 1.05 * D[i, j] for c in range(k) if c not in (i, j))
            if not via:
                links.add((min(i, j), max(i, j)))
    # Make sure the lab graph is connected: join components by their closest pair.
    while True:
        adj = csr_matrix((np.ones(len(links)), ([a for a, _ in links], [b for _, b in links])), shape=(k, k))
        nc, lab = connected_components(adj, directed=False)
        if nc == 1:
            break
        best = min(((D[i, j], i, j) for i in range(k) for j in range(k)
                    if lab[i] == 0 and lab[j] != 0 and np.isfinite(D[i, j])), default=None)
        if best is None:
            break
        links.add((min(best[1], best[2]), max(best[1], best[2])))

    edges = []
    for i, j in sorted(links):
        edges += [(i, j), (j, i)]
    edges.sort()
    s = np.array([e[0] for e in edges])
    t = np.array([e[1] for e in edges])
    offsets = np.concatenate([[0], np.cumsum(np.bincount(s, minlength=k))])
    g = {
        "lat": major["lat"][city_node], "lon": major["lon"][city_node],
        "offsets": offsets, "targets": t,
        "length_m": D[s, t], "time_s": T[s, t], "road_class": np.zeros(len(t), np.uint8),
        "shape_offsets": np.zeros(len(t) + 1, np.int64),
        "shape_lat": np.zeros(0), "shape_lon": np.zeros(0),
    }
    return write_dataset(g, out_dir, "pk-cities", "Major Pakistani cities joined by real road distances (Lab mode)",
                         source, {"node_names": [c[0] for c in CITIES]})


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("pbf", help="path to pakistan-latest.osm.pbf")
    ap.add_argument("--out", default="data/out", help="output folder (default: data/out)")
    ap.add_argument("--only", nargs="*", help="build only these datasets (pk-full pk-major isb-streets pk-cities)")
    args = ap.parse_args()
    want = set(args.only or ["pk-full", "pk-major", "isb-streets", "pk-cities"])
    t0 = time.time()

    roads = read_roads(args.pbf)

    if "pk-full" in want:
        log("building pk-full (all drivable roads)")
        write_dataset(build_graph(roads), args.out, "pk-full", "All drivable roads in Pakistan", args.pbf)

    major = None
    if want & {"pk-major", "pk-cities"}:
        log("building pk-major (motorway..secondary)")
        major = build_graph(select_ways(roads, roads["cls"] <= MAJOR_MAX_CLASS))
        if "pk-major" in want:
            write_dataset(major, args.out, "pk-major", "Motorways, trunk, primary and secondary roads of Pakistan", args.pbf)

    if "isb-streets" in want:
        log("building isb-streets (Islamabad)")
        la0, lo0, la1, lo1 = ISLAMABAD_BBOX
        lat0 = roads["lat"][roads["off"][:-1]]
        lon0 = roads["lon"][roads["off"][:-1]]
        inside = (lat0 >= la0) & (lat0 <= la1) & (lon0 >= lo0) & (lon0 <= lo1)
        write_dataset(build_graph(select_ways(roads, inside)), args.out, "isb-streets",
                      "All drivable roads in Islamabad", args.pbf, {"bbox_filter": ISLAMABAD_BBOX})

    if "pk-cities" in want:
        log("building pk-cities (Lab mode)")
        build_cities(major, args.out, args.pbf)

    log(f"done in {time.time() - t0:.0f} s")


if __name__ == "__main__":
    sys.exit(main())
