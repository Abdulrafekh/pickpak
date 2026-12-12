#include "tsp.hpp"

#include <algorithm>
#include <limits>
#include <stdexcept>

namespace pickpak {

namespace {
constexpr double kInfCost = std::numeric_limits<double>::infinity();
}

double tour_cost(const Matrix& c, const std::vector<int>& order) {
  double total = 0;
  int prev = 0;  // start at the warehouse
  for (int s : order) {
    total += c[prev][s];
    prev = s;
  }
  return total + c[prev][0];  // and come back
}

Tour nearest_neighbour(const Matrix& c) {
  const int n = static_cast<int>(c.size()) - 1;
  std::vector<bool> used(n + 1, false);
  Tour t;
  int at = 0;
  for (int step = 0; step < n; ++step) {
    int best = -1;
    for (int s = 1; s <= n; ++s)
      if (!used[s] && (best < 0 || c[at][s] < c[at][best])) best = s;
    used[best] = true;
    t.order.push_back(best);
    at = best;
  }
  t.cost = tour_cost(c, t.order);
  return t;
}

Tour two_opt(const Matrix& c, Tour t, std::vector<TwoOptSwap>* swaps) {
  // Reversing order[i..j] replaces two connections of the round with two new
  // ones. If the round gets shorter, keep it. We recompute the whole round's
  // cost because roads can be one-way (the reversed stretch is driven the
  // other way, so its own cost changes too). n is small, so that's cheap.
  const int n = static_cast<int>(t.order.size());
  bool improved = true;
  while (improved) {
    improved = false;
    for (int i = 0; i < n - 1 && !improved; ++i) {
      for (int j = i + 1; j < n && !improved; ++j) {
        std::vector<int> cand = t.order;
        std::reverse(cand.begin() + i, cand.begin() + j + 1);
        const double cost = tour_cost(c, cand);
        if (cost < t.cost - 1e-9) {
          if (swaps) swaps->push_back({i, j, t.cost - cost, cand});
          t.order = std::move(cand);
          t.cost = cost;
          improved = true;  // restart the scan from the new round
        }
      }
    }
  }
  return t;
}

Tour held_karp(const Matrix& c) {
  // dp[mask][j] = cheapest way to leave the warehouse, visit exactly the stops
  // in `mask`, and end at stop j (j in mask). Stops 1..n are bits 0..n-1.
  //   dp[{j}][j]        = c[0][j]
  //   dp[mask][j]       = min over k in mask-{j} of dp[mask-{j}][k] + c[k][j]
  //   answer            = min over j of dp[all][j] + c[j][0]
  const int n = static_cast<int>(c.size()) - 1;
  if (n > 15) throw std::invalid_argument("held_karp: too many stops");
  Tour t;
  if (n == 0) return t;
  const int full = (1 << n) - 1;
  std::vector<std::vector<double>> dp(1 << n, std::vector<double>(n, kInfCost));
  std::vector<std::vector<int>> prev(1 << n, std::vector<int>(n, -1));
  for (int j = 0; j < n; ++j) dp[1 << j][j] = c[0][j + 1];
  for (int mask = 1; mask <= full; ++mask) {
    for (int j = 0; j < n; ++j) {
      if (!(mask & (1 << j)) || dp[mask][j] == kInfCost) continue;
      for (int k = 0; k < n; ++k) {
        if (mask & (1 << k)) continue;
        const int next = mask | (1 << k);
        const double v = dp[mask][j] + c[j + 1][k + 1];
        if (v < dp[next][k]) {
          dp[next][k] = v;
          prev[next][k] = j;
        }
      }
    }
  }
  int last = 0;
  double best = kInfCost;
  for (int j = 0; j < n; ++j) {
    const double v = dp[full][j] + c[j + 1][0];
    if (v < best) {
      best = v;
      last = j;
    }
  }
  // Walk the choices backwards to recover the order.
  int mask = full, j = last;
  while (j >= 0) {
    t.order.push_back(j + 1);
    const int p = prev[mask][j];
    mask &= ~(1 << j);
    j = p;
  }
  std::reverse(t.order.begin(), t.order.end());
  t.cost = best;
  return t;
}

}  // namespace pickpak
