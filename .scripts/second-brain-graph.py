#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# dependencies = ["networkx>=3.3", "numpy>=2", "scipy>=1.13"]
# ///
"""Writes the shape of Adam's Obsidian vault for the Second Brain scene (public/second-brain-scene.js).

Reads every note's [[wikilinks]] and [text](note.md) links, lays the graph out with a force layout
like Obsidian's graph view, and writes public/second-brain-graph.json: positions and links only.
No note names, paths or text leave the vault. Run from the repo root on Adam's Mac when the shape
should be refreshed, then review and commit:

    .scripts/second-brain-graph.py [path/to/vault]
"""

import json
import math
import random
import re
import sys
from pathlib import Path
from urllib.parse import unquote

import networkx as nx

VAULT = Path(sys.argv[1] if len(sys.argv) > 1 else "/opt/homebrew/var/www/llm-wiki/wiki")
OUTPUT = Path("public/second-brain-graph.json")
HUB_COUNT = 11
# Only the best-linked share of the notes, so the graph reads as clusters at the scene's small size
KEEP_LINKED = 0.5
KEEP_UNLINKED = 0.15
MAX_DEPTH = 4
# The scene's screen is round, 1.6 units across its radius; leave a margin inside it
HALF_WIDTH = HALF_HEIGHT = 1.45
# How far each cluster opens around its hub, relative to the graph's core
CLUSTER_SPREAD = 1.5

WIKILINK = re.compile(r"\[\[([^\]|#^]+)")
MARKDOWN_LINK = re.compile(r"\]\(([^)#\s]+\.md)")

notes = sorted(path for path in VAULT.rglob("*.md") if not {".obsidian", "templates"} & set(path.relative_to(VAULT).parts))
by_path = {path.resolve(): index for index, path in enumerate(notes)}
by_name = {}
for index, path in enumerate(notes):
    by_name.setdefault(path.stem.lower(), index)
    by_name.setdefault(str(path.relative_to(VAULT).with_suffix("")).lower(), index)

graph = nx.Graph()
graph.add_nodes_from(range(len(notes)))
for index, path in enumerate(notes):
    text = path.read_text(errors="ignore")
    targets = [by_name.get(name.strip().removesuffix(".md").lower()) for name in WIKILINK.findall(text)]
    for link in map(unquote, MARKDOWN_LINK.findall(text)):
        # Relative to the note, else to the vault root, else by name, as Obsidian resolves them
        targets.append(by_path.get((path.parent / link).resolve()) or by_path.get((VAULT / link.lstrip("/")).resolve()) or by_name.get(Path(link).stem.lower()))
    graph.add_edges_from((index, target) for target in targets if target is not None and target != index)

# Keep the best-linked notes and a few unlinked ones; notes left linkless by the cut join the unlinked
ranked = sorted((node for node in graph if graph.degree(node) > 0), key=graph.degree, reverse=True)
unlinked = [node for node in graph if graph.degree(node) == 0]
kept = ranked[: round(len(ranked) * KEEP_LINKED)] + unlinked[:: round(1 / KEEP_UNLINKED)]
graph = nx.Graph(graph.subgraph(kept))

linked = [node for node in graph if graph.degree(node) > 0]

# Clusters are the graph's communities; the best-linked note in each of the biggest is its hub
# and gets a beam. Notes in smaller communities join the cluster of their best-linked neighbour.
communities = sorted(nx.community.louvain_communities(graph.subgraph(linked), seed=11), key=len, reverse=True)
hubs = [max(community, key=graph.degree) for community in communities[:HUB_COUNT]]
cluster = {node: number for number, community in enumerate(communities[:HUB_COUNT]) for node in community}
for community in communities[HUB_COUNT:]:
    for node in sorted(community, key=graph.degree, reverse=True):
        known = [neighbour for neighbour in graph[node] if neighbour in cluster]
        cluster[node] = cluster[max(known, key=graph.degree)] if known else 0

# Each note keeps one link: the one that leads back towards its hub, so every cluster draws as a
# clean branching star instead of a web. Hubs keep their links to each other.
tree = nx.Graph()
tree.add_nodes_from(graph)
depth = {}
for number, hub in enumerate(hubs):
    members = graph.subgraph(node for node in linked if cluster[node] == number)
    depth.update(nx.single_source_shortest_path_length(members, hub))
    tree.add_edges_from(nx.bfs_edges(members, hub))
for node in linked:
    if node not in depth:
        # Cut off from its hub inside its own cluster: hang it off its best-linked neighbour
        tree.add_edge(node, max(graph[node], key=graph.degree))
tree.add_edges_from((a, b) for a in hubs for b in hubs if a < b and graph.has_edge(a, b))

# Lay it out with springs, which keep the tree's links even so each cluster opens into a star
positions = nx.spring_layout(tree.subgraph(linked), seed=11, iterations=500, k=0.06)
positions = {node: (float(x), float(y)) for node, (x, y) in positions.items()}

# Fit it to the round screen. The hubs ease in towards the rim so the few the layout flings far out
# don't shrink everything else; each cluster then opens around its hub at one shared scale, so the
# clusters near the rim aren't crushed into tufts. Notes that would cross the rim stop at its edge.
centre_x = sum(x for x, _ in positions.values()) / len(positions)
centre_y = sum(y for _, y in positions.values()) / len(positions)
radii = sorted(math.hypot(x - centre_x, y - centre_y) for x, y in positions.values())
core = radii[int(len(radii) * 0.75)]
spread = CLUSTER_SPREAD * HALF_WIDTH / core


def fit_hub(x, y):
    radius = math.hypot(x - centre_x, y - centre_y) or 1e-9
    eased = math.tanh(radius / core) * 0.95
    return ((x - centre_x) / radius * eased * HALF_WIDTH, (y - centre_y) / radius * eased * HALF_HEIGHT)


fitted_hubs = {hub: fit_hub(*positions[hub]) for hub in hubs}
fitted = {}
for node, (x, y) in positions.items():
    hub = hubs[cluster[node]]
    hub_x, hub_y = positions[hub]
    u = fitted_hubs[hub][0] + (x - hub_x) * spread
    v = fitted_hubs[hub][1] + (y - hub_y) * spread
    reach = math.hypot(u, v)
    rim = HALF_WIDTH * 0.97
    fitted[node] = (u / reach * rim, v / reach * rim) if reach > rim else (u, v)
positions = fitted

# Unlinked notes float loosely around the outside, as in Obsidian
orphans = [node for node in graph if graph.degree(node) == 0]
scatter = random.Random(11)
for node in orphans:
    angle = scatter.uniform(0, 2 * math.pi)
    ring = scatter.uniform(0.8, 1.0)
    positions[node] = (HALF_WIDTH * ring * math.cos(angle), HALF_HEIGHT * ring * math.sin(angle))

# Hubs first; each note is [u, v, cluster (-1 unlinked), links from its hub, link count in the vault]
order = hubs + [node for node in graph if node not in hubs]
renumber = {node: number for number, node in enumerate(order)}
output = {
    "hubs": len(hubs),
    "nodes": [
        [
            round(positions[node][0], 3),
            round(positions[node][1], 3),
            cluster[node] if graph.degree(node) else -1,
            min(depth.get(node, MAX_DEPTH), MAX_DEPTH),
            graph.degree(node),
        ]
        for node in order
    ],
    "links": sorted([sorted((renumber[a], renumber[b])) for a, b in tree.edges()]),
}
OUTPUT.write_text(json.dumps(output, separators=(",", ":")) + "\n")
print(f"{len(notes)} notes; kept {graph.number_of_nodes()}, {tree.number_of_edges()} links, {len(orphans)} unlinked -> {OUTPUT}")
