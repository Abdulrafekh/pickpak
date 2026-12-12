#pragma once
#include <memory>
#include <string>

#include "graph.hpp"
#include "kdtree.hpp"
#include "road_index.hpp"

namespace pickpak {

// A loaded dataset: the graph plus its KD-tree for click-snapping.
struct Dataset {
  Graph graph;
  KDTree kd;          // nearest junction
  RoadIndex roads;    // nearest point on any road
  bool has_roads = false;
  double bbox[4] = {0, 0, 0, 0};  // min_lat, min_lon, max_lat, max_lon
};

struct Engine {
  std::unique_ptr<Dataset> main;  // the big road graph (Map mode)
  std::unique_ptr<Dataset> lab;   // optional small graph (Lab mode)
};

// with_roads: also build the road index so clicks snap onto roads (main map).
// The Lab graph is junction-to-junction, so it skips it.
std::unique_ptr<Dataset> load_dataset(const std::string& dir, bool with_roads);

// Blocks until the server stops.
void run_server(Engine& engine, const std::string& host, int port, const std::string& cors_origin);

}  // namespace pickpak
