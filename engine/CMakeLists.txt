cmake_minimum_required(VERSION 3.16)
project(pickpak_engine LANGUAGES CXX)

# ---------------------------------------------------------------------------
# PickPak routing engine
#   - pickpak-engine : the HTTP server (src/main.cpp)
#   - pickpak-tests  : unit tests (tests/*.cpp, Catch2)
# All third-party code is vendored in third_party/ so the build needs no
# internet access and no system packages beyond a C++17 compiler.
# ---------------------------------------------------------------------------

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

find_package(Threads REQUIRED)

# Core library: data structures + algorithms, no networking.
# Both the server and the tests link against it.
add_library(pickpak_core STATIC
  src/graph.cpp
  src/kdtree.cpp
  src/road_index.cpp
  src/tsp.cpp
  src/path.cpp
  src/algorithms/dijkstra.cpp
  src/algorithms/astar.cpp
  src/algorithms/bfs.cpp
  src/algorithms/bidijkstra.cpp
)
target_include_directories(pickpak_core PUBLIC src third_party)

if(MSVC)
  target_compile_options(pickpak_core PUBLIC /W4 /permissive- /utf-8)
else()
  target_compile_options(pickpak_core PUBLIC -Wall -Wextra)
endif()

# HTTP server
add_executable(pickpak-engine src/main.cpp src/server.cpp)
target_link_libraries(pickpak-engine PRIVATE pickpak_core Threads::Threads)
if(WIN32)
  target_link_libraries(pickpak-engine PRIVATE ws2_32)
endif()

# Unit tests
option(PICKPAK_BUILD_TESTS "Build unit tests" ON)
if(PICKPAK_BUILD_TESTS)
  enable_testing()
  add_executable(pickpak-tests
    third_party/catch_amalgamated.cpp
    tests/test_heap.cpp
    tests/test_kdtree.cpp
    tests/test_shortest_paths.cpp
    tests/test_snapping.cpp
    tests/test_tsp.cpp
  )
  target_link_libraries(pickpak-tests PRIVATE pickpak_core)
  add_test(NAME unit COMMAND pickpak-tests)
endif()
