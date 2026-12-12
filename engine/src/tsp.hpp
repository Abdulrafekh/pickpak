#pragma once
// Rider round planning: the Travelling Salesman Problem (TSP).
//
// A rider leaves the warehouse (stop 0), visits every pickup once, and comes
// back. Which order is fastest? With n pickups there are n! orders, so
// checking them all is hopeless beyond ~10 stops. TSP is NP-hard: no known
// algorithm finds the best order quickly for every case. So we use:
//
//   1. Nearest neighbour  O(n^2)       always go to the closest unvisited stop.
//                                      Fast, but greedy: often tangled.
//   2. 2-opt              O(n^2) per pass, improve it: reverse a stretch
//                                      of the round whenever that makes it shorter
//                                      (removes crossings). Repeat until stuck.
//   3. Held-Karp          O(n^2 * 2^n) exact dynamic programming. Fine for
//                                      n <= 12 (about 600k states); used to measure
//                                      how close the heuristic got.
//
// cost[i][j] = travel time from stop i to stop j (may differ from j -> i
// because of one-way roads). Orders list stops 1..n; stop 0 is implicit at
// both ends.
#include <cstdint>
#include <vector>

namespace pickpak {

using Matrix = std::vector<std::vector<double>>;

struct Tour {
  std::vector<int> order;  // stops 1..n in visiting order
  double cost = 0;
};

struct TwoOptSwap {
  int i, j;           // reversed order[i..j]
  double gain;        // how much shorter the round became
  std::vector<int> order_after;
};

double tour_cost(const Matrix& c, const std::vector<int>& order);
Tour nearest_neighbour(const Matrix& c);
Tour two_opt(const Matrix& c, Tour start, std::vector<TwoOptSwap>* swaps = nullptr);
Tour held_karp(const Matrix& c);  // requires c.size() - 1 <= 15

}  // namespace pickpak
