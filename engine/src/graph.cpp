#include "graph.hpp"

#include <algorithm>
#include <cmath>
#include <fstream>
#include <stdexcept>

namespace pickpak {

namespace {

// Read a whole binary file of T values. `expected` = how many values must be
// there; a mismatch means the dataset is corrupt or from another build.
template <typename T>
std::vector<T> read_array(const std::string& path, size_t expected) {
  std::ifstream f(path, std::ios::binary | std::ios::ate);
  if (!f) throw std::runtime_error("cannot open " + path);
  const auto bytes = static_cast<size_t>(f.tellg());
  if (bytes != expected * sizeof(T)) {
    throw std::runtime_error(path + ": expected " + std::to_string(expected) +
                             " values but file has " + std::to_string(bytes / sizeof(T)));
  }
  std::vector<T> out(expected);
  f.seekg(0);
  if (expected > 0) f.read(reinterpret_cast<char*>(out.data()), static_cast<std::streamsize>(bytes));
  return out;
}

}  // namespace

Graph Graph::load(const std::string& dir) {
  Graph g;
  {
    std::ifstream mf(dir + "/meta.json");
    if (!mf) throw std::runtime_error("cannot open " + dir + "/meta.json");
    mf >> g.meta;
  }
  g.name = g.meta.value("name", dir);
  g.n = g.meta.at("nodes").get<uint32_t>();
  g.m = g.meta.at("edges").get<uint32_t>();
  const size_t s = g.meta.at("shape_points").get<size_t>();

  g.coords = read_array<float>(dir + "/nodes.bin", 2 * static_cast<size_t>(g.n));
  g.offsets = read_array<uint32_t>(dir + "/offsets.bin", static_cast<size_t>(g.n) + 1);
  g.targets = read_array<uint32_t>(dir + "/targets.bin", g.m);
  g.length_m = read_array<float>(dir + "/length_m.bin", g.m);
  g.time_s = read_array<float>(dir + "/time_s.bin", g.m);
  g.road_class = read_array<uint8_t>(dir + "/road_class.bin", g.m);
  g.shape_offsets = read_array<uint32_t>(dir + "/shape_offsets.bin", static_cast<size_t>(g.m) + 1);
  g.shapes = read_array<float>(dir + "/shapes.bin", 2 * s);

  if (g.offsets.back() != g.m) throw std::runtime_error("offsets.bin does not end at edge count");
  g.finalize();
  return g;
}

Graph Graph::from_edges(uint32_t n, const std::vector<float>& coords,
                        const std::vector<EdgeIn>& edges) {
  Graph g;
  g.name = "in-memory";
  g.n = n;
  g.m = static_cast<uint32_t>(edges.size());
  g.coords = coords;
  // Counting sort of edges by source node -> CSR.
  g.offsets.assign(static_cast<size_t>(n) + 1, 0);
  for (const auto& e : edges) g.offsets[e.from + 1]++;
  for (uint32_t i = 0; i < n; ++i) g.offsets[i + 1] += g.offsets[i];
  g.targets.resize(g.m);
  g.length_m.resize(g.m);
  g.time_s.resize(g.m);
  g.road_class.assign(g.m, 0);
  std::vector<uint32_t> fill(g.offsets.begin(), g.offsets.end() - 1);
  for (const auto& e : edges) {
    const uint32_t id = fill[e.from]++;
    g.targets[id] = e.to;
    g.length_m[id] = e.length_m;
    g.time_s[id] = e.time_s;
  }
  g.shape_offsets.assign(static_cast<size_t>(g.m) + 1, 0);  // no shape points
  g.meta = {{"name", g.name}, {"nodes", g.n}, {"edges", g.m}, {"shape_points", 0}};
  g.finalize();
  return g;
}

uint32_t Graph::source_of(uint32_t e) const {
  // First offset strictly greater than e, minus one.
  const auto it = std::upper_bound(offsets.begin(), offsets.end(), e);
  return static_cast<uint32_t>((it - offsets.begin()) - 1);
}

uint32_t Graph::reverse_of(uint32_t e) const {
  const uint32_t u = source_of(e), v = targets[e];
  uint32_t best = UINT32_MAX;
  float best_diff = 0.5f;  // metres: both directions of one road have the same length
  for (uint32_t k = offsets[v]; k < offsets[v + 1]; ++k) {
    if (targets[k] != u) continue;
    const float diff = std::abs(length_m[k] - length_m[e]);
    if (diff <= best_diff) {
      best_diff = diff;
      best = k;
    }
  }
  return best;
}

void Graph::finalize() {
  // Reverse CSR, again by counting sort, this time keyed on the target node.
  r_offsets.assign(static_cast<size_t>(n) + 1, 0);
  for (uint32_t e = 0; e < m; ++e) r_offsets[targets[e] + 1]++;
  for (uint32_t i = 0; i < n; ++i) r_offsets[i + 1] += r_offsets[i];
  r_sources.resize(m);
  r_edge.resize(m);
  std::vector<uint32_t> fill(r_offsets.begin(), r_offsets.end() - 1);
  for (uint32_t u = 0; u < n; ++u) {
    for (uint32_t e = offsets[u]; e < offsets[u + 1]; ++e) {
      const uint32_t slot = fill[targets[e]]++;
      r_sources[slot] = u;
      r_edge[slot] = e;
    }
  }

  max_speed_mps = 0.0;
  for (uint32_t e = 0; e < m; ++e) {
    if (time_s[e] > 0) max_speed_mps = std::max(max_speed_mps, static_cast<double>(length_m[e]) / time_s[e]);
  }
  if (max_speed_mps <= 0) max_speed_mps = 1.0;

  meta["nodes"] = n;
  meta["edges"] = m;
}

}  // namespace pickpak
