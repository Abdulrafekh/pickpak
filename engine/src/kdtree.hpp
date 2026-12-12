#pragma once
// KD-tree for "which road junction is closest to where the user clicked?"
//
// Idea: recursively split the points in half, cycling through the axes
// (x, then y, then z, then x again...). Each split point becomes a tree node.
// A nearest-neighbour query walks down to the region containing the query,
// then backs up, only crossing a split plane if the sphere around the best
// match so far actually reaches the other side. That pruning makes a query
// about O(log n) instead of checking all n points.
//
// Why 3-D for a 2-D map: we place every lat/lon on a unit sphere as (x, y, z).
// The straight-line (chord) distance between two such points grows exactly
// with the true great-circle distance, so "nearest by chord" is EXACTLY
// "nearest on Earth", everywhere in Pakistan. A flat lat/lon projection is
// a few percent off at the far north and south, and our tests caught that.
//
// Build: O(n log n) using nth_element (median split) at each level.
// Storage: "implicit" tree: a permuted array of node ids where the middle
// element of every sub-range is that sub-tree's split point. No pointers.
#include <cstdint>
#include <vector>

namespace pickpak {

struct Graph;

class KDTree {
 public:
  KDTree() = default;
  void build(const Graph& g);

  struct Hit {
    uint32_t node;
    double distance_m;
  };
  // Nearest graph node to (lat, lon). Graph must have at least one node.
  Hit nearest(double lat, double lon) const;

  size_t size() const { return ids_.size(); }

 private:
  void build_range(size_t lo, size_t hi, int depth);
  void search(size_t lo, size_t hi, int depth, const double q[3], uint32_t& best, double& best_d2) const;

  std::vector<uint32_t> ids_;
  std::vector<double> xyz_;  // 3 per node id
  const Graph* g_ = nullptr;
};

}  // namespace pickpak
