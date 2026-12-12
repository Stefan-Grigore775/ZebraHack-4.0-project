"use strict";

// Harta APV · utilitare, dicționare și coduri de județ
// Script clasic: împarte scope-ul global cu celelalte module, încărcat în ordine (defer).


const $ = (id) => document.getElementById(id);
const mobile = matchMedia("(max-width: 1024px) and (orientation: portrait), (max-width: 540px)");
const compactLegend = matchMedia(
  "(max-width: 1024px) and (orientation: portrait), (max-width: 540px), (max-height: 550px)",
);
const names = {
  natura2000: "Natura 2000",
  "zonare-parcuri": "Zonarea parcurilor",
  "paduri-virgine": "Păduri virgine",
  unesco: "Situri UNESCO",
  "arii-protejate": "Arii naturale protejate",
  "zone-conservare": "Zone de conservare",
};
const cuts = {
  neamenajat: "Fond forestier fără amenajament",
  afara_ff: "Vegetație din afara fondului forestier",
  accidentale: "Produse accidentale",
  rarituri: "Rărituri",
  curatiri: "Curățiri",
  igiena: "Tăieri de igienă",
  progresive: "Tăieri progresive",
  succesive: "Tăieri succesive",
  rase: "Tăieri rase",
  conservare: "Tăieri de conservare",
  gradinarite: "Tăieri cvasigrădinărite",
  crang: "Crâng",
  pomi_craciun: "Pomi de Crăciun",
  altele: "Altele",
};
const esc = (value) =>
  String(value ?? "—")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const fmt = (n, decimals = 0) =>
  n == null ? "—" : n.toLocaleString("ro-RO", { maximumFractionDigits: decimals });
const icon = (name) => `<svg aria-hidden="true"><use href="#${name}"/></svg>`;
const normalize = (s) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[- ]/g, "");
const countyCodes = {
  alba: "AB", arad: "AR", arges: "AG", bacau: "BC", bihor: "BH",
  bistritanasaud: "BN", botosani: "BT", braila: "BR", brasov: "BV",
  bucuresti: "B", buzau: "BZ", calarasi: "CL", carasseverin: "CS",
  cluj: "CJ", constanta: "CT", covasna: "CV", dambovita: "DB", dolj: "DJ",
  galati: "GL", giurgiu: "GR", gorj: "GJ", harghita: "HR", hunedoara: "HD",
  ialomita: "IL", iasi: "IS", ilfov: "IF", maramures: "MM", mehedinti: "MH",
  mures: "MS", neamt: "NT", olt: "OT", prahova: "PH", salaj: "SJ",
  satumare: "SM", sibiu: "SB", suceava: "SV", teleorman: "TR", timis: "TM",
  tulcea: "TL", valcea: "VL", vaslui: "VS", vrancea: "VN",
};
const countyWithCode = (name) => {
  if (!name) return "";
  const code = countyCodes[normalize(name)];
  return code ? `${name} - ${code}` : name;
};
