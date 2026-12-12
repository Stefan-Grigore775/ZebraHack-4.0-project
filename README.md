# Green Eye · ZebraHack 2026

Site static (HTML + CSS + JavaScript vanilla, fără build) care prezintă date despre exploatările
forestiere din România: o pagină de prezentare, o hartă interactivă a APV-urilor (2D + relief 3D),
o pagină de statistici și una de predicții. Datele vin din API-ul ZebraHack.


Paginile pot fi deschise și direct (`file://`), dar unele resurse opționale (ex. metadatele de
relief pentru 3D) se încarcă doar prin HTTP(S).

## Pagini

| Pagină | Fișier | Scripturi | Stiluri |
|---|---|---|---|
| Acasă | `index.html` | `js/green-eye.js`, `js/app.js` | `css/global.css`, `css/index.css` |
| Hartă APV | `frontend/harta.html` | `js/config.js`, `frontend/api.js`, `frontend/js/harta/*.js` | `css/theme.css`, `frontend/harta.css` |
| Statistici | `statistici.html` | `js/config.js`, `scripts/main.js` | `css/theme.css`, `styles/main.css` |
| Predicții | `predictii.html` | `js/config.js`, `scripts/predictii.js` | `css/theme.css`, `styles/main.css` |

## Structura proiectului

```
├── index.html, statistici.html, predictii.html
├── assets/                 imagini, logo, favicon
├── css/
│   ├── theme.css           variabile de temă comune (culori, fonturi)
│   ├── global.css          stiluri de bază pentru pagina de acasă
│   └── index.css           secțiunile paginii de acasă
├── styles/main.css         stiluri pentru statistici și predicții
├── js/
│   ├── config.js           configurația API comună (URL + cheie) → window.ZEBRAHACK_CONFIG
│   ├── green-eye.js        animația logo-ului „ochi verde” (toate paginile)
│   └── app.js              meniul mobil, glosarul și efectele de scroll de pe acasă
├── scripts/
│   ├── main.js             pagina de statistici (tabele, paginare, filtre)
│   ├── predictii.js        pagina de predicții (prognoză Eurostat, hărți, grafice)
│   └── *-data.json         date agregate pe județe / ocoale
└── frontend/
    ├── harta.html, harta.css
    ├── api.js              getData(path, params, signal) – client fetch pentru API
    ├── data/judete.js      contururile județelor (GeoJSON) + texturi de relief
    ├── vendor/             Leaflet și fontul DM Sans (cu licențe)
    └── js/harta/           logica hărții, împărțită pe module (vezi mai jos)
```

## Modulele hărții (`frontend/js/harta/`)

Harta era un singur fișier de ~2200 de linii. A fost împărțită în module cu responsabilități
clare, **fără schimbări de cod**: conținutul concatenat al modulelor este identic cu fișierul
original. Modulele sunt scripturi clasice încărcate cu `defer`, deci rulează în ordinea din
`harta.html` și împart scope-ul global (constantele dintr-un modul sunt vizibile în următoarele).

| Modul | Responsabilitate |
|---|---|
| `01-utils.js` | utilitare (`$`, `esc`, `fmt`, `normalize`), dicționare de zone și coduri de județ |
| `02-map-setup.js` | obiectul `state`, harta Leaflet, straturile de bază, masca din afara țării |
| `03-panel.js` | selecția județului, căutarea, filtrele, panoul de rezultate și detaliile APV |
| `04-points.js` | randarea punctelor APV pe canvas, clustere și animația de zbor |
| `05-layers.js` | zonele protejate, notificările și încărcarea datelor din API |
| `06-bootstrap.js` | inițializarea (snapshot de date), modul embedded și comunicarea cu pagina părinte |
| `07-relief-3d.js` | motorul de relief 3D (proiecție, extrudare, piloni, interacțiuni) |
| `08-start.js` | pornirea efectivă: `loadStats()` și `loadPoints()` |

**Ordinea contează.** Un modul nou se adaugă în `harta.html` după modulele de care depinde.
Funcțiile dintr-un modul ulterior nu sunt disponibile în timpul execuției inițiale a unuia
anterior (doar în callback-uri), de aceea pornirea este izolată în `08-start.js`.

## Configurare API

URL-ul API-ului și cheia (read-only, de browser) sunt definite o singură dată în `js/config.js`
și citite de `frontend/api.js`, `scripts/main.js` și `scripts/predictii.js`. Pe pagina de
statistici cheia mai poate fi suprascrisă cu parametrul `?app_key=...` în URL.

## Convenții

- JavaScript vanilla, fără dependențe de build; Leaflet este inclus local în `frontend/vendor/`.
- Scripturile de pagină (`app.js`, `main.js`, `predictii.js`, `green-eye.js`) sunt încapsulate în
  IIFE-uri, ca să nu polueze scope-ul global; doar modulele hărții împart scope-ul global, intenționat.
- Toate scripturile se încarcă cu `defer`; `js/config.js` trebuie inclus înaintea celor care îl folosesc.
- Textele din interfață sunt în limba română.
