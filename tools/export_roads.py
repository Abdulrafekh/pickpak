"""Export a dataset's roads as simplified polylines for the website's canvas maps.

Output (little-endian):  u32 nLines, u32 nPts, f32 bbox[4] (minLat, minLon, maxLat, maxLon),
u32 starts[nLines+1], u8 cls[nLines] (padded to 4 bytes), u16 pts[2*nPts] (lat, lon quantised to the bbox).
Two-way roads are kept once. Shapes are simplified with Douglas–Peucker (tolerance in degrees).
"""
import sys, os, struct, numpy as np

def dp(pts, tol):
    # iterative Douglas–Peucker on an (n,2) array; returns kept indices
    n = len(pts)
    if n < 3: return list(range(n))
    keep = np.zeros(n, bool); keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1: continue
        p, q = pts[a], pts[b]; seg = pts[a + 1:b]
        d = q - p; L = np.hypot(*d)
        dist = np.hypot(*(seg - p).T) if L == 0 else np.abs(d[0] * (seg[:, 1] - p[1]) - d[1] * (seg[:, 0] - p[0])) / L
        i = int(np.argmax(dist))
        if dist[i] > tol:
            m = a + 1 + i; keep[m] = True; stack += [(a, m), (m, b)]
    return np.nonzero(keep)[0]

def main(src, out, tol, min_class_keep=7):
    nodes = np.fromfile(f"{src}/nodes.bin", np.float32).reshape(-1, 2)
    off = np.fromfile(f"{src}/offsets.bin", np.uint32); tgt = np.fromfile(f"{src}/targets.bin", np.uint32)
    cls = np.fromfile(f"{src}/road_class.bin", np.uint8)
    soff = np.fromfile(f"{src}/shape_offsets.bin", np.uint32)
    shp = np.fromfile(f"{src}/shapes.bin", np.float32).reshape(-1, 2) if os.path.getsize(f"{src}/shapes.bin") else np.zeros((0, 2), np.float32)
    n = len(nodes); src_of = np.repeat(np.arange(n), np.diff(off))
    fwd = set(zip(src_of.tolist(), tgt.tolist()))
    lines, classes = [], []
    for e in range(len(tgt)):
        u, v = int(src_of[e]), int(tgt[e])
        if u > v and (v, u) in fwd: continue          # keep each two-way road once
        if cls[e] > min_class_keep: continue
        pts = np.vstack([nodes[u][None], shp[soff[e]:soff[e + 1]], nodes[v][None]]).astype(np.float64)
        pts[:, 1] *= np.cos(np.radians(pts[:, 0].mean()))   # simplify in roughly equal-distance units
        k = dp(pts, tol)
        lines.append(np.vstack([nodes[u][None], shp[soff[e]:soff[e + 1]], nodes[v][None]])[k]); classes.append(cls[e])
    order = np.argsort(-np.array(classes), kind="stable")   # draw small roads first, motorways on top
    lines = [lines[i] for i in order]; classes = [classes[i] for i in order]
    allp = np.vstack(lines)
    bb = [allp[:, 0].min(), allp[:, 1].min(), allp[:, 0].max(), allp[:, 1].max()]
    q = np.empty_like(allp, dtype=np.uint16)
    q[:, 0] = np.round((allp[:, 0] - bb[0]) / (bb[2] - bb[0]) * 65535); q[:, 1] = np.round((allp[:, 1] - bb[1]) / (bb[3] - bb[1]) * 65535)
    starts = np.concatenate([[0], np.cumsum([len(l) for l in lines])]).astype(np.uint32)
    c = np.array(classes, np.uint8); pad = (-len(c)) % 4
    with open(out, "wb") as f:
        f.write(struct.pack("<II4f", len(lines), len(allp), *bb)); f.write(starts.tobytes())
        f.write(c.tobytes() + b"\0" * pad); f.write(q.tobytes())
    print(f"{out}: {len(lines)} roads, {len(allp)} points, {os.path.getsize(out)/1e6:.2f} MB, bbox {[round(x,3) for x in bb]}")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], float(sys.argv[3]), int(sys.argv[4]) if len(sys.argv) > 4 else 7)
