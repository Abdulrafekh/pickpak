// KD-tree tests: nearest neighbour must equal brute-force search.
#include <random>

#include "catch_amalgamated.hpp"
#include "geo.hpp"
#include "graph.hpp"
#include "kdtree.hpp"

using namespace pickpak;

TEST_CASE("kdtree: matches brute force on 10,000 random queries", "[kdtree]") {
  std::mt19937 rng(7);
  // Points spread over roughly Pakistan's bounding box.
  std::uniform_real_distribution<double> lat(24.0, 37.0), lon(61.0, 77.0);
  const uint32_t n = 20000;
  std::vector<float> coords;
  for (uint32_t i = 0; i < n; ++i) {
    coords.push_back(static_cast<float>(lat(rng)));
    coords.push_back(static_cast<float>(lon(rng)));
  }
  const Graph g = Graph::from_edges(n, coords, {});
  KDTree kd;
  kd.build(g);

  // Chord distance on the unit sphere ranks points exactly like haversine,
  // so the tree's answer must be as close as the brute-force best (to within
  // floating-point noise: 1 millimetre).
  for (int q = 0; q < 10000; ++q) {
    const double qa = lat(rng), qo = lon(rng);
    double best = 1e18;
    for (uint32_t v = 0; v < n; ++v) best = std::min(best, haversine_m(qa, qo, g.lat(v), g.lon(v)));
    const auto hit = kd.nearest(qa, qo);
    REQUIRE(hit.distance_m <= best + 0.001);
  }
}

TEST_CASE("kdtree: finds an exact point", "[kdtree]") {
  const std::vector<float> coords = {33.58f, 71.44f, 31.52f, 74.35f, 24.86f, 67.00f};
  const Graph g = Graph::from_edges(3, coords, {});
  KDTree kd;
  kd.build(g);
  REQUIRE(kd.nearest(31.52, 74.35).node == 1);
  REQUIRE(kd.nearest(24.9, 67.1).node == 2);
}
