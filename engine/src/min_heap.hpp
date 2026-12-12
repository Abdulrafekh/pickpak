#pragma once
// Indexed binary min-heap with decrease-key. Written by us (no std::priority_queue).
//
// What it stores: (id, key) pairs, where id is a node number in [0, capacity)
// and key is its current priority (tentative distance). The smallest key is
// always at the root, heap_[0].
//
// Why "indexed": pos_[id] remembers where each node sits inside heap_. That
// lets decrease_key find a node in O(1) and move it up in O(log n). Without it,
// Dijkstra would have to push duplicate entries ("lazy deletion"). Duplicates
// work, but the heap grows larger and its picture in Lab mode gets confusing.
//
// Array layout: for the entry at index i,
//   parent = (i - 1) / 2, left child = 2i + 1, right child = 2i + 2.
//
// Costs (n = entries currently in the heap):
//   push         O(log n)   append at the end, sift up
//   pop          O(log n)   take the root, move the last entry to the root, sift down
//   decrease_key O(log n)   lower the key in place, sift up
//   peek, contains, size    O(1)
#include <cstdint>
#include <limits>
#include <stdexcept>
#include <utility>
#include <vector>

namespace pickpak {

class IndexedMinHeap {
 public:
  struct Entry {
    uint32_t id;
    double key;
  };
  static constexpr uint32_t kNotInHeap = std::numeric_limits<uint32_t>::max();

  explicit IndexedMinHeap(uint32_t capacity) : pos_(capacity, kNotInHeap) {}

  bool empty() const { return heap_.empty(); }
  size_t size() const { return heap_.size(); }
  bool contains(uint32_t id) const { return pos_[id] != kNotInHeap; }
  const Entry& top() const { return heap_.front(); }
  double key_of(uint32_t id) const { return heap_[pos_[id]].key; }

  // Heap array in order; used to send snapshots to the frontend in Lab mode.
  const std::vector<Entry>& entries() const { return heap_; }

  void push(uint32_t id, double key) {
    if (contains(id)) throw std::logic_error("push: id already in heap");
    heap_.push_back({id, key});
    pos_[id] = static_cast<uint32_t>(heap_.size() - 1);
    sift_up(heap_.size() - 1);
  }

  // Lowers the key of an id already in the heap. A larger key is a bug in the
  // caller (Dijkstra only ever improves distances), so we reject it.
  void decrease_key(uint32_t id, double key) {
    const size_t i = pos_[id];
    if (key > heap_[i].key) throw std::logic_error("decrease_key: new key is larger");
    heap_[i].key = key;
    sift_up(i);
  }

  // Convenience used by the algorithms: insert, or lower the key if present.
  // Returns true if it was a fresh push, false if it was a decrease-key.
  bool push_or_decrease(uint32_t id, double key) {
    if (contains(id)) {
      decrease_key(id, key);
      return false;
    }
    push(id, key);
    return true;
  }

  Entry pop() {
    if (heap_.empty()) throw std::logic_error("pop: heap is empty");
    const Entry root = heap_.front();
    pos_[root.id] = kNotInHeap;
    const Entry last = heap_.back();
    heap_.pop_back();
    if (!heap_.empty()) {
      heap_[0] = last;
      pos_[last.id] = 0;
      sift_down(0);
    }
    return root;
  }

 private:
  // Tie-break on id so the order is fully deterministic: the same query always
  // produces the same animation.
  static bool less(const Entry& a, const Entry& b) {
    return a.key < b.key || (a.key == b.key && a.id < b.id);
  }

  void swap_at(size_t i, size_t j) {
    std::swap(heap_[i], heap_[j]);
    pos_[heap_[i].id] = static_cast<uint32_t>(i);
    pos_[heap_[j].id] = static_cast<uint32_t>(j);
  }

  void sift_up(size_t i) {
    while (i > 0) {
      const size_t parent = (i - 1) / 2;
      if (!less(heap_[i], heap_[parent])) break;
      swap_at(i, parent);
      i = parent;
    }
  }

  void sift_down(size_t i) {
    const size_t n = heap_.size();
    while (true) {
      const size_t l = 2 * i + 1, r = l + 1;
      size_t smallest = i;
      if (l < n && less(heap_[l], heap_[smallest])) smallest = l;
      if (r < n && less(heap_[r], heap_[smallest])) smallest = r;
      if (smallest == i) break;
      swap_at(i, smallest);
      i = smallest;
    }
  }

  std::vector<Entry> heap_;
  std::vector<uint32_t> pos_;
};

}  // namespace pickpak
