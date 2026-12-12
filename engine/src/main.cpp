// PickPak engine entry point.
//
// Settings come from environment variables so the same binary runs on a
// laptop, in Docker, and on the hosting service:
//   DATA_DIR     folder holding the datasets        (default: data/out)
//   DATASET      main graph for Map mode            (default: pk-major)
//   LAB_DATASET  small graph for Lab mode, optional (default: pk-cities)
//   HOST, PORT   where to listen                    (default: 0.0.0.0, 8080)
//   CORS_ORIGIN  allowed browser origin             (default: *)
#include <chrono>
#include <cstdlib>
#include <iostream>
#include <string>

#include "server.hpp"

namespace {
std::string env_or(const char* name, const std::string& fallback) {
  const char* v = std::getenv(name);
  return (v && *v) ? std::string(v) : fallback;
}
}  // namespace

int main() {
  using namespace pickpak;
  const std::string data_dir = env_or("DATA_DIR", "data/out");
  const std::string dataset = env_or("DATASET", "pk-major");
  const std::string lab_dataset = env_or("LAB_DATASET", "pk-cities");
  const std::string host = env_or("HOST", "0.0.0.0");
  const int port = std::stoi(env_or("PORT", "8080"));
  const std::string cors = env_or("CORS_ORIGIN", "*");

  Engine eng;
  try {
    const auto t0 = std::chrono::steady_clock::now();
    eng.main = load_dataset(data_dir + "/" + dataset, true);
    const double secs = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
    std::cout << "Loaded " << dataset << ": " << eng.main->graph.n << " nodes, " << eng.main->graph.m
              << " edges in " << secs << " s" << std::endl;
  } catch (const std::exception& e) {
    std::cerr << "Failed to load main dataset: " << e.what() << std::endl;
    return 1;
  }
  try {
    eng.lab = load_dataset(data_dir + "/" + lab_dataset, false);
    std::cout << "Loaded lab graph " << lab_dataset << ": " << eng.lab->graph.n << " nodes" << std::endl;
  } catch (const std::exception& e) {
    std::cout << "No lab graph (" << e.what() << "); Lab mode disabled" << std::endl;
  }

  run_server(eng, host, port, cors);
  return 0;
}
