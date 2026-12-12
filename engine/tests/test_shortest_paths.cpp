// Shortest-path tests on random "road-like" graphs.
//   - Dijkstra distances equal Bellman-Ford (a simple, slow, obviously-correct oracle)
//   - A* and bidirectional Dijkstra return exactly Dijkstra's cost
//   - BFS hop count equals Dijkstra with every weight set to 1
//   - every returned path is a real chain of edges whose weights add up to the cost
//   - closed roads are never used
#include <cmath>
#include <random>
#include <unordered_set>

#include "catch_amalgamated.hpp"
#include "geo.hpp"
#include "search.hpp"

using namespace pickpak;

namespace {

// Random graph where every edge is at least as long as the straight line
// between its ends (like real roads), so A*'s heuristic stays admissible.
Graph random_road_graph(uint32_t n, uint32_t extra_edges, uint32_t seed) {
  std::mt19937 rng(seed);
  std::uniform_real_distribution<double> lat(33.0, 34.0), lon(71.0, 72.0);
  std::uniform_real_distribution<double> detour(1.0, 1.6), speed(8.0, 30.0);
  std::vector<float> coords;
  for (uint32_t i = 0; i < n; ++i) {
    coords.push_back(static_cast<float>(lat(rng)));
    coords.push_back(static_cast<float>(lon(rng)));
  }
  std::vector<Graph::EdgeIn> edges;
  auto add = [&](uint32_t a, uint32_t b, bool both) {
    const double d = haversine_m(coords[2 * a], coords[2 * a + 1], coords[2 * b], coords[2 * b + 1]);
    const float len = static_cast<float>(d * detour(rng) + 1.0);
    const float t = static_cast<float>(len / speed(rng));
    edges.push_back({a, b, len, t});
    if (both) edges.push_back({b, a, len, t});
  };
  for (uint32_t i = 1; i < n; ++i) add(i, rng() % i, true);  // spanning tree: connected
  for (uint32_t k = 0; k < extra_edges; ++k) {
    const uint32_t a = rng() % n, b = rng() % n;
    if (a != b) add(a, b, rng() % 4 != 0);  // some one-way roads
  }
  return Graph::from_edges(n, coords, edges);
}

std::vector<double> bellman_ford(const Graph& g, uint32_t s, Weight w) {
  std::vector<double> d(g.n, kInf);
  d[s] = 0;
  for (uint32_t round = 0; round + 1 < g.n; ++round) {
    bool changed = false;
    for (uint32_t u = 0; u < g.n; ++u) {
      if (d[u] == kInf) continue;
      for (uint32_t e = g.offsets[u]; e < g.offsets[u + 1]; ++e) {
        const double nd = d[u] + g.weight(e, w);
        if (nd < d[g.targets[e]]) {
          d[g.targets[e]] = nd;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return d;
}

void require_valid_path(const Graph& g, const Query& q, const Result& r, bool check_cost = true) {
  REQUIRE(r.found);
  REQUIRE(r.path_nodes.front() == q.source);
  REQUIRE(r.path_nodes.back() == q.target);
  REQUIRE(r.path_edges.size() + 1 == r.path_nodes.size());
  double sum = 0;
  for (size_t i = 0; i < r.path_edges.size(); ++i) {
    const uint32_t e = r.path_edges[i];
    const uint32_t u = r.path_nodes[i];
    REQUIRE(e >= g.offsets[u]);
    REQUIRE(e < g.offsets[u + 1]);  // edge leaves u
    REQUIRE(g.targets[e] == r.path_nodes[i + 1]);
    REQUIRE_FALSE(q.is_closed(e));
    sum += g.weight(e, q.weight);
  }
  if (check_cost) REQUIRE(std::abs(sum - r.cost) <= 1e-6 * std::max(1.0, r.cost));
}

}  // namespace

TEST_CASE("dijkstra equals bellman-ford; A* and bidirectional equal dijkstra", "[paths]") {
  for (uint32_t seed = 1; seed <= 12; ++seed) {
    const Graph g = random_road_graph(150, 300, seed);
    std::mt19937 rng(seed * 101);
    for (Weight w : {Weight::Time, Weight::Distance}) {
      for (int k = 0; k < 15; ++k) {
        Query q;
        q.source = rng() % g.n;
        q.target = rng() % g.n;
        q.weight = w;
        const auto oracle = bellman_ford(g, q.source, w);
        Recorder r1, r2, r3;
        const Result d = dijkstra(g, q, r1);
        const Result a = astar(g, q, r2);
        const Result b = bidijkstra(g, q, r3);
        if (oracle[q.target] == kInf) {
          REQUIRE_FALSE(d.found);
          REQUIRE_FALSE(a.found);
          REQUIRE_FALSE(b.found);
          continue;
        }
        const double tol = 1e-6 * std::max(1.0, oracle[q.target]);
        REQUIRE(std::abs(d.cost - oracle[q.target]) <= tol);
        REQUIRE(std::abs(a.cost - d.cost) <= tol);
        REQUIRE(std::abs(b.cost - d.cost) <= tol);
        require_valid_path(g, q, d);
        require_valid_path(g, q, a);
        require_valid_path(g, q, b);
        // A* must never explore more than Dijkstra.
        REQUIRE(a.stats.nodes_settled <= d.stats.nodes_settled);
      }
    }
  }
}

TEST_CASE("bfs finds the fewest-segment route", "[paths]") {
  const Graph g = random_road_graph(200, 400, 99);
  // Unit-weight copy: Dijkstra on it gives hop counts.
  std::vector<Graph::EdgeIn> unit;
  for (uint32_t u = 0; u < g.n; ++u)
    for (uint32_t e = g.offsets[u]; e < g.offsets[u + 1]; ++e) unit.push_back({u, g.targets[e], 1.0f, 1.0f});
  const Graph gu = Graph::from_edges(g.n, g.coords, unit);
  std::mt19937 rng(5);
  for (int k = 0; k < 50; ++k) {
    Query q;
    q.source = rng() % g.n;
    q.target = rng() % g.n;
    Recorder r1, r2;
    const Result b = bfs(g, q, r1);
    const Result d = dijkstra(gu, q, r2);
    REQUIRE(b.found == d.found);
    if (!b.found) continue;
    REQUIRE(b.path_edges.size() == static_cast<size_t>(d.cost));
    require_valid_path(g, q, b);
  }
}

TEST_CASE("closed roads are avoided", "[paths]") {
  const Graph g = random_road_graph(150, 300, 3);
  Query q;
  q.source = 0;
  q.target = 120;
  Recorder r0;
  const Result before = dijkstra(g, q, r0);
  REQUIRE(before.found);
  // Close every road on the best route; the new route must avoid them all.
  std::unordered_set<uint32_t> closed(before.path_edges.begin(), before.path_edges.end());
  q.closed = &closed;
  for (auto algo : {dijkstra, astar, bidijkstra, bfs}) {
    Recorder rec;
    const Result after = algo(g, q, rec);
    if (after.found) require_valid_path(g, q, after);
  }
  Recorder r1;
  const Result after = dijkstra(g, q, r1);
  if (after.found) REQUIRE(after.cost >= before.cost);
}

TEST_CASE("recorder: wave and full modes agree with the stats", "[recorder]") {
  const Graph g = random_road_graph(60, 100, 11);
  Query q;
  q.source = 0;
  q.target = 42;
  Recorder wave;
  const Result rw = dijkstra(g, q, wave);
  REQUIRE(wave.wave.size() == rw.stats.nodes_settled);
  REQUIRE(wave.events.empty());

  Recorder full;
  full.detail = Detail::Full;
  const Result rf = dijkstra(g, q, full);
  REQUIRE(rf.cost == rw.cost);
  size_t settles = 0;
  for (const auto& e : full.events)
    if (e["type"] == "settle") settles++;
  REQUIRE(settles == rf.stats.nodes_settled);
  REQUIRE(full.events.back()["type"] == "path");
  REQUIRE(full.events.back()["nodes"].get<std::vector<uint32_t>>() == rf.path_nodes);
}
