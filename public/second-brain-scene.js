// Second Brain scene (components/side-scene, the style guide's Animations section). A brain in the
// foreground projects onto an upright screen behind it that carries a note graph. Nothing plays
// by itself: the scroll drives it, forwards and backwards. Where its column is sticky, the scroll
// through the copy beside it runs it from start to finish; on phones, where the column stacks, it
// plays as the scene passes up the screen. Beats: a dim
// start, lighting (the brain lights up), projecting (beams reach each hub at uneven intervals, and
// that hub's links grow out and its cluster's haze glows as its beam lands), then a short hold. With reduced motion on, it
// shows its finished state.
(function () {
  const SCROLL_STARTS_AT = 0.85;
  const LIGHTING_STARTS_AT = 0.03;
  const LIGHTING_ENDS_AT = 0.16;
  const PROJECTING_ENDS_AT = 0.94;
  const BEAM_TRAVEL = 0.08;
  const LINK_GROWTH = 0.05;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const ringLayer = document.createElement('canvas');
  const brainImage = new Image();
  brainImage.src = '/images/brain-engraving-glow.webp';

  // Seeded, so the layout is the same on every load
  let seed = 11;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const clamp = (value) => Math.min(1, Math.max(0, value));

  // The graph is the real shape of Adam's vault (.scripts/second-brain-graph.py writes it: positions
  // and links only), in screen coordinates (u across, v up). Each node is [u, v, cluster, depth,
  // link count]: the cluster is the hub it's fewest links from (-1 for unlinked notes), the depth how
  // many links away it is. The first graph.hubs nodes are the hubs.
  const SCREEN_RADIUS = 1.6;
  const RING_RADIUS = SCREEN_RADIUS * 1.25;
  const DEPTH_STEP = 0.025;
  const MAX_DEPTH = 4;
  let nodes = [];
  let links = [];
  let beams = [];
  let clusters = [];
  fetch('/second-brain-graph.json').then((response) => response.json()).then((graph) => {
    nodes = graph.nodes.map(([u, v, cluster, depth, degree], index) => ({
      u, v, cluster, depth, hub: index < graph.hubs, orphan: cluster < 0, tone: cluster < 0 || cluster % 4 === 3 ? 'grey' : 'cyan', size: 0.006 + 0.0022 * Math.sqrt(degree),
    }));

    // Beams reach the hubs one after another at uneven intervals; a hub lights when its beam lands
    const projectingSpan = PROJECTING_ENDS_AT - LIGHTING_ENDS_AT - BEAM_TRAVEL - DEPTH_STEP * MAX_DEPTH - LINK_GROWTH;
    const gaps = nodes.slice(0, graph.hubs).map(() => 0.4 + random() * 1.2);
    const totalGap = gaps.reduce((sum, gap) => sum + gap, 0);
    let elapsed = 0;
    beams = nodes.slice(0, graph.hubs).map((hub, index) => {
      const startsAt = LIGHTING_ENDS_AT + (elapsed / totalGap) * projectingSpan;
      elapsed += gaps[index];
      hub.litAt = startsAt + BEAM_TRAVEL;
      return { hub: index, startsAt, source: { x: (random() * 2 - 1) * 0.36 - 0.04, y: random() * 0.32 - 0.22 }, pulseOffset: random() };
    });

    // ...and its cluster lights outward from it, a link at a time; unlinked notes stay dim
    nodes.forEach((node) => {
      node.litAt = node.orphan ? 2 : node.hub ? node.litAt : nodes[node.cluster].litAt + node.depth * DEPTH_STEP + LINK_GROWTH;
    });

    // A link grows from the end lit first, once that end is lit
    links = graph.links.map(([a, b]) => {
      const [from, to] = nodes[a].litAt <= nodes[b].litAt ? [a, b] : [b, a];
      const startsAt = nodes[from].cluster === nodes[to].cluster ? nodes[from].litAt : nodes[to].litAt;
      return { from, to, startsAt };
    });

    // Each cluster gets a soft haze over its notes, so the eye reads a few glowing shapes rather
    // than hundreds of separate points
    clusters = nodes.slice(0, graph.hubs).map((hub, index) => {
      const members = nodes.filter((node) => node.cluster === index);
      const u = members.reduce((sum, node) => sum + node.u, 0) / members.length;
      const v = members.reduce((sum, node) => sum + node.v, 0) / members.length;
      const spread = Math.sqrt(members.reduce((sum, node) => sum + (node.u - u) ** 2 + (node.v - v) ** 2, 0) / members.length);
      return { u, v, radius: spread * 1.6, litAt: hub.litAt };
    });
    requestDraw();
  });

  // 3D: the brain hangs in the foreground, above and in front of the round screen, which stands
  // upright behind it, turned slightly toward the viewer. Everything is sized to the frame's width
  // (the canvas keeps its shape), so the scene looks the same at any width. The camera drifts down
  // and to the left with the scroll, so the brain slides further over the screen (parallax).
  const LAYOUT = {
    screen: { x: 0.15, y: 0.55, z: 2.0, turn: -0.3 },
    brain: { x: -0.35, y: 2.05, z: -1.2, width: 1.8 },
    camera: { x: -0.2, y: 1.8, z: -6.2 },
    target: { x: 0, y: 1.45, z: 0 },
  };
  const CAMERA_DRIFT = { x: -0.8, y: 0.5, z: 0.25 };

  function makeProjector(layout, width, yaw, drift) {
    const camera = { x: layout.camera.x + CAMERA_DRIFT.x * drift, y: layout.camera.y + CAMERA_DRIFT.y * drift, z: layout.camera.z + CAMERA_DRIFT.z * drift };
    const forward = normalize(subtract(layout.target, camera));
    const right = normalize(cross({ x: 0, y: 1, z: 0 }, forward));
    const up = cross(forward, right);
    const focal = width * 1.35;
    const originY = width * 0.43;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    return (point) => {
      const turned = { x: point.x * cos - point.z * sin, y: point.y, z: point.x * sin + point.z * cos };
      const relative = subtract(turned, camera);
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
    const layout = LAYOUT;
    const project = makeProjector(layout, width, (overall - 0.5) * 0.08, overall - 0.5);
    const onScreen = (u, v) => ({ x: layout.screen.x + u * Math.cos(layout.screen.turn), y: layout.screen.y + v, z: layout.screen.z + u * Math.sin(layout.screen.turn) });
    const points = nodes.map((node) => project(onScreen(node.u, node.v)));

    const outline = Array.from({ length: 72 }, (_, step) => project(onScreen(Math.cos(step / 72 * Math.PI * 2) * SCREEN_RADIUS, Math.sin(step / 72 * Math.PI * 2) * SCREEN_RADIUS)));
    const brainCentre = project(layout.brain);
    const brainWidth = layout.brain.width * brainCentre.scale;
    const brainHeight = brainImage.naturalWidth ? brainWidth * brainImage.naturalHeight / brainImage.naturalWidth : brainWidth * 0.72;

    // A ring around the screen, in its plane, glowing at a steady brightness. It's drawn on its own
    // layer with the brain's shape faded out of it, so it doesn't show through the brain.
    ringLayer.width = canvas.width;
    ringLayer.height = canvas.height;
    const ring = ringLayer.getContext('2d');
    ring.setTransform(ratio, 0, 0, ratio, 0, 0);
    ring.beginPath();
    for (let step = 0; step <= 96; step++) {
      const angle = step / 96 * Math.PI * 2;
      const point = project(onScreen(Math.cos(angle) * RING_RADIUS, Math.sin(angle) * RING_RADIUS));
      step ? ring.lineTo(point.x, point.y) : ring.moveTo(point.x, point.y);
    }
    ring.strokeStyle = 'rgba(170, 255, 255, 0.85)';
    ring.shadowColor = 'rgba(0, 255, 255, 0.9)';
    ring.shadowBlur = 14;
    ring.lineWidth = 1;
    ring.stroke();
    ring.globalCompositeOperation = 'destination-out';
    ring.translate(brainCentre.x, brainCentre.y);
    ring.scale(1, brainHeight / brainWidth);
    const brainShape = ring.createRadialGradient(0, 0, 0, 0, 0, brainWidth * 0.48);
    brainShape.addColorStop(0.75, 'rgba(0, 0, 0, 1)');
    brainShape.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ring.fillStyle = brainShape;
    ring.fillRect(-brainWidth, -brainWidth, brainWidth * 2, brainWidth * 2);
    context.drawImage(ringLayer, 0, 0, width, height);

    // The screen: a faint, round, upright glass panel with a grid, brightening as it fills
    context.save();
    context.beginPath();
    outline.forEach((point, index) => (index ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y)));
    context.closePath();
    context.fillStyle = 'rgba(0, 255, 255, ' + (0.03 + 0.05 * projecting) + ')';
    context.fill();
    context.strokeStyle = 'rgba(0, 255, 255, 0.28)';
    context.lineWidth = 1;
    context.stroke();
    context.clip();
    context.strokeStyle = 'rgba(0, 255, 255, 0.06)';
    for (let line = -SCREEN_RADIUS; line <= SCREEN_RADIUS + 0.01; line += SCREEN_RADIUS / 4) {
      const across = [project(onScreen(line, -SCREEN_RADIUS)), project(onScreen(line, SCREEN_RADIUS))];
      const down = [project(onScreen(-SCREEN_RADIUS, line)), project(onScreen(SCREEN_RADIUS, line))];
      [across, down].forEach(([a, b]) => { context.beginPath(); context.moveTo(a.x, a.y); context.lineTo(b.x, b.y); context.stroke(); });
    }
    clusters.forEach((cluster) => {
      const glow = 0.05 + 0.17 * clamp((overall - cluster.litAt) / 0.1);
      const centre = project(onScreen(cluster.u, cluster.v));
      const across = project(onScreen(cluster.u + cluster.radius, cluster.v));
      const up = project(onScreen(cluster.u, cluster.v + cluster.radius));
      const radiusX = Math.hypot(across.x - centre.x, across.y - centre.y);
      const radiusY = Math.hypot(up.x - centre.x, up.y - centre.y);
      context.save();
      context.translate(centre.x, centre.y);
      context.scale(1, radiusY / radiusX);
      const haze = context.createRadialGradient(0, 0, 0, 0, 0, radiusX);
      haze.addColorStop(0, 'rgba(0, 255, 255, ' + glow + ')');
      haze.addColorStop(1, 'rgba(0, 255, 255, 0)');
      context.fillStyle = haze;
      context.fillRect(-radiusX, -radiusX, radiusX * 2, radiusX * 2);
      context.restore();
    });
    context.restore();

    // Circuits: each link grows from note to note once the note it starts from has lit, fading
    // out toward its far end so the clusters don't bristle
    context.lineWidth = 0.8;
    links.forEach((link) => {
      const grown = clamp((overall - link.startsAt) / LINK_GROWTH);
      if (grown > 0) {
        const from = points[link.from];
        const to = { x: from.x + (points[link.to].x - from.x) * grown, y: from.y + (points[link.to].y - from.y) * grown };
        const fade = context.createLinearGradient(from.x, from.y, to.x, to.y);
        fade.addColorStop(0, 'rgba(160, 255, 255, 0.32)');
        fade.addColorStop(1, 'rgba(160, 255, 255, ' + 0.32 * (1 - 0.85 * grown) + ')');
        context.strokeStyle = fade;
        context.beginPath();
        context.moveTo(from.x, from.y);
        context.lineTo(to.x, to.y);
        context.stroke();
      }
    });

    nodes.forEach((node, index) => {
      const point = points[index];
      const lit = overall >= node.litAt;
      const colour = node.hub && lit ? '255, 255, 255' : node.tone === 'grey' ? '190, 210, 210' : '0, 255, 255';
      // A soft glow rather than a hard dot: a halo fading out from a small core
      const opacity = lit ? 0.9 : 0.45;
      const radius = point.scale * node.size;
      const halo = context.createRadialGradient(point.x, point.y, 0, point.x, point.y, radius * 2.6);
      halo.addColorStop(0, 'rgba(' + colour + ', ' + opacity + ')');
      halo.addColorStop(0.3, 'rgba(' + colour + ', ' + opacity * 0.6 + ')');
      halo.addColorStop(1, 'rgba(' + colour + ', 0)');
      context.fillStyle = halo;
      context.beginPath();
      context.arc(point.x, point.y, radius * 2.6, 0, Math.PI * 2);
      context.fill();
      if (node.hub && lit) {
        context.fillStyle = 'rgba(255, 255, 255, 0.95)';
        context.beginPath();
        context.arc(point.x, point.y, radius * 0.7, 0, Math.PI * 2);
        context.fill();
      }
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
