// Breadth-first search: the route with the FEWEST road segments.
//
// BFS ignores edge weights entirely. It explores in rings: first every node
// 1 segment away, then 2 segments away, and so on, using a FIFO queue.
// The first time it reaches an end junction, the route has the fewest
// segments, but it may be much longer in kilometres than Dijkstra's. That
// contrast is exactly what the Route Finder shows.
//
// Time: O(V + E)   Space: O(V)
// The queue is our own: a vector plus a "head" index. Pushing appends at the
// back, popping just moves head forward, so both are O(1).
#include "search.hpp"

namespace pickpak {

const std::vector<std::string>& bfs_pseudocode() {
  static const std::vector<std::string> lines = {
      "mark every start visited; queue.push(each start)",  // 1
      "while queue is not empty:",                         // 2
      "    u = queue.pop_front()",                         // 3
      "    if u is the end: stop",                         // 4
      "    for each road u -> v:",                         // 5
      "        if v not visited:",                         // 6
      "            mark v visited; parent[v] = u",         // 7
      "            queue.push_back(v)",                    // 8
  };
  return lines;
}

namespace {
class FifoQueue {
 public:
  void push(uint32_t v) { items_.push_back(v); }
  uint32_t pop() { return items_[head_++]; }
  bool empty() const { return head_ == items_.size(); }

 private:
  std::vector<uint32_t> items_;
  size_t head_ = 0;
};
}  // namespace

Result bfs(const Graph& g, const Query& q, Recorder& rec) {
  Result r;
  const std::vector<Seed> S = q.source_seeds(), T = q.target_seeds();

  // Start and end on the same road: zero junctions to cross, nothing beats it.
  if (q.usable_direct_cost() < kInf) {
    r.found = true;
    r.direct = true;
    r.direct_piece = q.direct;
    r.cost = q.usable_direct_cost();
    return r;
  }

  std::vector<uint8_t> visited(g.n, 0);
  std::vector<uint32_t> parent_edge(g.n, kNone);
  std::vector<uint32_t> hops(g.n, 0);
  std::vector<double> start_cost(g.n, kInf);  // for picking the start piece afterwards
  FifoQueue queue;

  rec.line(1);
  for (const Seed& s : S) {
    if (visited[s.node]) continue;
    visited[s.node] = 1;
    start_cost[s.node] = s.cost;
    queue.push(s.node);
    r.stats.heap_pushes++;
    if (rec.full()) rec.emit({{"type", "enqueue"}, {"node", s.node}});
  }

  int end_seed = -1;
  uint32_t end_node = kNone;
  while (!queue.empty()) {
    rec.line(2);
    rec.line(3);
    const uint32_t u = queue.pop();
    r.stats.heap_pops++;
    r.stats.nodes_settled++;
    if (rec.detail == Detail::Wave) rec.wave.push_back(u);
    if (rec.full()) rec.emit({{"type", "dequeue"}, {"node", u}});
    if (rec.full()) rec.emit({{"type", "settle"}, {"node", u}, {"dist", hops[u]}});
    const int k = target_seed_at(T, u);
    if (k >= 0) {
      rec.line(4);
      end_seed = k;
      end_node = u;
      break;
    }
    for (uint32_t e = g.offsets[u]; e < g.offsets[u + 1]; ++e) {
      if (q.is_closed(e)) continue;
      const uint32_t v = g.targets[e];
      rec.line(5);
      r.stats.edges_relaxed++;
      rec.line(6);
      const bool fresh = !visited[v];
      if (rec.full()) rec.emit({{"type", "relax"}, {"from", u}, {"to", v}, {"edge", e}, {"weight", 1},
                {"newDist", hops[u] + 1}, {"improved", fresh}});
      if (!fresh) continue;
      rec.line(7);
      visited[v] = 1;
      parent_edge[v] = e;
      hops[v] = hops[u] + 1;
      rec.line(8);
      queue.push(v);
      r.stats.heap_pushes++;
      if (rec.full()) rec.emit({{"type", "enqueue"}, {"node", v}});
    }
  }

  if (end_seed >= 0) {
    r.found = true;
    build_path_to_seed(g, end_node, parent_edge, S, start_cost, r);
    r.end_piece = T[end_seed];
    // Report BFS's route in the same unit as the other algorithms so the
    // comparison is fair: its real travel time / distance.
    double c = r.start_piece.cost + r.end_piece.cost;
    for (uint32_t e : r.path_edges) c += g.weight(e, q.weight);
    r.cost = c;
    if (rec.full()) rec.emit({{"type", "path"}, {"nodes", r.path_nodes}});
  }
  return r;
}

}  // namespace pickpak
