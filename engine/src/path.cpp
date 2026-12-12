// Turning a search result into something drawable: the junctions and roads
// of the route, the partial roads at each end, coordinates and totals.
#include <algorithm>
#include <cmath>

#include "geo.hpp"
#include "search.hpp"

namespace pickpak {

void build_path_from_parents(const Graph& g, uint32_t source, uint32_t target,
                             const std::vector<uint32_t>& parent_edge, Result& r) {
  r.path_nodes.clear();
  r.path_edges.clear();
  // parent_edge[v] = the edge we arrived at v by. We store parents as EDGES
  // (not nodes) so the path keeps the exact road, and its shape, even when two
  // roads join the same pair of junctions.
  uint32_t v = target;
  r.path_nodes.push_back(v);
  while (v != source) {
    const uint32_t e = parent_edge[v];
    r.path_edges.push_back(e);
    v = g.source_of(e);
    r.path_nodes.push_back(v);
  }
  std::reverse(r.path_nodes.begin(), r.path_nodes.end());
  std::reverse(r.path_edges.begin(), r.path_edges.end());
}

uint32_t build_path_to_seed(const Graph& g, uint32_t target, const std::vector<uint32_t>& parent_edge,
                            const std::vector<Seed>& sources, const std::vector<double>& dist, Result& r) {
  r.path_nodes.clear();
  r.path_edges.clear();
  uint32_t v = target;
  r.path_nodes.push_back(v);
  while (parent_edge[v] != kNone) {
    const uint32_t e = parent_edge[v];
    r.path_edges.push_back(e);
    v = g.source_of(e);
    r.path_nodes.push_back(v);
  }
  std::reverse(r.path_nodes.begin(), r.path_nodes.end());
  std::reverse(r.path_edges.begin(), r.path_edges.end());
  // v has no parent, so the search started there: find the seed that put it
  // in the heap (the one whose cost equals its distance).
  r.start_piece = Seed{v, 0.0};
  double best = kInf;
  for (const Seed& s : sources) {
    if (s.node == v && std::abs(s.cost - dist[v]) < best) {
      best = std::abs(s.cost - dist[v]);
      r.start_piece = s;
    }
  }
  return v;
}

int target_seed_at(const std::vector<Seed>& targets, uint32_t node) {
  int best = -1;
  for (size_t k = 0; k < targets.size(); ++k)
    if (targets[k].node == node && (best < 0 || targets[k].cost < targets[best].cost)) best = static_cast<int>(k);
  return best;
}

std::vector<std::pair<double, double>> edge_polyline(const Graph& g, uint32_t e) {
  std::vector<std::pair<double, double>> pts;
  const uint32_t u = g.source_of(e), v = g.targets[e];
  pts.emplace_back(g.lat(u), g.lon(u));
  for (uint32_t s = g.shape_offsets[e]; s < g.shape_offsets[e + 1]; ++s)
    pts.emplace_back(g.shapes[2 * static_cast<size_t>(s)], g.shapes[2 * static_cast<size_t>(s) + 1]);
  pts.emplace_back(g.lat(v), g.lon(v));
  return pts;
}

std::vector<std::pair<double, double>> edge_piece(const Graph& g, uint32_t e, double from, double to) {
  const auto pts = edge_polyline(g, e);
  std::vector<double> cum(pts.size(), 0.0);  // distance along the road to each point
  for (size_t i = 1; i < pts.size(); ++i)
    cum[i] = cum[i - 1] + haversine_m(pts[i - 1].first, pts[i - 1].second, pts[i].first, pts[i].second);
  const double total = cum.back();
  auto at = [&](double f) {  // the point at fraction f of the road's length
    const double d = std::clamp(f, 0.0, 1.0) * total;
    size_t i = 1;
    while (i + 1 < pts.size() && cum[i] < d) ++i;
    const double seg = cum[i] - cum[i - 1];
    const double t = seg > 0 ? (d - cum[i - 1]) / seg : 0.0;
    return std::make_pair(pts[i - 1].first + t * (pts[i].first - pts[i - 1].first),
                          pts[i - 1].second + t * (pts[i].second - pts[i - 1].second));
  };
  std::vector<std::pair<double, double>> out;
  out.push_back(at(from));
  for (size_t i = 1; i + 1 < pts.size(); ++i)
    if (cum[i] > from * total && cum[i] < to * total) out.push_back(pts[i]);
  out.push_back(at(to));
  return out;
}

nlohmann::json path_coords(const Graph& g, const Result& r, std::vector<size_t>* edge_starts) {
  nlohmann::json out = nlohmann::json::array();
  if (edge_starts) edge_starts->clear();
  if (!r.found) return out;
  auto add = [&](double lat, double lon) { out.push_back({lat, lon}); };
  auto add_piece = [&](const Seed& s, bool skip_first) {
    const auto pts = edge_piece(g, s.edge, s.from, s.to);
    for (size_t i = skip_first ? 1 : 0; i < pts.size(); ++i) add(pts[i].first, pts[i].second);
  };

  if (r.direct) {
    if (edge_starts) edge_starts->push_back(0);
    add_piece(r.direct_piece, false);
    return out;
  }
  // Partial road from the clicked start point to the first junction.
  if (r.start_piece.edge != kNone) {
    if (edge_starts) edge_starts->push_back(0);
    add_piece(r.start_piece, false);  // ends exactly at path_nodes[0]
  } else {
    add(g.lat(r.path_nodes[0]), g.lon(r.path_nodes[0]));
  }
  // Whole roads between junctions.
  for (size_t i = 0; i < r.path_edges.size(); ++i) {
    const uint32_t e = r.path_edges[i];
    if (edge_starts) edge_starts->push_back(out.size() - 1);
    for (uint32_t s = g.shape_offsets[e]; s < g.shape_offsets[e + 1]; ++s)
      add(g.shapes[2 * static_cast<size_t>(s)], g.shapes[2 * static_cast<size_t>(s) + 1]);
    const uint32_t v = r.path_nodes[i + 1];
    add(g.lat(v), g.lon(v));
  }
  // Partial road from the last junction to the clicked end point.
  if (r.end_piece.edge != kNone) {
    if (edge_starts) edge_starts->push_back(out.size() - 1);
    add_piece(r.end_piece, true);  // starts at the last junction, already added
  }
  return out;
}

// Edge ids in drawing order, matching path_coords' edge_starts.
std::vector<uint32_t> path_edge_list(const Result& r) {
  std::vector<uint32_t> out;
  if (r.direct) return {r.direct_piece.edge};
  if (r.start_piece.edge != kNone) out.push_back(r.start_piece.edge);
  out.insert(out.end(), r.path_edges.begin(), r.path_edges.end());
  if (r.end_piece.edge != kNone) out.push_back(r.end_piece.edge);
  return out;
}

PathTotals path_totals(const Graph& g, const Result& r) {
  PathTotals t;
  if (!r.found) return t;
  auto piece = [&](const Seed& s) {
    if (s.edge == kNone) return;
    t.distance_m += g.length_m[s.edge] * (s.to - s.from);
    t.time_s += g.time_s[s.edge] * (s.to - s.from);
  };
  if (r.direct) {
    piece(r.direct_piece);
    return t;
  }
  piece(r.start_piece);
  for (uint32_t e : r.path_edges) {
    t.distance_m += g.length_m[e];
    t.time_s += g.time_s[e];
  }
  piece(r.end_piece);
  return t;
}

}  // namespace pickpak
