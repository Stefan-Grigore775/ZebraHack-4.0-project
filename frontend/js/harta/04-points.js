"use strict";

// Harta APV · randare puncte APV, clustere și animația de zbor
// Script clasic: împarte scope-ul global cu celelalte module, încărcat în ordine (defer).

// Group once for each destination. Leaflet scales its entire canvas during a
// flight, so project the points separately at each intermediate zoom.
function groupedDots(z, frame) {
  if (!$("pointsToggle").checked || !state.loaded) return [];
  const wide = isOverview();
  const scale = Math.max(0.74, 2 ** (z - 7));
  const grid = wide ? Math.max(30, 45 * scale) : z < 11 ? 24 : 12;
  const bins = new Map();
  for (const p of state.results) {
    if (!frame.contains(p.latlng)) continue;
    const pos = map.project(p.latlng, z);
    const key = Math.floor(pos.x / grid) + "-" + Math.floor(pos.y / grid);
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key).push(p);
  }
  return Array.from(bins.values(), (group) => {
    const focused = group.includes(state.selected);
    const p = focused ? state.selected : group.find((item) => item.zone_protejate.length) || group[0];
    const radius = wide ? 3.8 * scale : focused ? 10 : group.length > 1 ? 8 : 6;
    return {
      p,
      group,
      radius,
      weight: wide ? 1.05 * scale : 1.6,
      fillColor: p.zone_protejate.length ? "#c3462d" : "#8b5a2b",
    };
  });
}

// The SVG renderer clips paths at the previous viewport. Cache the full
// projected rings so newly visible borders are drawn on the way back out.
const paths = new WeakMap();
const pathZoom = 9;
const pathOrigin = map.project(countryBounds.getCenter(), pathZoom);
function projectedPath(layer) {
  if (paths.has(layer)) return paths.get(layer);
  const path = new Path2D();
  function addRings(ring) {
    if (Array.isArray(ring[0])) return ring.forEach(addRings);
    for (const [i, point] of ring.entries()) {
      const { x, y } = map.project(point, pathZoom).subtract(pathOrigin);
      if (i === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    }
    path.closePath();
  }
  addRings(layer.getLatLngs());
  paths.set(layer, path);
  return path;
}

function paintBorders(ctx, zoom) {
  const scale = map.getZoomScale(zoom, pathZoom);
  const offset = pathOrigin.multiplyBy(scale).subtract(map.getPixelBounds().min);
  const bounds = map.getBounds();
  ctx.save();
  ctx.translate(offset.x, offset.y);
  ctx.scale(scale, scale);
  ctx.lineJoin = "round";
  function paint(area, opacity = 1) {
    if (!bounds.intersects(area.getBounds())) return;
    const style = area.options;
    const path = projectedPath(area);
    if (style.fillOpacity) {
      ctx.fillStyle = style.fillColor;
      ctx.globalAlpha = style.fillOpacity * opacity;
      ctx.fill(path, "evenodd");
    }
    ctx.lineWidth = style.weight / scale;
    ctx.strokeStyle = style.color;
    ctx.globalAlpha = style.opacity * opacity;
    ctx.stroke(path);
  }
  const active = areas.find((area) => area.feature === state.county);
  for (const area of areas) if (area !== active) paint(area);
  if (active) paint(active);
  const alpha = Math.max(0, 1 - Math.abs(zoom - flight.endZoom) / 3);
  if (alpha) boundary.eachLayer((group) => group.eachLayer((layer) => paint(layer, alpha)));
  ctx.restore();
}

function prepareFlight(center, endZoom) {
  map.closePopup();
  markers.eachLayer((marker) => marker.closeTooltip());
  pendingLayers?.abort();
  clearTimeout(layerTimer);
  notice("zones");
  // A return trip starts at the county or APV zoom. Size national text
  // for its destination before the first frame, even on a quick reversal.
  if (isOverview()) drawLabels(endZoom);
  const size = map.getSize();
  const half = size.multiplyBy(0.6);
  const target = map.project(center, endZoom);
  const frame = L.latLngBounds(
    map.unproject(target.subtract(half), endZoom),
    map.unproject(target.add(half), endZoom),
  );
  const next = groupedDots(endZoom, frame);
  const points = new Map(currentDots.map((dot) => [dot.p, { dot, from: dot.radius, to: 0 }]));
  for (const dot of next) {
    const from = points.get(dot.p)?.from ?? 0;
    points.set(dot.p, { dot, from, to: dot.radius });
  }
  const ratio = Math.min(devicePixelRatio, 2);
  movingPoints.width = size.x * ratio;
  movingPoints.height = size.y * ratio;
  const ctx = movingPoints.getContext("2d");
  ctx.scale(ratio, ratio);
  flight = {
    ctx,
    points,
    startZoom: map.getZoom(),
    endZoom,
    baseZoom: flight?.baseZoom ?? map.getZoom(),
  };
  pointPane.style.visibility = "hidden";
  movingPoints.hidden = false;
  paintFlight();
}

function syncOverlays(zoom) {
  const opacity = Math.max(0, 1 - Math.abs(zoom - labelZoom) / 0.8);
  map.getPane("markerPane").style.opacity = opacity;
  if (opacity > 0) labels.eachLayer((label) => label.update());
  // Start loading the destination tiles as soon as their zoom level is reached.
  streets.options.updateWhenZooming = !isOverview() && Math.round(zoom) === Math.round(flight.endZoom);
  syncStreetLabels(zoom);

  // Leaflet transforms the source SVG until zoomend. Compensate for
  // that transform to keep border widths and hatch spacing in pixels.
  const inverse = map.getZoomScale(flight.baseZoom, zoom);
  protectedPane.style.setProperty("--inverse", inverse);
  $("hatching").setAttribute("patternTransform", "scale(" + inverse + ")");
  protectedPane.style.opacity =
    Math.max(0, 1 - Math.abs(zoom - flight.baseZoom)) * (boundary.getLayers().length ? 0.62 : 1);
}

function paintFlight() {
  if (!flight) return;
  syncOverlays(map.getZoom());
  const { ctx, points, startZoom, endZoom } = flight;
  const size = map.getSize();
  ctx.clearRect(0, 0, size.x, size.y);
  paintBorders(ctx, map.getZoom());
  if (!$("pointsToggle").checked) return;
  const progress =
    endZoom === startZoom
      ? 1
      : Math.max(0, Math.min(1, (map.getZoom() - startZoom) / (endZoom - startZoom)));
  ctx.strokeStyle = "#e8e1d6";
  for (const { dot, from, to } of points.values()) {
    const radius = from + (to - from) * progress;
    if (radius < 0.35) continue;
    const { x, y } = map.latLngToContainerPoint(dot.p.latlng);
    if (x < -radius || y < -radius || x > size.x + radius || y > size.y + radius) continue;
    ctx.fillStyle = dot.fillColor;
    ctx.lineWidth = Math.min(dot.weight, radius * 0.3);
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

function closeClusterMenu() {
  const menu = $("clusterMenu3d");
  if (menu) menu.hidden = true;
}

function activateDotGroup(p, group, anchorX, anchorY) {
  closeClusterMenu();
  if (group.length === 1) return openAPV(p);

  const menu = $("clusterMenu3d");
  if (!menu) return openAPV(p);

  const itemsHtml = group
    .map(
      (item) =>
        `<button type="button" class="cluster-item" data-apv="${esc(item.apv_id)}">` +
        `<i class="dot ${item.zone_protejate.length ? "overlap" : ""}"></i>` +
        `<span>${esc(item.apv_id)}</span>` +
        `<em>${fmt(item.volum_mc, 1)} m³</em></button>`,
    )
    .join("");

  menu.innerHTML =
    `<div class="cluster-head"><span>${group.length} APV-uri în acest punct</span>` +
    `<button type="button" class="cluster-close icon-btn" aria-label="Închide">${icon("cross")}</button></div>` +
    `<div class="cluster-list">${itemsHtml}</div>`;

  menu.querySelector(".cluster-close").onclick = (e) => {
    e.stopPropagation();
    closeClusterMenu();
  };
  menu.querySelector(".cluster-list").onclick = (e) => {
    const btn = e.target.closest("[data-apv]");
    if (!btn) return;
    e.stopPropagation();
    const item = group.find((i) => String(i.apv_id) === btn.dataset.apv);
    if (item) {
      closeClusterMenu();
      openAPV(item);
    }
  };

  menu.hidden = false;
  const stageW = stageEl.clientWidth || window.innerWidth;
  const stageH = stageEl.clientHeight || window.innerHeight;
  const cp =
    anchorX != null && anchorY != null
      ? { x: anchorX, y: anchorY }
      : map.latLngToContainerPoint(p.latlng);
  const mw = menu.offsetWidth || 280;
  const mh = menu.offsetHeight || 200;
  const left = Math.max(12, Math.min(stageW - mw - 12, cp.x - mw * 0.5));
  let top = cp.y - mh - 16;
  if (top < 12) top = Math.min(stageH - mh - 12, cp.y + 18);
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(Math.max(12, top))}px`;
}

function drawPoints() {
  markers.clearLayers();
  const wide = isOverview();
  currentDots = groupedDots(map.getZoom(), map.getBounds().pad(0.3));
  pointPane.style.pointerEvents = wide || !currentDots.length ? "none" : "auto";
  for (const { p, group, radius, weight, fillColor } of currentDots) {
    const dot = L.circleMarker(p.latlng, {
      renderer: dots,
      interactive: !wide,
      radius,
      color: "#e8e1d6",
      weight,
      fillColor,
      fillOpacity: 0.96,
      bubblingMouseEvents: false,
    }).addTo(markers);
    if (wide) continue;
    dot.bindTooltip(
      group.length === 1
        ? esc(p.apv_id) + " · " + fmt(p.volum_mc, 2) + " m³"
        : group.length + " APV-uri · click pentru detalii",
    );
    dot.on("click", (e) => {
      if (performance.now() < suppressClickUntil) return;
      const rect = stageEl.getBoundingClientRect();
      const orig = e.originalEvent;
      activateDotGroup(
        p,
        group,
        orig ? orig.clientX - rect.left : undefined,
        orig ? orig.clientY - rect.top : undefined,
      );
    });
  }
}
$("pointsToggle").onchange = () => {
  map.closePopup();
  drawPoints();
};

