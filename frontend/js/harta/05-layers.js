"use strict";

// Harta APV · zone protejate, notificări și încărcare date API
// Script clasic: împarte scope-ul global cu celelalte module, încărcat în ordine (defer).

const protectedPane = map.createPane("protected");
protectedPane.style.zIndex = 350;
protectedPane.style.pointerEvents = "none";
const protectedRenderer = L.svg({ pane: "protected", padding: 0.15 });
const overlays = L.layerGroup().addTo(map);
let pendingLayers;
let layerTimer;
function syncLayers() {
  for (const input of $("zoneOptions").querySelectorAll("input")) input.checked = zones.has(input.value);
  $("toggleAll").textContent = zones.size === Object.keys(names).length ? "Ascunde toate" : "Toate";
}
$("zoneOptions").innerHTML = Object.entries(names)
  .map(([code, label]) => `<label>${label}<input type="checkbox" role="switch" value="${code}"></label>`)
  .join("");
$("zoneOptions").onchange = (e) => {
  manualLayers = true;
  if (e.target.checked) zones.add(e.target.value);
  else zones.delete(e.target.value);
  syncLayers();
  loadLayers();
};
$("toggleAll").onclick = () => {
  manualLayers = true;
  if (zones.size === Object.keys(names).length) zones.clear();
  else Object.keys(names).forEach((code) => zones.add(code));
  syncLayers();
  loadLayers();
};

const messages = new Map();
function notice(id, message, retry) {
  messages.delete(id);
  if (message) messages.set(id, { message, retry });
  const box = $("notice");
  box.hidden = !messages.size;
  box.replaceChildren();
  for (const status of messages.values()) {
    const line = document.createElement("div");
    line.textContent = status.message + " ";
    if (status.retry) {
      const button = document.createElement("button");
      button.onclick = status.retry;
      button.textContent = "Reîncearcă";
      line.append(button);
    }
    box.append(line);
  }
}
function loadLayers() {
  pendingLayers?.abort();
  clearTimeout(layerTimer);
  overlays.clearLayers();
  notice("zones");
  if (flight || !zones.size) return;
  const request = (pendingLayers = new AbortController());
  const bounds = map.getBounds();
  const bbox = [
    Math.max(20, bounds.getWest()),
    Math.max(43.5, bounds.getSouth()),
    Math.min(30, bounds.getEast()),
    Math.min(48.5, bounds.getNorth()),
  ];
  if (bbox[0] >= bbox[2] || bbox[1] >= bbox[3]) return;
  layerTimer = setTimeout(async () => {
    notice("zones", "Se încarcă zonele protejate…");
    const tasks = [...zones].map(async (code) => {
      const data = await getData(
        "/straturi/" + code,
        { bbox: bbox.join(","), zoom: Math.floor(map.getZoom()) },
        request.signal,
      );
      if (request.signal.aborted) return;
      L.geoJSON(data, {
        renderer: protectedRenderer,
        interactive: false,
        style: {
          color: "#409EF7",
          weight: 1.25,
          opacity: 0.9,
          fillColor: "url(#hatching)",
          fillOpacity: 1,
        },
      }).addTo(overlays);
      return data.features.length;
    });
    const results = await Promise.allSettled(tasks);
    if (request.signal.aborted) return;
    if (results.some((r) => r.status === "rejected"))
      notice("zones", "Unele straturi nu s-au încărcat.", loadLayers);
    else if (results.every((r) => !r.value)) {
      notice("zones", "Nicio zonă protejată vizibilă.");
      setTimeout(() => {
        if (!request.signal.aborted) notice("zones");
      }, 2500);
    } else notice("zones");
  }, 180);
}

async function loadPoints() {
  notice("points", "Se încarcă tăierile localizate…");
  try {
    const data = await getData("/apv-2026/geo", { bbox: "20,43.5,30,48.5", forma: "punct" });
    state.all = data.features
      .map(({ geometry, properties }) => ({
        ...properties,
        xy: geometry.coordinates,
        latlng: L.GeoJSON.coordsToLatLng(geometry.coordinates),
      }))
      .sort((a, b) => b.volum_mc - a.volum_mc);
    for (const [field, key, title] of [
      ["species", "specie_principala", "Toate speciile"],
      ["product", "natura_produs", "Toate produsele"],
    ]) {
      const values = [...new Set(state.all.map((item) => item[key]).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "ro"),
      );
      options(field, title, Object.fromEntries(values.map((v) => [v, v])));
    }
    state.loaded = true;
    updateResults();
    notice("points");
    if (pendingFocusApvId) {
      const targetId = pendingFocusApvId;
      pendingFocusApvId = null;
      focusApvById(targetId);
    }
  } catch (error) {
    notice("points", "Tăierile nu s-au încărcat.", loadPoints);
    if (state.list) $("content").innerHTML = "<p>Date indisponibile.</p>";
  }
}
async function loadStats() {
  try {
    const data = await getData("/apv-2026/statistici", { grupare: "strat_zona" });
    state.stats = data.acoperire;
    if (!state.list) renderPanel();
    notice("stats");
  } catch (error) {
    notice("stats", "Statistici din 12.12.2026 · actualizare eșuată.", loadStats);
  }
}

