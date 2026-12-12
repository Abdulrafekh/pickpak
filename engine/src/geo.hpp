#pragma once
// Geographic helpers shared by the engine.
#include <algorithm>
#include <cmath>

namespace pickpak {

constexpr double kEarthRadiusM = 6371008.8;  // mean Earth radius in metres
constexpr double kPi = 3.14159265358979323846;

inline double deg2rad(double d) { return d * kPi / 180.0; }

// Great-circle distance between two lat/lon points, in metres.
// Used for: edge lengths (in the pipeline), the A* heuristic, and snap distance.
// Why haversine: it is accurate at every distance we care about (a few metres
// to ~1,500 km across Pakistan) and cheap enough to call millions of times.
inline double haversine_m(double lat1, double lon1, double lat2, double lon2) {
  const double p1 = deg2rad(lat1), p2 = deg2rad(lat2);
  const double dp = p2 - p1, dl = deg2rad(lon2 - lon1);
  const double a = std::sin(dp / 2) * std::sin(dp / 2) +
                   std::cos(p1) * std::cos(p2) * std::sin(dl / 2) * std::sin(dl / 2);
  return 2.0 * kEarthRadiusM * std::asin(std::min(1.0, std::sqrt(a)));
}

}  // namespace pickpak
