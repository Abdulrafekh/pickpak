#pragma once
// RoadIndex: "which road is closest to where the user clicked?"
//
// The KD-tree answers "which JUNCTION is closest", but on a long rural road
// the junctions can be hundreds of metres apart while the road itself passes
// right next to the click. So we also index the roads themselves.
//
// Data structure: a uniform GRID over the map (cells of 0.01 x 0.01 degrees,
// roughly 1 km). Every road segment is listed in each cell its bounding box
// touches. Storage is CSR again: cell_start[c] .. cell_start[c+1]-1 index into
// cell_edges, so the whole index is two flat arrays.
//
// Query: look at the click's cell, then rings of cells around it (distance 1,
// 2, 3 ...). For each road listed there, project the click onto each of its
// straight segments and keep the closest point. Stop once the next ring is
// farther away than the best road found: nothing out there can be closer.
//
// Only one direction of each two-way road is indexed (both directions share
// the same line); the router then considers both directions.
//
// Build: O(total segments). Query: about O(roads in the few nearby cells).
#include <cstdint>
#include <vector>

namespace pickpak {

struct Graph;

class RoadIndex {
 public:
  void build(const Graph& g);

  struct Hit {
    uint32_t edge = UINT32_MAX;  // forward edge id of the closest road
    double fraction = 0;         // where along it (0 = its start junction, 1 = its end)
    double lat = 0, lon = 0;     // the closest point on the road
    double distance_m = 0;       // from the click to that point
  };
  // Closest road within max_rings cells; returns false if none.
  bool nearest(double lat, double lon, Hit& out, int max_rings = 40) const;

  size_t indexed_roads() const { return indexed_; }

 private:
  void project_onto(uint32_t e, double lat, double lon, Hit& best) const;

  const Graph* g_ = nullptr;
  double min_lat_ = 0, min_lon_ = 0, cell_deg_ = 0.01;
  int rows_ = 0, cols_ = 0;
  std::vector<uint32_t> cell_start_;  // rows*cols + 1
  std::vector<uint32_t> cell_edges_;
  size_t indexed_ = 0;
};

}  // namespace pickpak
