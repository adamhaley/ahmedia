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
MAX_DEPTH = 4
# The scene's screen is round, 1.6 units across its radius; leave a margin inside it
HALF_WIDTH = HALF_HEIGHT = 1.45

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

# Lay out the linked notes with ForceAtlas2, which spreads hubs and clusters much as Obsidian's graph view does
linked = [node for node in graph if graph.degree(node) > 0]
positions = nx.forceatlas2_layout(graph.subgraph(linked), seed=11, max_iter=400, scaling_ratio=2.0, gravity=1.0, strong_gravity=False)
positions = {node: (float(x), float(y)) for node, (x, y) in positions.items()}

# Fit it to the round screen: the dense core fills most of it, and the few notes the layout
# flings far out (small groups linked only to each other) ease in towards the rim instead of
# shrinking everything else
centre_x = sum(x for x, _ in positions.values()) / len(positions)
centre_y = sum(y for _, y in positions.values()) / len(positions)
radii = sorted(math.hypot(x - centre_x, y - centre_y) for x, y in positions.values())
core = radii[int(len(radii) * 0.75)]
for node, (x, y) in positions.items():
    radius = math.hypot(x - centre_x, y - centre_y) or 1e-9
    eased = math.tanh(1.6 * radius / core) * 0.95
    positions[node] = ((x - centre_x) / radius * eased * HALF_WIDTH, (y - centre_y) / radius * eased * HALF_HEIGHT)

# Unlinked notes float loosely around the outside, as in Obsidian
orphans = [node for node in graph if graph.degree(node) == 0]
scatter = random.Random(11)
for node in orphans:
    angle = scatter.uniform(0, 2 * math.pi)
    ring = scatter.uniform(0.8, 1.0)
    positions[node] = (HALF_WIDTH * ring * math.cos(angle), HALF_HEIGHT * ring * math.sin(angle))

# Clusters are the graph's communities; the best-linked note in each of the biggest is its hub
# and gets a beam. Notes in smaller communities join the cluster of their best-linked neighbour.
communities = sorted(nx.community.louvain_communities(graph.subgraph(linked), seed=11), key=len, reverse=True)
hubs = [max(community, key=graph.degree) for community in communities[:HUB_COUNT]]
cluster = {node: number for number, community in enumerate(communities[:HUB_COUNT]) for node in community}
for community in communities[HUB_COUNT:]:
    for node in sorted(community, key=graph.degree, reverse=True):
        known = [neighbour for neighbour in graph[node] if neighbour in cluster]
        cluster[node] = cluster[max(known, key=graph.degree)] if known else 0

# Depth: how many links from its hub a note is, within its own cluster
depth = {}
for number, hub in enumerate(hubs):
    members = [node for node in linked if cluster[node] == number]
    depth.update(nx.single_source_shortest_path_length(graph.subgraph(members), hub))

order = hubs + [node for node in graph if node not in hubs]
renumber = {node: number for number, node in enumerate(order)}
output = {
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
    "links": sorted([sorted((renumber[a], renumber[b])) for a, b in graph.edges()]),
}
OUTPUT.write_text(json.dumps(output, separators=(",", ":")) + "\n")
print(f"{len(notes)} notes, {graph.number_of_edges()} links, {len(orphans)} unlinked -> {OUTPUT}")
