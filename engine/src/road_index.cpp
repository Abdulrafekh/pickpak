#include "road_index.hpp"

#include <algorithm>
#include <cmath>

#include "geo.hpp"
#include "graph.hpp"

namespace pickpak {

namespace {
constexpr double kMetresPerDegree = 111195.0;  // along a meridian

// Points of edge e: start junction, shape points, end junction.
template <typename F>
void for_each_point(const Graph& g, uint32_t u, uint32_t e, F&& f) {
  f(g.lat(u), g.lon(u));
  for (uint32_t s = g.shape_offsets[e]; s < g.shape_offsets[e + 1]; ++s)
    f(static_cast<double>(g.shapes[2 * static_cast<size_t>(s)]), static_cast<double>(g.shapes[2 * static_cast<size_t>(s) + 1]));
  const uint32_t v = g.targets[e];
  f(g.lat(v), g.lon(v));
}
}  // namespace

void RoadIndex::build(const Graph& g) {
  g_ = &g;
  if (g.n == 0) return;
  // Bounding box of everything drawn (junctions and shape points).
  double lo_lat = g.lat(0), hi_lat = lo_lat, lo_lon = g.lon(0), hi_lon = lo_lon;
  auto grow = [&](double la, double lo) {
    lo_lat = std::min(lo_lat, la); hi_lat = std::max(hi_lat, la);
    lo_lon = std::min(lo_lon, lo); hi_lon = std::max(hi_lon, lo);
  };
  for (uint32_t v = 0; v < g.n; ++v) grow(g.lat(v), g.lon(v));
  for (size_t s = 0; s + 1 < g.shapes.size(); s += 2) grow(g.shapes[s], g.shapes[s + 1]);
  min_lat_ = lo_lat - cell_deg_;
  min_lon_ = lo_lon - cell_deg_;
  rows_ = static_cast<int>((hi_lat - min_lat_) / cell_deg_) + 2;
  cols_ = static_cast<int>((hi_lon - min_lon_) / cell_deg_) + 2;

  auto row_of = [&](double la) { return std::clamp(static_cast<int>((la - min_lat_) / cell_deg_), 0, rows_ - 1); };
  auto col_of = [&](double lo) { return std::clamp(static_cast<int>((lo - min_lon_) / cell_deg_), 0, cols_ - 1); };

  // (cell, edge) pairs, packed into one 64-bit number so they sort fast.
  std::vector<uint64_t> pairs;
  std::vector<uint32_t> cells;
  indexed_ = 0;
  for (uint32_t u = 0; u < g.n; ++u) {
    for (uint32_t e = g.offsets[u]; e < g.offsets[u + 1]; ++e) {
      const uint32_t v = g.targets[e];
      // Two-way road: index only the u < v direction (both share one line).
      if (v < u && g.reverse_of(e) != UINT32_MAX) continue;
      ++indexed_;
      cells.clear();
      bool first = true;
      double pla = 0, plo = 0;
      for_each_point(g, u, e, [&](double la, double lo) {
        if (!first) {  // every cell the segment's bounding box touches
          const int r0 = row_of(std::min(pla, la)), r1 = row_of(std::max(pla, la));
          const int c0 = col_of(std::min(plo, lo)), c1 = col_of(std::max(plo, lo));
          for (int r = r0; r <= r1; ++r)
            for (int c = c0; c <= c1; ++c) cells.push_back(static_cast<uint32_t>(r * cols_ + c));
        }
        first = false;
        pla = la;
        plo = lo;
      });
      std::sort(cells.begin(), cells.end());
      cells.erase(std::unique(cells.begin(), cells.end()), cells.end());
      for (uint32_t c : cells) pairs.push_back((static_cast<uint64_t>(c) << 32) | e);
    }
  }

  // Counting sort into CSR: cell_start[c] .. cell_start[c+1]-1.
  const size_t ncells = static_cast<size_t>(rows_) * cols_;
  cell_start_.assign(ncells + 1, 0);
  for (uint64_t p : pairs) cell_start_[(p >> 32) + 1]++;
  for (size_t c = 0; c < ncells; ++c) cell_start_[c + 1] += cell_start_[c];
  cell_edges_.resize(pairs.size());
  std::vector<uint32_t> fill(cell_start_.begin(), cell_start_.end() - 1);
  for (uint64_t p : pairs) cell_edges_[fill[p >> 32]++] = static_cast<uint32_t>(p & 0xffffffffu);
}

void RoadIndex::project_onto(uint32_t e, double lat, double lon, Hit& best) const {
  const Graph& g = *g_;
  // Flat x/y in metres around the click; accurate over the few km we look at.
  const double kx = std::cos(deg2rad(lat)) * kMetresPerDegree, ky = kMetresPerDegree;
  const uint32_t u = g.source_of(e);
  struct P { double x, y, la, lo; };
  std::vector<P> pts;
  for_each_point(g, u, e, [&](double la, double lo) { pts.push_back({(lo - lon) * kx, (la - lat) * ky, la, lo}); });

  double total = 0;
  for (size_t i = 1; i < pts.size(); ++i) total += std::hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);

  double along = 0;
  for (size_t i = 1; i < pts.size(); ++i) {
    const P& a = pts[i - 1];
    const P& b = pts[i];
    const double dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
    // Closest point on segment a-b to the click (the origin): a + t*(b - a).
    const double t = len2 > 0 ? std::clamp(-(a.x * dx + a.y * dy) / len2, 0.0, 1.0) : 0.0;
    const double px = a.x + t * dx, py = a.y + t * dy;
    const double d = std::hypot(px, py);
    const double seg = std::sqrt(len2);
    if (d < best.distance_m) {
      best.distance_m = d;
      best.edge = e;
      best.fraction = total > 0 ? std::clamp((along + t * seg) / total, 0.0, 1.0) : 0.0;
      best.lat = a.la + t * (b.la - a.la);
      best.lon = a.lo + t * (b.lo - a.lo);
    }
    along += seg;
  }
}

bool RoadIndex::nearest(double lat, double lon, Hit& out, int max_rings) const {
  if (!g_ || cell_start_.empty()) return false;
  Hit best;
  best.distance_m = 1e18;
  const int r0 = static_cast<int>(std::floor((lat - min_lat_) / cell_deg_));
  const int c0 = static_cast<int>(std::floor((lon - min_lon_) / cell_deg_));
  // Smallest real-world size of a cell, to know when farther rings can't win.
  const double cell_m = cell_deg_ * kMetresPerDegree * std::cos(deg2rad(std::min(89.0, std::abs(lat) + 1.0)));

  for (int ring = 0; ring <= max_rings; ++ring) {
    for (int r = r0 - ring; r <= r0 + ring; ++r) {
      if (r < 0 || r >= rows_) continue;
      for (int c = c0 - ring; c <= c0 + ring; ++c) {
        if (c < 0 || c >= cols_) continue;
        if (std::max(std::abs(r - r0), std::abs(c - c0)) != ring) continue;  // only the ring itself
        const size_t cell = static_cast<size_t>(r) * cols_ + c;
        for (uint32_t k = cell_start_[cell]; k < cell_start_[cell + 1]; ++k) project_onto(cell_edges_[k], lat, lon, best);
      }
    }
    // Anything in ring+1 or beyond is at least ring * cell_m away.
    if (best.edge != UINT32_MAX && best.distance_m <= ring * cell_m) break;
  }
  if (best.edge == UINT32_MAX) return false;
  out = best;
  return true;
}

}  // namespace pickpak
