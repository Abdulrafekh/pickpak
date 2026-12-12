#pragma once
// Types shared by every shortest-path algorithm: the query, the result,
// the counters, and the step Recorder that powers the animations.
#include <cstdint>
#include <limits>
#include <string>
#include <unordered_set>
#include <vector>

#include "graph.hpp"
#include "json.hpp"
#include "min_heap.hpp"

namespace pickpak {

constexpr double kInf = std::numeric_limits<double>::infinity();
constexpr uint32_t kNone = std::numeric_limits<uint32_t>::max();

// How much of the search to record.
//   Wave: only the ORDER in which nodes are settled. Cheap enough for searches
//         that settle hundreds of thousands of nodes (Map mode).
//   Full: every heap push/pop/decrease, every edge relaxation, pseudocode line
//         changes and heap snapshots. Only sensible on small graphs (Lab mode).
enum class Detail { Wave, Full };

struct Stats {
  uint64_t nodes_settled = 0;
  uint64_t edges_relaxed = 0;  // edges examined
  uint64_t heap_pushes = 0;    // for BFS: queue pushes
  uint64_t heap_pops = 0;      // for BFS: queue pops
  uint64_t decrease_keys = 0;
};

struct Recorder {
  Detail detail = Detail::Wave;
  size_t max_events = 50000;

  std::vector<uint32_t> wave;       // settle order (forward search)
  std::vector<uint32_t> wave_back;  // settle order (backward search, bidirectional only)

  nlohmann::json events = nlohmann::json::array();
  bool truncated = false;  // true if max_events was hit
  uint64_t t = 0;          // step counter stamped on each event

  bool full() const { return detail == Detail::Full; }

  // Add one event (Full mode only). Stamps it with its step number `t`.
  void emit(nlohmann::json e) {
    if (!full()) return;
    if (events.size() >= max_events) {
      truncated = true;
      return;
    }
    e["t"] = t++;
    events.push_back(std::move(e));
  }

  // Pseudocode line now executing (1-based, matches the algorithm's pseudocode()).
  void line(int n, const char* side = nullptr) {
    if (!full()) return;
    nlohmann::json e = {{"type", "line"}, {"n", n}};
    if (side) e["side"] = side;
    emit(std::move(e));
  }

  // Whole heap array, in array order, as [[node, key], ...]. The frontend
  // draws the tree from it: index i has children 2i+1 and 2i+2.
  void heap(const IndexedMinHeap& h, const char* side = nullptr) {
    if (!full()) return;
    nlohmann::json items = nlohmann::json::array();
    for (const auto& en : h.entries()) items.push_back({en.id, en.key});
    nlohmann::json e = {{"type", "heap"}, {"items", std::move(items)}};
    if (side) e["side"] = side;
    emit(std::move(e));
  }
};

// Where a search starts or ends.
//
// A click on the map rarely lands exactly on a junction. It lands partway
// along a road. So a search can START at the junction at either end of that
// road, already having paid for the piece of road travelled to get there,
// and END at either end junction, still owing the piece of road from there
// to the clicked point. Each of those possibilities is a Seed.
//
//   sources: node = junction the search starts from, cost = already paid
//   targets: node = junction the search must reach,  cost = still to pay
//
// `edge`, `from`, `to` describe that piece of road (fractions of the edge's
// length, 0 = its start junction, 1 = its end junction), for drawing it.
// A plain junction click is a Seed with cost 0 and edge = kNone.
struct Seed {
  uint32_t node = 0;
  double cost = 0.0;
  uint32_t edge = std::numeric_limits<uint32_t>::max();
  double from = 0.0, to = 1.0;
};

struct Query {
  // Simple form: start and end exactly at these junctions (used when
  // `sources` / `targets` are empty).
  uint32_t source = 0;
  uint32_t target = 0;
  Weight weight = Weight::Time;
  const std::unordered_set<uint32_t>* closed = nullptr;  // closed edge ids (road closures)

  // General form: start/end points partway along roads (see Seed).
  std::vector<Seed> sources;
  std::vector<Seed> targets;
  // Start and end lie on the same road, in driving order: the route can be
  // just that stretch of road. direct_cost = kInf when that isn't possible.
  double direct_cost = kInf;
  Seed direct;
  // The exact end point (A* aims its estimate here). NaN = use the target junction.
  double target_lat = std::numeric_limits<double>::quiet_NaN();
  double target_lon = std::numeric_limits<double>::quiet_NaN();

  bool is_closed(uint32_t e) const { return closed && e != std::numeric_limits<uint32_t>::max() && closed->count(e); }

  std::vector<Seed> source_seeds() const {
    std::vector<Seed> out;
    for (const Seed& s : sources)
      if (!is_closed(s.edge)) out.push_back(s);
    if (sources.empty()) out.push_back({source, 0.0});
    return out;
  }
  std::vector<Seed> target_seeds() const {
    std::vector<Seed> out;
    for (const Seed& s : targets)
      if (!is_closed(s.edge)) out.push_back(s);
    if (targets.empty()) out.push_back({target, 0.0});
    return out;
  }
  double usable_direct_cost() const { return is_closed(direct.edge) ? kInf : direct_cost; }
};

struct Result {
  bool found = false;
  double cost = kInf;                // in the query's weight: seconds or metres
  std::vector<uint32_t> path_nodes;  // junctions from the start seed to the end seed
  std::vector<uint32_t> path_edges;  // full roads between them, path_nodes.size() - 1 of them
  // The partial roads at either end (edge == kNone when the route starts or
  // ends exactly at a junction). If `direct`, the whole route is direct_piece.
  Seed start_piece, end_piece;
  bool direct = false;
  Seed direct_piece;
  Stats stats;
};

// --- the algorithms ---------------------------------------------------------
Result dijkstra(const Graph& g, const Query& q, Recorder& rec);
Result astar(const Graph& g, const Query& q, Recorder& rec);
Result bfs(const Graph& g, const Query& q, Recorder& rec);
Result bidijkstra(const Graph& g, const Query& q, Recorder& rec);

// Costs from one start to many points (each point = a set of end seeds),
// starting from `best` (e.g. same-road direct costs, else INF). One search.
std::vector<double> dijkstra_one_to_many(const Graph& g, const std::vector<Seed>& sources,
                                         const std::vector<std::vector<Seed>>& targets, std::vector<double> best,
                                         Weight weight, const std::unordered_set<uint32_t>* closed, Stats& stats);

// Pseudocode shown in the Lab-mode panel; `line` events index into these (1-based).
const std::vector<std::string>& dijkstra_pseudocode();
const std::vector<std::string>& astar_pseudocode();
const std::vector<std::string>& bfs_pseudocode();
const std::vector<std::string>& bidijkstra_pseudocode();

// --- helpers (path.cpp) -----------------------------------------------------
// Walk parent_edge[] back from `target` to build the path (forward order).
void build_path_from_parents(const Graph& g, uint32_t source, uint32_t target,
                             const std::vector<uint32_t>& parent_edge, Result& r);

// Same, but walking back until a junction with no parent edge (a start seed).
// Fills r.path_nodes/path_edges and r.start_piece (the seed used, cheapest
// one at that junction). Returns the start junction.
uint32_t build_path_to_seed(const Graph& g, uint32_t target, const std::vector<uint32_t>& parent_edge,
                            const std::vector<Seed>& sources, const std::vector<double>& dist, Result& r);

// Index of the target seed whose junction is `node` (cheapest), or -1.
int target_seed_at(const std::vector<Seed>& targets, uint32_t node);

// Full road geometry of a path: node coordinates plus every shape point,
// as [[lat, lon], ...], ready to draw.
// If edge_starts is given, it receives, for each path edge i, the index in the
// returned coords where edge i begins (so a click on the drawn line can be
// mapped back to the road it belongs to, e.g. to close it).
nlohmann::json path_coords(const Graph& g, const Result& r, std::vector<size_t>* edge_starts = nullptr);

// Every road the route uses, in drawing order, including partial ones at the
// ends (matches path_coords' edge_starts).
std::vector<uint32_t> path_edge_list(const Result& r);

// Real-world totals along the path, regardless of which weight was optimised.
struct PathTotals {
  double distance_m = 0;
  double time_s = 0;
};
PathTotals path_totals(const Graph& g, const Result& r);

// All points of an edge's road line: start junction, shape points, end junction.
std::vector<std::pair<double, double>> edge_polyline(const Graph& g, uint32_t e);

// The part of edge e between fractions `from` and `to` of its length, as points.
std::vector<std::pair<double, double>> edge_piece(const Graph& g, uint32_t e, double from, double to);

}  // namespace pickpak
