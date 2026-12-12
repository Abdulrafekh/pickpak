#pragma once
// The road graph, stored in CSR (compressed sparse row) form.
//
// Why CSR instead of vector<vector<Edge>>:
//   - a handful of flat arrays, so it loads straight from disk with no parsing
//   - neighbours of a node sit next to each other in memory (cache friendly)
//   - no per-node allocation: millions of nodes cost exactly O(V + E) memory
//
// Layout (n nodes, m directed edges):
//   coords[2i], coords[2i+1]        latitude, longitude of node i
//   offsets[i] .. offsets[i+1]-1    ids of the edges leaving node i
//   targets[e]                      node that edge e points to
//   length_m[e], time_s[e]          edge weights
//   shape_offsets[e] .. [e+1]-1     intermediate points of edge e in `shapes`
//
// We also build the REVERSE graph at load time (edges pointing INTO a node).
// Bidirectional Dijkstra searches backwards from the target over it.
#include <cstdint>
#include <string>
#include <vector>

#include "json.hpp"

namespace pickpak {

enum class Weight { Time, Distance };

struct Graph {
  std::string name;
  uint32_t n = 0;  // nodes
  uint32_t m = 0;  // directed edges

  std::vector<float> coords;  // 2n: lat, lon interleaved
  std::vector<uint32_t> offsets;
  std::vector<uint32_t> targets;
  std::vector<float> length_m;
  std::vector<float> time_s;
  std::vector<uint8_t> road_class;
  std::vector<uint32_t> shape_offsets;
  std::vector<float> shapes;  // lat, lon interleaved

  // Reverse CSR: r_offsets[v] .. r_offsets[v+1]-1 index into r_sources/r_edge.
  // r_sources = the node the edge comes FROM, r_edge = its forward edge id
  // (so weights and shapes are shared with the forward graph, not copied).
  std::vector<uint32_t> r_offsets;
  std::vector<uint32_t> r_sources;
  std::vector<uint32_t> r_edge;

  // Fastest speed on any edge (metres per second). A* divides straight-line
  // distance by this to get a travel-time estimate that never overestimates.
  double max_speed_mps = 0.0;

  nlohmann::json meta;  // contents of meta.json, plus counts

  double lat(uint32_t v) const { return coords[2 * static_cast<size_t>(v)]; }
  double lon(uint32_t v) const { return coords[2 * static_cast<size_t>(v) + 1]; }

  double weight(uint32_t e, Weight w) const {
    return w == Weight::Time ? time_s[e] : length_m[e];
  }

  // The junction edge e starts from. CSR stores edges grouped by source, so
  // it is the node whose range offsets[v]..offsets[v+1] contains e: binary search.
  uint32_t source_of(uint32_t e) const;

  // The same road driven the other way (v -> u with the same length), or
  // UINT32_MAX for a one-way road.
  uint32_t reverse_of(uint32_t e) const;

  // Load a dataset folder written by data/build.py. Throws std::runtime_error
  // with a readable message if a file is missing or sizes don't match.
  static Graph load(const std::string& dir);

  // Build a graph directly from an edge list (used by tests and small graphs).
  struct EdgeIn {
    uint32_t from, to;
    float length_m, time_s;
  };
  static Graph from_edges(uint32_t n, const std::vector<float>& coords,
                          const std::vector<EdgeIn>& edges);

  // Call after the forward arrays are filled: builds reverse CSR + max speed.
  void finalize();
};

}  // namespace pickpak
