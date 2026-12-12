"""Tiny synthetic OSM file to test build.py: a 6x6 street grid near Islamabad,
one one-way street, a motorway pair, a roundabout, a footway (must be ignored)
and a disconnected island (must be dropped)."""
import osmium
w = osmium.SimpleWriter("test.osm.pbf")
nid = 1
grid = {}
for i in range(6):
    for j in range(6):
        grid[(i, j)] = nid
        w.add_node(osmium.osm.mutable.Node(id=nid, location=(73.00 + 0.004 * j, 33.68 + 0.004 * i)))
        nid += 1
wid = 1
def way(nodes, **tags):
    global wid
    w.add_way(osmium.osm.mutable.Way(id=wid, nodes=nodes, tags=tags)); wid += 1
for i in range(6):  # east-west streets, each one way across the whole row
    way([grid[(i, j)] for j in range(6)], highway="residential" if i % 2 else "primary")
for j in range(6):  # north-south streets
    way([grid[(i, j)] for i in range(6)], highway="tertiary", **({"oneway": "yes"} if j == 2 else {}))
# curved bypass with 3 shape points, from grid (0,0) to grid (5,0), west of the grid
for k, (lo, la) in enumerate([(72.996, 33.684), (72.994, 33.69), (72.996, 33.696)]):
    w.add_node(osmium.osm.mutable.Node(id=2000 + k, location=(lo, la)))
way([grid[(0, 0)], 2000, 2001, 2002, grid[(5, 0)]], highway="trunk")
# footway: ignored
way([grid[(0, 0)], grid[(5, 5)]], highway="footway")
# island: two nodes far away, connected only to each other
for k in range(2):
    w.add_node(osmium.osm.mutable.Node(id=1000 + k, location=(73.1 + 0.001 * k, 33.70)))
way([1000, 1001], highway="residential")
w.close()
print("ok")
