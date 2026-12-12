"use strict";

// Harta APV · inițializare, mod embedded și bridge cu fereastra părinte
// Script clasic: împarte scope-ul global cu celelalte module, încărcat în ordine (defer).

// Verified ZebraHack snapshot for first paint and loss of connectivity.
state.stats = {
  nr_apv: 161572,
  nr_apv_localizate: 25573,
  volum_mc: 25730272.9,
  volum_in_zone_protejate_mc: 4335499.5,
};
renderPanel();
setDrawer("legendBtn", !compactLegend.matches);
compactLegend.addEventListener("change", (event) => {
  if (event.matches) setDrawer("legendBtn", false);
});
fit(countryBounds, false);
protectedRenderer.addTo(map);
protectedPane.querySelector("svg").insertAdjacentHTML(
  "afterbegin",
  `<defs>
  <pattern id="hatching" width="8" height="8" patternUnits="userSpaceOnUse">
    <rect width="8" height="8" fill="#409EF7" opacity=".19"/>
    <path d="M-1 1L1 -1M0 8L8 0M7 9L9 7" stroke="#409EF7" stroke-width="1.5" opacity=".83"/>
  </pattern></defs>`,
);
drawLabels();
map.on("zoom", paintFlight);
map.on("moveend", () => {
  if (flight) {
    streets.options.updateWhenZooming = false;
    protectedPane.style.removeProperty("--inverse");
    protectedPane.style.opacity = "";
    $("hatching").removeAttribute("patternTransform");
    flight = undefined;
  }
  movingPoints.hidden = true;
  movingPoints.width = 0;
  pointPane.style.visibility = "";
  if (isOverview()) {
    streets.remove();
    outside.remove();
  } else {
    streets.addTo(map);
    syncStreetLabels(map.getZoom());
    outside.addTo(map);
  }
  drawLabels();
  drawPoints();
  loadLayers();
});
map.on("resize", () => {
  fit(view.bounds, false, view.maxZoom);
  resizeScene3D();
});

// --- Embedded Mode & Parent Window Bridge ---
const isEmbedded = new URLSearchParams(location.search).get("embed") === "1";
document.body.classList.toggle("embedded", isEmbedded);
const expandBtn = $("expandBtn");
if (expandBtn) {
  expandBtn.hidden = !isEmbedded;
  expandBtn.onclick = () => {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: "map-toggle-fullscreen" }, "*");
    } else {
      window.open("./harta.html", "_blank", "noopener");
    }
  };
}

function focusApvById(apvId) {
  if (!apvId) return;
  if (!state.loaded) {
    pendingFocusApvId = String(apvId);
    return;
  }
  const needle = String(apvId).trim();
  const match = state.all.find((item) => String(item.apv_id) === needle);
  if (!match) return;
  const countyLayer = areas.find((layer) => inCounty(match.xy, layer));
  if (countyLayer && state.county !== countyLayer.feature) {
    choose(countyLayer.feature);
  }
  openAPV(match);
}

window.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "focus-apv" && msg.apvId) {
    focusApvById(msg.apvId);
  } else if (msg.type === "reset-map") {
    choose(null);
  }
});

