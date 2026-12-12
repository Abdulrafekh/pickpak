// Rider round planning tests, on random asymmetric time tables
// (cost i -> j may differ from j -> i, like one-way roads).
//   - Held-Karp equals trying every order (brute force) for n <= 7
//   - 2-opt is never worse than nearest neighbour, and is a valid round
//   - every round visits each stop exactly once
#include <algorithm>
#include <cmath>
#include <numeric>
#include <random>

#include "catch_amalgamated.hpp"
#include "tsp.hpp"

using namespace pickpak;

namespace {
Matrix random_matrix(int n, unsigned seed) {
  std::mt19937 rng(seed);
  std::uniform_real_distribution<double> x(0, 100), noise(0, 15);
  std::vector<double> px(n + 1), py(n + 1);
  for (int i = 0; i <= n; ++i) { px[i] = x(rng); py[i] = x(rng); }
  Matrix m(n + 1, std::vector<double>(n + 1, 0));
  for (int i = 0; i <= n; ++i)
    for (int j = 0; j <= n; ++j)
      if (i != j) m[i][j] = std::hypot(px[i] - px[j], py[i] - py[j]) + noise(rng);
  return m;
}

double brute_force(const Matrix& m) {
  std::vector<int> order(m.size() - 1);
  std::iota(order.begin(), order.end(), 1);
  double best = 1e18;
  do best = std::min(best, tour_cost(m, order));
  while (std::next_permutation(order.begin(), order.end()));
  return best;
}

bool valid_round(const std::vector<int>& order, int n) {
  std::vector<int> s = order;
  std::sort(s.begin(), s.end());
  std::vector<int> want(n);
  std::iota(want.begin(), want.end(), 1);
  return s == want;
}
}  // namespace

TEST_CASE("held-karp finds the true best round (vs brute force)", "[tsp]") {
  for (int n = 1; n <= 7; ++n) {
    for (unsigned seed = 1; seed <= 15; ++seed) {
      const Matrix m = random_matrix(n, seed * 31 + n);
      const Tour hk = held_karp(m);
      REQUIRE(valid_round(hk.order, n));
      REQUIRE(std::abs(hk.cost - tour_cost(m, hk.order)) < 1e-9);
      REQUIRE(std::abs(hk.cost - brute_force(m)) < 1e-9);
    }
  }
}

TEST_CASE("2-opt improves nearest neighbour and never beats the optimum", "[tsp]") {
  for (int n = 3; n <= 12; ++n) {
    for (unsigned seed = 1; seed <= 10; ++seed) {
      const Matrix m = random_matrix(n, seed * 97 + n);
      const Tour nn = nearest_neighbour(m);
      std::vector<TwoOptSwap> swaps;
      const Tour two = two_opt(m, nn, &swaps);
      const Tour hk = held_karp(m);
      REQUIRE(valid_round(nn.order, n));
      REQUIRE(valid_round(two.order, n));
      REQUIRE(two.cost <= nn.cost + 1e-9);
      REQUIRE(two.cost >= hk.cost - 1e-9);
      // The swap log replays to the final round, each swap a real gain.
      double cost = nn.cost;
      for (const auto& s : swaps) {
        REQUIRE(s.gain > 0);
        cost -= s.gain;
      }
      REQUIRE(std::abs(cost - two.cost) < 1e-6);
      if (!swaps.empty()) REQUIRE(swaps.back().order_after == two.order);
    }
  }
}

TEST_CASE("one stop: there and back", "[tsp]") {
  const Matrix m = {{0, 5}, {7, 0}};
  REQUIRE(nearest_neighbour(m).cost == 12);
  REQUIRE(held_karp(m).cost == 12);
  REQUIRE(held_karp(m).order == std::vector<int>{1});
}
