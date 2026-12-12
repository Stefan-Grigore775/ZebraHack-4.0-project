"use strict";

// Harta APV · selecție județ, căutare, filtre, panou și detalii APV
// Script clasic: împarte scope-ul global cu celelalte module, încărcat în ordine (defer).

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

function fit(bounds, animate = true, maxZoom = 16) {
  view = { bounds, maxZoom };
  const national = bounds === countryBounds;
  const size = map.getSize();
  const small = mobile.matches;
  const drawer = $("drawer").getBoundingClientRect();
  // Reserve the same space while the drawer slides so toggling it never zooms.
  const focused = !!state.selected;
  const left = small ? 10 : drawer.width + (focused ? 16 : 28);
  const right = small ? 10 : focused ? 18 : 42;
  const top = national ? 14 : Math.max(32, $("menuToggle").getBoundingClientRect().height + 5);
  const bottom = small
    ? size.y - drawer.top + $("mapStage").getBoundingClientRect().top + 12
    : national
      ? 26
      : focused
        ? 22
        : 48;
  // Keep the zoom fixed when sliding the top toolbar offscreen, and fit strictly inside #map height.
  const width = Math.max(100, size.x - left - right);
  const height = Math.max(80, size.y - top - bottom);
  const zoom = Math.min(maxZoom, map.getBoundsZoom(bounds, false, [size.x - width, size.y - height]));
  const nw = map.project(bounds.getNorthWest(), zoom);
  const se = map.project(bounds.getSouthEast(), zoom);
  const x = (nw.x + se.x + right - left) / 2;
  const y = (nw.y + se.y + bottom - top) / 2;
  const center = map.unproject([x, y], zoom);
  if (animate && !reduced.matches && map.getZoom() != null) {
    prepareFlight(center, zoom);
    map.flyTo(center, zoom, { duration: 0.7 });
  } else map.setView(center, zoom, { animate: false });
}

function isOverview() {
  return !state.county && !state.selected;
}

let labelZoom;
function drawLabels(z = map.getZoom()) {
  labels.clearLayers();
  map.getPane("markerPane").style.opacity = "";
  labelZoom = z;
  if (!isOverview()) return;
  const size = Math.max(7, 12 * 2 ** (z - 6.95));
  $("map").style.setProperty("--label", size + "px");
  function label(coord, text, cls) {
    L.marker(coord, {
      interactive: false,
      keyboard: false,
      icon: L.divIcon({ className: cls, html: text, iconSize: [0, 0] }),
    }).addTo(labels);
  }
  for (const {
    properties: { name, center },
  } of counties) {
    label(
      center,
      name.replace("Bistrița-", "Bistrița-<br>").replace("Caraș-", "Caraș-<br>"),
      "county-name",
    );
  }
  for (const [lat, lon, name] of [
    [48.1, 23.88, "Ucraina"],
    [46.96, 20.6, "Ungaria"],
    [44.7, 20.89, "Serbia"],
    [43.55, 24.1, "Bulgaria"],
    [47.32, 28.87, "Moldova"],
    [43.87, 29.44, "Marea Neagră"],
  ]) {
    if (!mobile.matches || name !== "Marea Neagră")
      label([lat, lon], name, "country-name" + (name === "Marea Neagră" ? " sea" : ""));
  }
}

function setDrawer(button, open) {
  const toggle = $(button);
  const panel = $(toggle.getAttribute("aria-controls"));
  const label = { fold: "panoul", legendBtn: "legenda", menuToggle: "meniul" }[button];
  expansion(button, open);
  toggle.title = (open ? "Ascunde " : "Afișează ") + label;
  toggle.setAttribute("aria-label", toggle.title);
  panel.inert = !open;
  if (button === "menuToggle") {
    closeMenus();
    document.body.classList.toggle("menu-closed", !open);
    map.invalidateSize({ pan: false, animate: false });
  } else {
    panel.parentElement.classList.toggle("closed", !open);
  }
}
for (const id of ["fold", "legendBtn", "menuToggle"]) {
  $(id).onclick = () => setDrawer(id, $(id).getAttribute("aria-expanded") !== "true");
}
function choose(county) {
  closeMenus();
  map.closePopup();
  activeDetail?.abort();
  boundary.clearLayers();
  activeApvContour = null;
  activeApvProtected = false;
  state.county = county;
  state.selected = null;
  state.list = !!county;
  if (typeof syncCameraPresetForState === "function") syncCameraPresetForState();
  if (!manualLayers) {
    zones.clear();
    if (county) {
      zones.add("natura2000");
      zones.add("zonare-parcuri");
    }
    syncLayers();
  }
  borders.setStyle(countyStyle);
  const area = areas.find((layer) => layer.feature === county);
  area?.bringToFront();
  setDrawer("fold", true);
  updateResults(false);
  fit(area ? area.getBounds() : countryBounds);
}

$("back").onclick = () => {
  map.closePopup();
  closeMenus();
  if (!state.selected) {
    choose(null);
    return;
  }
  activeDetail?.abort();
  boundary.clearLayers();
  activeApvContour = null;
  activeApvProtected = false;
  state.selected = null;
  if (typeof syncCameraPresetForState === "function") syncCameraPresetForState();
  const area = areas.find((layer) => layer.feature === state.county);
  const drawer = $("drawer");
  const showResults = () => {
    renderPanel();
    if (listPosition) {
      while (visibleCount < Math.min(listPosition.count, state.results.length)) appendResults();
      $("content").scrollTop = listPosition.scroll;
    }
  };
  if (reduced.matches || drawer.classList.contains("closed")) {
    showResults();
  } else {
    closingDetail = drawer.animate(
      [{ transform: "translateX(0)" }, { transform: "translateX(calc(-100% - 36px))" }],
      { duration: 155, easing: "ease-in", fill: "forwards" },
    );
    closingDetail.onfinish = showResults;
  }
  fit(area ? area.getBounds() : countryBounds);
};

function closeMenus() {
  $("query").hidden = $("matches").hidden = $("filters").hidden = $("layersPanel").hidden = true;
  if ($("clusterMenu3d")) $("clusterMenu3d").hidden = true;
  $("searchBox").classList.remove("open");
  ["find", "filterBtn", "layersBtn"].forEach((id) => expansion(id, false));
  $("sources").open = false;
}
for (const [id, panel] of [
  ["filterBtn", "filters"],
  ["layersBtn", "layersPanel"],
]) {
  $(id).onclick = () => {
    const show = $(panel).hidden;
    closeMenus();
    if (show && panel === "filters") {
      for (const field of $("form").querySelectorAll("select"))
        field.value = state.filters[field.name] || "";
    }
    $(panel).hidden = !show;
    expansion(id, show);
  };
}
document.querySelectorAll(".close").forEach((button) => (button.onclick = closeMenus));
document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest("nav,.popup,#sources")) closeMenus();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeMenus();
});
let matchIndex = 0;
function search() {
  const term = normalize($("query").value);
  const found = counties
    .filter((c) => {
      const n = normalize(c.properties.name);
      const code = (countyCodes[n] || "").toLowerCase();
      return n.includes(term) || code.includes(term);
    })
    .sort((a, b) => a.properties.name.localeCompare(b.properties.name, "ro"));
  $("matches").replaceChildren();
  matchIndex = 0;
  if (!found.length) $("matches").innerHTML = '<p class="note">Niciun județ găsit.</p>';
  for (const county of found) {
    const button = document.createElement("button");
    button.innerHTML = icon("pin") + esc(countyWithCode(county.properties.name));
    button.onclick = () => choose(county);
    $("matches").append(button);
  }
  $("matches").firstElementChild?.classList.add("active");
  $("matches").scrollTop = 0;
}
$("find").onclick = () => {
  const open = $("query").hidden;
  closeMenus();
  if (!open) return;
  $("searchBox").classList.add("open");
  $("matches").hidden = $("query").hidden = false;
  expansion("find", true);
  $("query").value = "";
  $("query").focus();
  search();
};
$("query").oninput = search;
$("query").onkeydown = (e) => {
  const options = $("matches").querySelectorAll("button");
  if (!options.length) return;
  if (e.key === "Enter") options[matchIndex].click();
  if (!["ArrowUp", "ArrowDown"].includes(e.key)) return;
  e.preventDefault();
  options[matchIndex].classList.remove("active");
  matchIndex = (matchIndex + (e.key === "ArrowUp" ? -1 : 1) + options.length) % options.length;
  options[matchIndex].classList.add("active");
  options[matchIndex].scrollIntoView({ block: "nearest" });
};

// Assign each APV using its representative point. Ilfov has a hole for București.
function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i],
      [c, d] = ring[j];
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) inside = !inside;
  }
  return inside;
}
function inCounty(point, area) {
  if (!area.getBounds().contains([point[1], point[0]])) return false;
  const [outside, ...holes] = area.feature.geometry.coordinates;
  return inRing(point, outside) && !holes.some((ring) => inRing(point, ring));
}

function options(field, placeholder, values) {
  const select = $("form").elements[field];
  select.replaceChildren(new Option(placeholder, ""));
  for (const [key, label] of Object.entries(values)) select.add(new Option(label, key));
}
options("cut", "Toate tăierile", cuts);
options("zone", "Toate zonele", { any: "Cu suprapuneri", none: "Fără suprapuneri", ...names });
function setFilters(filters) {
  map.closePopup();
  const wasFocused = !!state.selected;
  state.filters = filters;
  const count = Object.values(filters).filter(Boolean).length;
  $("filterCount").hidden = !count;
  $("filterCount").textContent = count;
  closeMenus();
  activeDetail?.abort();
  state.selected = null;
  boundary.clearLayers();
  activeApvContour = null;
  activeApvProtected = false;
  state.list = !!state.county || !!count;
  if (typeof syncCameraPresetForState === "function") syncCameraPresetForState();
  setDrawer("fold", true);
  updateResults(!wasFocused);
  if (wasFocused)
    fit(areas.find((layer) => layer.feature === state.county)?.getBounds() || countryBounds);
}
$("form").onsubmit = (e) => {
  e.preventDefault();
  setFilters(Object.fromEntries(new FormData(e.target)));
};
$("clear").onclick = () => setFilters({});
function updateResults(redraw = true) {
  const { cut, zone, species, product } = state.filters;
  const area = areas.find((layer) => layer.feature === state.county);
  state.results = state.all.filter((p) => {
    if (
      (cut && p.fel_taiere !== cut) ||
      (species && p.specie_principala !== species) ||
      (product && p.natura_produs !== product)
    )
      return false;
    if ((zone === "any" && !p.zone_protejate.length) || (zone === "none" && p.zone_protejate.length))
      return false;
    if (zone && !["any", "none"].includes(zone) && !p.zone_protejate.includes(zone)) return false;
    return !area || inCounty(p.xy, area);
  });
  renderPanel();
  if (redraw) drawPoints();
}

function metric(symbol, label, value, unit = "", cls = "") {
  return `<div class="metric ${cls}"><span>${icon(symbol)}</span><div><strong>${value} <small>${unit}</small></strong><p>${label}</p></div></div>`;
}
function renderPanel() {
  // A new selection can arrive before the previous card has finished sliding out.
  if (closingDetail) {
    closingDetail.onfinish = null;
    closingDetail.cancel();
    closingDetail = null;
  }
  $("panel").classList.toggle("apv-card", !!state.selected);
  const box = $("content");
  const national = !state.list && !state.selected;
  $("panel").classList.toggle("national", national);
  $("back").hidden = national;
  $("back").title = state.selected
    ? "Înapoi la " + (state.county?.properties.name || "listă")
    : "Înapoi la România";
  $("back").setAttribute("aria-label", $("back").title);
  $("map").classList.toggle("detail", !isOverview());
  $("heading").textContent =
    state.selected?.apv_id ||
    (state.county ? countyWithCode(state.county.properties.name) : "") ||
    (national ? "Situația națională" : "Tăieri localizate");
  box.scrollTop = 0;
  if (state.selected) return;
  if (national) {
    const s = state.stats;
    const percent = (100 * s.nr_apv_localizate) / s.nr_apv;
    box.innerHTML =
      metric("tree", "APV-uri planificate", fmt(s.nr_apv)) +
      metric("cube", "Volum total planificat", fmt(s.volum_mc), "m³", "wood") +
      metric(
        "shield",
        "Volum estimat în zone protejate",
        fmt(s.volum_in_zone_protejate_mc),
        "m³",
        "shield",
      ) +
      `<div class="coverage"><div class="row"><strong>APV-uri localizate</strong><b>${fmt(percent, 1)}%</b></div>
      <div class="track"><div style="width:${percent}%"></div></div>
      <p>${fmt(s.nr_apv_localizate)} au contur cunoscut. Pentru ${fmt(100 - percent, 1)}% nu se poate verifica suprapunerea.</p></div>
      <button class="primary" id="showList">${icon("list")}Vezi lista tăierilor</button>`;
    $("showList").onclick = () => {
      state.list = true;
      renderPanel();
    };
    return;
  }
  if (!state.loaded) {
    box.innerHTML = '<p class="note">Se încarcă tăierile…</p>';
    return;
  }
  const results = state.results;
  let volume = 0,
    protectedVolume = 0,
    overlap = 0;
  for (const p of results) {
    volume += p.volum_mc || 0;
    protectedVolume += ((p.volum_mc || 0) * (p.procent_protejat || 0)) / 100;
    if (p.zone_protejate.length) overlap++;
  }
  box.innerHTML = `<div class="summary"><div class="row">${fmt(results.length)} APV-uri localizate<button class="link" id="shortFilter">Filtre</button></div>
    <p>${fmt(volume)} m³ planificați · ${fmt(overlap)} suprapuneri</p>
    <p>${fmt(protectedVolume)} m³ estimați în zone protejate</p></div>`;
  $("shortFilter").onclick = () => {
    setDrawer("menuToggle", true);
    $("filterBtn").click();
  };
  if (!results.length)
    box.insertAdjacentHTML(
      "beforeend",
      '<p class="note">Nu există APV-uri localizate pentru selecția curentă.</p>',
    );
  visibleCount = 0;
  appendResults();
}
function appendResults() {
  $("more")?.remove();
  const end = Math.min(state.results.length, visibleCount + 40);
  while (visibleCount < end) {
    const p = state.results[visibleCount++];
    const zonesText = p.zone_protejate.map((z) => names[z] || z).join(" · ");
    const item = document.createElement("button");
    item.className = "item";
    item.innerHTML = `<strong><i class="dot ${zonesText ? "overlap" : ""}"></i>${esc(p.apv_id)}<em>${fmt(p.volum_mc, 2)} m³</em></strong>
      <small>${esc(cuts[p.fel_taiere] || p.fel_taiere)} · ${esc(p.specie_principala || "Specie necunoscută")}</small>
      <small class="${zonesText ? "alert" : ""}">${esc(zonesText || "Fără suprapuneri")}</small>`;
    item.onclick = () => openAPV(p);
    $("content").append(item);
  }
  if (visibleCount < state.results.length) {
    $("content").insertAdjacentHTML(
      "beforeend",
      '<button id="more" class="primary">Arată mai multe</button>',
    );
    $("more").onclick = appendResults;
  }
}
function fields(entries) {
  return (
    "<dl>" +
    Object.entries(entries)
      .filter(([, v]) => v != null)
      .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`)
      .join("") +
    "</dl>"
  );
}
function detailHTML(a) {
  const protectedInfo = a.zone_protejate;
  const overlap = a.intersectii
    .map(
      (z) => `
    <details class="zone">
      <summary>
        <span class="zone-name">${esc(z.denumire)}</span>
        <span class="zone-meta">${esc(z.strat.eticheta)} · ${fmt(z.procent, 2)}% din contur</span>
      </summary>
      <p>${esc(z.tip || z.cod)} · ${fmt(z.suprafata_ha, 3)} ha</p>
      <p>${esc(z.restrictie?.text || "Regulă indisponibilă")}</p>
    </details>`,
    )
    .join("");
  const species = a.specii
    .map(
      (s) => `<details><summary>${esc(s.specie)} · ${fmt(s.volum_marcat_mc, 3)} m³</summary>
    ${fields({ Grupă: s.grupa_specie, "Nr. arbori": s.nr_arbori, "Volum brut (m³)": s.volum_brut_mc, ...s.sortimente_mc })}</details>`,
    )
    .join("");
  const units = a.unitati
    .map(
      (u) => `<details><summary>Unitatea ${esc(u.ua)}</summary>
    ${fields({ "Vârstă (ani)": u.varsta_ani, "Pantă (°)": u.panta_grade, "Suprafață (ha)": u.suprafata_ua_ha, "Parcursă (ha)": u.suprafata_parcursa_ha, Semințiș: u.semintis })}</details>`,
    )
    .join("");
  return `<section class="cut-intro">
      <h3>${esc(a.fel_taiere?.eticheta || a.natura_produs)}</h3>
      <p>${icon("pin")}${esc(a.ocol.denumire)}</p>
    </section>
    <div class="cut-stats">
      <div>Volum planificat<strong>${fmt(a.volum_mc, 2)} <small>m³</small></strong></div>
      <div>Suprafața APV<strong>${fmt(a.suprafata_ha, 2)} <small>ha</small></strong></div>
    </div>
    <section class="protection">
      <div class="row"><strong>${icon("shield")}Zone protejate</strong><b>${fmt(protectedInfo.procent, 2)}%</b></div>
      <div class="track"><div style="width:${Math.min(100, Math.max(0, protectedInfo.procent))}%"></div></div>
      <p>${overlap ? `${fmt(protectedInfo.suprafata_ha, 3)} ha din conturul de ${fmt(a.contur_ha, 2)} ha` : "Fără suprapuneri în datele disponibile"}</p>
    </section>
    ${
      overlap
        ? `<h3>Zone și reguli aplicabile</h3>${overlap}
      <p class="note">Regulile sunt orientative și nu au valoare juridică.</p>`
        : ""
    }
    <h3>Specii și sortimente (m³)</h3>${species || "<p>Date despre specii indisponibile.</p>"}
    <h3>Unități amenajistice</h3>${units || "<p>Detalii indisponibile.</p>"}
    <details><summary>Detalii de exploatare</summary>${fields({
      Stare: a.stare,
      Arbori: a.nr_arbori,
      "Natura produsului": a.natura_produs,
      "Specia principală": a.specie_principala,
      "Data APV": a.data_apv,
      "Contur (ha)": a.contur_ha,
      Direcție: a.directie?.denumire,
      "Tip ocol": a.ocol.tip,
      Proprietar: a.proprietar?.tip,
      "An exploatare": a.an_exploatare,
      "Metoda de calcul": a.metoda_calcul,
      Accesibilitate: a.accesibilitate,
      "Tip arboret": a.tip_arboret,
      Tehnologie: a.tehnologie_exploatare,
      Inventariere: a.procedeu_inventariere,
      "Data inventarierii": a.data_inventariere,
      "Data reprimirii": a.data_reprimire,
      Titular: a.titular_id,
      Beneficiar: a.beneficiar_id,
      Emitent: a.emitent_id,
    })}</details>
    <button class="link" id="download">Descarcă fișa completă (JSON)</button>`;
}
async function openAPV(p) {
  activeDetail?.abort();
  const request = (activeDetail = new AbortController());
  if (!state.selected) {
    listPosition = state.list ? { count: visibleCount, scroll: $("content").scrollTop } : null;
  }
  state.selected = p;
  state.list = true;
  activeApvContour = null;
  activeApvProtected = !!(p.zone_protejate && p.zone_protejate.length);
  if (typeof syncCameraPresetForState === "function") syncCameraPresetForState();
  setDrawer("fold", true);
  renderPanel();
  boundary.clearLayers();
  $("content").innerHTML = '<p class="note">Se încarcă fișa și conturul…</p>';
  try {
    const a = await getData("/apv-2026/" + encodeURIComponent(p.apv_id), {}, request.signal);
    if (request.signal.aborted) return;
    activeApvContour = a.contur || null;
    activeApvProtected = Array.isArray(a.intersectii) && a.intersectii.length > 0;
    $("content").innerHTML = detailHTML(a);
    $("download").onclick = () => {
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(a, null, 2)], { type: "application/json" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = p.apv_id + ".json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    };
    if (a.contur) {
      const polygon = L.geoJSON(a.contur, {
        interactive: false,
        style: {
          className: "cut-outline",
          weight: 3,
          color: "#ffcb70",
          fillColor: "#e7a848",
          fillOpacity: 0.23,
        },
      }).addTo(boundary);
      fit(polygon.getBounds(), true, 19);
    } else fit(L.latLngBounds([p.latlng]), true, 17);
  } catch (error) {
    if (request.signal.aborted) return;
    $("content").innerHTML =
      '<p>Fișa nu a putut fi încărcată.</p><button class="link" id="retryDetail">Reîncearcă</button>';
    $("retryDetail").onclick = () => openAPV(p);
  }
}

