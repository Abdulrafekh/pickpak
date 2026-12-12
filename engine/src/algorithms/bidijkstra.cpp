// Bidirectional Dijkstra: search from both ends at once and meet in the middle.
//
// A forward Dijkstra grows from the start over the normal graph. A backward
// Dijkstra grows from the end over the REVERSE graph (every road flipped),
// so it finds distances "to the end". Two circles of radius r/2 cover far
// less area than one circle of radius r, so fewer nodes get settled.
//
// The start seeds enter the forward heap with the cost already paid; the end
// seeds enter the backward heap with the cost still owed to reach the
// clicked point. So distF[v] + distB[v] is always a complete route.
//
// best = cheapest complete route seen so far. Whenever an edge reaches a node
// the other side has already reached, we have a route distF[v] + distB[v].
//
// Stopping rule (the subtle part): stop when
//     smallest key in forward heap + smallest key in backward heap >= best.
// Any route not yet found would have to leave both settled regions, so it
// costs at least that sum, which is no better than best. Stopping at the
// first meeting node instead would be WRONG, and the tests catch that.
//
// Each step we advance the side whose heap top is smaller (keeps both balanced).
// Time: O((V + E) log V) worst case.
#include <algorithm>
#include <cmath>

#include "search.hpp"

namespace pickpak {

const std::vector<std::string>& bidijkstra_pseudocode() {
  static const std::vector<std::string> lines = {
      "distF[starts] = cost; heapF.push(starts); distB[ends] = rest; heapB.push(ends)",  // 1
      "while both heaps are not empty:",                                      // 2
      "    if heapF.min + heapB.min >= best: stop     # no better route possible",  // 3
      "    pick the side (F or B) with the smaller heap minimum",             // 4
      "    u = heap.pop(); mark u settled on that side",                     // 5
      "    for each road from u (reversed for side B) to v, weight w:",       // 6
      "        if dist[u] + w < dist[v]: update dist[v], parent[v]; push/decrease", // 7
      "        if v reached by the other side:",                              // 8
      "            best = min(best, distF[v] + distB[v]); meet = v",          // 9
      "join path start -> meet (forward) and meet -> end (backward)",         // 10
  };
  return lines;
}

Result bidijkstra(const Graph& g, const Query& q, Recorder& rec) {
  Result r;
  const std::vector<Seed> S = q.source_seeds(), T = q.target_seeds();
  std::vector<double> distF(g.n, kInf), distB(g.n, kInf);
  std::vector<uint32_t> peF(g.n, kNone), peB(g.n, kNone);  // parent edges (forward edge ids)
  std::vector<uint8_t> setF(g.n, 0), setB(g.n, 0);
  IndexedMinHeap heapF(g.n), heapB(g.n);
  double best = q.usable_direct_cost();
  uint32_t meet = kNone;

  rec.line(1);
  auto seed = [&](const std::vector<Seed>& seeds, std::vector<double>& dist, IndexedMinHeap& heap, const char* side) {
    for (const Seed& s : seeds) {
      if (s.cost >= dist[s.node]) continue;
      dist[s.node] = s.cost;
      if (heap.push_or_decrease(s.node, s.cost)) r.stats.heap_pushes++;
      if (rec.full()) rec.emit({{"type", "push"}, {"node", s.node}, {"key", s.cost}, {"side", side}});
    }
  };
  seed(S, distF, heapF, "f");
  seed(T, distB, heapB, "b");
  // A start junction that is also an end junction is already a complete route.
  for (const Seed& s : S) {
    if (distB[s.node] < kInf && distF[s.node] + distB[s.node] < best) {
      best = distF[s.node] + distB[s.node];
      meet = s.node;
    }
  }

  while (!heapF.empty() && !heapB.empty()) {
    rec.line(2);
    rec.line(3);
    if (heapF.top().key + heapB.top().key >= best) break;

    rec.line(4);
    const bool forward = heapF.top().key <= heapB.top().key;
    const char* side = forward ? "f" : "b";
    IndexedMinHeap& heap = forward ? heapF : heapB;
    std::vector<double>& dist = forward ? distF : distB;
    std::vector<double>& other = forward ? distB : distF;
    std::vector<uint32_t>& pe = forward ? peF : peB;
    std::vector<uint8_t>& settled = forward ? setF : setB;

    rec.line(5, side);
    const auto [u, du] = heap.pop();
    r.stats.heap_pops++;
    if (rec.full()) rec.emit({{"type", "pop"}, {"node", u}, {"key", du}, {"side", side}});
    rec.heap(heap, side);
    settled[u] = 1;
    r.stats.nodes_settled++;
    if (rec.detail == Detail::Wave) (forward ? rec.wave : rec.wave_back).push_back(u);
    if (rec.full()) rec.emit({{"type", "settle"}, {"node", u}, {"dist", du}, {"side", side}});

    // Forward side walks u's outgoing edges; backward side walks incoming edges
    // (the reverse CSR), but always records the FORWARD edge id.
    const uint32_t begin = forward ? g.offsets[u] : g.r_offsets[u];
    const uint32_t end = forward ? g.offsets[u + 1] : g.r_offsets[u + 1];
    for (uint32_t k = begin; k < end; ++k) {
      const uint32_t e = forward ? k : g.r_edge[k];
      if (q.is_closed(e)) continue;
      const uint32_t v = forward ? g.targets[k] : g.r_sources[k];
      if (settled[v]) continue;
      rec.line(6, side);
      const double w = g.weight(e, q.weight);
      const double nd = du + w;
      r.stats.edges_relaxed++;
      rec.line(7, side);
      const bool improved = nd < dist[v];
      if (rec.full()) rec.emit({{"type", "relax"}, {"from", u}, {"to", v}, {"edge", e}, {"weight", w},
                {"newDist", nd}, {"improved", improved}, {"side", side}});
      if (improved) {
        dist[v] = nd;
        pe[v] = e;
        if (heap.push_or_decrease(v, nd)) {
          r.stats.heap_pushes++;
          if (rec.full()) rec.emit({{"type", "push"}, {"node", v}, {"key", nd}, {"side", side}});
        } else {
          r.stats.decrease_keys++;
          if (rec.full()) rec.emit({{"type", "decrease"}, {"node", v}, {"key", nd}, {"side", side}});
        }
        rec.heap(heap, side);
      }
      rec.line(8, side);
      if (other[v] < kInf && dist[v] + other[v] < best) {
        rec.line(9, side);
        best = dist[v] + other[v];
        meet = v;
        if (rec.full()) rec.emit({{"type", "meet"}, {"node", v}, {"best", best}});
      }
    }
  }

  if (best == kInf) return r;
  r.found = true;
  r.cost = best;
  if (meet == kNone) {  // the direct same-road route won
    r.direct = true;
    r.direct_piece = q.direct;
    return r;
  }

  rec.line(10);
  // Forward half: start seed -> meet, from forward parent edges.
  build_path_to_seed(g, meet, peF, S, distF, r);
  // Backward half: meet -> end seed. peB[v] is the forward edge v -> next.
  uint32_t v = meet;
  while (peB[v] != kNone) {
    const uint32_t e = peB[v];
    r.path_edges.push_back(e);
    v = g.targets[e];
    r.path_nodes.push_back(v);
  }
  // v has no backward parent: the backward search started there, from the
  // end seed whose cost equals distB[v].
  for (const Seed& t : T) {
    if (t.node == v && std::abs(t.cost - distB[v]) <= 1e-9 * std::max(1.0, distB[v])) {
      r.end_piece = t;
      break;
    }
  }
  if (rec.full()) rec.emit({{"type", "path"}, {"nodes", r.path_nodes}});
  return r;
}

}  // namespace pickpak
