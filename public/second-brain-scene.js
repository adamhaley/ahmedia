// Second Brain scene (components/side-scene, the style guide's Animations section). A brain in the
// foreground projects onto an upright screen behind it that carries a note graph. Nothing plays
// by itself: the scroll drives it, forwards and backwards. Where its column is sticky, the scroll
// through the copy beside it runs it from start to finish; on phones, where the column stacks, it
// plays as the scene passes up the screen. Beats: a dim
// start, lighting (the brain lights up), projecting (beams reach each hub at uneven intervals, and
// that hub's links grow out as its beam lands), then a short hold. With reduced motion on, it
// shows its finished state.
(function () {
  const SCROLL_STARTS_AT = 0.85;
  const LIGHTING_STARTS_AT = 0.06;
  const LIGHTING_ENDS_AT = 0.35;
  const PROJECTING_ENDS_AT = 0.94;
  const BEAM_TRAVEL = 0.08;
  const LINK_GROWTH = 0.05;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim() || '#00ffff';
  const brainImage = new Image();
  brainImage.src = '/images/brain-engraving-glow.webp';

  // Seeded, so the layout is the same on every load
  let seed = 11;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const clamp = (value) => Math.min(1, Math.max(0, value));

  // The graph is the real shape of Adam's vault (.scripts/second-brain-graph.py writes it: positions
  // and links only), in screen coordinates (u across, v up). Each node is [u, v, cluster, depth,
  // link count]: the cluster is the hub it's fewest links from (-1 for unlinked notes), the depth how
  // many links away it is. The first HUB_COUNT nodes are the hubs.
  const HUB_COUNT = 11;
  const DEPTH_STEP = 0.025;
  const MAX_DEPTH = 4;
  let nodes = [];
  let links = [];
  let beams = [];
  fetch('/second-brain-graph.json').then((response) => response.json()).then((graph) => {
    nodes = graph.nodes.map(([u, v, cluster, depth, degree], index) => ({
      u, v, cluster, depth, hub: index < HUB_COUNT, orphan: cluster < 0, tone: cluster < 0 || cluster % 4 === 3 ? 'grey' : 'cyan', size: 0.006 + 0.0022 * Math.sqrt(degree),
    }));

    // Beams reach the hubs one after another at uneven intervals; a hub lights when its beam lands
    const projectingSpan = PROJECTING_ENDS_AT - LIGHTING_ENDS_AT - BEAM_TRAVEL - DEPTH_STEP * MAX_DEPTH - LINK_GROWTH;
    const gaps = nodes.slice(0, HUB_COUNT).map(() => 0.4 + random() * 1.2);
    const totalGap = gaps.reduce((sum, gap) => sum + gap, 0);
    let elapsed = 0;
    beams = nodes.slice(0, HUB_COUNT).map((hub, index) => {
      const startsAt = LIGHTING_ENDS_AT + (elapsed / totalGap) * projectingSpan;
      elapsed += gaps[index];
      hub.litAt = startsAt + BEAM_TRAVEL;
      return { hub: index, startsAt, source: { x: (random() * 2 - 1) * 0.36 - 0.04, y: random() * 0.32 - 0.22 }, pulseOffset: random() };
    });

    // ...and its cluster lights outward from it, a link at a time; unlinked notes stay dim
    nodes.forEach((node) => {
      node.litAt = node.orphan ? 2 : node.hub ? node.litAt : nodes[node.cluster].litAt + node.depth * DEPTH_STEP + LINK_GROWTH;
    });

    // A link grows from the end lit first, once that end is lit; one in three carries signals
    links = graph.links.map(([a, b], index) => {
      const [from, to] = nodes[a].litAt <= nodes[b].litAt ? [a, b] : [b, a];
      const startsAt = nodes[from].cluster === nodes[to].cluster ? nodes[from].litAt : nodes[to].litAt;
      return { from, to, startsAt, signal: index % 3 === 0, pulseOffset: random() };
    });
    requestDraw();
  });

  // 3D: the brain hangs in the foreground; the screen stands upright behind it, turned slightly
  // toward the viewer. Wide frames put the brain left of the screen; narrow ones (the side column,
  // phones) put it above, sized to the width so the scene sits at the top of the frame. The camera drifts a little with the scroll, for depth.
  const WIDE = {
    screen: { x: 1.05, y: 1.3, z: 2.0, turn: -0.4 },
    brain: { x: -1.45, y: 0.95, z: -1.2, width: 1.55 },
    camera: { x: -0.3, y: 1.7, z: -5.6 },
    target: { x: -0.15, y: 1.15, z: 0 },
  };
  const TALL = {
    screen: { x: 0.15, y: 0.55, z: 2.0, turn: -0.3 },
    brain: { x: -0.2, y: 2.75, z: -1.2, width: 1.8 },
    camera: { x: -0.2, y: 1.8, z: -6.2 },
    target: { x: 0, y: 1.45, z: 0 },
  };

  function makeProjector(layout, width, height, yaw) {
    const forward = normalize(subtract(layout.target, layout.camera));
    const right = normalize(cross({ x: 0, y: 1, z: 0 }, forward));
    const up = cross(forward, right);
    const focal = layout === TALL ? width * 1.2 : Math.min(width * 1.0, height * 1.35);
    const originY = layout === TALL ? width * 0.52 : height * 0.5;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    return (point) => {
      const turned = { x: point.x * cos - point.z * sin, y: point.y, z: point.x * sin + point.z * cos };
      const relative = subtract(turned, layout.camera);
      const scale = focal / dot(relative, forward);
      return { x: width / 2 + dot(relative, right) * scale, y: originY - dot(relative, up) * scale, scale };
    };
  }
  function subtract(a, b) { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
  function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
  function cross(a, b) { return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x }; }
  function normalize(a) { const length = Math.hypot(a.x, a.y, a.z); return { x: a.x / length, y: a.y / length, z: a.z / length }; }

  function scrollProgress(stage) {
    if (reducedMotion.matches) {
      return 1;
    }
    const box = stage.getBoundingClientRect();
    const style = getComputedStyle(stage);
    if (style.position === 'sticky') {
      // From when the section comes into view to when the column stops sticking at its end
      const track = stage.parentElement.getBoundingClientRect();
      const startsAt = innerHeight * SCROLL_STARTS_AT;
      return clamp((startsAt - track.top) / (startsAt - parseFloat(style.top) + track.height - box.height));
    }
    const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-height')) || 64;
    return clamp((innerHeight - box.bottom) / (innerHeight - header - box.height));
  }

  function draw(scene) {
    const stage = scene.querySelector('[data-scene-stage]');
    const box = stage.getBoundingClientRect();
    if (box.bottom < 0 || box.top > innerHeight) {
      return;
    }
    const canvas = stage.querySelector('canvas');
    const context = canvas.getContext('2d');
    const ratio = devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);

    const overall = scrollProgress(stage);
    const lighting = clamp((overall - LIGHTING_STARTS_AT) / (LIGHTING_ENDS_AT - LIGHTING_STARTS_AT));
    const projecting = clamp((overall - LIGHTING_ENDS_AT) / (PROJECTING_ENDS_AT - LIGHTING_ENDS_AT));
    const layout = width < 600 ? TALL : WIDE;
    const project = makeProjector(layout, width, height, (overall - 0.5) * (layout === TALL ? 0.08 : 0.16));
    const onScreen = (u, v) => ({ x: layout.screen.x + u * Math.cos(layout.screen.turn), y: layout.screen.y + v, z: layout.screen.z + u * Math.sin(layout.screen.turn) });
    const points = nodes.map((node) => project(onScreen(node.u, node.v)));

    const corners = [[-1.95, -1.3], [1.95, -1.3], [1.95, 1.3], [-1.95, 1.3]].map(([u, v]) => project(onScreen(u, v)));
    const brainCentre = project(layout.brain);
    const brainWidth = layout.brain.width * brainCentre.scale;
    const brainHeight = brainImage.naturalWidth ? brainWidth * brainImage.naturalHeight / brainImage.naturalWidth : brainWidth * 0.72;

    // Two rings behind it all, like the hero's: a bright one and a fainter one off-centre, as if the
    // source had moved. They glow brighter as the brain lights up.
    const ringGlow = 12;
    const ringRadius = Math.min(width, height) / 2 - ringGlow;
    context.save();
    context.strokeStyle = accent;
    context.shadowColor = accent;
    [{ x: 0, y: 0, radius: 1, alpha: 0.35 + 0.5 * lighting, stroke: 2 }, { x: -0.1, y: -0.07, radius: 0.8, alpha: 0.2 + 0.3 * lighting, stroke: 1.5 }].forEach((ring) => {
      context.globalAlpha = ring.alpha;
      context.lineWidth = ring.stroke;
      context.shadowBlur = ringGlow * (0.6 + 0.6 * lighting);
      context.beginPath();
      context.arc(width / 2 + ring.x * ringRadius, height / 2 + ring.y * ringRadius, ring.radius * ringRadius, 0, Math.PI * 2);
      context.stroke();
    });

    // ...faded behind the screen and the brain by a feathered mask, as the hero's scrim fades its
    // rings behind the title, so the scene sits in front of them
    context.globalCompositeOperation = 'destination-out';
    context.globalAlpha = 0.85;
    context.shadowBlur = 0;
    context.filter = 'blur(' + Math.round(width * 0.04) + 'px)';
    context.beginPath();
    corners.forEach((corner, index) => (index ? context.lineTo(corner.x, corner.y) : context.moveTo(corner.x, corner.y)));
    context.closePath();
    context.fill();
    context.beginPath();
    context.ellipse(brainCentre.x, brainCentre.y, brainWidth * 0.5, brainHeight * 0.5, 0, 0, Math.PI * 2);
    context.fill();
    context.restore();

    // The screen: a faint upright glass panel with a grid, brightening as it fills
    context.beginPath();
    corners.forEach((corner, index) => (index ? context.lineTo(corner.x, corner.y) : context.moveTo(corner.x, corner.y)));
    context.closePath();
    context.fillStyle = 'rgba(0, 255, 255, ' + (0.03 + 0.05 * projecting) + ')';
    context.fill();
    context.strokeStyle = 'rgba(0, 255, 255, 0.28)';
    context.lineWidth = 1;
    context.stroke();
    context.strokeStyle = 'rgba(0, 255, 255, 0.06)';
    for (let line = -1.95; line <= 1.96; line += 0.39) {
      const a = project(onScreen(line, -1.3));
      const b = project(onScreen(line, 1.3));
      context.beginPath(); context.moveTo(a.x, a.y); context.lineTo(b.x, b.y); context.stroke();
    }
    for (let line = -1.3; line <= 1.31; line += 0.325) {
      const a = project(onScreen(-1.95, line));
      const b = project(onScreen(1.95, line));
      context.beginPath(); context.moveTo(a.x, a.y); context.lineTo(b.x, b.y); context.stroke();
    }

    // Circuits: each link grows from note to note once the note it starts from has lit
    context.strokeStyle = 'rgba(160, 255, 255, 0.35)';
    context.lineWidth = 0.6;
    context.beginPath();
    links.forEach((link) => {
      const grown = clamp((overall - link.startsAt) / LINK_GROWTH);
      if (grown > 0) {
        const from = points[link.from];
        const to = points[link.to];
        context.moveTo(from.x, from.y);
        context.lineTo(from.x + (to.x - from.x) * grown, from.y + (to.y - from.y) * grown);
      }
    });
    context.stroke();

    // Signals travel along finished links, driven by the scroll rather than time
    links.forEach((link) => {
      const settled = link.signal ? clamp((overall - link.startsAt - LINK_GROWTH) / 0.08) : 0;
      if (settled > 0) {
        const from = points[link.from];
        const to = points[link.to];
        const along = (overall * 8 + link.pulseOffset) % 1;
        context.fillStyle = 'rgba(255, 255, 255, ' + settled * 0.8 + ')';
        context.beginPath();
        context.arc(from.x + (to.x - from.x) * along, from.y + (to.y - from.y) * along, Math.max(0.8, from.scale * 0.004), 0, Math.PI * 2);
        context.fill();
      }
    });

    nodes.forEach((node, index) => {
      const point = points[index];
      const lit = overall >= node.litAt;
      const colour = node.hub && lit ? '255, 255, 255' : node.tone === 'grey' ? '190, 210, 210' : '0, 255, 255';
      context.fillStyle = 'rgba(' + colour + ', ' + (lit ? 0.9 : 0.2) + ')';
      context.beginPath();
      context.arc(point.x, point.y, point.scale * node.size, 0, Math.PI * 2);
      context.fill();
    });

    // Projection: each beam travels from its spot on the brain back to its hub
    beams.forEach((beam) => {
      const reached = clamp((overall - beam.startsAt) / BEAM_TRAVEL);
      if (reached === 0) {
        return;
      }
      const from = { x: brainCentre.x + beam.source.x * brainWidth, y: brainCentre.y + beam.source.y * brainHeight };
      const hub = points[beam.hub];
      const to = { x: from.x + (hub.x - from.x) * reached, y: from.y + (hub.y - from.y) * reached };
      const spread = 1.5 + (hub.scale * 0.09 - 1.5) * reached;
      const gradient = context.createLinearGradient(from.x, from.y, to.x, to.y);
      gradient.addColorStop(0, 'rgba(0, 255, 255, 0.5)');
      gradient.addColorStop(1, 'rgba(0, 255, 255, 0.1)');
      context.fillStyle = gradient;
      context.beginPath();
      context.moveTo(from.x - 1.5, from.y);
      context.lineTo(from.x + 1.5, from.y);
      context.lineTo(to.x + spread, to.y);
      context.lineTo(to.x - spread, to.y);
      context.closePath();
      context.fill();

      if (reached === 1) {
        const along = (overall * 5 + beam.pulseOffset) % 1;
        context.fillStyle = 'rgba(255, 255, 255, 0.9)';
        context.beginPath();
        context.arc(from.x + (hub.x - from.x) * along, from.y + (hub.y - from.y) * along, 2, 0, Math.PI * 2);
        context.fill();
      }
    });

    // The brain, in front of everything: dim at first, lit up during the first beat
    if (brainImage.complete && brainImage.naturalWidth) {
      context.save();
      context.globalCompositeOperation = 'lighter';
      context.shadowColor = 'rgba(0, 255, 255, ' + 0.9 * lighting + ')';
      context.shadowBlur = 30 * lighting;
      context.globalAlpha = 0.3 + 0.7 * lighting;
      context.drawImage(brainImage, brainCentre.x - brainWidth / 2, brainCentre.y - brainHeight / 2, brainWidth, brainHeight);
      context.restore();
    }

    // The style guide shows where the scroll is in the scene
    const beat = scene.querySelector('[data-readout="beat"]');
    if (beat) {
      beat.textContent = 'beat: ' + (overall < LIGHTING_STARTS_AT ? 'dim' : overall < LIGHTING_ENDS_AT ? 'lighting' : overall < PROJECTING_ENDS_AT ? 'projecting' : 'hold');
      scene.querySelector('[data-readout="progress"]').textContent = 'progress ' + overall.toFixed(2);
    }
  }

  const scenes = document.querySelectorAll('[data-scene="second-brain"]');
  let drawQueued = false;
  function requestDraw() {
    if (!drawQueued) {
      drawQueued = true;
      requestAnimationFrame(() => { drawQueued = false; scenes.forEach(draw); });
    }
  }
  brainImage.onload = requestDraw;
  addEventListener('scroll', requestDraw, { passive: true });
  addEventListener('resize', requestDraw);
  reducedMotion.addEventListener('change', requestDraw);
  requestDraw();
})();
