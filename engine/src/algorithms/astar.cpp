// A* search: Dijkstra plus a sense of direction.
//
// Dijkstra orders the heap by g(v) = distance from the start so far.
// A* orders it by f(v) = g(v) + h(v), where h(v) is an ESTIMATE of the
// remaining distance to the end point. Nodes that point toward the end get
// smaller f and are explored first, so the search becomes a narrow beam
// instead of a circle.
//
// Our heuristic:
//   distance weights: h(v) = straight-line (haversine) distance v -> end point
//   time weights:     h(v) = straight-line distance / fastest speed in the graph
// No road is shorter than the straight line, and no road is faster than the
// fastest road, so h never overestimates ("admissible"). It also never drops
// by more than an edge's weight from one node to the next ("consistent").
// Consistency is what lets us settle each node once, exactly like Dijkstra,
// and still get exactly Dijkstra's answer. The tests check that.
//
// Stopping works like our Dijkstra: keep the best complete route found
// (g at an end junction + rest of the road to the point) and stop when the
// smallest f in the heap is >= best. Because h is admissible, f is a lower
// bound on any route through that node, so nothing left can beat best.
//
// Time: O((V + E) log V) worst case (same as Dijkstra); far fewer nodes in practice.
#include <cmath>

#include "geo.hpp"
#include "search.hpp"

namespace pickpak {

const std::vector<std::string>& astar_pseudocode() {
  static const std::vector<std::string> lines = {
      "for each node v: g[v] = INF",                                         // 1
      "for each start s: g[s] = cost(s); heap.push(s, g[s] + h(s))   # f = g + h",  // 2
      "while heap is not empty and heap.min < best:",                        // 3
      "    u = heap.pop()                # smallest f = g + h",              // 4
      "    mark u as settled",                                               // 5
      "    if u is the end: best = g[u] + rest(u); stop if nothing can beat it",  // 6
      "    for each road u -> v with weight w:",                             // 7
      "        if g[u] + w < g[v]:",                                         // 8
      "            g[v] = g[u] + w; parent[v] = u",                          // 9
      "            heap.push(v) or heap.decrease_key(v, g[v] + h(v))",       // 10
  };
  return lines;
}

Result astar(const Graph& g, const Query& q, Recorder& rec) {
  Result r;
  const std::vector<Seed> S = q.source_seeds(), T = q.target_seeds();
  const double tlat = std::isnan(q.target_lat) ? g.lat(T.front().node) : q.target_lat;
  const double tlon = std::isnan(q.target_lon) ? g.lon(T.front().node) : q.target_lon;
  // Tiny safety factor: float32 coordinates and rounding could otherwise make
  // h exceed the true remaining cost by a hair, breaking consistency.
  const double scale = (q.weight == Weight::Time ? 1.0 / g.max_speed_mps : 1.0) * (1.0 - 1e-6);
  auto h = [&](uint32_t v) { return haversine_m(g.lat(v), g.lon(v), tlat, tlon) * scale; };

  std::vector<double> gd(g.n, kInf);
  std::vector<uint32_t> parent_edge(g.n, kNone);
  std::vector<uint8_t> settled(g.n, 0);
  IndexedMinHeap heap(g.n);
  double best = q.usable_direct_cost();
  int best_target = -1;

  rec.line(1);
  rec.line(2);
  for (const Seed& s : S) {
    if (s.cost >= gd[s.node]) continue;
    gd[s.node] = s.cost;
    const double hs = h(s.node), f = s.cost + hs;
    if (heap.push_or_decrease(s.node, f)) r.stats.heap_pushes++;
    if (rec.full()) rec.emit({{"type", "push"}, {"node", s.node}, {"key", f}, {"g", s.cost}, {"h", hs}});
  }
  rec.heap(heap);

  while (!heap.empty()) {
    rec.line(3);
    if (heap.top().key >= best) break;
    rec.line(4);
    const auto [u, fu] = heap.pop();
    r.stats.heap_pops++;
    if (rec.full()) rec.emit({{"type", "pop"}, {"node", u}, {"key", fu}});
    rec.heap(heap);

    rec.line(5);
    settled[u] = 1;
    r.stats.nodes_settled++;
    if (rec.detail == Detail::Wave) rec.wave.push_back(u);
    if (rec.full()) rec.emit({{"type", "settle"}, {"node", u}, {"dist", gd[u]}});

    const int k = target_seed_at(T, u);
    if (k >= 0) {
      rec.line(6);
      if (gd[u] + T[k].cost < best) {
        best = gd[u] + T[k].cost;
        best_target = k;
      }
      if (best <= fu) break;  // f only grows from here, and f bounds every route
    }

    for (uint32_t e = g.offsets[u]; e < g.offsets[u + 1]; ++e) {
      if (q.is_closed(e)) continue;
      const uint32_t v = g.targets[e];
      if (settled[v]) continue;
      rec.line(7);
      const double w = g.weight(e, q.weight);
      const double ng = gd[u] + w;
      r.stats.edges_relaxed++;
      rec.line(8);
      const bool improved = ng < gd[v];
      if (rec.full()) rec.emit({{"type", "relax"}, {"from", u}, {"to", v}, {"edge", e}, {"weight", w},
                {"newDist", ng}, {"improved", improved}});
      if (!improved) continue;
      rec.line(9);
      gd[v] = ng;
      parent_edge[v] = e;
      rec.line(10);
      const double hv = h(v);
      const double f = ng + hv;
      if (heap.push_or_decrease(v, f)) {
        r.stats.heap_pushes++;
        if (rec.full()) rec.emit({{"type", "push"}, {"node", v}, {"key", f}, {"g", ng}, {"h", hv}});
      } else {
        r.stats.decrease_keys++;
        if (rec.full()) rec.emit({{"type", "decrease"}, {"node", v}, {"key", f}, {"g", ng}, {"h", hv}});
      }
      rec.heap(heap);
    }
  }

  if (best < kInf) {
    r.found = true;
    r.cost = best;
    if (best_target < 0) {
      r.direct = true;
      r.direct_piece = q.direct;
    } else {
      build_path_to_seed(g, T[best_target].node, parent_edge, S, gd, r);
      r.end_piece = T[best_target];
    }
    if (rec.full()) rec.emit({{"type", "path"}, {"nodes", r.path_nodes}});
  }
  return r;
}

}  // namespace pickpak
