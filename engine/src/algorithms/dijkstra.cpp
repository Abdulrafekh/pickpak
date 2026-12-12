// Dijkstra's algorithm: shortest (or fastest) route from start to end.
//
// Idea: grow a "settled" region outward from the start, always settling the
// unsettled node with the smallest known distance next. With non-negative
// edge weights, that node's distance can never improve later, so it is final.
//
// Time:  O((V + E) log V) with our binary heap
//        (each node popped once, each edge can cause one O(log V) decrease-key)
// Space: O(V) for dist / parent / heap position arrays
//
// Starts and ends partway along a road (see Seed in search.hpp):
//   - every start seed goes into the heap with the cost already paid
//   - reaching a target junction gives a complete route: dist + the rest of
//     the road to the clicked point. We keep the best one found ("best").
//   - we stop when the smallest key in the heap is >= best: every remaining
//     node is already at least that far, so no better route can appear.
// For a plain junction-to-junction query this stops exactly when the target
// is popped, which is textbook Dijkstra.
#include <algorithm>
#include <unordered_map>

#include "search.hpp"

namespace pickpak {

const std::vector<std::string>& dijkstra_pseudocode() {
  static const std::vector<std::string> lines = {
      "for each node v: dist[v] = INF",                                    // 1
      "for each start s: dist[s] = cost(s); heap.push(s)",                  // 2
      "while heap is not empty and heap.min < best:",                       // 3
      "    u = heap.pop()          # closest unsettled node",              // 4
      "    mark u as settled",                                              // 5
      "    if u is the end: best = dist[u] + rest(u); stop if nothing can beat it",  // 6
      "    for each road u -> v with weight w:",                            // 7
      "        if dist[u] + w < dist[v]:",                                  // 8
      "            dist[v] = dist[u] + w; parent[v] = u",                   // 9
      "            heap.push(v) or heap.decrease_key(v)",                   // 10
  };
  return lines;
}

Result dijkstra(const Graph& g, const Query& q, Recorder& rec) {
  Result r;
  const std::vector<Seed> S = q.source_seeds(), T = q.target_seeds();
  std::vector<double> dist(g.n, kInf);
  std::vector<uint32_t> parent_edge(g.n, kNone);
  std::vector<uint8_t> settled(g.n, 0);
  IndexedMinHeap heap(g.n);
  double best = q.usable_direct_cost();  // best complete route found so far
  int best_target = -1;                  // -1 = the direct same-road route

  rec.line(1);
  rec.line(2);
  for (const Seed& s : S) {
    if (s.cost >= dist[s.node]) continue;
    dist[s.node] = s.cost;
    if (heap.push_or_decrease(s.node, s.cost)) r.stats.heap_pushes++;
    if (rec.full()) rec.emit({{"type", "push"}, {"node", s.node}, {"key", s.cost}});
  }
  rec.heap(heap);

  while (!heap.empty()) {
    rec.line(3);
    if (heap.top().key >= best) break;  // nothing left can beat the best route
    rec.line(4);
    const auto [u, du] = heap.pop();
    r.stats.heap_pops++;
    if (rec.full()) rec.emit({{"type", "pop"}, {"node", u}, {"key", du}});
    rec.heap(heap);

    rec.line(5);
    settled[u] = 1;
    r.stats.nodes_settled++;
    if (rec.detail == Detail::Wave) rec.wave.push_back(u);
    if (rec.full()) rec.emit({{"type", "settle"}, {"node", u}, {"dist", du}});

    const int k = target_seed_at(T, u);
    if (k >= 0) {
      rec.line(6);
      if (du + T[k].cost < best) {
        best = du + T[k].cost;
        best_target = k;
      }
      if (best <= du) break;  // every other route costs at least du
    }

    for (uint32_t e = g.offsets[u]; e < g.offsets[u + 1]; ++e) {
      if (q.is_closed(e)) continue;
      const uint32_t v = g.targets[e];
      if (settled[v]) continue;  // already final; no shorter way exists
      rec.line(7);
      const double w = g.weight(e, q.weight);
      const double nd = du + w;
      r.stats.edges_relaxed++;
      rec.line(8);
      const bool improved = nd < dist[v];
      if (rec.full()) rec.emit({{"type", "relax"}, {"from", u}, {"to", v}, {"edge", e}, {"weight", w},
                {"newDist", nd}, {"improved", improved}});
      if (!improved) continue;

      rec.line(9);
      dist[v] = nd;
      parent_edge[v] = e;
      rec.line(10);
      if (heap.push_or_decrease(v, nd)) {
        r.stats.heap_pushes++;
        if (rec.full()) rec.emit({{"type", "push"}, {"node", v}, {"key", nd}});
      } else {
        r.stats.decrease_keys++;
        if (rec.full()) rec.emit({{"type", "decrease"}, {"node", v}, {"key", nd}});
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
      build_path_to_seed(g, T[best_target].node, parent_edge, S, dist, r);
      r.end_piece = T[best_target];
    }
    if (rec.full()) rec.emit({{"type", "path"}, {"nodes", r.path_nodes}});
  }
  return r;
}

}  // namespace pickpak

namespace pickpak {

// One search, many destinations: the travel cost from one start point to
// every point in `targets` (each point = its own set of end seeds). Used to
// fill the rider's stop-to-stop time table with one Dijkstra per stop instead
// of one per pair. It stops once every destination's cost is final: when the
// smallest key left in the heap is >= the largest best cost still needed.
std::vector<double> dijkstra_one_to_many(const Graph& g, const std::vector<Seed>& sources,
                                         const std::vector<std::vector<Seed>>& targets, std::vector<double> best,
                                         Weight weight, const std::unordered_set<uint32_t>* closed, Stats& stats) {
  std::unordered_map<uint32_t, std::vector<std::pair<size_t, double>>> ends_at;  // junction -> (point, rest cost)
  for (size_t k = 0; k < targets.size(); ++k)
    for (const Seed& t : targets[k])
      if (!(closed && t.edge != kNone && closed->count(t.edge))) ends_at[t.node].push_back({k, t.cost});

  std::vector<double> dist(g.n, kInf);
  std::vector<uint8_t> settled(g.n, 0);
  IndexedMinHeap heap(g.n);
  for (const Seed& s : sources) {
    if (closed && s.edge != kNone && closed->count(s.edge)) continue;
    if (s.cost >= dist[s.node]) continue;
    dist[s.node] = s.cost;
    heap.push_or_decrease(s.node, s.cost);
    stats.heap_pushes++;
  }
  auto worst_needed = [&]() { return *std::max_element(best.begin(), best.end()); };
  double need = best.empty() ? 0.0 : worst_needed();
  while (!heap.empty() && heap.top().key < need) {
    const auto [u, du] = heap.pop();
    stats.heap_pops++;
    settled[u] = 1;
    stats.nodes_settled++;
    const auto it = ends_at.find(u);
    if (it != ends_at.end()) {
      for (const auto& [k, rest] : it->second) best[k] = std::min(best[k], du + rest);
      need = worst_needed();
    }
    for (uint32_t e = g.offsets[u]; e < g.offsets[u + 1]; ++e) {
      if (closed && closed->count(e)) continue;
      const uint32_t v = g.targets[e];
      if (settled[v]) continue;
      stats.edges_relaxed++;
      const double nd = du + g.weight(e, weight);
      if (nd < dist[v]) {
        dist[v] = nd;
        if (heap.push_or_decrease(v, nd)) stats.heap_pushes++;
        else stats.decrease_keys++;
      }
    }
  }
  return best;
}

}  // namespace pickpak
