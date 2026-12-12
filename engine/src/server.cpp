// HTTP API. The shapes of every request and response are defined in
// CONTRACT.md (section 8 of the blueprint); keep the two in sync.
#include "server.hpp"

#include <algorithm>
#include <chrono>
#include <cstdlib>
#include <cmath>
#include <iostream>
#include <unordered_set>

#include "httplib.h"
#include "search.hpp"
#include "tsp.hpp"

namespace pickpak {

using nlohmann::json;

std::unique_ptr<Dataset> load_dataset(const std::string& dir, bool with_roads) {
  auto ds = std::make_unique<Dataset>();
  ds->graph = Graph::load(dir);
  ds->kd.build(ds->graph);
  if (with_roads) {
    ds->roads.build(ds->graph);
    ds->has_roads = true;
  }
  const Graph& g = ds->graph;
  if (g.n > 0) {
    ds->bbox[0] = ds->bbox[2] = g.lat(0);
    ds->bbox[1] = ds->bbox[3] = g.lon(0);
    for (uint32_t v = 0; v < g.n; ++v) {
      ds->bbox[0] = std::min(ds->bbox[0], g.lat(v));
      ds->bbox[1] = std::min(ds->bbox[1], g.lon(v));
      ds->bbox[2] = std::max(ds->bbox[2], g.lat(v));
      ds->bbox[3] = std::max(ds->bbox[3], g.lon(v));
    }
  }
  return ds;
}

namespace {

// --- small helpers ----------------------------------------------------------

struct ApiError {
  int status;
  std::string code, message;
};

std::string base64(const void* data, size_t len) {
  static const char* tbl = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const auto* p = static_cast<const unsigned char*>(data);
  std::string out;
  out.reserve(((len + 2) / 3) * 4);
  size_t i = 0;
  for (; i + 2 < len; i += 3) {
    const uint32_t n = (p[i] << 16) | (p[i + 1] << 8) | p[i + 2];
    out += tbl[(n >> 18) & 63];
    out += tbl[(n >> 12) & 63];
    out += tbl[(n >> 6) & 63];
    out += tbl[n & 63];
  }
  if (i < len) {
    uint32_t n = p[i] << 16;
    if (i + 1 < len) n |= p[i + 1] << 8;
    out += tbl[(n >> 18) & 63];
    out += tbl[(n >> 12) & 63];
    out += (i + 1 < len) ? tbl[(n >> 6) & 63] : '=';
    out += '=';
  }
  return out;
}

// Settled nodes, in order, as base64 float32 [lat, lon, lat, lon, ...].
// If there are more than max_points we keep every k-th one (and always the
// last), so the animation still shows the whole shape of the search.
json encode_wave(const Graph& g, const std::vector<uint32_t>& order, size_t max_points) {
  if (order.empty()) return nullptr;
  const size_t stride = std::max<size_t>(1, (order.size() + max_points - 1) / std::max<size_t>(1, max_points));
  std::vector<float> buf;
  buf.reserve(2 * (order.size() / stride + 2));
  for (size_t i = 0; i < order.size(); i += stride) {
    buf.push_back(static_cast<float>(g.lat(order[i])));
    buf.push_back(static_cast<float>(g.lon(order[i])));
  }
  if ((order.size() - 1) % stride != 0) {
    buf.push_back(static_cast<float>(g.lat(order.back())));
    buf.push_back(static_cast<float>(g.lon(order.back())));
  }
  return {{"encoding", "base64-float32"},
          {"count", order.size()},
          {"sent", buf.size() / 2},
          {"stride", stride},
          {"latlon", base64(buf.data(), buf.size() * sizeof(float))}};
}

Dataset& pick_dataset(Engine& eng, const std::string& name) {
  if (name == "lab") {
    if (!eng.lab) throw ApiError{400, "lab_not_loaded", "No Lab-mode graph is loaded on this engine"};
    return *eng.lab;
  }
  if (name != "main") throw ApiError{400, "bad_graph", "graph must be \"main\" or \"lab\""};
  return *eng.main;
}

// A start or end point of a route: either a junction, or a point partway
// along a road (when the dataset has a road index and the request gave lat/lon).
struct Endpoint {
  json info;               // what we report back in "snapped"
  bool on_road = false;
  uint32_t node = kNone;   // junction (when !on_road)
  RoadIndex::Hit hit;      // road point (when on_road)
};

Endpoint resolve_endpoint(const Dataset& ds, const json& p, const char* field) {
  const Graph& g = ds.graph;
  Endpoint ep;
  if (!p.is_object()) throw ApiError{400, "bad_point", std::string(field) + " must be an object"};
  if (p.contains("node")) {
    const auto id = p["node"].get<int64_t>();
    if (id < 0 || id >= g.n) throw ApiError{400, "bad_node", std::string(field) + ".node is out of range"};
    ep.node = static_cast<uint32_t>(id);
    ep.info = {{"node", ep.node}, {"lat", g.lat(ep.node)}, {"lon", g.lon(ep.node)}, {"distance_m", 0.0}, {"on_road", false}};
    return ep;
  }
  if (!p.contains("lat") || !p.contains("lon"))
    throw ApiError{400, "bad_point", std::string(field) + " needs node, or lat and lon"};
  const double lat = p["lat"].get<double>(), lon = p["lon"].get<double>();
  const double pad = 0.5;  // degrees of slack around the graph's bounding box
  if (lat < ds.bbox[0] - pad || lat > ds.bbox[2] + pad || lon < ds.bbox[1] - pad || lon > ds.bbox[3] + pad)
    throw ApiError{400, "outside_bounds", std::string(field) + " is outside the map area"};

  if (ds.has_roads && ds.roads.nearest(lat, lon, ep.hit)) {
    ep.on_road = true;
    const uint32_t e = ep.hit.edge, u = g.source_of(e), v = g.targets[e];
    ep.node = ep.hit.fraction < 0.5 ? u : v;  // the nearer end junction
    ep.info = {{"node", ep.node}, {"lat", ep.hit.lat}, {"lon", ep.hit.lon}, {"distance_m", ep.hit.distance_m},
               {"on_road", true}, {"edge", e}, {"fraction", ep.hit.fraction}};
    return ep;
  }
  const auto hit = ds.kd.nearest(lat, lon);
  ep.node = hit.node;
  ep.info = {{"node", ep.node}, {"lat", g.lat(ep.node)}, {"lon", g.lon(ep.node)}, {"distance_m", hit.distance_m}, {"on_road", false}};
  return ep;
}

// Turn an endpoint into search seeds. A point at fraction t along road
// u -> v (cost w) can be left/reached through either end junction:
//   as a START: drive on to v, paying (1-t)*w; or (two-way road) back to u, paying t*w
//   as an END:  arrive from u, still owing t*w; or (two-way) from v, owing (1-t)*w
void add_seeds(const Graph& g, const Endpoint& ep, Weight w, bool as_start, std::vector<Seed>& out) {
  if (!ep.on_road) {
    out.push_back(Seed{ep.node, 0.0});
    return;
  }
  const uint32_t e = ep.hit.edge, u = g.source_of(e), v = g.targets[e], r = g.reverse_of(e);
  const double t = ep.hit.fraction;
  if (as_start) {
    out.push_back(Seed{v, (1 - t) * g.weight(e, w), e, t, 1.0});
    if (r != kNone) out.push_back(Seed{u, t * g.weight(r, w), r, 1 - t, 1.0});
  } else {
    out.push_back(Seed{u, t * g.weight(e, w), e, 0.0, t});
    if (r != kNone) out.push_back(Seed{v, (1 - t) * g.weight(r, w), r, 0.0, 1 - t});
  }
}

// Start and end on the same road: the route can simply be the stretch between them.
void set_direct(const Graph& g, const Endpoint& a, const Endpoint& b, Weight w, Query& q) {
  if (!a.on_road || !b.on_road || a.hit.edge != b.hit.edge) return;
  const uint32_t e = a.hit.edge, r = g.reverse_of(e);
  const double ta = a.hit.fraction, tb = b.hit.fraction;
  if (ta <= tb) {
    q.direct_cost = (tb - ta) * g.weight(e, w);
    q.direct = Seed{g.targets[e], 0.0, e, ta, tb};
  } else if (r != kNone) {  // driving the road the other way
    q.direct_cost = (ta - tb) * g.weight(r, w);
    q.direct = Seed{g.source_of(e), 0.0, r, 1 - ta, 1 - tb};
  }
}

using AlgoFn = Result (*)(const Graph&, const Query&, Recorder&);
using CodeFn = const std::vector<std::string>& (*)();

std::pair<AlgoFn, CodeFn> pick_algorithm(const std::string& name) {
  if (name == "dijkstra") return {dijkstra, dijkstra_pseudocode};
  if (name == "astar") return {astar, astar_pseudocode};
  if (name == "bfs") return {bfs, bfs_pseudocode};
  if (name == "bidijkstra") return {bidijkstra, bidijkstra_pseudocode};
  throw ApiError{400, "bad_algorithm", "algorithm must be bfs, dijkstra, astar or bidijkstra"};
}

// "closed": [edge ids] -> set of closed edges. Closing a road closes both directions.
std::unordered_set<uint32_t> parse_closed(const Graph& g, const json& body) {
  std::unordered_set<uint32_t> closed;
  if (!body.contains("closed")) return closed;
  for (const auto& e : body["closed"]) {
    const auto id = e.get<int64_t>();
    if (id < 0 || id >= g.m) continue;
    closed.insert(static_cast<uint32_t>(id));
    const uint32_t rev = g.reverse_of(static_cast<uint32_t>(id));
    if (rev != kNone) closed.insert(rev);
  }
  return closed;
}

Weight parse_weight(const json& body) {
  const std::string weight = body.value("weight", "time");
  if (weight != "time" && weight != "distance") throw ApiError{400, "bad_weight", "weight must be time or distance"};
  return weight == "time" ? Weight::Time : Weight::Distance;
}

// The query for a route from endpoint a to endpoint b.
Query make_query(const Graph& g, const Endpoint& a, const Endpoint& b, Weight w, const std::unordered_set<uint32_t>& closed) {
  Query q;
  q.weight = w;
  q.closed = closed.empty() ? nullptr : &closed;
  add_seeds(g, a, w, true, q.sources);
  add_seeds(g, b, w, false, q.targets);
  set_direct(g, a, b, w, q);
  q.target_lat = b.info["lat"].get<double>();
  q.target_lon = b.info["lon"].get<double>();
  return q;
}

json handle_route(Engine& eng, const json& body) {
  const std::string graph_name = body.value("graph", "main");
  Dataset& ds = pick_dataset(eng, graph_name);
  const Graph& g = ds.graph;

  const std::string algo_name = body.value("algorithm", "dijkstra");
  const auto [algo, code] = pick_algorithm(algo_name);

  const std::string weight = body.value("weight", "time");
  const Weight w = parse_weight(body);
  const std::string detail = body.value("detail", "wave");
  if (detail != "wave" && detail != "full") throw ApiError{400, "bad_detail", "detail must be wave or full"};

  if (!body.contains("from") || !body.contains("to"))
    throw ApiError{400, "bad_request", "from and to are required"};
  const Endpoint from = resolve_endpoint(ds, body["from"], "from");
  const Endpoint to = resolve_endpoint(ds, body["to"], "to");

  const std::unordered_set<uint32_t> closed = parse_closed(g, body);
  const Query q = make_query(g, from, to, w, closed);

  Recorder rec;
  rec.detail = detail == "full" ? Detail::Full : Detail::Wave;
  rec.max_events = std::min<size_t>(body.value("maxEvents", 50000), 500000);
  const size_t max_wave = std::max<size_t>(1000, body.value("maxWavePoints", 300000));

  const auto t0 = std::chrono::steady_clock::now();
  const Result r = algo(g, q, rec);
  const double engine_ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();

  json out;
  out["found"] = r.found;
  out["algorithm"] = algo_name;
  out["graph"] = graph_name;
  out["weight"] = weight;
  out["snapped"] = {{"from", from.info}, {"to", to.info}};

  const PathTotals tot = path_totals(g, r);
  out["stats"] = {{"cost", r.found ? r.cost : -1.0},
                  {"distance_km", tot.distance_m / 1000.0},
                  {"time_min", tot.time_s / 60.0},
                  {"segments", path_edge_list(r).size()},
                  {"nodes_settled", r.stats.nodes_settled},
                  {"edges_relaxed", r.stats.edges_relaxed},
                  {"heap_pushes", r.stats.heap_pushes},
                  {"heap_pops", r.stats.heap_pops},
                  {"decrease_keys", r.stats.decrease_keys},
                  {"engine_ms", engine_ms}};

  if (r.found) {
    std::vector<size_t> starts;
    json coords = path_coords(g, r, &starts);
    out["path"] = {{"nodes", r.path_nodes}, {"edges", path_edge_list(r)}, {"edge_starts", starts}, {"coords", std::move(coords)}};
  } else {
    out["path"] = nullptr;
  }

  if (rec.detail == Detail::Wave) {
    out["wave"] = encode_wave(g, rec.wave, max_wave);
    out["wave_backward"] = encode_wave(g, rec.wave_back, max_wave);
    out["events"] = nullptr;
  } else {
    out["wave"] = nullptr;
    out["wave_backward"] = nullptr;
    out["events"] = std::move(rec.events);
    out["events_truncated"] = rec.truncated;
    out["pseudocode"] = code();
  }
  return out;
}

// POST /rider: plan a collection (or delivery) round.
//   depot = the warehouse; stops = addresses to visit; the rider starts and
//   ends at the depot. Steps:
//     1. time table: one-to-many Dijkstra from every point (n+1 searches)
//     2. nearest neighbour  ->  2-opt  ->  Held-Karp (exact, if <= 12 stops)
//     3. road geometry for each leg of the best round (A*)
json handle_rider(Engine& eng, const json& body) {
  Dataset& ds = pick_dataset(eng, body.value("graph", "main"));
  const Graph& g = ds.graph;
  const Weight w = parse_weight(body);
  const std::unordered_set<uint32_t> closed = parse_closed(g, body);
  if (!body.contains("depot") || !body.contains("stops") || !body["stops"].is_array())
    throw ApiError{400, "bad_request", "depot and stops are required"};
  const size_t n = body["stops"].size();
  if (n == 0) throw ApiError{400, "bad_request", "give at least one stop"};
  if (n > 25) throw ApiError{400, "too_many_stops", "at most 25 stops per round"};

  std::vector<Endpoint> pts;
  pts.push_back(resolve_endpoint(ds, body["depot"], "depot"));
  for (size_t i = 0; i < n; ++i) pts.push_back(resolve_endpoint(ds, body["stops"][i], "stop"));

  // 1. Time table M[i][j], one search per row.
  const auto t0 = std::chrono::steady_clock::now();
  Stats st;
  Matrix M(n + 1, std::vector<double>(n + 1, 0.0));
  for (size_t i = 0; i <= n; ++i) {
    std::vector<Seed> from;
    add_seeds(g, pts[i], w, true, from);
    std::vector<std::vector<Seed>> to(n + 1);
    std::vector<double> best(n + 1, kInf);
    for (size_t k = 0; k <= n; ++k) {
      if (k == i) { best[k] = 0; continue; }
      add_seeds(g, pts[k], w, false, to[k]);
      Query direct;
      set_direct(g, pts[i], pts[k], w, direct);
      best[k] = closed.count(direct.direct.edge) ? kInf : direct.direct_cost;
    }
    M[i] = dijkstra_one_to_many(g, from, to, best, w, closed.empty() ? nullptr : &closed, st);
    for (size_t k = 0; k <= n; ++k)
      if (M[i][k] == kInf)
        throw ApiError{400, "unreachable_stop", "no road route between point " + std::to_string(i) + " and point " + std::to_string(k)};
  }
  const double matrix_ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();

  // 2. Heuristics, then the exact answer when it's affordable.
  auto ms_since = [](auto t) { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t).count(); };
  const double unit = w == Weight::Time ? 60.0 : 1000.0;  // report minutes or km
  auto tour_json = [&](const Tour& t, double ms) { return json{{"order", t.order}, {"cost", t.cost / unit}, {"ms", ms}}; };
  auto t1 = std::chrono::steady_clock::now();
  const Tour nn = nearest_neighbour(M);
  const double nn_ms = ms_since(t1);
  std::vector<TwoOptSwap> swaps;
  t1 = std::chrono::steady_clock::now();
  const Tour two = two_opt(M, nn, &swaps);
  const double two_ms = ms_since(t1);
  json out;
  out["unit"] = w == Weight::Time ? "min" : "km";
  out["matrix_ms"] = matrix_ms;
  out["searches"] = n + 1;
  out["nodes_settled"] = st.nodes_settled;
  out["matrix"] = json::array();
  for (const auto& row : M) {
    json r = json::array();
    for (double v : row) r.push_back(v / unit);
    out["matrix"].push_back(r);
  }
  out["nn"] = tour_json(nn, nn_ms);
  out["twoopt"] = tour_json(two, two_ms);
  out["twoopt"]["swaps"] = json::array();
  for (const auto& sw : swaps)
    out["twoopt"]["swaps"].push_back({{"i", sw.i}, {"j", sw.j}, {"gain", sw.gain / unit}, {"order", sw.order_after}});
  Tour best = two;
  if (n <= 12) {
    t1 = std::chrono::steady_clock::now();
    const Tour exact = held_karp(M);
    out["exact"] = tour_json(exact, ms_since(t1));
    out["gap_pct"] = exact.cost > 0 ? (two.cost / exact.cost - 1.0) * 100.0 : 0.0;
    best = exact;
    out["best"] = "exact";
  } else {
    out["exact"] = nullptr;
    out["gap_pct"] = nullptr;
    out["best"] = "twoopt";
  }

  // 3. Road geometry of each leg of the chosen round.
  std::vector<int> seq = {0};
  seq.insert(seq.end(), best.order.begin(), best.order.end());
  seq.push_back(0);
  json legs = json::array();
  double total_km = 0, total_min = 0;
  for (size_t k = 0; k + 1 < seq.size(); ++k) {
    const Query q = make_query(g, pts[seq[k]], pts[seq[k + 1]], w, closed);
    Recorder rec;
    const Result r = astar(g, q, rec);
    const PathTotals tot = path_totals(g, r);
    total_km += tot.distance_m / 1000.0;
    total_min += tot.time_s / 60.0;
    legs.push_back({{"from", seq[k]}, {"to", seq[k + 1]}, {"coords", path_coords(g, r)},
                    {"distance_km", tot.distance_m / 1000.0}, {"time_min", tot.time_s / 60.0}});
  }
  out["order"] = best.order;
  out["legs"] = std::move(legs);
  out["totals"] = {{"distance_km", total_km}, {"time_min", total_min}};
  out["points"] = json::array();
  for (const auto& p : pts) out["points"].push_back(p.info);
  return out;
}

json lab_graph_json(const Dataset& ds) {
  const Graph& g = ds.graph;
  json nodes = json::array(), edges = json::array();
  const json names = g.meta.value("node_names", json::array());
  for (uint32_t v = 0; v < g.n; ++v) {
    json n = {{"id", v}, {"lat", g.lat(v)}, {"lon", g.lon(v)}};
    if (v < names.size()) n["name"] = names[v];
    nodes.push_back(std::move(n));
  }
  for (uint32_t u = 0; u < g.n; ++u)
    for (uint32_t e = g.offsets[u]; e < g.offsets[u + 1]; ++e)
      edges.push_back({{"id", e}, {"from", u}, {"to", g.targets[e]}, {"length_m", g.length_m[e]}, {"time_s", g.time_s[e]}});
  return {{"name", g.name}, {"nodes", nodes}, {"edges", edges}};
}

json dataset_meta(const Dataset& ds) {
  json m = ds.graph.meta;
  m.erase("node_names");
  m["bbox"] = {ds.bbox[0], ds.bbox[1], ds.bbox[2], ds.bbox[3]};
  m["max_speed_kmh"] = ds.graph.max_speed_mps * 3.6;
  return m;
}

void send_json(httplib::Response& res, const json& j, int status = 200) {
  res.status = status;
  res.set_content(j.dump(), "application/json");
}

// Wraps a handler so ApiError and malformed JSON become clean 400 responses
// instead of crashing the server.
template <typename F>
auto guarded(F f) {
  return [f](const httplib::Request& req, httplib::Response& res) {
    try {
      f(req, res);
    } catch (const ApiError& e) {
      send_json(res, {{"error", e.code}, {"message", e.message}}, e.status);
    } catch (const json::exception& e) {
      send_json(res, {{"error", "bad_request"}, {"message", e.what()}}, 400);
    } catch (const std::exception& e) {
      send_json(res, {{"error", "internal"}, {"message", e.what()}}, 500);
    }
  };
}

}  // namespace

void run_server(Engine& eng, const std::string& host, int port, const std::string& cors_origin) {
  httplib::Server svr;

  svr.set_default_headers({{"Access-Control-Allow-Origin", cors_origin},
                           {"Access-Control-Allow-Headers", "Content-Type"},
                           {"Access-Control-Allow-Methods", "GET, POST, OPTIONS"}});
  svr.Options(R"(.*)", [](const httplib::Request&, httplib::Response& res) { res.status = 204; });

  svr.Get("/health", guarded([&](const httplib::Request&, httplib::Response& res) {
            send_json(res, {{"ok", true},
                            {"dataset", eng.main->graph.name},
                            {"nodes", eng.main->graph.n},
                            {"edges", eng.main->graph.m},
                            {"lab", eng.lab ? json(eng.lab->graph.name) : json(nullptr)}});
          }));

  svr.Get("/meta", guarded([&](const httplib::Request&, httplib::Response& res) {
            send_json(res, {{"main", dataset_meta(*eng.main)},
                            {"lab", eng.lab ? dataset_meta(*eng.lab) : json(nullptr)}});
          }));

  svr.Get("/snap", guarded([&](const httplib::Request& req, httplib::Response& res) {
            if (!req.has_param("lat") || !req.has_param("lon"))
              throw ApiError{400, "bad_request", "lat and lon are required"};
            Dataset& ds = pick_dataset(eng, req.has_param("graph") ? req.get_param_value("graph") : "main");
            const json p = {{"lat", std::stod(req.get_param_value("lat"))},
                            {"lon", std::stod(req.get_param_value("lon"))}};
            send_json(res, resolve_endpoint(ds, p, "point").info);
          }));

  svr.Post("/route", guarded([&](const httplib::Request& req, httplib::Response& res) {
             send_json(res, handle_route(eng, json::parse(req.body)));
           }));

  svr.Post("/rider", guarded([&](const httplib::Request& req, httplib::Response& res) {
             send_json(res, handle_rider(eng, json::parse(req.body)));
           }));

  svr.Get("/lab/graph", guarded([&](const httplib::Request&, httplib::Response& res) {
            send_json(res, lab_graph_json(pick_dataset(eng, "lab")));
          }));

  svr.Get("/pseudocode", guarded([&](const httplib::Request& req, httplib::Response& res) {
            const auto [algo, code] = pick_algorithm(req.has_param("algorithm") ? req.get_param_value("algorithm") : "dijkstra");
            (void)algo;
            send_json(res, {{"lines", code()}});
          }));

  // Serve the engine test bench page at /ui/ (folder from UI_DIR, default engine-test-ui).
  const char* ui_env = std::getenv("UI_DIR");
  const std::string ui_dir = (ui_env && *ui_env) ? ui_env : "engine-test-ui";
  if (svr.set_mount_point("/ui", ui_dir)) {
    svr.Get("/", [](const httplib::Request&, httplib::Response& res) { res.set_redirect("/ui/"); });
    std::cout << "Test bench: http://localhost:" << port << "/ui/" << std::endl;
  }

  std::cout << "PickPak engine listening on http://" << host << ":" << port << std::endl;
  if (!svr.listen(host, port)) {
    std::cerr << "Could not listen on " << host << ":" << port << " (port in use?)" << std::endl;
  }
}

}  // namespace pickpak
