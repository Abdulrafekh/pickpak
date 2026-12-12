#include "kdtree.hpp"

#include <algorithm>
#include <cmath>
#include <limits>
#include <numeric>

#include "geo.hpp"
#include "graph.hpp"

namespace pickpak {

namespace {
void to_xyz(double lat, double lon, double out[3]) {
  const double p = deg2rad(lat), l = deg2rad(lon);
  out[0] = std::cos(p) * std::cos(l);
  out[1] = std::cos(p) * std::sin(l);
  out[2] = std::sin(p);
}
}  // namespace

void KDTree::build(const Graph& g) {
  g_ = &g;
  xyz_.resize(3 * static_cast<size_t>(g.n));
  for (uint32_t v = 0; v < g.n; ++v) to_xyz(g.lat(v), g.lon(v), &xyz_[3 * static_cast<size_t>(v)]);
  ids_.resize(g.n);
  std::iota(ids_.begin(), ids_.end(), 0u);
  build_range(0, ids_.size(), 0);
}

void KDTree::build_range(size_t lo, size_t hi, int depth) {
  if (hi - lo <= 1) return;
  const size_t mid = lo + (hi - lo) / 2;
  const int axis = depth % 3;
  // Put the median at `mid`: everything left of it is <=, right of it is >=.
  std::nth_element(ids_.begin() + lo, ids_.begin() + mid, ids_.begin() + hi, [&](uint32_t a, uint32_t b) {
    return xyz_[3 * static_cast<size_t>(a) + axis] < xyz_[3 * static_cast<size_t>(b) + axis];
  });
  build_range(lo, mid, depth + 1);
  build_range(mid + 1, hi, depth + 1);
}

void KDTree::search(size_t lo, size_t hi, int depth, const double q[3], uint32_t& best, double& best_d2) const {
  if (lo >= hi) return;
  const size_t mid = lo + (hi - lo) / 2;
  const uint32_t id = ids_[mid];
  const double* p = &xyz_[3 * static_cast<size_t>(id)];
  const double dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2];
  const double d2 = dx * dx + dy * dy + dz * dz;
  if (d2 < best_d2 || (d2 == best_d2 && id < best)) {
    best_d2 = d2;
    best = id;
  }
  const int axis = depth % 3;
  const double diff = q[axis] - p[axis];
  // Search the side the query falls on first; it most likely holds the answer.
  // Cross to the other side only if the split plane is closer than our best.
  if (diff < 0) {
    search(lo, mid, depth + 1, q, best, best_d2);
    if (diff * diff <= best_d2) search(mid + 1, hi, depth + 1, q, best, best_d2);
  } else {
    search(mid + 1, hi, depth + 1, q, best, best_d2);
    if (diff * diff <= best_d2) search(lo, mid, depth + 1, q, best, best_d2);
  }
}

KDTree::Hit KDTree::nearest(double lat, double lon) const {
  double q[3];
  to_xyz(lat, lon, q);
  uint32_t best = 0;
  double best_d2 = std::numeric_limits<double>::infinity();
  search(0, ids_.size(), 0, q, best, best_d2);
  return {best, haversine_m(lat, lon, g_->lat(best), g_->lon(best))};
}

}  // namespace pickpak
