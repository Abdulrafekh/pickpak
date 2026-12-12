// Snap-to-road and partial-road routing tests.
//   - RoadIndex (grid) finds the same closest road as checking every road
//   - routes that start/end partway along roads (seeds) cost exactly what
//     Bellman-Ford finds on a graph with an extra super-start and super-end
//   - a same-road "direct" route wins when it is cheapest
#include <cmath>
#include <random>

#include "catch_amalgamated.hpp"
#include "geo.hpp"
#include "road_index.hpp"
#include "search.hpp"

using namespace pickpak;

namespace {

Graph random_graph(uint32_t n, uint32_t extra, uint32_t seed) {
  std::mt19937 rng(seed);
  std::uniform_real_distribution<double> lat(33.0, 33.5), lon(71.0, 71.5);
  std::uniform_real_distribution<double> detour(1.0, 1.5), speed(8.0, 30.0);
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
  for (uint32_t i = 1; i < n; ++i) add(i, rng() % i, true);
  for (uint32_t k = 0; k < extra; ++k) {
    const uint32_t a = rng() % n, b = rng() % n;
    if (a != b) add(a, b, rng() % 4 != 0);
  }
  return Graph::from_edges(n, coords, edges);
}

// Same maths as RoadIndex::project_onto, applied to EVERY road: the oracle.
double brute_nearest_road(const Graph& g, double lat, double lon) {
  const double kx = std::cos(deg2rad(lat)) * 111195.0, ky = 111195.0;
  double best = 1e18;
  for (uint32_t e = 0; e < g.m; ++e) {
    const auto pts = edge_polyline(g, e);
    for (size_t i = 1; i < pts.size(); ++i) {
      const double ax = (pts[i - 1].second - lon) * kx, ay = (pts[i - 1].first - lat) * ky;
      const double bx = (pts[i].second - lon) * kx, by = (pts[i].first - lat) * ky;
      const double dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const double t = l2 > 0 ? std::clamp(-(ax * dx + ay * dy) / l2, 0.0, 1.0) : 0.0;
      best = std::min(best, std::hypot(ax + t * dx, ay + t * dy));
    }
  }
  return best;
}

double bellman_ford(uint32_t n, const std::vector<Graph::EdgeIn>& edges, uint32_t s, uint32_t t, bool by_time) {
  std::vector<double> d(n, kInf);
  d[s] = 0;
  for (uint32_t round = 0; round < n; ++round) {
    bool changed = false;
    for (const auto& e : edges) {
      const double w = by_time ? e.time_s : e.length_m;
      if (d[e.from] + w < d[e.to]) {
        d[e.to] = d[e.from] + w;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return d[t];
}

}  // namespace

TEST_CASE("road index: grid search matches checking every road", "[snap]") {
  const Graph g = random_graph(300, 300, 21);
  RoadIndex idx;
  idx.build(g);
  std::mt19937 rng(4);
  std::uniform_real_distribution<double> lat(32.95, 33.55), lon(70.95, 71.55);
  for (int q = 0; q < 2000; ++q) {
    const double la = lat(rng), lo = lon(rng);
    RoadIndex::Hit hit;
    REQUIRE(idx.nearest(la, lo, hit, 200));
    REQUIRE(std::abs(hit.distance_m - brute_nearest_road(g, la, lo)) < 0.01);
    REQUIRE(hit.fraction >= 0.0);
    REQUIRE(hit.fraction <= 1.0);
  }
}

TEST_CASE("road index: a click on a road snaps onto it, partway along", "[snap]") {
  // One straight 2-way road from (33.0, 71.0) to (33.0, 71.1): ~9.3 km.
  const std::vector<float> coords = {33.0f, 71.0f, 33.0f, 71.1f};
  const Graph g = Graph::from_edges(2, coords, {{0, 1, 9300, 300}, {1, 0, 9300, 300}});
  RoadIndex idx;
  idx.build(g);
  RoadIndex::Hit hit;
  REQUIRE(idx.nearest(33.001, 71.025, hit));  // ~110 m north of the quarter point
  REQUIRE(std::abs(hit.fraction - (hit.edge == 0 ? 0.25 : 0.75)) < 0.01);
  REQUIRE(std::abs(hit.distance_m - 111.2) < 2.0);
  REQUIRE(std::abs(hit.lat - 33.0) < 1e-6);
}

TEST_CASE("seeds: partial-road routes equal Bellman-Ford with a super start and end", "[seeds]") {
  for (uint32_t seed = 1; seed <= 10; ++seed) {
    const Graph g = random_graph(120, 200, seed * 7);
    std::mt19937 rng(seed);
    std::uniform_real_distribution<double> extra(0.0, 1.0);
    for (Weight w : {Weight::Time, Weight::Distance}) {
      for (int k = 0; k < 10; ++k) {
        Query q;
        q.weight = w;
        // The "clicked" end point: somewhere near a random junction.
        const uint32_t near = rng() % g.n;
        q.target_lat = g.lat(near) + 0.001;
        q.target_lon = g.lon(near) - 0.001;
        const double per_m = (w == Weight::Time ? 1.0 / g.max_speed_mps : 1.0);
        for (int s = 0; s < 2; ++s) q.sources.push_back(Seed{static_cast<uint32_t>(rng() % g.n), extra(rng) * 500});
        for (int s = 0; s < 2; ++s) {
          const uint32_t t = rng() % g.n;
          // An end seed must owe at least the straight-line cost to the point (as real road pieces do).
          const double owe = haversine_m(g.lat(t), g.lon(t), q.target_lat, q.target_lon) * per_m * (1 + extra(rng));
          q.targets.push_back(Seed{t, owe});
        }

        // Oracle: node n = super start, n+1 = super end.
        std::vector<Graph::EdgeIn> edges;
        for (uint32_t u = 0; u < g.n; ++u)
          for (uint32_t e = g.offsets[u]; e < g.offsets[u + 1]; ++e) edges.push_back({u, g.targets[e], g.length_m[e], g.time_s[e]});
        for (const Seed& s : q.sources) edges.push_back({g.n, s.node, static_cast<float>(s.cost), static_cast<float>(s.cost)});
        for (const Seed& t : q.targets) edges.push_back({t.node, g.n + 1, static_cast<float>(t.cost), static_cast<float>(t.cost)});
        const double expect = bellman_ford(g.n + 2, edges, g.n, g.n + 1, w == Weight::Time);

        Recorder r1, r2, r3, r4;
        const Result d = dijkstra(g, q, r1), a = astar(g, q, r2), b = bidijkstra(g, q, r3), f = bfs(g, q, r4);
        if (expect == kInf) {
          REQUIRE_FALSE(d.found);
          REQUIRE_FALSE(a.found);
          REQUIRE_FALSE(b.found);
          REQUIRE_FALSE(f.found);
          continue;
        }
        const double tol = 1e-3 * std::max(1.0, expect);  // seed costs went through float in the oracle
        REQUIRE(std::abs(d.cost - expect) <= tol);
        REQUIRE(std::abs(a.cost - expect) <= tol);
        REQUIRE(std::abs(b.cost - expect) <= tol);
        REQUIRE(f.found);
        REQUIRE(f.cost >= d.cost - tol);  // BFS minimises segments, never beats Dijkstra on cost
        // Each path runs from a start seed's junction to an end seed's junction.
        for (const Result* r : {&d, &a, &b, &f}) {
          REQUIRE(r->path_edges.size() + 1 == r->path_nodes.size());
          bool starts = false, ends = false;
          for (const Seed& s : q.sources) starts |= (s.node == r->path_nodes.front());
          for (const Seed& t : q.targets) ends |= (t.node == r->path_nodes.back());
          REQUIRE(starts);
          REQUIRE(ends);
          for (size_t i = 0; i < r->path_edges.size(); ++i) {
            REQUIRE(g.source_of(r->path_edges[i]) == r->path_nodes[i]);
            REQUIRE(g.targets[r->path_edges[i]] == r->path_nodes[i + 1]);
          }
        }
      }
    }
  }
}

TEST_CASE("seeds: same-road direct route wins when it is cheapest", "[seeds]") {
  const Graph g = random_graph(80, 120, 3);
  Query q;
  q.sources = {Seed{0, 5000.0}};
  q.targets = {Seed{1, 5000.0}};
  q.direct_cost = 1.0;  // a short stretch along one road
  q.direct = Seed{0, 0.0, 0, 0.2, 0.3};
  for (auto algo : {dijkstra, astar, bidijkstra, bfs}) {
    Recorder rec;
    const Result r = algo(g, q, rec);
    REQUIRE(r.found);
    REQUIRE(r.direct);
    REQUIRE(r.cost == 1.0);
  }
}

TEST_CASE("graph helpers: source_of and reverse_of", "[graph]") {
  const Graph g = random_graph(100, 150, 9);
  for (uint32_t u = 0; u < g.n; ++u) {
    for (uint32_t e = g.offsets[u]; e < g.offsets[u + 1]; ++e) {
      REQUIRE(g.source_of(e) == u);
      const uint32_t r = g.reverse_of(e);
      if (r != kNone) {
        REQUIRE(g.source_of(r) == g.targets[e]);
        REQUIRE(g.targets[r] == u);
      }
    }
  }
}
