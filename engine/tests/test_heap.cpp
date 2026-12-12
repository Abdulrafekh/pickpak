// Min-heap tests: 100,000 random operations compared against a simple oracle
// (std::set ordered by key, then id), with the heap property checked throughout.
#include <map>
#include <random>
#include <set>

#include "catch_amalgamated.hpp"
#include "min_heap.hpp"

using pickpak::IndexedMinHeap;

static bool heap_property_holds(const IndexedMinHeap& h) {
  const auto& a = h.entries();
  for (size_t i = 1; i < a.size(); ++i) {
    const auto& p = a[(i - 1) / 2];
    if (a[i].key < p.key || (a[i].key == p.key && a[i].id < p.id)) return false;
  }
  return true;
}

TEST_CASE("heap: push then pop returns keys in sorted order", "[heap]") {
  IndexedMinHeap h(10);
  const double keys[] = {5, 3, 9, 1, 7, 2, 8, 6, 4, 0};
  for (uint32_t i = 0; i < 10; ++i) h.push(i, keys[i]);
  double prev = -1;
  while (!h.empty()) {
    const auto e = h.pop();
    REQUIRE(e.key >= prev);
    prev = e.key;
  }
}

TEST_CASE("heap: decrease_key moves an entry to the top", "[heap]") {
  IndexedMinHeap h(5);
  for (uint32_t i = 0; i < 5; ++i) h.push(i, 10.0 + i);
  h.decrease_key(4, 1.0);
  REQUIRE(h.top().id == 4);
  REQUIRE(h.key_of(4) == 1.0);
  REQUIRE(heap_property_holds(h));
}

TEST_CASE("heap: misuse is rejected", "[heap]") {
  IndexedMinHeap h(3);
  h.push(1, 5);
  REQUIRE_THROWS(h.push(1, 4));           // duplicate id
  REQUIRE_THROWS(h.decrease_key(1, 9));   // larger key
  h.pop();
  REQUIRE_THROWS(h.pop());                // empty
}

TEST_CASE("heap: 100,000 random operations match the oracle", "[heap]") {
  constexpr uint32_t N = 2000;
  IndexedMinHeap h(N);
  std::set<std::pair<double, uint32_t>> oracle;
  std::map<uint32_t, double> key;
  std::mt19937 rng(42);
  std::uniform_real_distribution<double> kd(0, 1000);

  for (int step = 0; step < 100000; ++step) {
    const int op = rng() % 3;
    const uint32_t id = rng() % N;
    if (op == 0 && !h.contains(id)) {
      const double k = kd(rng);
      h.push(id, k);
      oracle.insert({k, id});
      key[id] = k;
    } else if (op == 1 && h.contains(id)) {
      const double k = key[id] * 0.5;
      h.decrease_key(id, k);
      oracle.erase({key[id], id});
      oracle.insert({k, id});
      key[id] = k;
    } else if (op == 2 && !h.empty()) {
      const auto e = h.pop();
      const auto expect = *oracle.begin();
      REQUIRE(e.id == expect.second);
      REQUIRE(e.key == expect.first);
      oracle.erase(oracle.begin());
      key.erase(e.id);
    }
    REQUIRE(h.size() == oracle.size());
    if (step % 1000 == 0) REQUIRE(heap_property_holds(h));
  }
  REQUIRE(heap_property_holds(h));
}
