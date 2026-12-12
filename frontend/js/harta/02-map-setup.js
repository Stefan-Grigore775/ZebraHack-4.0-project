"use strict";

// Harta APV · stare globală, hartă Leaflet, straturi de bază
// Script clasic: împarte scope-ul global cu celelalte module, încărcat în ordine (defer).

const expansion = (button, open) => $(button).setAttribute("aria-expanded", open);
const state = {
  county: null,
  list: false,
  selected: null,
  filters: {},
  all: [],
  results: [],
  stats: null,
  loaded: false,
};
const zones = new Set();
const map = L.map("map", {
  zoomControl: false,
  zoomSnap: 0,
  dragging: false,
  touchZoom: false,
  scrollWheelZoom: false,
  doubleClickZoom: false,
  boxZoom: false,
  keyboard: false,
  tapHold: false,
  maxZoom: 19,
  attributionControl: false,
});
L.control.attribution({ prefix: false }).addTo(map);
L.control.scale({ imperial: false }).addTo(map);
// Both strips use the same zoom-8 elevation grid and meet at tile row 96.
L.imageOverlay(
  "data/relief.webp",
  [map.unproject([130 * 256, 87 * 256], 8), map.unproject([160 * 256, 96 * 256], 8)],
  { pane: "tilePane" },
).addTo(map);
L.imageOverlay(
  "data/regional.webp",
  [map.unproject([139 * 256, 96 * 256], 8), map.unproject([153 * 256, 108 * 256], 8)],
  { pane: "tilePane" },
).addTo(map);
const streets = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  maxZoom: 19,
  className: "street-map",
  opacity: 1,
  updateWhenIdle: true,
  updateWhenZooming: false,
});
// Street names are part of the tile pixels. Fade each zoom level separately
// so a previous level cannot reappear enlarged while new tiles are loading.
streets.on("tileloadstart", ({ tile, coords }) => {
  tile.dataset.zoom = coords.z;
});
function syncStreetLabels(zoom) {
  const tiles = streets.getContainer()?.querySelectorAll("img[data-zoom]");
  if (!tiles) return;
  const levels = new Map();
  for (const tile of tiles) levels.set(tile.parentElement, Number(tile.dataset.zoom));
  for (const [level, z] of levels) {
    level.style.opacity = Math.max(0, Math.min(1, 2 - 2 * Math.abs(zoom - z)));
  }
}

let suppressClickUntil = 0;
let activeApvContour = null;
let activeApvProtected = false;
let pendingFocusApvId = null;

function countyStyle(feature) {
  const active = feature === state.county;
  return {
    color: active ? "#efc67d" : "#083e34",
    weight: active ? 2.6 : 1.15,
    fillColor: "#0B3D2E",
    fillOpacity: state.county && !active ? 0.16 : 0,
    opacity: active ? 0.98 : 0.77,
    bubblingMouseEvents: false,
  };
}

const borders = L.geoJSON(counties, {
  smoothFactor: 0.4,
  className: "county-border",
  style: countyStyle,
  onEachFeature(feature, layer) {
    layer.on("click", () => {
      if (performance.now() < suppressClickUntil) return;
      if (isOverview()) choose(feature);
    });
  },
}).addTo(map);
const areas = borders.getLayers();
const outsidePane = map.createPane("outside");
outsidePane.style.zIndex = 375;
outsidePane.style.pointerEvents = "none";
// An even-odd mask cuts the Romanian counties out of a grey surround.
// Include Ilfov's inner ring so București is visible too.
const outside = L.polygon(
  [
    [
      [75, -40],
      [75, 90],
      [0, 90],
      [0, -40],
    ],
    ...areas.flatMap((area) => area.getLatLngs()),
  ],
  {
    pane: "outside",
    interactive: false,
    stroke: false,
    fillRule: "evenodd",
    fillColor: "#53605d",
    fillOpacity: 0.8,
  },
);
const labels = L.layerGroup().addTo(map);
const markers = L.layerGroup().addTo(map);
const boundary = L.layerGroup().addTo(map);
const pointPane = map.createPane("points");
pointPane.style.zIndex = 450;
const dots = L.canvas({ padding: 0.25, pane: "points" });
const movingPoints = L.DomUtil.create("canvas", "moving-points", map.getContainer());
movingPoints.hidden = true;
let currentDots = [];
let flight;
const reduced = matchMedia("(prefers-reduced-motion:reduce)");
let view;
const countryBounds = borders.getBounds();
let manualLayers = false;
let activeDetail;
let visibleCount = 0;
let listPosition;
let closingDetail;

