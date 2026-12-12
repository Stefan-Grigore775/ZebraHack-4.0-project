"use strict";

// Harta APV · motorul de relief 3D
// Script clasic: împarte scope-ul global cu celelalte module, încărcat în ordine (defer).

// --- 3D Relief & Volumetric Model Engine (preserves 100% of Claudiu's map & functionality) ---
const DEFAULT_PITCH_3D = 35;
const DEFAULT_YAW_3D = -6;
const PERSPECTIVE_3D = 1180;

const view3d = {
  enabled: true,
  pitch: 0,
  yaw: 0,
  targetPitch: 0,
  targetYaw: 0,
  hoveredCounty: null,
  hoveredPillar: null,
  countyLift: new Map(),
  reliefByCounty: new Map(),
  renderedPillars: [],
  userInteracted: false,
  width: 0,
  height: 0,
  dpr: 1,
};

const stageEl = $("mapStage");
const mapEl = $("map");
const sceneCanvas = $("scene3d");
const sceneCtx = sceneCanvas.getContext("2d");
const tooltip3d = $("tooltip3d");
const hint3d = $("hint3d");

const RELIEF_LABELS_3D = {
  munte: "Munte",
  deal: "Deal",
  podis: "Podiș",
  campie: "Câmpie",
};

const RELIEF_DEPTH_3D = {
  munte: 18,
  deal: 13,
  podis: 10,
  campie: 7,
};

// Built-in relief fallback so 3D county depths work even when opened via file://
const COUNTY_RELIEF_FALLBACK = {
  alba: "munte", arad: "campie", arges: "munte", bacau: "munte", bihor: "campie",
  bistritanasaud: "munte", botosani: "podis", braila: "campie", brasov: "munte",
  bucuresti: "campie", buzau: "munte", calarasi: "campie", carasseverin: "munte",
  cluj: "deal", constanta: "campie", covasna: "munte", dambovita: "deal", dolj: "campie",
  galati: "campie", giurgiu: "campie", gorj: "munte", harghita: "munte", hunedoara: "munte",
  ialomita: "campie", iasi: "podis", ilfov: "campie", maramures: "munte", mehedinti: "deal",
  mures: "deal", neamt: "munte", olt: "campie", prahova: "munte", salaj: "deal",
  satumare: "campie", sibiu: "munte", suceava: "munte", teleorman: "campie", timis: "campie",
  tulcea: "campie", valcea: "munte", vaslui: "podis", vrancea: "munte",
};

// Optional richer county metadata when served over HTTP(S)
if (location.protocol === "http:" || location.protocol === "https:") {
  fetch("../scripts/judete-data.json")
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!data) return;
      for (const [key, val] of Object.entries(data)) {
        view3d.reliefByCounty.set(normalize(val.judet || key), val);
      }
    })
    .catch(() => {});
}

function getCountyReliefInfo(feature) {
  if (!feature) return null;
  const k = normalize(feature.properties.name);
  return view3d.reliefByCounty.get(k) || { relief: COUNTY_RELIEF_FALLBACK[k] || "deal" };
}

function getCountyElevationDepth(feature) {
  const info = getCountyReliefInfo(feature);
  const type = info?.relief || "deal";
  return RELIEF_DEPTH_3D[type] || 11;
}

function syncCameraPresetForState() {
  if (!view3d.enabled) return;
  if (state.selected) {
    view3d.targetPitch = Math.max(view3d.targetPitch, 42);
    if (Math.abs(view3d.targetYaw) < 1) view3d.targetYaw = DEFAULT_YAW_3D;
  } else if (state.county) {
    view3d.targetPitch = DEFAULT_PITCH_3D;
    view3d.targetYaw = DEFAULT_YAW_3D;
  } else {
    view3d.targetPitch = 0;
    view3d.targetYaw = 0;
  }
  if (typeof update3DControlsUI === "function") update3DControlsUI();
}

function get3DTransformParams() {
  const w = mapEl.clientWidth || stageEl.clientWidth || 1;
  const h = mapEl.clientHeight || stageEl.clientHeight || 1;
  const pitchRad = (view3d.pitch * Math.PI) / 180;
  const yawRad = (view3d.yaw * Math.PI) / 180;
  const tiltFactor = Math.min(1, view3d.pitch / 55);
  const scale = isOverview() ? 1 - tiltFactor * 0.035 : 1 + tiltFactor * 0.03;
  return {
    w,
    h,
    cx: w * 0.5,
    cy: h * 0.5,
    pitchRad,
    yawRad,
    cosP: Math.cos(pitchRad),
    sinP: Math.sin(pitchRad),
    cosY: Math.cos(yawRad),
    sinY: Math.sin(yawRad),
    scale,
    P: PERSPECTIVE_3D,
  };
}

function projectMap3D(u, v, z = 0, t = get3DTransformParams()) {
  const x0 = (u - t.cx) * t.scale;
  const y0 = (v - t.cy) * t.scale;
  const z0 = z * t.scale;

  const x1 = x0 * t.cosY - y0 * t.sinY;
  const y1 = x0 * t.sinY + y0 * t.cosY;
  const z1 = z0;

  const x2 = x1;
  const y2 = y1 * t.cosP - z1 * t.sinP;
  const z2 = y1 * t.sinP + z1 * t.cosP;

  const denom = 1 - z2 / t.P;
  if (denom <= 0.08) return null;
  const inv = 1 / denom;
  return {
    x: t.cx + x2 * inv,
    y: t.cy + y2 * inv,
    z: z2,
    scale: t.scale * inv,
  };
}

function unprojectClientToMap(clientX, clientY) {
  const rect = stageEl.getBoundingClientRect();
  const sx = clientX - rect.left;
  const sy = clientY - rect.top;
  const t = get3DTransformParams();
  const dx = sx - t.cx;
  const dy = sy - t.cy;
  const denomY = t.cosP + (dy * t.sinP) / t.P;
  if (Math.abs(denomY) < 1e-4) return null;
  const y1 = dy / denomY;
  const denom = 1 - (y1 * t.sinP) / t.P;
  if (denom <= 0.05) return null;
  const x1 = dx * denom;
  const x0 = x1 * t.cosY + y1 * t.sinY;
  const y0 = -x1 * t.sinY + y1 * t.cosY;
  return {
    x: t.cx + x0 / t.scale,
    y: t.cy + y0 / t.scale,
  };
}

// Patch Leaflet's mouse coordinate mapping so Canvas APV dots & latlng picking stay pixel-exact in 3D
const origMouseEventToContainerPoint = map.mouseEventToContainerPoint.bind(map);
map.mouseEventToContainerPoint = function (e) {
  if (Math.abs(view3d.pitch) < 0.05 && Math.abs(view3d.yaw) < 0.05) {
    return origMouseEventToContainerPoint(e);
  }
  const pt = unprojectClientToMap(e.clientX, e.clientY);
  return pt ? L.point(pt.x, pt.y) : origMouseEventToContainerPoint(e);
};

function apply3DTransformCSS() {
  const isTilted = view3d.pitch > 0.35 || Math.abs(view3d.yaw) > 0.35;
  mapEl.classList.toggle("mode-3d", view3d.pitch > 3);
  if (!isTilted) {
    mapEl.style.transform = "";
    return;
  }
  const t = get3DTransformParams();
  mapEl.style.transform =
    `perspective(${t.P}px) rotateX(${view3d.pitch.toFixed(3)}deg) rotateZ(${view3d.yaw.toFixed(3)}deg) scale(${t.scale.toFixed(4)})`;
}

function resizeScene3D() {
  const w = stageEl.clientWidth || 1;
  const h = stageEl.clientHeight || 1;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  view3d.width = w;
  view3d.height = h;
  view3d.dpr = dpr;
  sceneCanvas.width = Math.round(w * dpr);
  sceneCanvas.height = Math.round(h * dpr);
  sceneCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// Simplify county polygons once for fast 60fps 3D extrusion
function decimateRing(ring, maxPts = 72) {
  if (ring.length <= maxPts) return ring;
  const step = ring.length / maxPts;
  const out = [];
  for (let i = 0; i < maxPts; i++) out.push(ring[Math.floor(i * step)]);
  return out;
}

function signedAreaLngLat(ring) {
  let s = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % n];
    s += x1 * y2 - x2 * y1;
  }
  return s * 0.5;
}

const simplifiedCounties = counties.map((feature, idx) => {
  const rawOuter = feature.geometry.coordinates[0];
  let ring = decimateRing(rawOuter, 72);
  // Ensure CCW in (lng, lat) so outward normal is consistently (dy, -dx)
  if (signedAreaLngLat(ring) < 0) ring = [...ring].reverse();
  const latlngs = ring.map(([lng, lat]) => L.latLng(lat, lng));
  return { feature, area: areas[idx], ring, latlngs };
});

// Precompute Romania's outer national border edges (edges not bordering another Romanian county)
const romaniaOuterEdges = [];
for (const entry of simplifiedCounties) {
  const ring = entry.ring;
  const depth = getCountyElevationDepth(entry.feature);
  for (let i = 0, n = ring.length; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-5) continue;
    // Outward normal for CCW ring in (lng, lat) is (dy/len, -dx/len)
    const mx = (a[0] + b[0]) * 0.5 + (dy / len) * 0.028;
    const my = (a[1] + b[1]) * 0.5 - (dx / len) * 0.028;
    let insideRomania = false;
    for (const other of areas) {
      if (inCounty([mx, my], other)) {
        insideRomania = true;
        break;
      }
    }
    if (!insideRomania) {
      romaniaOuterEdges.push({
        a: L.latLng(a[1], a[0]),
        b: L.latLng(b[1], b[0]),
        nx: dy / len,
        ny: -dx / len,
        feature: entry.feature,
        depth,
      });
    }
  }
}

function draw3DSlabEdge(ctx, t) {
  if (view3d.pitch < 2) return;
  const thickness = 14 * Math.min(1, view3d.pitch / 28);
  const cornersTop = [
    projectMap3D(0, 0, 0, t),
    projectMap3D(t.w, 0, 0, t),
    projectMap3D(t.w, t.h, 0, t),
    projectMap3D(0, t.h, 0, t),
  ];
  const cornersBot = [
    projectMap3D(0, 0, -thickness, t),
    projectMap3D(t.w, 0, -thickness, t),
    projectMap3D(t.w, t.h, -thickness, t),
    projectMap3D(0, t.h, -thickness, t),
  ];
  if (cornersTop.some((p) => !p) || cornersBot.some((p) => !p)) return;

  // Visible front/side slab faces depending on yaw
  const sides = [
    { i: 2, j: 3, color: "#0c221d", rim: "#2a5d4f" }, // bottom (south) face
    { i: 3, j: 0, color: "#091b17", rim: "#1f493e" }, // left face
    { i: 1, j: 2, color: "#0f2a24", rim: "#2d6455" }, // right face
  ];
  for (const s of sides) {
    const a = cornersTop[s.i];
    const b = cornersTop[s.j];
    const c = cornersBot[s.j];
    const d = cornersBot[s.i];
    // Signed screen area check to draw only front-facing edge
    const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (area > 0) continue;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
    ctx.fillStyle = s.color;
    ctx.fill();
    ctx.strokeStyle = s.rim;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function drawRomaniaOuterRelief3D(ctx, t) {
  if (!isOverview() || view3d.pitch < 2) return;
  const hScale = Math.min(1, view3d.pitch / 32);
  const segs = [];
  for (const edge of romaniaOuterEdges) {
    // Rotate normal by yaw to keep only clearly camera-facing (south/front) exterior rims
    const rny = edge.nx * Math.sin(t.yawRad) - edge.ny * Math.cos(t.yawRad);
    if (rny < 0.08) continue;
    const p1 = map.latLngToContainerPoint(edge.a);
    const p2 = map.latLngToContainerPoint(edge.b);
    const zH = (5 + getCountyElevationDepth(edge.feature) * 0.24) * hScale;
    const b1 = projectMap3D(p1.x, p1.y, -zH, t);
    const b2 = projectMap3D(p2.x, p2.y, -zH, t);
    const t1 = projectMap3D(p1.x, p1.y, 0.5 * hScale, t);
    const t2 = projectMap3D(p2.x, p2.y, 0.5 * hScale, t);
    if (!b1 || !b2 || !t1 || !t2) continue;
    const sun = Math.max(0, edge.nx * 0.55 + edge.ny * 0.45);
    segs.push({
      depth: (t1.y + t2.y) * 0.5,
      pts: [t1, t2, b2, b1],
      sun,
    });
  }
  segs.sort((a, b) => a.depth - b.depth);
  for (const s of segs) {
    const r = Math.round(11 + s.sun * 20);
    const g = Math.round(42 + s.sun * 38);
    const b = Math.round(35 + s.sun * 26);
    ctx.beginPath();
    ctx.moveTo(s.pts[0].x, s.pts[0].y);
    ctx.lineTo(s.pts[1].x, s.pts[1].y);
    ctx.lineTo(s.pts[2].x, s.pts[2].y);
    ctx.lineTo(s.pts[3].x, s.pts[3].y);
    ctx.closePath();
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.9)`;
    ctx.fill();
    // Subtle sunlit top bevel edge
    ctx.beginPath();
    ctx.moveTo(s.pts[0].x, s.pts[0].y);
    ctx.lineTo(s.pts[1].x, s.pts[1].y);
    ctx.strokeStyle = "rgba(182, 224, 198, 0.32)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function drawExtrudedCounty3D(ctx, entry, liftZ, isActiveCounty, t) {
  if (liftZ < 0.4 || view3d.pitch < 2) return;
  const ptsBase = [];
  const ptsTop = [];
  for (const ll of entry.latlngs) {
    const cp = map.latLngToContainerPoint(ll);
    const pb = projectMap3D(cp.x, cp.y, 0, t);
    const pt = projectMap3D(cp.x, cp.y, liftZ, t);
    if (!pb || !pt) return;
    ptsBase.push(pb);
    ptsTop.push(pt);
  }
  const n = ptsBase.length;
  if (n < 3) return;

  // Soft cast shadow at base
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(ptsBase[0].x + 3, ptsBase[0].y + 5);
  for (let i = 1; i < n; i++) ctx.lineTo(ptsBase[i].x + 3, ptsBase[i].y + 5);
  ctx.closePath();
  ctx.fillStyle = isActiveCounty ? "rgba(5, 18, 15, 0.22)" : "rgba(4, 15, 12, 0.32)";
  ctx.fill();

  // Extruded vertical side walls (painter-sorted back-to-front)
  const walls = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = ptsBase[i];
    const b = ptsBase[j];
    const c = ptsTop[j];
    const d = ptsTop[i];
    const ex = entry.ring[j][0] - entry.ring[i][0];
    const ey = entry.ring[j][1] - entry.ring[i][1];
    const len = Math.hypot(ex, ey) || 1;
    const nx = ey / len;
    const ny = -ex / len;
    const rny = nx * Math.sin(t.yawRad) - ny * Math.cos(t.yawRad);
    if (rny < -0.25) continue;
    const sun = 0.55 + 0.45 * Math.max(0, nx * 0.6 + ny * 0.5);
    walls.push({
      depth: (a.y + b.y) * 0.5,
      pts: [a, b, c, d],
      sun,
    });
  }
  walls.sort((a, b) => a.depth - b.depth);
  for (const w of walls) {
    ctx.beginPath();
    ctx.moveTo(w.pts[0].x, w.pts[0].y);
    ctx.lineTo(w.pts[1].x, w.pts[1].y);
    ctx.lineTo(w.pts[2].x, w.pts[2].y);
    ctx.lineTo(w.pts[3].x, w.pts[3].y);
    ctx.closePath();
    if (isActiveCounty) {
      ctx.fillStyle = `rgba(${Math.round(170 * w.sun)}, ${Math.round(135 * w.sun)}, ${Math.round(68 * w.sun)}, 0.42)`;
    } else {
      ctx.fillStyle = `rgba(${Math.round(28 * w.sun + 12)}, ${Math.round(115 * w.sun + 22)}, ${Math.round(88 * w.sun + 18)}, 0.85)`;
    }
    ctx.fill();
  }

  // Elevated translucent luminous top cap + golden bevel rim
  ctx.beginPath();
  ctx.moveTo(ptsTop[0].x, ptsTop[0].y);
  for (let i = 1; i < n; i++) ctx.lineTo(ptsTop[i].x, ptsTop[i].y);
  ctx.closePath();
  if (!isActiveCounty) {
    ctx.fillStyle = "rgba(119, 210, 164, 0.22)";
    ctx.fill();
  }
  ctx.strokeStyle = isActiveCounty ? "rgba(239, 198, 125, 0.92)" : "rgba(239, 198, 125, 0.96)";
  ctx.lineWidth = isActiveCounty ? 2.2 : 2.1;
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.restore();
}

function drawExtrudedApvContour3D(ctx, t, elapsed) {
  if (!activeApvContour || !state.selected || view3d.pitch < 2) return;
  const hScale = Math.min(1, view3d.pitch / 28);
  const extrudeH = (22 + Math.sin(elapsed * 2.4) * 1.6) * hScale;

  const polygons =
    activeApvContour.type === "Polygon"
      ? [activeApvContour.coordinates]
      : activeApvContour.type === "MultiPolygon"
        ? activeApvContour.coordinates
        : activeApvContour.type === "Feature" && activeApvContour.geometry
          ? activeApvContour.geometry.type === "Polygon"
            ? [activeApvContour.geometry.coordinates]
            : activeApvContour.geometry.coordinates || []
          : [];

  const wallR = activeApvProtected ? 225 : 231;
  const wallG = activeApvProtected ? 112 : 168;
  const wallB = activeApvProtected ? 74 : 72;
  const rimColor = activeApvProtected ? "#ff9876" : "#ffdb8c";

  let sumX = 0;
  let sumY = 0;
  let countPts = 0;

  for (const poly of polygons) {
    const outer = poly[0];
    if (!outer || outer.length < 3) continue;
    const basePts = [];
    const topPts = [];
    for (const [lng, lat] of outer) {
      const cp = map.latLngToContainerPoint(L.latLng(lat, lng));
      const pb = projectMap3D(cp.x, cp.y, 0, t);
      const pt = projectMap3D(cp.x, cp.y, extrudeH, t);
      if (!pb || !pt) continue;
      basePts.push(pb);
      topPts.push(pt);
      sumX += cp.x;
      sumY += cp.y;
      countPts++;
    }
    if (basePts.length < 3) continue;

    // Ground glow fill
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(basePts[0].x, basePts[0].y);
    for (let i = 1; i < basePts.length; i++) ctx.lineTo(basePts[i].x, basePts[i].y);
    ctx.closePath();
    ctx.fillStyle = `rgba(${wallR}, ${wallG}, ${wallB}, 0.24)`;
    ctx.fill();

    // Vertical translucent 3D prism walls
    const walls = [];
    for (let i = 0; i < basePts.length; i++) {
      const j = (i + 1) % basePts.length;
      const a = basePts[i];
      const b = basePts[j];
      const c = topPts[j];
      const d = topPts[i];
      const shade = 0.65 + 0.35 * Math.abs(Math.sin(i * 0.7));
      walls.push({
        depth: (a.y + b.y) * 0.5,
        pts: [a, b, c, d],
        shade,
      });
    }
    walls.sort((a, b) => a.depth - b.depth);
    for (const w of walls) {
      ctx.beginPath();
      ctx.moveTo(w.pts[0].x, w.pts[0].y);
      ctx.lineTo(w.pts[1].x, w.pts[1].y);
      ctx.lineTo(w.pts[2].x, w.pts[2].y);
      ctx.lineTo(w.pts[3].x, w.pts[3].y);
      ctx.closePath();
      ctx.fillStyle = `rgba(${Math.round(wallR * w.shade)}, ${Math.round(wallG * w.shade)}, ${Math.round(wallB * w.shade)}, 0.44)`;
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 226, 160, 0.35)`;
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }

    // Glowing roof cap
    ctx.beginPath();
    ctx.moveTo(topPts[0].x, topPts[0].y);
    for (let i = 1; i < topPts.length; i++) ctx.lineTo(topPts[i].x, topPts[i].y);
    ctx.closePath();
    ctx.fillStyle = `rgba(${wallR}, ${wallG}, ${wallB}, 0.28)`;
    ctx.fill();
    ctx.strokeStyle = rimColor;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = "round";
    ctx.stroke();
    ctx.restore();
  }

  // Floating 3D beacon pin over parcel centroid
  if (countPts > 0) {
    const cx = sumX / countPts;
    const cy = sumY / countPts;
    const pBase = projectMap3D(cx, cy, extrudeH, t);
    const pTop = projectMap3D(cx, cy, extrudeH + 24 * hScale, t);
    if (pBase && pTop) {
      ctx.save();
      ctx.strokeStyle = rimColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pBase.x, pBase.y);
      ctx.lineTo(pTop.x, pTop.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(pTop.x, pTop.y, 6, 0, Math.PI * 2);
      ctx.fillStyle = activeApvProtected ? "#c3462d" : "#e7a848";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#f4f3e7";
      ctx.stroke();
      ctx.restore();
    }
  }
}

function drawApvPillars3D(ctx, t, elapsed) {
  view3d.renderedPillars = [];
  if (!$("pointsToggle").checked || !state.loaded || view3d.pitch < 3 || flight) return;

  const wide = isOverview();
  const hFactor = Math.min(1, (view3d.pitch - 2) / 26);
  const items = [];

  for (const dot of currentDots) {
    const cp = map.latLngToContainerPoint(dot.p.latlng);
    const totalVol = dot.group.reduce((s, item) => s + (item.volum_mc || 0), 0);
    const isOverlap = dot.p.zone_protejate.length > 0;
    const isFocused = dot.group.includes(state.selected);
    const baseH = wide
      ? 8 + Math.min(26, Math.log10(Math.max(10, totalVol)) * 6.5)
      : isFocused
        ? 34
        : 12 + Math.min(30, Math.log10(Math.max(10, totalVol)) * 7.2);
    const zH = baseH * hFactor;
    const pBase = projectMap3D(cp.x, cp.y, 0, t);
    const pTop = projectMap3D(cp.x, cp.y, zH, t);
    if (!pBase || !pTop) continue;
    if (pBase.x < -40 || pBase.y < -40 || pBase.x > t.w + 40 || pBase.y > t.h + 60) continue;
    items.push({
      dot,
      pBase,
      pTop,
      isOverlap,
      isFocused,
      totalVol,
      radius: Math.max(2.6, Math.min(8.5, dot.radius * 0.72 * pTop.scale)),
      depth: pBase.y,
    });
  }

  items.sort((a, b) => a.depth - b.depth);

  for (const it of items) {
    const isHovered = !wide && view3d.hoveredPillar && view3d.hoveredPillar.dot.p === it.dot.p;
    const r = isHovered ? it.radius * 1.28 : it.radius;
    const shaftW = Math.max(2.2, r * 0.72);
    const bx = it.pBase.x;
    const by = it.pBase.y;
    const tx = it.pTop.x;
    const ty = it.pTop.y;

    // Ground shadow
    ctx.fillStyle = "rgba(5, 16, 13, 0.36)";
    ctx.beginPath();
    ctx.ellipse(bx + 2, by + 1.5, r * 1.1, r * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle alert pulse ring for protected-zone overlaps in county view
    if (!wide && it.isOverlap) {
      const pulse = (elapsed * 0.9 + (bx % 10) * 0.1) % 1;
      ctx.strokeStyle = `rgba(239, 107, 79, ${(0.55 * (1 - pulse)).toFixed(2)})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(bx, by, r * (1.1 + pulse * 1.4), r * (0.55 + pulse * 0.7), 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 3D two-tone shaded prism column shaft
    const dx = tx - bx;
    const dy = ty - by;
    const len = Math.hypot(dx, dy) || 1;
    const px = (-dy / len) * shaftW;
    const py = (dx / len) * shaftW;

    const litCol = it.isOverlap ? "#e05b41" : "#c08546";
    const darkCol = it.isOverlap ? "#8e2816" : "#673f1b";

    // Lit left half of column
    ctx.fillStyle = litCol;
    ctx.beginPath();
    ctx.moveTo(bx - px, by - py);
    ctx.lineTo(bx, by);
    ctx.lineTo(tx, ty);
    ctx.lineTo(tx - px, ty - py);
    ctx.closePath();
    ctx.fill();

    // Shaded right half of column
    ctx.fillStyle = darkCol;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + px, by + py);
    ctx.lineTo(tx + px, ty + py);
    ctx.lineTo(tx, ty);
    ctx.closePath();
    ctx.fill();

    // Glowing top cap disc
    ctx.beginPath();
    ctx.arc(tx, ty, r, 0, Math.PI * 2);
    ctx.fillStyle = it.isFocused ? "#ffcb70" : it.isOverlap ? "#d84c32" : "#a36c35";
    ctx.fill();
    ctx.lineWidth = isHovered ? 2.2 : 1.35;
    ctx.strokeStyle = isHovered ? "#ffffff" : "#e8e1d6";
    ctx.stroke();

    // Small count badge on top of multi-APV clusters in detail view
    if (!wide && it.dot.group.length > 1 && r >= 4.2) {
      ctx.fillStyle = "#ffffff";
      ctx.font = `700 ${Math.round(Math.max(9, r * 1.25))}px "DM Sans", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(it.dot.group.length), tx, ty + 0.5);
    }

    if (!wide) {
      view3d.renderedPillars.push({
        dot: it.dot,
        bx,
        by,
        tx,
        ty,
        r: Math.max(9, r + 5),
      });
    }
  }
}

function hitTestPillar3D(clientX, clientY) {
  if (isOverview() || !state.loaded || !$("pointsToggle").checked) return null;
  const rect = stageEl.getBoundingClientRect();
  const mx = clientX - rect.left;
  const my = clientY - rect.top;

  // 3D mode: test rendered pillars (cap, shaft, and base) and pick closest hit
  if (view3d.pitch >= 3 && view3d.renderedPillars.length) {
    let best = null;
    let bestDist = Infinity;
    for (let i = view3d.renderedPillars.length - 1; i >= 0; i--) {
      const p = view3d.renderedPillars[i];
      const capR = Math.max(13, p.r + 3);
      const dCap = Math.hypot(mx - p.tx, my - p.ty);
      if (dCap <= capR && dCap < bestDist) {
        bestDist = dCap;
        best = { dot: p.dot, tx: p.tx, ty: p.ty, sx: p.tx, sy: p.ty };
        continue;
      }
      const vx = p.tx - p.bx;
      const vy = p.ty - p.by;
      const l2 = vx * vx + vy * vy || 1;
      const u = Math.max(0, Math.min(1, ((mx - p.bx) * vx + (my - p.by) * vy) / l2));
      const projX = p.bx + u * vx;
      const projY = p.by + u * vy;
      const dSeg = Math.hypot(mx - projX, my - projY);
      const segR = Math.max(10, p.r * 0.85);
      // Slight penalty vs direct cap hit so front caps always win
      if (dSeg <= segR && dSeg + 2.5 < bestDist) {
        bestDist = dSeg + 2.5;
        best = { dot: p.dot, tx: p.tx, ty: p.ty, sx: p.tx, sy: p.ty };
      }
    }
    return best;
  }

  // 2D mode (or low tilt): direct nearest-dot hit test on currentDots
  if (!currentDots.length) return null;
  let best = null;
  let bestDist = Infinity;
  const t = get3DTransformParams();
  for (const dot of currentDots) {
    const cp = map.latLngToContainerPoint(dot.p.latlng);
    const sp = view3d.pitch > 0.3 || Math.abs(view3d.yaw) > 0.3 ? projectMap3D(cp.x, cp.y, 0, t) : cp;
    if (!sp) continue;
    const hitR = Math.max(13, dot.radius + 6);
    const d = Math.hypot(mx - sp.x, my - sp.y);
    if (d <= hitR && d < bestDist) {
      bestDist = d;
      best = { dot, tx: sp.x, ty: sp.y, sx: sp.x, sy: sp.y };
    }
  }
  return best;
}

function findCountyAtClient(clientX, clientY) {
  const pt = unprojectClientToMap(clientX, clientY);
  if (!pt) return null;
  const ll = map.containerPointToLatLng(L.point(pt.x, pt.y));
  const coord = [ll.lng, ll.lat];
  for (const area of areas) {
    if (inCounty(coord, area)) return area.feature;
  }
  return null;
}

// --- Interactive 3D Orbit Drag & 3D Controls ---
let dragState = null;

stageEl.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 && e.button !== 2) return;
  if (e.target.closest(".leaflet-popup, .leaflet-control")) return;
  dragState = {
    id: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    lastX: e.clientX,
    lastY: e.clientY,
    moved: 0,
  };
});

window.addEventListener("pointermove", (e) => {
  if (dragState && e.pointerId === dragState.id) {
    const dx = e.clientX - dragState.lastX;
    const dy = e.clientY - dragState.lastY;
    dragState.moved += Math.hypot(dx, dy);
    dragState.lastX = e.clientX;
    dragState.lastY = e.clientY;

    if (dragState.moved >= 6) {
      stageEl.classList.add("dragging");
      closeClusterMenu();
      if (!view3d.userInteracted) {
        view3d.userInteracted = true;
        hint3d?.classList.add("fade");
      }
      view3d.enabled = true;
      update3DControlsUI();
      view3d.targetYaw = Math.max(-55, Math.min(55, view3d.targetYaw - dx * 0.24));
      view3d.targetPitch = Math.max(0, Math.min(56, view3d.targetPitch - dy * 0.22));
      tooltip3d.hidden = true;
    }
    return;
  }

  // Hover detection for 3D counties (overview) and 3D APV pillars (detail)
  if (!e.target.closest("#mapStage")) {
    view3d.hoveredCounty = null;
    view3d.hoveredPillar = null;
    tooltip3d.hidden = true;
    stageEl.classList.remove("hovering-item");
    return;
  }

  const rect = stageEl.getBoundingClientRect();
  if (isOverview()) {
    view3d.hoveredPillar = null;
    const hovered = findCountyAtClient(e.clientX, e.clientY);
    view3d.hoveredCounty = hovered;
    stageEl.classList.toggle("hovering-item", !!hovered);
    if (hovered && view3d.pitch > 3) {
      const info = getCountyReliefInfo(hovered);
      const extra =
        info && info.coef_impadurire_pct != null
          ? `${RELIEF_LABELS_3D[info.relief] || info.relief} · ${fmt(info.coef_impadurire_pct, 1)}% împădurire`
          : info?.relief
            ? `Relief: ${RELIEF_LABELS_3D[info.relief] || info.relief} · Click pentru tăieri`
            : "Click pentru tăierile din județ";
      tooltip3d.innerHTML = `${esc(countyWithCode(hovered.properties.name))}<small>${esc(extra)}</small>`;
      tooltip3d.style.left = `${e.clientX - rect.left}px`;
      tooltip3d.style.top = `${e.clientY - rect.top}px`;
      tooltip3d.hidden = false;
    } else {
      tooltip3d.hidden = true;
    }
  } else {
    view3d.hoveredCounty = null;
    const hit = hitTestPillar3D(e.clientX, e.clientY);
    view3d.hoveredPillar = hit;
    stageEl.classList.toggle("hovering-item", !!hit);
    if (hit) {
      const { p, group } = hit.dot;
      tooltip3d.innerHTML =
        group.length === 1
          ? `${esc(p.apv_id)} · ${fmt(p.volum_mc, 2)} m³<small>${esc(cuts[p.fel_taiere] || p.fel_taiere)}</small>`
          : `${group.length} APV-uri grupate<small>Click pentru selecție</small>`;
      tooltip3d.style.left = `${hit.tx}px`;
      tooltip3d.style.top = `${hit.ty}px`;
      tooltip3d.hidden = false;
    } else {
      tooltip3d.hidden = true;
    }
  }
});

window.addEventListener("pointerup", (e) => {
  if (!dragState || e.pointerId !== dragState.id) return;
  const moved = dragState.moved;
  dragState = null;
  stageEl.classList.remove("dragging");

  if (moved >= 6) {
    suppressClickUntil = performance.now() + 200;
  }
});

// Unified capture-phase click handler so EVERY 3D pillar & 2D dot (single or cluster)
// selects reliably without Leaflet's closePopupOnClick dismissing cluster menus.
stageEl.addEventListener(
  "click",
  (e) => {
    if (performance.now() < suppressClickUntil) {
      e.stopPropagation();
      e.preventDefault();
      return;
    }
    if (e.target.closest(".leaflet-popup, .leaflet-control")) return;

    if (!isOverview()) {
      const hit = hitTestPillar3D(e.clientX, e.clientY);
      if (hit) {
        e.stopPropagation();
        e.preventDefault();
        suppressClickUntil = performance.now() + 80;
        activateDotGroup(hit.dot.p, hit.dot.group, hit.sx, hit.sy);
        return;
      }
      closeClusterMenu();
      return;
    }

    closeClusterMenu();
    if (view3d.pitch > 2) {
      const county = findCountyAtClient(e.clientX, e.clientY);
      if (county) {
        e.stopPropagation();
        e.preventDefault();
        choose(county);
      }
    }
  },
  true,
);

stageEl.addEventListener("pointerleave", () => {
  if (!dragState) {
    view3d.hoveredCounty = null;
    view3d.hoveredPillar = null;
    tooltip3d.hidden = true;
    stageEl.classList.remove("hovering-item");
  }
});

function update3DControlsUI() {
  const btn = $("toggle3d");
  if (!btn) return;
  const active = view3d.targetPitch > 1;
  btn.classList.toggle("active", active);
  btn.setAttribute("aria-pressed", String(active));
  btn.querySelector("span").textContent = active ? "3D" : "2D";
  if (hint3d) {
    hint3d.classList.toggle("fade", !active || view3d.userInteracted);
  }
}

$("toggle3d").onclick = () => {
  view3d.userInteracted = true;
  hint3d?.classList.add("fade");
  if (view3d.targetPitch > 1) {
    view3d.enabled = false;
    view3d.targetPitch = 0;
    view3d.targetYaw = 0;
  } else {
    view3d.enabled = true;
    view3d.targetPitch = state.selected ? 42 : DEFAULT_PITCH_3D;
    view3d.targetYaw = DEFAULT_YAW_3D;
  }
  update3DControlsUI();
};
$("tiltUp").onclick = () => {
  view3d.enabled = true;
  view3d.targetPitch = Math.min(56, view3d.targetPitch + 10);
  update3DControlsUI();
};
$("tiltDown").onclick = () => {
  view3d.targetPitch = Math.max(0, view3d.targetPitch - 10);
  view3d.enabled = view3d.targetPitch > 1;
  if (!view3d.enabled) view3d.targetYaw = 0;
  update3DControlsUI();
};
$("rotLeft").onclick = () => {
  view3d.enabled = true;
  if (view3d.targetPitch < 8) view3d.targetPitch = DEFAULT_PITCH_3D;
  view3d.targetYaw = Math.max(-55, view3d.targetYaw - 15);
  update3DControlsUI();
};
$("rotRight").onclick = () => {
  view3d.enabled = true;
  if (view3d.targetPitch < 8) view3d.targetPitch = DEFAULT_PITCH_3D;
  view3d.targetYaw = Math.min(55, view3d.targetYaw + 15);
  update3DControlsUI();
};
$("reset3dBtn").onclick = () => {
  view3d.enabled = true;
  view3d.targetPitch = state.selected ? 42 : DEFAULT_PITCH_3D;
  view3d.targetYaw = DEFAULT_YAW_3D;
  update3DControlsUI();
};

// --- 60fps Synchronized 3D Animation Loop ---
resizeScene3D();
apply3DTransformCSS();
update3DControlsUI();

let prevFrameTime = performance.now();
function renderScene3DLoop(now) {
  requestAnimationFrame(renderScene3DLoop);
  const dt = Math.min(0.05, (now - prevFrameTime) / 1000);
  prevFrameTime = now;
  const smooth = 1 - Math.exp(-dt * 9.5);

  view3d.pitch += (view3d.targetPitch - view3d.pitch) * smooth;
  view3d.yaw += (view3d.targetYaw - view3d.yaw) * smooth;
  if (Math.abs(view3d.targetPitch - view3d.pitch) < 0.02) view3d.pitch = view3d.targetPitch;
  if (Math.abs(view3d.targetYaw - view3d.yaw) < 0.02) view3d.yaw = view3d.targetYaw;

  apply3DTransformCSS();

  // Smoothly animate 3D county elevation on hover
  for (const entry of simplifiedCounties) {
    const targetLift =
      isOverview() && view3d.hoveredCounty === entry.feature && view3d.pitch > 3
        ? Math.min(20, 8 + getCountyElevationDepth(entry.feature) * 0.65)
        : 0;
    const prev = view3d.countyLift.get(entry.feature) || 0;
    const next = prev + (targetLift - prev) * (1 - Math.exp(-dt * 12));
    if (next < 0.12 && targetLift === 0) view3d.countyLift.delete(entry.feature);
    else view3d.countyLift.set(entry.feature, next);
  }

  sceneCtx.clearRect(0, 0, view3d.width, view3d.height);
  if (view3d.pitch < 0.4 && Math.abs(view3d.yaw) < 0.4) {
    view3d.renderedPillars = [];
    return;
  }

  const t = get3DTransformParams();
  const elapsed = now * 0.001;

  draw3DSlabEdge(sceneCtx, t);
  drawRomaniaOuterRelief3D(sceneCtx, t);

  // Active county 3D rim in detail mode
  if (state.county && !flight) {
    const activeEntry = simplifiedCounties.find((c) => c.feature === state.county);
    if (activeEntry) {
      drawExtrudedCounty3D(sceneCtx, activeEntry, 7 * Math.min(1, view3d.pitch / 32), true, t);
    }
  }

  // Hover-elevated counties in overview mode
  if (isOverview() && !flight) {
    for (const [feature, lift] of view3d.countyLift.entries()) {
      const entry = simplifiedCounties.find((c) => c.feature === feature);
      if (entry) drawExtrudedCounty3D(sceneCtx, entry, lift, false, t);
    }
  }

  // 3D extruded APV cutting polygon when an APV is selected
  if (!flight) {
    drawExtrudedApvContour3D(sceneCtx, t, elapsed);
  }

  // 3D vertical APV volume pillars & caps
  drawApvPillars3D(sceneCtx, t, elapsed);
}

requestAnimationFrame(renderScene3DLoop);

