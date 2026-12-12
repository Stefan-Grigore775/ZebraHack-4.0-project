(() => {
  'use strict';

  const GEOJSON_URLS = [
    'https://raw.githubusercontent.com/codeforgermany/click_that_hood/main/public/data/romania.geojson',
    'https://cdn.jsdelivr.net/gh/National-Youth-Foundation/harta-romania-uat@main/data/county/ro_admin_county_polygon.geojson',
  ];

  const JUDETE_DATA_URL = './scripts/judete-data.json';

  // --- Future Forecast Engine (ported from weball-mol Eurostat OLS regression) ---
  const EUROSTAT_URL =
    'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/for_remov?freq=A&treespec=TOTAL&prod_wd=RW&unit=THS_M3&bark=OVBK&geo=RO&lang=en';
  const { apiUrl: ZEBRA_API_URL, appKey: ZEBRA_APP_KEY } = window.ZEBRAHACK_CONFIG; // js/config.js
  const SVG_NS = 'http://www.w3.org/2000/svg';

  // Verified Romania Eurostat roundwood removals fallback (m³) for instant first paint & offline mode
  const FALLBACK_EUROSTAT_SERIES = [
    { year: 2007, value: 15429000 },
    { year: 2008, value: 13667000 },
    { year: 2009, value: 14711000 },
    { year: 2010, value: 13112000 },
    { year: 2011, value: 14359000 },
    { year: 2012, value: 15100000 },
    { year: 2013, value: 15548000 },
    { year: 2014, value: 14893000 },
    { year: 2015, value: 14552000 },
    { year: 2016, value: 15064000 },
    { year: 2017, value: 15743000 },
    { year: 2018, value: 15897000 },
    { year: 2019, value: 15993000 },
    { year: 2020, value: 16210000 },
    { year: 2021, value: 17185000 },
    { year: 2022, value: 17490000 },
    { year: 2023, value: 17910000 },
    { year: 2024, value: 18350000 },
  ];

  function parseEurostatSeries(data) {
    const timeIndex = data?.dimension?.time?.category?.index;
    const values = data?.value;
    if (!timeIndex || !values || typeof values !== 'object') {
      throw new Error('Răspunsul Eurostat nu conține seria temporală așteptată.');
    }
    const yearByIndex = new Map(
      Object.entries(timeIndex).map(([year, index]) => [Number(index), Number(year)])
    );
    const points = Object.entries(values)
      .map(([index, value]) => {
        const year = yearByIndex.get(Number(index));
        const numericValue = Number(value);
        if (!Number.isInteger(year) || !Number.isFinite(numericValue)) return null;
        return { year, value: numericValue * 1000 };
      })
      .filter(Boolean)
      .sort((a, b) => a.year - b.year);
    if (points.length < 3) {
      throw new Error('Seria Eurostat are prea puține observații pentru regresie.');
    }
    return points;
  }

  function fitLinearRegression(points) {
    if (!Array.isArray(points) || points.length < 3) return null;
    const meanX = points.reduce((sum, p) => sum + p.year, 0) / points.length;
    const meanY = points.reduce((sum, p) => sum + p.value, 0) / points.length;
    let covariance = 0;
    let varianceX = 0;
    let totalVariance = 0;
    for (const p of points) {
      covariance += (p.year - meanX) * (p.value - meanY);
      varianceX += (p.year - meanX) ** 2;
      totalVariance += (p.value - meanY) ** 2;
    }
    if (varianceX === 0) return null;
    const slope = covariance / varianceX;
    const intercept = meanY - slope * meanX;
    const residualVariance = points.reduce((sum, p) => {
      const residual = p.value - (intercept + slope * p.year);
      return sum + residual ** 2;
    }, 0);
    return {
      slope,
      intercept,
      rSquared: totalVariance === 0 ? 1 : 1 - residualVariance / totalVariance,
      count: points.length,
      firstYear: points[0].year,
      lastYear: points[points.length - 1].year,
      predict(year) {
        return Math.max(0, intercept + slope * year);
      },
    };
  }

  function formatIntRo(n) {
    if (n == null || !Number.isFinite(Number(n))) return '—';
    return new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 0 }).format(Math.round(n));
  }

  function makeSvgEl(name, attrs = {}, text = '') {
    const el = document.createElementNS(SVG_NS, name);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    if (text) el.textContent = text;
    return el;
  }

  function renderMiniRegressionSvg(svg, points, model, selectedYear) {
    if (!svg || !model || !points.length) return;
    const width = 300;
    const height = 108;
    const m = { top: 10, right: 14, bottom: 22, left: 36 };
    const plotW = width - m.left - m.right;
    const plotH = height - m.top - m.bottom;
    const minY = points[0].year;
    const lastY = points[points.length - 1].year;
    const maxY = Math.max(lastY, selectedYear, 2030);
    const predVal = model.predict(selectedYear);
    const maxVal =
      Math.max(...points.map((p) => p.value), predVal, model.predict(minY), model.predict(maxY), 1) *
      1.12;
    const minVal = Math.min(...points.map((p) => p.value), predVal, model.predict(minY)) * 0.82;
    const spanVal = Math.max(1, maxVal - minVal);

    const x = (yr) => m.left + ((yr - minY) / Math.max(1, maxY - minY)) * plotW;
    const y = (val) => m.top + (1 - (val - minVal) / spanVal) * plotH;

    svg.replaceChildren();

    // Horizontal gridlines
    for (let i = 0; i <= 2; i += 1) {
      const val = minVal + (spanVal * i) / 2;
      const py = y(val);
      svg.append(
        makeSvgEl('line', {
          x1: m.left,
          x2: width - m.right,
          y1: py,
          y2: py,
          stroke: '#dce5dd',
          'stroke-width': 1,
        }),
        makeSvgEl(
          'text',
          {
            x: m.left - 5,
            y: py + 3,
            'text-anchor': 'end',
            fill: '#5c6e63',
            'font-size': 8.5,
            'font-family': 'Inter, sans-serif',
          },
          `${(val / 1e6).toFixed(1)}M`
        )
      );
    }

    // X ticks
    const ticks = [...new Set([minY, 2015, 2022, selectedYear, maxY].filter((yr) => yr >= minY && yr <= maxY))];
    for (const yr of ticks) {
      svg.append(
        makeSvgEl(
          'text',
          {
            x: x(yr),
            y: height - 5,
            'text-anchor': 'middle',
            fill: yr === selectedYear ? '#c1121f' : '#5c6e63',
            'font-size': 8.5,
            'font-weight': yr === selectedYear ? 700 : 500,
            'font-family': 'Inter, sans-serif',
          },
          String(yr)
        )
      );
    }

    // Historical line
    const actualD = points
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${x(p.year).toFixed(1)},${y(p.value).toFixed(1)}`)
      .join(' ');
    svg.append(
      makeSvgEl('path', {
        d: actualD,
        fill: 'none',
        stroke: '#2d6a4f',
        'stroke-width': 1.7,
        'stroke-linejoin': 'round',
      }),
      makeSvgEl('path', {
        d: `M${x(minY).toFixed(1)},${y(model.predict(minY)).toFixed(1)} L${x(maxY).toFixed(1)},${y(model.predict(maxY)).toFixed(1)}`,
        fill: 'none',
        stroke: '#74a58a',
        'stroke-width': 1.25,
        'stroke-dasharray': '3 3',
      })
    );

    // Forecast extension highlight
    if (selectedYear > lastY) {
      svg.append(
        makeSvgEl('path', {
          d: `M${x(lastY).toFixed(1)},${y(model.predict(lastY)).toFixed(1)} L${x(selectedYear).toFixed(1)},${y(predVal).toFixed(1)}`,
          fill: 'none',
          stroke: '#d97706',
          'stroke-width': 2.1,
        })
      );
    }

    for (const p of points) {
      svg.append(
        makeSvgEl('circle', {
          cx: x(p.year).toFixed(1),
          cy: y(p.value).toFixed(1),
          r: 1.8,
          fill: '#1b4332',
        })
      );
    }

    // Selected prediction year dot
    svg.append(
      makeSvgEl('circle', {
        cx: x(selectedYear).toFixed(1),
        cy: y(predVal).toFixed(1),
        r: 4.6,
        fill: '#d97706',
        stroke: '#ffffff',
        'stroke-width': 1.6,
      })
    );
  }

  // Projection constants for Romania (WGS84 -> 2D map plane)
  const LON_CENTER = 25.0;
  const LAT_CENTER = 45.95;
  const COS_LAT = Math.cos((46 * Math.PI) / 180);
  const MAP_SCALE = 2.65;

  const $ = (id) => document.getElementById(id);

  // --- Formatting & County Lookup Helpers ---
  function formatRoNumber(n, decimals = 1) {
    return new Intl.NumberFormat('ro-RO', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(Number(n));
  }

  function normalizeKey(str) {
    if (!str) return '';
    return String(str)
      .toLowerCase()
      .trim()
      .replace(/[ăâ]/g, 'a')
      .replace(/[î]/g, 'i')
      .replace(/[șş]/g, 's')
      .replace(/[țţ]/g, 't')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function lookupCountyStats(rawName, judeteMap) {
    const k = normalizeKey(rawName);
    if (judeteMap[k]) return judeteMap[k];

    const aliases = {
      bucharest: 'bucuresti',
      'municipiul-bucuresti': 'bucuresti',
      'city-of-bucharest': 'bucuresti',
      'bistrita-nasaud': 'bistrita-nasaud',
      'caras-severin': 'caras-severin',
      'satu-mare': 'satu-mare',
    };
    if (aliases[k] && judeteMap[aliases[k]]) return judeteMap[aliases[k]];

    for (const [key, val] of Object.entries(judeteMap)) {
      if (k.includes(key) || key.includes(k)) return val;
    }
    return null;
  }

  const RELIEF_LABELS = {
    munte: 'Munte',
    deal: 'Deal',
    podis: 'Podiș',
    campie: 'Câmpie',
  };

  const COUNTY_CODES = {
    alba: 'AB',
    arad: 'AR',
    arges: 'AG',
    bacau: 'BC',
    bihor: 'BH',
    'bistrita-nasaud': 'BN',
    botosani: 'BT',
    braila: 'BR',
    brasov: 'BV',
    bucuresti: 'B',
    buzau: 'BZ',
    calarasi: 'CL',
    'caras-severin': 'CS',
    cluj: 'CJ',
    constanta: 'CT',
    covasna: 'CV',
    dambovita: 'DB',
    dolj: 'DJ',
    galati: 'GL',
    giurgiu: 'GR',
    gorj: 'GJ',
    harghita: 'HR',
    hunedoara: 'HD',
    ialomita: 'IL',
    iasi: 'IS',
    ilfov: 'IF',
    maramures: 'MM',
    mehedinti: 'MH',
    mures: 'MS',
    neamt: 'NT',
    olt: 'OT',
    prahova: 'PH',
    salaj: 'SJ',
    'satu-mare': 'SM',
    sibiu: 'SB',
    suceava: 'SV',
    teleorman: 'TR',
    timis: 'TM',
    tulcea: 'TL',
    valcea: 'VL',
    vaslui: 'VS',
    vrancea: 'VN',
  };

  function getCountyCode(name) {
    if (!name) return '';
    const key = normalizeKey(name);
    return COUNTY_CODES[key] || (key.includes('bucure') ? 'B' : '');
  }

  function formatCountyWithCode(name) {
    if (!name) return '';
    const code = getCountyCode(name);
    return code ? `${name} - ${code}` : name;
  }

  function parseReliefProfile(stats) {
    const raw = normalizeKey(stats?.relief || 'deal');
    const key = normalizeKey(stats?.judet || '');

    let type = 'deal';
    if (raw === 'munte' || raw.includes('munt')) type = 'munte';
    else if (raw === 'podis' || raw.includes('podis')) type = 'podis';
    else if (raw === 'campie' || raw.includes('campi')) type = 'campie';
    else if (raw === 'deal' || raw.includes('deal')) type = 'deal';

    const depthByType = {
      munte: 0.34,
      deal: 0.26,
      podis: 0.22,
      campie: 0.16,
    };

    const isDeltaOrSea = key === 'tulcea' || key === 'constanta';

    return {
      type,
      label: RELIEF_LABELS[type] || 'Deal',
      hasMountain: type === 'munte',
      isDeltaOrSea,
      depth: depthByType[type] ?? 0.22,
    };
  }

  // --- Color Helpers (Pure JS RGB) ---
  function hexToRgb(hex) {
    return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
  }

  function lerpRgb(c1, c2, t) {
    const u = Math.max(0, Math.min(1, t));
    return [
      Math.round(c1[0] + (c2[0] - c1[0]) * u),
      Math.round(c1[1] + (c2[1] - c1[1]) * u),
      Math.round(c1[2] + (c2[2] - c1[2]) * u),
    ];
  }

  function shadeRgb(rgb, factor) {
    return `rgb(${Math.max(0, Math.min(255, Math.round(rgb[0] * factor)))}, ${Math.max(
      0,
      Math.min(255, Math.round(rgb[1] * factor))
    )}, ${Math.max(0, Math.min(255, Math.round(rgb[2] * factor)))})`;
  }

  function rgbStr(rgb, alpha = 1) {
    if (alpha < 1) return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
    return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
  }

  function getForestationMapRgb(indiceRelativ) {
    const t = Math.max(0, Math.min(1, Number(indiceRelativ || 0) / 100));
    const low = hexToRgb(0xdfe6c8);
    const mid = hexToRgb(0x9bc790);
    const high = hexToRgb(0x3a7d4f);
    if (t < 0.45) return lerpRgb(low, mid, t / 0.45);
    return lerpRgb(mid, high, (t - 0.45) / 0.55);
  }

  // --- 3D Vector & Perspective Camera Math (100% Vanilla JS) ---
  function vSub(a, b) {
    return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
  }

  function vDot(a, b) {
    return a.x * b.x + a.y * b.y + a.z * b.z;
  }

  function vCross(a, b) {
    return {
      x: a.y * b.z - a.z * b.y,
      y: a.z * b.x - a.x * b.z,
      z: a.x * b.y - a.y * b.x,
    };
  }

  function vNorm(v) {
    const len = Math.hypot(v.x, v.y, v.z) || 1;
    return { x: v.x / len, y: v.y / len, z: v.z / len };
  }

  function vLerp(out, target, alpha) {
    out.x += (target.x - out.x) * alpha;
    out.y += (target.y - out.y) * alpha;
    out.z += (target.z - out.z) * alpha;
  }

  const SUN_DIR = vNorm({ x: 0.48, y: 0.82, z: 0.44 });

  function buildCameraBasis(camPos, targetPos, width, height, fovDeg = 40) {
    const forward = vNorm(vSub(targetPos, camPos));
    const worldUp = { x: 0, y: 1, z: 0 };
    let right = vCross(forward, worldUp);
    if (Math.hypot(right.x, right.y, right.z) < 1e-4) {
      right = { x: 1, y: 0, z: 0 };
    } else {
      right = vNorm(right);
    }
    const up = vCross(right, forward);
    const focal = (height * 0.5) / Math.tan((fovDeg * Math.PI) / 360);
    return {
      pos: camPos,
      forward,
      right,
      up,
      focal,
      halfW: width * 0.5,
      halfH: height * 0.5,
    };
  }

  function project3D(basis, wx, wy, wz) {
    const dx = wx - basis.pos.x;
    const dy = wy - basis.pos.y;
    const dz = wz - basis.pos.z;
    const cz = dx * basis.forward.x + dy * basis.forward.y + dz * basis.forward.z;
    if (cz <= 0.15) return null;
    const cx = dx * basis.right.x + dy * basis.right.y + dz * basis.right.z;
    const cy = dx * basis.up.x + dy * basis.up.y + dz * basis.up.z;
    const invZ = basis.focal / cz;
    return {
      sx: basis.halfW + cx * invZ,
      sy: basis.halfH - cy * invZ,
      depth: cz,
      scale: invZ,
    };
  }

  function unprojectToPlaneY(basis, screenX, screenY, planeY) {
    const rx = screenX - basis.halfW;
    const ry = basis.halfH - screenY;
    const dir = vNorm({
      x: basis.forward.x * basis.focal + basis.right.x * rx + basis.up.x * ry,
      y: basis.forward.y * basis.focal + basis.right.y * rx + basis.up.y * ry,
      z: basis.forward.z * basis.focal + basis.right.z * rx + basis.up.z * ry,
    });
    if (Math.abs(dir.y) < 1e-5) return null;
    const t = (planeY - basis.pos.y) / dir.y;
    if (t <= 0) return null;
    return {
      x: basis.pos.x + dir.x * t,
      y: planeY,
      z: basis.pos.z + dir.z * t,
    };
  }

  // --- Catmull-Rom Closed Curve (Pure JS) ---
  function sampleClosedCatmullRom(controlPts, t) {
    const n = controlPts.length;
    const u = ((t % 1) + 1) % 1;
    const scaled = u * n;
    const i1 = Math.floor(scaled) % n;
    const f = scaled - Math.floor(scaled);
    const p0 = controlPts[(i1 - 1 + n) % n];
    const p1 = controlPts[i1];
    const p2 = controlPts[(i1 + 1) % n];
    const p3 = controlPts[(i1 + 2) % n];

    const f2 = f * f;
    const f3 = f2 * f;

    const interp = (a, b, c, d) =>
      0.5 *
      (2 * b +
        (-a + c) * f +
        (2 * a - 5 * b + 4 * c - d) * f2 +
        (-a + 3 * b - 3 * c + d) * f3);

    return {
      x: interp(p0.x, p1.x, p2.x, p3.x),
      z: interp(p0.z, p1.z, p2.z, p3.z),
    };
  }

  // --- Geographic Projection & Polygon Utilities ---
  function projectLonLat(lon, lat) {
    return [(lon - LON_CENTER) * COS_LAT * MAP_SCALE, (lat - LAT_CENTER) * MAP_SCALE];
  }

  function simplifyRing(pts, maxPts = 75) {
    if (pts.length <= maxPts) return pts;
    const step = pts.length / maxPts;
    const out = [];
    for (let i = 0; i < maxPts; i += 1) {
      out.push(pts[Math.floor(i * step)]);
    }
    return out;
  }

  function signedRingArea(pts) {
    let sum = 0;
    for (let i = 0, n = pts.length; i < n; i += 1) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % n];
      sum += x1 * y2 - x2 * y1;
    }
    return sum * 0.5;
  }

  function ringArea(pts) {
    return Math.abs(signedRingArea(pts));
  }

  function ensureCCW(pts) {
    return signedRingArea(pts) < 0 ? pts.slice().reverse() : pts;
  }

  function pointInRing(px, py, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      const intersect =
        yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function pointInCounty(px, py, county) {
    for (const poly of county.polygons) {
      if (pointInRing(px, py, poly.outer)) {
        let inHole = false;
        for (const hole of poly.holes) {
          if (pointInRing(px, py, hole)) {
            inHole = true;
            break;
          }
        }
        if (!inHole) return true;
      }
    }
    return false;
  }

  function distToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = lenSq > 0 ? ((px - ax) * dx + (py - ay) * dy) / lenSq : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  function distToCountyBorder(px, py, county) {
    let minD = Infinity;
    for (const poly of county.polygons) {
      const rings = [poly.outer, ...poly.holes];
      for (const ring of rings) {
        for (let i = 0, n = ring.length; i < n; i += 1) {
          const [ax, ay] = ring[i];
          const [bx, by] = ring[(i + 1) % n];
          const d = distToSegment(px, py, ax, ay, bx, by);
          if (d < minD) minD = d;
        }
      }
    }
    return minD;
  }

  function findInteriorCenter(county) {
    const { minX, maxX, minY, maxY } = county.bounds;
    const steps = 16;
    let bestX = county.cx;
    let bestY = county.cy;
    let bestDist = -1;

    for (let ix = 1; ix < steps; ix += 1) {
      const x = minX + ((maxX - minX) * ix) / steps;
      for (let iy = 1; iy < steps; iy += 1) {
        const y = minY + ((maxY - minY) * iy) / steps;
        if (!pointInCounty(x, y, county)) continue;
        const d = distToCountyBorder(x, y, county);
        if (d > bestDist) {
          bestDist = d;
          bestX = x;
          bestY = y;
        }
      }
    }

    if (bestDist <= 0) {
      return { x: county.cx, y: county.cy, clearance: county.radius * 0.28 };
    }
    return { x: bestX, y: bestY, clearance: bestDist };
  }

  // --- Built-in Offline Fallback (Exact Romania Silhouette + 42 Counties via Clipped Voronoi) ---
  const ROMANIA_OUTLINE_LONLAT = [
    [20.26, 46.12], [20.68, 46.28], [21.12, 46.66], [21.48, 47.05], [22.15, 47.58],
    [22.88, 47.98], [23.62, 48.02], [24.42, 47.92], [25.25, 47.94], [26.18, 48.24],
    [26.72, 48.22], [27.25, 47.82], [27.62, 47.28], [28.12, 46.78], [28.18, 46.08],
    [28.08, 45.46], [28.62, 45.28], [29.68, 45.22], [29.58, 44.82], [28.92, 44.45],
    [28.68, 44.12], [28.58, 43.74], [27.92, 43.88], [27.28, 44.14], [26.62, 44.04],
    [25.96, 43.88], [25.35, 43.68], [24.84, 43.72], [24.18, 43.74], [23.42, 43.82],
    [22.86, 44.12], [22.58, 44.62], [22.12, 44.68], [21.45, 44.78], [20.92, 45.22],
    [20.52, 45.68],
  ];

  const FALLBACK_COUNTIES_META = [
    ['Satu Mare', 22.88, 47.78], ['Maramureș', 23.95, 47.66], ['Suceava', 25.75, 47.58],
    ['Botoșani', 26.68, 47.82], ['Bihor', 22.18, 47.02], ['Sălaj', 23.18, 47.18],
    ['Bistrița-Năsăud', 24.52, 47.16], ['Iași', 27.38, 47.18], ['Neamț', 26.32, 46.92],
    ['Cluj', 23.58, 46.76], ['Mureș', 24.64, 46.56], ['Harghita', 25.56, 46.46],
    ['Bacău', 26.82, 46.42], ['Vaslui', 27.72, 46.58], ['Arad', 21.74, 46.28],
    ['Alba', 23.46, 46.16], ['Sibiu', 24.22, 45.88], ['Brașov', 25.44, 45.76],
    ['Covasna', 26.02, 45.92], ['Vrancea', 26.96, 45.82], ['Galați', 27.78, 45.76],
    ['Timiș', 21.22, 45.74], ['Hunedoara', 22.92, 45.74], ['Caraș-Severin', 22.02, 45.14],
    ['Gorj', 23.36, 45.06], ['Vâlcea', 24.16, 45.06], ['Argeș', 24.86, 45.02],
    ['Dâmbovița', 25.48, 44.92], ['Prahova', 26.02, 45.08], ['Buzău', 26.78, 45.24],
    ['Brăila', 27.72, 45.12], ['Tulcea', 28.86, 45.04], ['Mehedinți', 22.74, 44.62],
    ['Dolj', 23.76, 44.24], ['Olt', 24.38, 44.34], ['Teleorman', 25.18, 44.04],
    ['Giurgiu', 25.92, 44.12], ['Ilfov', 26.18, 44.56], ['București', 26.10, 44.43],
    ['Ialomița', 27.24, 44.62], ['Călărași', 27.08, 44.26], ['Constanța', 28.42, 44.22],
  ];

  function clipPolygonHalfPlane(poly, ax, ay, nx, ny) {
    if (!poly.length) return [];
    const out = [];
    for (let i = 0; i < poly.length; i += 1) {
      const curr = poly[i];
      const prev = poly[(i + poly.length - 1) % poly.length];
      const dCurr = (curr[0] - ax) * nx + (curr[1] - ay) * ny;
      const dPrev = (prev[0] - ax) * nx + (prev[1] - ay) * ny;
      const currIn = dCurr <= 0;
      const prevIn = dPrev <= 0;

      if (currIn !== prevIn) {
        const t = dPrev / (dPrev - dCurr + 1e-12);
        out.push([prev[0] + t * (curr[0] - prev[0]), prev[1] + t * (curr[1] - prev[1])]);
      }
      if (currIn) out.push(curr);
    }
    return out;
  }

  function finalizeCounty(name, polygons) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let totalArea = 0;
    let weightedX = 0;
    let weightedY = 0;

    const normalizedPolys = polygons.map((p) => ({
      outer: ensureCCW(p.outer),
      holes: p.holes.map((h) => ensureCCW(h)),
    }));

    for (const poly of normalizedPolys) {
      const a = ringArea(poly.outer);
      totalArea += a;
      let rx = 0;
      let ry = 0;
      for (const [x, y] of poly.outer) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        rx += x;
        ry += y;
      }
      if (poly.outer.length > 0) {
        weightedX += (rx / poly.outer.length) * a;
        weightedY += (ry / poly.outer.length) * a;
      }
    }

    const cx = totalArea > 0 ? weightedX / totalArea : (minX + maxX) * 0.5;
    const cy = totalArea > 0 ? weightedY / totalArea : (minY + maxY) * 0.5;
    const radius = Math.max(0.35, Math.hypot(maxX - minX, maxY - minY) * 0.5);

    return {
      name,
      polygons: normalizedPolys,
      cx,
      cy,
      radius,
      area: totalArea,
      bounds: { minX, maxX, minY, maxY },
    };
  }

  function buildFallbackCounties() {
    const border = ROMANIA_OUTLINE_LONLAT.map(([lon, lat]) => projectLonLat(lon, lat));
    const sites = FALLBACK_COUNTIES_META.map(([name, lon, lat]) => {
      const [x, y] = projectLonLat(lon, lat);
      return { name, x, y };
    });

    const counties = [];
    for (let i = 0; i < sites.length; i += 1) {
      let cell = border.slice();
      const si = sites[i];
      for (let j = 0; j < sites.length; j += 1) {
        if (i === j) continue;
        const sj = sites[j];
        const mx = (si.x + sj.x) * 0.5;
        const my = (si.y + sj.y) * 0.5;
        cell = clipPolygonHalfPlane(cell, mx, my, sj.x - si.x, sj.y - si.y);
        if (cell.length < 3) break;
      }
      if (cell.length >= 3) {
        counties.push(finalizeCounty(si.name, [{ outer: cell, holes: [] }]));
      }
    }
    return counties;
  }

  function parseGeoJsonCounties(geojson) {
    const features = geojson?.features || [];
    const counties = [];

    for (const feat of features) {
      const props = feat.properties || {};
      const name =
        props.name ||
        props.NAME ||
        props.judet ||
        props.JUDET ||
        props.county ||
        props.COUNTY ||
        props.mnemonic ||
        'Județ';

      const geom = feat.geometry;
      if (!geom) continue;

      const rawPolys =
        geom.type === 'Polygon'
          ? [geom.coordinates]
          : geom.type === 'MultiPolygon'
            ? geom.coordinates
            : [];

      const polygons = [];
      for (const polyCoords of rawPolys) {
        if (!polyCoords || !polyCoords[0] || polyCoords[0].length < 3) continue;
        const outer = simplifyRing(
          polyCoords[0].map(([lon, lat]) => projectLonLat(lon, lat)),
          80
        );
        if (ringArea(outer) < 0.0005) continue;

        const holes = [];
        for (let h = 1; h < polyCoords.length; h += 1) {
          if (polyCoords[h].length >= 3) {
            holes.push(
              simplifyRing(
                polyCoords[h].map(([lon, lat]) => projectLonLat(lon, lat)),
                45
              )
            );
          }
        }
        polygons.push({ outer, holes });
      }

      if (polygons.length > 0) {
        counties.push(finalizeCounty(String(name), polygons));
      }
    }

    return counties;
  }

  async function loadJudeteStats() {
    try {
      const res = await fetch(JUDETE_DATA_URL);
      if (!res.ok) return {};
      return await res.json();
    } catch (_) {
      return {};
    }
  }

  async function loadRomaniaCounties() {
    for (const url of GEOJSON_URLS) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const data = await res.json();
        const parsed = parseGeoJsonCounties(data);
        if (parsed.length >= 35) return parsed;
      } catch (_) {
        // try next source or offline fallback
      }
    }
    return buildFallbackCounties();
  }

  // --- Deterministic PRNG ---
  function seededRandom(seed) {
    let s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  function hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i += 1) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h);
  }

  // --- Pure Vanilla Canvas 2D 3D Primitive Renderers ---
  const PINE_PALETTE = [
    hexToRgb(0x1b4332),
    hexToRgb(0x2d6a4f),
    hexToRgb(0x357a57),
    hexToRgb(0x40916c),
  ];
  const LEAF_PALETTE = [
    hexToRgb(0x4c956c),
    hexToRgb(0x52b788),
    hexToRgb(0x67a86b),
    hexToRgb(0x3f7d58),
  ];
  const CAB_PALETTE = [
    hexToRgb(0xe76f51),
    hexToRgb(0xf4a261),
    hexToRgb(0xd62828),
    hexToRgb(0xe9c46a),
  ];
  const ROCK_RGB = hexToRgb(0x788078);
  const ROCK_FOREST_RGB = hexToRgb(0x5b7c5e);
  const SNOW_RGB = hexToRgb(0xf2f7f4);
  const HILL_PALETTE = [hexToRgb(0x6ea565), hexToRgb(0x7db370)];
  const LOG_BARK_RGB = hexToRgb(0x7f4f24);
  const LOG_END_RGB = hexToRgb(0xe5c599);
  const CHASSIS_RGB = hexToRgb(0x2c3531);
  const WHEEL_RGB = hexToRgb(0x1e2421);
  const GLASS_RGB = hexToRgb(0x9cd8df);
  const STRAP_RGB = hexToRgb(0xe63946);
  const HAZARD_FLAG_RGB = hexToRgb(0xff4d3d);
  const SAPLING_PALETTE = [
    hexToRgb(0x52b788),
    hexToRgb(0x74c69d),
    hexToRgb(0x69b578),
    hexToRgb(0x40916c),
  ];

  function drawFilledPoly(ctx, pts, fillStyle, strokeStyle = null, lineWidth = 1) {
    if (pts.length < 3) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].sx, pts[0].sy);
    for (let i = 1; i < pts.length; i += 1) {
      ctx.lineTo(pts[i].sx, pts[i].sy);
    }
    ctx.closePath();
    ctx.fillStyle = fillStyle;
    ctx.fill();
    if (strokeStyle) {
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  // Draw a true 3D oriented box in truck-local space (front = +localZ, right = +localX, up = +localY)
  function collectOrientedBoxFaces(
    basis,
    origin,
    rightVec,
    fwdVec,
    lx,
    ly,
    lz,
    sx,
    sy,
    sz,
    rgb,
    outFaces
  ) {
    const hx = sx * 0.5;
    const hy = sy * 0.5;
    const hz = sz * 0.5;

    const toWorld = (px, py, pz) => ({
      x: origin.x + rightVec.x * px + fwdVec.x * pz,
      y: origin.y + py,
      z: origin.z + rightVec.z * px + fwdVec.z * pz,
    });

    const cornersLocal = [
      [lx - hx, ly - hy, lz - hz], // 0
      [lx + hx, ly - hy, lz - hz], // 1
      [lx + hx, ly + hy, lz - hz], // 2
      [lx - hx, ly + hy, lz - hz], // 3
      [lx - hx, ly - hy, lz + hz], // 4
      [lx + hx, ly - hy, lz + hz], // 5
      [lx + hx, ly + hy, lz + hz], // 6
      [lx - hx, ly + hy, lz + hz], // 7
    ];

    const world = cornersLocal.map(([x, y, z]) => toWorld(x, y, z));
    const proj = world.map((w) => project3D(basis, w.x, w.y, w.z));
    if (proj.some((p) => !p)) return;

    // 5 visible-candidate faces (skip bottom face)
    const faceDefs = [
      { idx: [3, 2, 6, 7], n: { x: 0, y: 1, z: 0 } }, // top
      { idx: [4, 5, 6, 7], n: fwdVec }, // front (+Z)
      { idx: [1, 0, 3, 2], n: { x: -fwdVec.x, y: 0, z: -fwdVec.z } }, // back (-Z)
      { idx: [5, 1, 2, 6], n: rightVec }, // right (+X)
      { idx: [0, 4, 7, 3], n: { x: -rightVec.x, y: 0, z: -rightVec.z } }, // left (-X)
    ];

    for (const f of faceDefs) {
      const w0 = world[f.idx[0]];
      const w2 = world[f.idx[2]];
      const mid = {
        x: (w0.x + w2.x) * 0.5,
        y: (w0.y + w2.y) * 0.5,
        z: (w0.z + w2.z) * 0.5,
      };
      const toCam = vSub(basis.pos, mid);
      if (vDot(f.n, toCam) <= 0) continue;

      const light = 0.62 + 0.42 * Math.max(0, vDot(f.n, SUN_DIR));
      const pPts = f.idx.map((k) => proj[k]);
      const avgDepth =
        (pPts[0].depth + pPts[1].depth + pPts[2].depth + pPts[3].depth) * 0.25;

      outFaces.push({
        depth: avgDepth,
        pts: pPts,
        color: shadeRgb(rgb, light),
      });
    }
  }

  function drawMountain3D(ctx, basis, m, baseY, popScale) {
    if (popScale <= 0.02) return;
    const drawCone = (cx, cz, r, h, sides, rot, bodyRgb, snowCap) => {
      const H = h * popScale;
      const apex = { x: cx, y: baseY + H, z: cz };
      const pApex = project3D(basis, apex.x, apex.y, apex.z);
      if (!pApex) return;

      const baseWorld = [];
      const baseProj = [];
      for (let i = 0; i < sides; i += 1) {
        const a = rot + (i / sides) * Math.PI * 2;
        const w = { x: cx + Math.cos(a) * r, y: baseY, z: cz + Math.sin(a) * r };
        const p = project3D(basis, w.x, w.y, w.z);
        if (!p) return;
        baseWorld.push(w);
        baseProj.push(p);
      }

      const tris = [];
      for (let i = 0; i < sides; i += 1) {
        const j = (i + 1) % sides;
        const wA = baseWorld[i];
        const wB = baseWorld[j];
        const e1 = vSub(wB, wA);
        const e2 = vSub(apex, wA);
        // Outward normal
        let n = vNorm(vCross(e2, e1));
        const mid = {
          x: (wA.x + wB.x + apex.x) / 3,
          y: (wA.y + wB.y + apex.y) / 3,
          z: (wA.z + wB.z + apex.z) / 3,
        };
        if (vDot(n, { x: mid.x - cx, y: mid.y - baseY, z: mid.z - cz }) < 0) {
          n = { x: -n.x, y: -n.y, z: -n.z };
        }
        const toCam = vSub(basis.pos, mid);
        if (vDot(n, toCam) <= 0) continue;

        const light = 0.58 + 0.48 * Math.max(0, vDot(n, SUN_DIR));
        const depth = (baseProj[i].depth + baseProj[j].depth + pApex.depth) / 3;
        tris.push({ i, j, wA, wB, light, depth });
      }

      tris.sort((a, b) => b.depth - a.depth);
      for (const tr of tris) {
        drawFilledPoly(
          ctx,
          [baseProj[tr.i], baseProj[tr.j], pApex],
          shadeRgb(bodyRgb, tr.light)
        );
        if (snowCap) {
          const capFrac = 0.64;
          const sA = project3D(
            basis,
            tr.wA.x + (apex.x - tr.wA.x) * capFrac,
            tr.wA.y + (apex.y - tr.wA.y) * capFrac,
            tr.wA.z + (apex.z - tr.wA.z) * capFrac
          );
          const sB = project3D(
            basis,
            tr.wB.x + (apex.x - tr.wB.x) * capFrac,
            tr.wB.y + (apex.y - tr.wB.y) * capFrac,
            tr.wB.z + (apex.z - tr.wB.z) * capFrac
          );
          if (sA && sB) {
            drawFilledPoly(ctx, [sA, sB, pApex], shadeRgb(SNOW_RGB, 0.72 + tr.light * 0.28));
          }
        }
      }
    };

    // Shoulder ridge + main peak
    drawCone(
      m.x + m.subDx,
      -m.y + m.subDz,
      m.r * 0.62,
      m.h * 0.62,
      6,
      m.rot + 0.6,
      ROCK_FOREST_RGB,
      false
    );
    drawCone(m.x, -m.y, m.r, m.h, 6, m.rot, m.snow ? ROCK_RGB : ROCK_FOREST_RGB, m.snow);
  }

  function drawHill3D(ctx, basis, h, baseY, popScale) {
    if (popScale <= 0.02) return;

    const drawDome = (cx, cz, r, height, stretchX, stretchZ, rot, rgb) => {
      const H = height * popScale;
      const sides = 10;
      const cosR = Math.cos(rot);
      const sinR = Math.sin(rot);

      const ringPt = (a, radScale, yOff) => {
        const lx = Math.cos(a) * r * radScale * stretchX;
        const lz = Math.sin(a) * r * radScale * stretchZ;
        return {
          x: cx + lx * cosR - lz * sinR,
          y: baseY + yOff,
          z: cz + lx * sinR + lz * cosR,
        };
      };

      const r0W = [];
      const r1W = [];
      const r2W = [];
      const r0P = [];
      const r1P = [];
      const r2P = [];

      for (let i = 0; i < sides; i += 1) {
        const a = (i / sides) * Math.PI * 2;
        const w0 = ringPt(a, 1.0, 0);
        const w1 = ringPt(a, 0.72, H * 0.56);
        const w2 = ringPt(a, 0.34, H * 0.9);
        const p0 = project3D(basis, w0.x, w0.y, w0.z);
        const p1 = project3D(basis, w1.x, w1.y, w1.z);
        const p2 = project3D(basis, w2.x, w2.y, w2.z);
        if (!p0 || !p1 || !p2) return;
        r0W.push(w0);
        r1W.push(w1);
        r2W.push(w2);
        r0P.push(p0);
        r1P.push(p1);
        r2P.push(p2);
      }

      const apexW = { x: cx, y: baseY + H, z: cz };
      const apexP = project3D(basis, apexW.x, apexW.y, apexW.z);
      if (!apexP) return;

      // Subtle grounded shadow ellipse beneath the hill
      drawFilledPoly(ctx, r0P, 'rgba(24, 48, 28, 0.14)');

      const faces = [];
      const pushFace = (wPts, pPts) => {
        const e1 = vSub(wPts[1], wPts[0]);
        const e2 = vSub(wPts[wPts.length - 1], wPts[0]);
        let n = vNorm(vCross(e2, e1));
        const mid = { x: 0, y: 0, z: 0 };
        for (const w of wPts) {
          mid.x += w.x;
          mid.y += w.y;
          mid.z += w.z;
        }
        mid.x /= wPts.length;
        mid.y /= wPts.length;
        mid.z /= wPts.length;

        if (vDot(n, { x: mid.x - cx, y: mid.y - baseY + 0.05, z: mid.z - cz }) < 0) {
          n = { x: -n.x, y: -n.y, z: -n.z };
        }
        if (vDot(n, vSub(basis.pos, mid)) <= 0) return;

        const light = 0.68 + 0.38 * Math.max(0, vDot(n, SUN_DIR));
        const depth = pPts.reduce((s, p) => s + p.depth, 0) / pPts.length;
        faces.push({ depth, pts: pPts, color: shadeRgb(rgb, light) });
      };

      for (let i = 0; i < sides; i += 1) {
        const j = (i + 1) % sides;
        // Lower slope band
        pushFace([r0W[i], r0W[j], r1W[j], r1W[i]], [r0P[i], r0P[j], r1P[j], r1P[i]]);
        // Upper rounded shoulder band
        pushFace([r1W[i], r1W[j], r2W[j], r2W[i]], [r1P[i], r1P[j], r2P[j], r2P[i]]);
        // Rounded hilltop crown
        pushFace([r2W[i], r2W[j], apexW], [r2P[i], r2P[j], apexP]);
      }

      faces.sort((a, b) => b.depth - a.depth);
      for (const f of faces) {
        drawFilledPoly(ctx, f.pts, f.color);
      }
    };

    // Secondary gentle adjoining hillock + main rounded 3D hill
    drawDome(
      h.x + h.subDx,
      -h.y + h.subDz,
      h.r * 0.68,
      h.h * 0.68,
      1.12,
      0.92,
      h.rot + 0.7,
      h.rgb
    );
    drawDome(h.x, -h.y, h.r, h.h, h.stretchX, h.stretchZ, h.rot, h.rgb);
  }

  function drawLake3D(ctx, basis, w, baseY, elapsed) {
    const segs = 26;
    const cos = Math.cos(w.rot);
    const sin = Math.sin(w.rot);

    const sampleOutline = (radMult, yOff) => {
      const pts = [];
      for (let i = 0; i < segs; i += 1) {
        const a = (i / segs) * Math.PI * 2;
        const organic =
          1 +
          w.lobeA * Math.sin(a * 2 + w.phaseA) +
          w.lobeB * Math.cos(a * 3 + w.phaseB);
        const lx = Math.cos(a) * w.r * w.stretch * organic * radMult;
        const ly = Math.sin(a) * w.r * 0.76 * organic * radMult;
        const wx = w.x + lx * cos - ly * sin;
        const wy = w.y + lx * sin + ly * cos;
        const p = project3D(basis, wx, baseY + yOff, -wy);
        if (p) pts.push(p);
      }
      return pts;
    };

    const shorePts = sampleOutline(1.11, 0.001);
    const waterPts = sampleOutline(1.0, 0.0025);
    const deepPts = sampleOutline(0.68, 0.003);
    const centerP = project3D(basis, w.x, baseY + 0.003, -w.y);
    if (waterPts.length < 8 || !centerP) return;

    const traceSmoothClosed = (pts) => {
      ctx.beginPath();
      const n = pts.length;
      const firstMidX = (pts[n - 1].sx + pts[0].sx) * 0.5;
      const firstMidY = (pts[n - 1].sy + pts[0].sy) * 0.5;
      ctx.moveTo(firstMidX, firstMidY);
      for (let i = 0; i < n; i += 1) {
        const curr = pts[i];
        const next = pts[(i + 1) % n];
        ctx.quadraticCurveTo(curr.sx, curr.sy, (curr.sx + next.sx) * 0.5, (curr.sy + next.sy) * 0.5);
      }
      ctx.closePath();
    };

    ctx.save();

    // 1. Warm sandy / grassy shoreline bank
    if (shorePts.length >= 8) {
      traceSmoothClosed(shorePts);
      ctx.fillStyle = 'rgba(210, 198, 158, 0.85)';
      ctx.fill();
    }

    // 2. Main water body with shallow-to-deep radial gradient
    let maxScreenR = 12;
    for (const p of waterPts) {
      const d = Math.hypot(p.sx - centerP.sx, p.sy - centerP.sy);
      if (d > maxScreenR) maxScreenR = d;
    }

    traceSmoothClosed(waterPts);
    const waterGrad = ctx.createRadialGradient(
      centerP.sx - maxScreenR * 0.14,
      centerP.sy - maxScreenR * 0.12,
      maxScreenR * 0.1,
      centerP.sx,
      centerP.sy,
      maxScreenR
    );
    waterGrad.addColorStop(0, '#2a7ea6');
    waterGrad.addColorStop(0.55, '#46a3c7');
    waterGrad.addColorStop(0.86, '#71c6df');
    waterGrad.addColorStop(1, '#a9e2ee');
    ctx.fillStyle = waterGrad;
    ctx.fill();

    // Subtle crisp turquoise shore edge
    ctx.strokeStyle = 'rgba(180, 232, 242, 0.78)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Clip animated ripples & highlights cleanly inside the lake contour
    ctx.clip();

    // 3. Soft deeper center basin tint
    if (deepPts.length >= 8) {
      traceSmoothClosed(deepPts);
      ctx.fillStyle = 'rgba(24, 86, 122, 0.22)';
      ctx.fill();
    }

    // 4. Gentle animated water shimmer streaks
    const shimmerShift = Math.sin(elapsed * 1.9 + w.phaseA) * maxScreenR * 0.08;
    const streaks = [
      { ox: -0.26, oy: -0.18, len: 0.34, alpha: 0.42 },
      { ox: 0.08, oy: 0.04, len: 0.26, alpha: 0.34 },
      { ox: -0.14, oy: 0.22, len: 0.2, alpha: 0.28 },
    ];
    ctx.lineCap = 'round';
    for (let i = 0; i < streaks.length; i += 1) {
      const st = streaks[i];
      const pulse = 0.7 + 0.3 * Math.sin(elapsed * 2.4 + w.phaseB + i * 1.7);
      const sx = centerP.sx + st.ox * maxScreenR + shimmerShift * (i % 2 === 0 ? 1 : -1);
      const sy = centerP.sy + st.oy * maxScreenR;
      const halfLen = st.len * maxScreenR * 0.5;
      ctx.strokeStyle = `rgba(235, 251, 255, ${(st.alpha * pulse).toFixed(2)})`;
      ctx.lineWidth = Math.max(1.1, maxScreenR * 0.038);
      ctx.beginPath();
      ctx.moveTo(sx - halfLen, sy);
      ctx.lineTo(sx + halfLen, sy);
      ctx.stroke();
    }

    // 5. Soft expanding concentric water ripple
    const ripT = (elapsed * 0.32 + w.phaseA) % 1;
    const ripR = maxScreenR * (0.14 + ripT * 0.42);
    ctx.strokeStyle = `rgba(225, 248, 255, ${((1 - ripT) * 0.32).toFixed(2)})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(
      centerP.sx + maxScreenR * 0.06,
      centerP.sy - maxScreenR * 0.04,
      ripR,
      ripR * 0.48,
      0,
      0,
      Math.PI * 2
    );
    ctx.stroke();

    ctx.restore();

    // 6. Tiny shore reeds along the bank for diorama charm
    if (w.reeds && w.reeds.length) {
      ctx.save();
      ctx.lineCap = 'round';
      for (const rd of w.reeds) {
        const p0 = project3D(basis, rd.x, baseY + 0.002, -rd.y);
        const p1 = project3D(basis, rd.x + rd.leanX, baseY + rd.h, -rd.y + rd.leanZ);
        if (!p0 || !p1) continue;
        ctx.strokeStyle = '#4e7a48';
        ctx.lineWidth = Math.max(1.1, 0.014 * w.scale * p0.scale);
        ctx.beginPath();
        ctx.moveTo(p0.sx, p0.sy);
        ctx.lineTo(p1.sx, p1.sy);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawPineTree3D(ctx, basis, t, yBase, popScale) {
    if (popScale <= 0.02) return;
    const s = t.scale * popScale;
    const pFoot = project3D(basis, t.x, yBase, -t.y);
    if (!pFoot) return;
    const px = pFoot.sx;
    const py = pFoot.sy;
    const u = pFoot.scale * s;

    // Ground shadow
    ctx.fillStyle = 'rgba(18, 35, 22, 0.2)';
    ctx.beginPath();
    ctx.ellipse(px + u * 0.04, py + u * 0.015, u * 0.095, u * 0.048, 0, 0, Math.PI * 2);
    ctx.fill();

    // Trunk
    const trunkH = 0.11 * s;
    const pTrunkTop = project3D(basis, t.x, yBase + trunkH, -t.y);
    if (!pTrunkTop) return;
    ctx.strokeStyle = '#6b4423';
    ctx.lineWidth = Math.max(1.4, u * 0.036);
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(pTrunkTop.sx, pTrunkTop.sy);
    ctx.stroke();

    // 3 layered shaded evergreen tiers
    const tiers = [
      { y0: trunkH - 0.01 * s, y1: trunkH + 0.16 * s, r: 0.115 * s },
      { y0: trunkH + 0.09 * s, y1: trunkH + 0.25 * s, r: 0.088 * s },
      { y0: trunkH + 0.18 * s, y1: trunkH + 0.33 * s, r: 0.056 * s },
    ];

    for (const tier of tiers) {
      const pLow = project3D(basis, t.x, yBase + tier.y0, -t.y);
      const pTip = project3D(basis, t.x, yBase + tier.y1, -t.y);
      if (!pLow || !pTip) continue;
      const halfW = tier.r * pLow.scale;

      // Sunlit left half
      ctx.fillStyle = shadeRgb(t.rgb, 1.12);
      ctx.beginPath();
      ctx.moveTo(pTip.sx, pTip.sy);
      ctx.lineTo(pLow.sx - halfW, pLow.sy);
      ctx.lineTo(pLow.sx, pLow.sy + halfW * 0.22);
      ctx.closePath();
      ctx.fill();

      // Shaded right half
      ctx.fillStyle = shadeRgb(t.rgb, 0.78);
      ctx.beginPath();
      ctx.moveTo(pTip.sx, pTip.sy);
      ctx.lineTo(pLow.sx, pLow.sy + halfW * 0.22);
      ctx.lineTo(pLow.sx + halfW, pLow.sy);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawBroadleafTree3D(ctx, basis, t, yBase, popScale) {
    if (popScale <= 0.02) return;
    const s = t.scale * popScale;
    const pFoot = project3D(basis, t.x, yBase, -t.y);
    const pCrown = project3D(basis, t.x, yBase + 0.21 * s, -t.y);
    if (!pFoot || !pCrown) return;
    const u = pFoot.scale * s;

    // Ground shadow
    ctx.fillStyle = 'rgba(18, 35, 22, 0.18)';
    ctx.beginPath();
    ctx.ellipse(pFoot.sx + u * 0.04, pFoot.sy + u * 0.015, u * 0.1, u * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();

    // Trunk
    ctx.strokeStyle = '#6b4423';
    ctx.lineWidth = Math.max(1.5, u * 0.036);
    ctx.beginPath();
    ctx.moveTo(pFoot.sx, pFoot.sy);
    ctx.lineTo(pCrown.sx, pCrown.sy + u * 0.05);
    ctx.stroke();

    // Layered shaded foliage blobs
    const cr = 0.095 * pCrown.scale * s;
    ctx.fillStyle = shadeRgb(t.rgb, 0.8);
    ctx.beginPath();
    ctx.arc(pCrown.sx + cr * 0.35, pCrown.sy + cr * 0.12, cr * 0.78, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = shadeRgb(t.rgb, 1.0);
    ctx.beginPath();
    ctx.arc(pCrown.sx, pCrown.sy, cr, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = shadeRgb(t.rgb, 1.16);
    ctx.beginPath();
    ctx.arc(pCrown.sx - cr * 0.26, pCrown.sy - cr * 0.22, cr * 0.58, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawStump3D(ctx, basis, st, yBase) {
    const p0 = project3D(basis, st.x, yBase, -st.y);
    const p1 = project3D(basis, st.x, yBase + 0.042 * st.scale, -st.y);
    if (!p0 || !p1) return;
    const r = Math.max(2, 0.032 * st.scale * p0.scale);

    ctx.fillStyle = '#6b4423';
    ctx.fillRect(p1.sx - r, p1.sy, r * 2, Math.max(2, p0.sy - p1.sy));
    ctx.fillStyle = '#dfc092';
    ctx.beginPath();
    ctx.ellipse(p1.sx, p1.sy, r, r * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawLogPile3D(ctx, basis, pile, yBase) {
    const s = pile.scale;
    const fwd = { x: Math.sin(pile.yaw), y: 0, z: Math.cos(pile.yaw) };
    const right = { x: fwd.z, y: 0, z: -fwd.x };
    const origin = { x: pile.x, y: yBase, z: pile.z };
    const faces = [];
    const offsets = [
      [-0.045, 0.022], [0, 0.022], [0.045, 0.022],
      [-0.022, 0.056], [0.022, 0.056],
      [0, 0.09],
    ];
    for (const [oz, oy] of offsets) {
      collectOrientedBoxFaces(
        basis,
        origin,
        right,
        fwd,
        0,
        oy * s,
        oz * s,
        0.22 * s,
        0.038 * s,
        0.038 * s,
        LOG_BARK_RGB,
        faces
      );
    }
    faces.sort((a, b) => b.depth - a.depth);
    for (const f of faces) drawFilledPoly(ctx, f.pts, f.color);
  }

  function drawLoggingTruck3D(ctx, basis, truck, worldY, fwdVec, elapsed = 0) {
    const s = truck.scale;
    const rightVec = { x: fwdVec.z, y: 0, z: -fwdVec.x };
    const origin = { x: truck.wx, y: worldY, z: truck.wz };
    const logCount = Math.max(0, Math.min(21, Math.round(truck.logCount || 0)));
    const isOverloaded = logCount >= 8;
    const isComicallyLoaded = logCount >= 13;

    // Ground shadow beneath truck
    const pShadow = project3D(basis, origin.x, worldY, origin.z);
    if (pShadow) {
      ctx.fillStyle = isComicallyLoaded ? 'rgba(18, 30, 22, 0.32)' : 'rgba(18, 30, 22, 0.24)';
      ctx.beginPath();
      ctx.ellipse(
        pShadow.sx,
        pShadow.sy + 2,
        (isComicallyLoaded ? 0.23 : 0.19) * s * pShadow.scale,
        (isComicallyLoaded ? 0.115 : 0.095) * s * pShadow.scale,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    const faces = [];

    // 6 Wheels (slightly squished under comical overload!)
    const wheelH = isComicallyLoaded ? 0.058 : 0.068;
    for (const az of [0.155, -0.06, -0.155]) {
      for (const side of [-1, 1]) {
        collectOrientedBoxFaces(
          basis,
          origin,
          rightVec,
          fwdVec,
          side * 0.076 * s,
          wheelH * 0.5 * s,
          az * s,
          0.028 * s,
          wheelH * s,
          0.068 * s,
          WHEEL_RGB,
          faces
        );
      }
    }

    // Chassis flatbed
    collectOrientedBoxFaces(
      basis,
      origin,
      rightVec,
      fwdVec,
      0,
      0.055 * s,
      0,
      0.15 * s,
      0.032 * s,
      0.42 * s,
      CHASSIS_RGB,
      faces
    );

    // Front Cab + Hood + Windshield
    collectOrientedBoxFaces(
      basis,
      origin,
      rightVec,
      fwdVec,
      0,
      0.125 * s,
      0.135 * s,
      0.148 * s,
      0.115 * s,
      0.125 * s,
      truck.cabRgb,
      faces
    );
    collectOrientedBoxFaces(
      basis,
      origin,
      rightVec,
      fwdVec,
      0,
      0.098 * s,
      0.215 * s,
      0.136 * s,
      0.066 * s,
      0.058 * s,
      truck.cabRgb,
      faces
    );
    collectOrientedBoxFaces(
      basis,
      origin,
      rightVec,
      fwdVec,
      0,
      0.146 * s,
      0.196 * s,
      0.128 * s,
      0.044 * s,
      0.016 * s,
      GLASS_RGB,
      faces
    );

    // Side metal stakes (taller when overloaded; clean & empty when logCount === 0)
    const stakeH = logCount === 0 ? 0.095 : isComicallyLoaded ? 0.22 : isOverloaded ? 0.165 : 0.112;
    const stakeCenterY = 0.07 + stakeH * 0.5;
    for (const sz of [0.02, -0.16]) {
      for (const side of [-1, 1]) {
        collectOrientedBoxFaces(
          basis,
          origin,
          rightVec,
          fwdVec,
          side * (isComicallyLoaded ? 0.082 : 0.072) * s,
          stakeCenterY * s,
          sz * s,
          0.014 * s,
          stakeH * s,
          0.014 * s,
          CHASSIS_RGB,
          faces
        );
      }
    }

    // Stacked wooden logs (0 = completely empty flatbed; up to 21 = comically towering & wobbling stack!)
    if (logCount > 0) {
      // [lx, ly, tier, overhangScale]
      const fullLayout = [
        // Row 0 (bottom)
        [-0.044, 0.094, 0, 1.0],
        [0, 0.094, 0, 1.0],
        [0.044, 0.094, 0, 1.0],
        // Row 1
        [-0.022, 0.13, 1, 1.0],
        [0.022, 0.13, 1, 1.0],
        // Row 2
        [0, 0.166, 2, 1.0],
        // Row 1 outer widening (heavy)
        [-0.064, 0.13, 1, 1.05],
        [0.064, 0.13, 1, 1.05],
        // Row 2 widening
        [-0.046, 0.166, 2, 1.08],
        [0.046, 0.166, 2, 1.08],
        // Row 3 (above cab roof!)
        [-0.044, 0.202, 3, 1.12],
        [0, 0.202, 3, 1.14],
        [0.044, 0.202, 3, 1.12],
        // Row 4 (comically tall!)
        [-0.042, 0.238, 4, 1.18],
        [0, 0.238, 4, 1.2],
        [0.042, 0.238, 4, 1.18],
        // Row 5 (sky-high Jenga pile!)
        [-0.026, 0.274, 5, 1.22],
        [0.026, 0.274, 5, 1.22],
        // Row 6 (absurdly towering!)
        [-0.02, 0.31, 6, 1.24],
        [0.02, 0.31, 6, 1.24],
        // Row 7 (teetering crown log on top!!)
        [0, 0.346, 7, 1.28],
      ];

      const logs = fullLayout.slice(0, logCount);
      let maxTier = 0;
      for (const [lx, ly, tier, lenMult] of logs) {
        if (tier > maxTier) maxTier = tier;
        // Subtle comical side-to-side wobble on tall overhanging log stacks
        const sway =
          isOverloaded && tier >= 2
            ? Math.sin(elapsed * 5.6 + truck.phase + tier * 0.35) * 0.0085 * (tier - 1)
            : 0;
        const logLen = 0.275 * lenMult;
        const logCenterZ = -0.075 - (lenMult - 1) * 0.12;
        const rearCapZ = logCenterZ - logLen * 0.5 - 0.004;

        collectOrientedBoxFaces(
          basis,
          origin,
          rightVec,
          fwdVec,
          (lx + sway) * s,
          ly * s,
          logCenterZ * s,
          0.04 * s,
          0.04 * s,
          logLen * s,
          LOG_BARK_RGB,
          faces
        );
        // Light-wood cut end-cap at rear of log
        collectOrientedBoxFaces(
          basis,
          origin,
          rightVec,
          fwdVec,
          (lx + sway) * s,
          ly * s,
          rearCapZ * s,
          0.036 * s,
          0.036 * s,
          0.008 * s,
          LOG_END_RGB,
          faces
        );
      }

      // Crisp thin red warning straps (top + sides) + dangling rear hazard flag when comically overloaded!
      if (isComicallyLoaded) {
        const topY = 0.094 + maxTier * 0.036 + 0.024;
        const topSway =
          Math.sin(elapsed * 5.6 + truck.phase + maxTier * 0.35) *
          0.0085 *
          Math.max(0, maxTier - 1);
        const strapH = topY - 0.082;
        const strapMidY = 0.082 + strapH * 0.5;
        for (const sz of [-0.015, -0.145]) {
          // Thin top strap bar across crown
          collectOrientedBoxFaces(
            basis,
            origin,
            rightVec,
            fwdVec,
            topSway * s,
            (topY + 0.004) * s,
            sz * s,
            0.095 * s,
            0.009 * s,
            0.012 * s,
            STRAP_RGB,
            faces
          );
          // Thin left & right vertical tension straps outside the stack
          for (const side of [-1, 1]) {
            collectOrientedBoxFaces(
              basis,
              origin,
              rightVec,
              fwdVec,
              (side * 0.086 + topSway * 0.45) * s,
              strapMidY * s,
              sz * s,
              0.008 * s,
              strapH * 0.86 * s,
              0.011 * s,
              STRAP_RGB,
              faces
            );
          }
        }
        // Little red hazard flag bouncing on the protruding top rear log
        collectOrientedBoxFaces(
          basis,
          origin,
          rightVec,
          fwdVec,
          topSway * s,
          (topY - 0.02) * s,
          -0.295 * s,
          0.012 * s,
          0.055 * s,
          0.042 * s,
          HAZARD_FLAG_RGB,
          faces
        );
      }
    }

    faces.sort((a, b) => b.depth - a.depth);
    for (const f of faces) {
      drawFilledPoly(ctx, f.pts, f.color);
    }
  }

  // --- Main Vanilla 3D Romania Map & Diorama Engine ---
  function initRomania3D(counties, judeteMap) {
    const container = $('romania-3d-canvas');
    const tooltip = $('map3d-tooltip');
    const hintEl = $('map3d-hint');
    const activeBar = $('map3d-active-bar');
    const countyNameEl = $('map3d-county-name');
    const countyMetaEl = $('map3d-county-meta');
    const backBtn = $('btn-back-map');

    // County Future Prediction Card elements
    const forecastCard = $('county-forecast-card');
    const forecastTitleEl = $('forecast3d-title');
    const forecastBadgeEl = $('forecast3d-badge');
    const forecastYearSelect = $('forecast3d-year-select');
    const forecastYearPills = $('forecast3d-year-pills');
    const forecastScenarios = $('forecast3d-scenarios');
    const forecastCountyVolEl = $('forecast3d-county-vol');
    const forecastTreeDeltaEl = $('forecast3d-tree-delta');
    const forecastTruckLoadEl = $('forecast3d-truck-load');
    const forecastNationalValEl = $('forecast3d-national-val');
    const forecastSparklineSvg = $('forecast3d-sparkline');
    const forecastR2El = $('forecast3d-r2');
    const forecastSlopeEl = $('forecast3d-slope');
    const forecastNoteEl = $('forecast3d-note');

    // Forecast state (Eurostat OLS from weball-mol + county calibration)
    const forecastState = {
      history: FALLBACK_EUROSTAT_SERIES,
      model: fitLinearRegression(FALLBACK_EUROSTAT_SERIES),
      sourceLabel: 'Seria Eurostat (snapshot local)',
      year: 2026,
      scenario: 'ols', // 'ols' | 'intens' | 'regenerare'
      directieVolumes: new Map(), // normalized county -> 2026 APV volume m³
      totalDirectieVol: 0,
    };

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(canvas);
    const ctx = canvas.getContext('2d');

    let viewW = Math.max(1, container.clientWidth);
    let viewH = Math.max(1, container.clientHeight);

    function resizeCanvas() {
      viewW = Math.max(1, container.clientWidth);
      viewH = Math.max(1, container.clientHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(viewW * dpr);
      canvas.height = Math.round(viewH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resizeCanvas();

    const countyItems = counties.map((county) => {
      const stats = lookupCountyStats(county.name, judeteMap);
      if (stats?.judet) county.name = stats.judet;
      const reliefProfile = parseReliefProfile(stats);
      const baseRgb = getForestationMapRgb(stats?.indice_relativ ?? 40);
      const code = getCountyCode(county.name);
      const labelPos = findInteriorCenter(county);
      return {
        county,
        stats,
        reliefProfile,
        depth: reliefProfile.depth,
        baseRgb,
        code,
        labelPos,
        currentY: 0,
        targetY: 0,
      };
    });

    const RELIEF_HARVEST_WEIGHT = {
      munte: 1.48,
      deal: 0.96,
      podis: 0.62,
      campie: 0.42,
    };

    const totalWeightedForest = countyItems.reduce((sum, it) => {
      const f = Number(it.stats?.fond_forestier_mii_ha || 100);
      const w = RELIEF_HARVEST_WEIGHT[it.reliefProfile.type] || 1;
      return sum + f * w;
    }, 0);

    function computeCountyForecast(item, year, scenario) {
      const model = forecastState.model;
      const national2026 = model ? model.predict(2026) : 18600000;
      const nationalYear = model ? model.predict(year) : national2026;
      const olsFactor = nationalYear / Math.max(1, national2026);

      const forestMiiHa = Number(item.stats?.fond_forestier_mii_ha || 120);
      const forestHa = Math.max(1000, forestMiiHa * 1000);
      const w = RELIEF_HARVEST_WEIGHT[item.reliefProfile.type] || 1;

      // Prefer live ZebraHack 2026 APV county share when available; otherwise use weighted forest share
      const key = normalizeKey(item.county.name);
      const apiVol = forecastState.directieVolumes.get(key);
      const share =
        apiVol && forecastState.totalDirectieVol > 0
          ? apiVol / forecastState.totalDirectieVol
          : (forestMiiHa * w) / Math.max(1, totalWeightedForest);

      const countyBase2026 = national2026 * share;
      const scenarioMult = scenario === 'intens' ? 1.52 : scenario === 'regenerare' ? 0.32 : 1.0;
      const countyYearVol = countyBase2026 * olsFactor * scenarioMult;

      // Sustainable annual increment (~3.1 m³/ha/year harvestable growth threshold)
      const sustainableVol = Math.max(45000, forestHa * 3.1);
      const pressureRatio = countyYearVol / sustainableVol;
      const yearsDelta = Math.max(0, year - 2026);

      let mode = 'balanced';
      let treeMultiplier = 1.0;
      let logsPerTruck = 4;
      let truckCount = 2;
      let logPileCount = 1;

      if (scenario === 'regenerare' || (scenario === 'ols' && pressureRatio < 0.88)) {
        mode = 'regen';
        const regenStrength = Math.max(0.25, 1.02 - pressureRatio);
        const effYears = yearsDelta + (scenario === 'regenerare' ? 1.8 : 0.7);
        treeMultiplier = Math.min(2.05, 1 + regenStrength * 0.22 * effYears);
        // Forest regenerates -> trucks drive completely EMPTY!
        logsPerTruck = 0;
        truckCount = 1;
        logPileCount = 0;
      } else if (scenario === 'intens' || pressureRatio > 1.06) {
        mode = 'cut';
        const excess = Math.max(0.18, pressureRatio - 0.92);
        const effYears = yearsDelta + (scenario === 'intens' ? 1.5 : 0);
        // Trees decrease clearly as future years progress
        treeMultiplier = Math.max(0.18, 1 - Math.min(0.82, excess * 0.145 * effYears + (effYears > 0 ? 0.08 : 0)));
        // More trees cut -> trucks become progressively MORE loaded (up to comical 21-log stacks!)
        const overloadScore = excess * 6.8 + effYears * (scenario === 'intens' ? 2.4 : 1.9);
        logsPerTruck = Math.max(6, Math.min(21, Math.round(5 + overloadScore)));
        truckCount = logsPerTruck >= 14 ? 5 : logsPerTruck >= 10 ? 4 : 3;
        logPileCount = logsPerTruck >= 14 ? 4 : logsPerTruck >= 9 ? 3 : 2;
      } else {
        mode = 'balanced';
        // Slight shift over time with OLS trend
        const drift = (olsFactor - 1) * (pressureRatio >= 1 ? -1.4 : 1.2);
        treeMultiplier = Math.max(0.75, Math.min(1.25, 1 + drift * (yearsDelta * 0.25)));
        logsPerTruck = yearsDelta === 0 ? 4 : pressureRatio >= 1 ? Math.min(8, 4 + Math.round(yearsDelta * 0.7)) : 2;
        truckCount = 2;
        logPileCount = 1;
      }

      return {
        year,
        scenario,
        mode,
        nationalYear,
        countyYearVol,
        pressureRatio,
        treeMultiplier,
        treePctChange: Math.round((treeMultiplier - 1) * 100),
        logsPerTruck,
        truckCount,
        logPileCount,
      };
    }

    function applyForecastToDiorama(forecast, isInitialSpawn = false) {
      if (!activeDiorama) return;
      const { baseTreeCount, masterTrees, scale, roadCtrl, roadWidth, county, isInWater } = activeDiorama;

      const targetTrees = Math.max(
        3,
        Math.min(masterTrees.length, Math.round(baseTreeCount * forecast.treeMultiplier))
      );
      activeDiorama.targetTreeCount = targetTrees;
      activeDiorama.forecastMode = forecast.mode;

      if (isInitialSpawn) {
        for (let i = 0; i < masterTrees.length; i += 1) {
          masterTrees[i].animScale = i < targetTrees ? 1 : 0;
        }
      }

      // Update cut stumps:
      // - In regeneration mode: 0 stumps!
      // - In cutting mode: every chopped tree from baseTreeCount leaves a real stump at its exact location!
      const stumps = [];
      if (forecast.mode !== 'regen') {
        const cutTreesCount = Math.max(0, baseTreeCount - targetTrees);
        const maxStumps = Math.min(34, cutTreesCount + (forecast.mode === 'cut' ? 3 : 1));
        for (let i = targetTrees; i < Math.min(baseTreeCount, targetTrees + maxStumps); i += 1) {
          const tr = masterTrees[i];
          if (tr) stumps.push({ x: tr.x, y: tr.y, hillY: tr.hillY, scale });
        }
        // Keep baseline stumps if still near 2026 baseline
        if (stumps.length < 2 && activeDiorama.baselineStumps.length) {
          for (const st of activeDiorama.baselineStumps) {
            if (stumps.length >= maxStumps) break;
            stumps.push(st);
          }
        }
      }
      activeDiorama.stumps = stumps;

      // Roadside log piles scale with cutting intensity (0 in regeneration)
      const logPiles = [];
      for (let p = 0; p < forecast.logPileCount; p += 1) {
        const u = (0.14 + p * (0.82 / Math.max(1, forecast.logPileCount))) % 1;
        const pt = sampleClosedCatmullRom(roadCtrl, u);
        const pt2 = sampleClosedCatmullRom(roadCtrl, u + 0.02);
        const tx = pt2.x - pt.x;
        const tz = pt2.z - pt.z;
        const len = Math.hypot(tx, tz) || 1;
        const nx = -tz / len;
        const nz = tx / len;
        const lx = pt.x + nx * roadWidth * 0.92;
        const lz = pt.z + nz * roadWidth * 0.92;
        if (pointInCounty(lx, -lz, county) && !isInWater(lx, -lz)) {
          logPiles.push({ x: lx, z: lz, yaw: Math.atan2(tx, tz), scale });
        }
      }
      activeDiorama.logPiles = logPiles;

      // Update 3D logging trucks smoothly (keep existing trucks' road positions!)
      const desiredTrucks = forecast.truckCount;
      const speedMult = forecast.logsPerTruck >= 14 ? 0.76 : forecast.logsPerTruck === 0 ? 1.15 : 1.0;
      const trucks = activeDiorama.trucks;
      while (trucks.length < desiredTrucks) {
        const idx = trucks.length;
        trucks.push({
          t: (idx / desiredTrucks + 0.17) % 1,
          speed: (0.048 + (idx % 4) * 0.006) * speedMult,
          phase: idx * 2.1,
          scale: scale * 0.95,
          logCount: forecast.logsPerTruck,
          targetLogCount: forecast.logsPerTruck,
          cabRgb: CAB_PALETTE[idx % CAB_PALETTE.length],
          wx: 0,
          wz: 0,
        });
      }
      if (trucks.length > desiredTrucks) {
        trucks.length = desiredTrucks;
      }
      trucks.forEach((tr, idx) => {
        tr.targetLogCount = forecast.logsPerTruck;
        tr.speed = (0.048 + (idx % 4) * 0.006) * speedMult;
      });
    }

    function updateForecastUI(item, isInitialSpawn = false) {
      if (!forecastCard || !item) return;
      const forecast = computeCountyForecast(item, forecastState.year, forecastState.scenario);
      applyForecastToDiorama(forecast, isInitialSpawn);

      forecastCard.hidden = false;
      const countyLabel = formatCountyWithCode(item.county.name);
      forecastTitleEl.textContent = item.county.name.toLowerCase().includes('bucure')
        ? countyLabel
        : `Județul ${countyLabel}`;

      // Sync select & pills
      if (forecastYearSelect) forecastYearSelect.value = String(forecastState.year);
      if (forecastYearPills) {
        forecastYearPills.querySelectorAll('.year-pill').forEach((btn) => {
          btn.classList.toggle('active', Number(btn.dataset.year) === forecastState.year);
        });
      }
      if (forecastScenarios) {
        forecastScenarios.querySelectorAll('.scenario-pill').forEach((btn) => {
          btn.classList.toggle('active', btn.dataset.scenario === forecastState.scenario);
        });
      }

      // Status badge
      forecastBadgeEl.className = 'forecast3d-badge';
      if (forecast.mode === 'regen') {
        forecastBadgeEl.classList.add('is-regen');
        forecastBadgeEl.textContent = 'Regenerare pădure';
      } else if (forecast.mode === 'cut') {
        forecastBadgeEl.classList.add('is-cut');
        forecastBadgeEl.textContent =
          forecast.logsPerTruck >= 14 ? 'Tăieri masive!' : 'Tăieri peste creștere';
      } else {
        forecastBadgeEl.classList.add('is-balanced');
        forecastBadgeEl.textContent = 'Echilibru silvic';
      }

      // Metrics
      forecastCountyVolEl.textContent = `${formatIntRo(forecast.countyYearVol)} m³`;

      const pct = forecast.treePctChange;
      forecastTreeDeltaEl.className = '';
      if (pct > 0) {
        forecastTreeDeltaEl.classList.add('is-regen');
        forecastTreeDeltaEl.textContent = `+${pct}% (${activeDiorama.targetTreeCount} copaci)`;
      } else if (pct < 0) {
        forecastTreeDeltaEl.classList.add('is-cut');
        forecastTreeDeltaEl.textContent = `${pct}% (${activeDiorama.targetTreeCount} copaci)`;
      } else {
        forecastTreeDeltaEl.textContent = `0% (${activeDiorama.targetTreeCount} copaci)`;
      }

      forecastTruckLoadEl.className = '';
      if (forecast.logsPerTruck === 0) {
        forecastTruckLoadEl.classList.add('is-regen');
        forecastTruckLoadEl.textContent = 'Goale (0 bușteni)';
      } else if (forecast.logsPerTruck >= 14) {
        forecastTruckLoadEl.classList.add('is-cut');
        forecastTruckLoadEl.textContent = `Suprapline! (${forecast.logsPerTruck} bușteni)`;
      } else if (forecast.logsPerTruck >= 8) {
        forecastTruckLoadEl.classList.add('is-cut');
        forecastTruckLoadEl.textContent = `Încărcate (${forecast.logsPerTruck} bușteni)`;
      } else {
        forecastTruckLoadEl.textContent = `Normal (${forecast.logsPerTruck} bușteni)`;
      }

      // National OLS sparkline & stats (weball-mol)
      const model = forecastState.model;
      if (model) {
        forecastNationalValEl.textContent = `${formatIntRo(forecast.nationalYear)} m³ (${forecastState.year})`;
        forecastR2El.textContent = `R²: ${formatRoNumber(model.rSquared, 2)}`;
        const sign = model.slope >= 0 ? '+' : '';
        forecastSlopeEl.textContent = `Tendință: ${sign}${formatIntRo(model.slope)} m³/an`;
        renderMiniRegressionSvg(forecastSparklineSvg, forecastState.history, model, forecastState.year);
      }

      if (forecastNoteEl) {
        forecastNoteEl.textContent =
          forecast.mode === 'regen'
            ? `${forecastState.sourceLabel} · Creșterea naturală depășește tăierile: copacii se înmulțesc, iar camioanele circulă goale.`
            : forecast.mode === 'cut'
              ? `${forecastState.sourceLabel} · Tăierile depășesc regenerarea: apar cioate noi și camioanele devin tot mai încărcate.`
              : `${forecastState.sourceLabel} · Recoltare apropiată de echilibru. Schimbă anul sau scenariul pentru comparație.`;
      }
    }

    // Load live Eurostat series (weball-mol) & ZebraHack 2026 per-county APV totals in background
    async function loadLiveForecastData() {
      // 1. Eurostat roundwood removals series (from weball-mol)
      try {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 12000);
        const res = await fetch(EUROSTAT_URL, { signal: ctrl.signal });
        clearTimeout(tid);
        if (res.ok) {
          const parsed = parseEurostatSeries(await res.json());
          const model = fitLinearRegression(parsed);
          if (model) {
            forecastState.history = parsed;
            forecastState.model = model;
            forecastState.sourceLabel = `Eurostat live (${model.firstYear}–${model.lastYear})`;
            if (selectedIdx >= 0) updateForecastUI(countyItems[selectedIdx]);
          }
        }
      } catch (_) {
        // Keep verified fallback Eurostat OLS model silently
      }

      // 2. Live ZebraHack 2026 county APV volume weights (optional enhancement)
      try {
        const res = await fetch(`${ZEBRA_API_URL}/apv-2026/statistici?grupare=directie`, {
          headers: { 'X-App-Key': ZEBRA_APP_KEY },
        });
        if (res.ok) {
          const data = await res.json();
          const groups = data.date || data.grupuri || data.rezultate || [];
          let total = 0;
          for (const g of groups) {
            const label = g.directie?.denumire || g.denumire || g.cheie || g.directie || '';
            const vol = Number(g.volum_mc ?? g.volum ?? 0);
            if (!label || !Number.isFinite(vol) || vol <= 0) continue;
            const cleaned = normalizeKey(String(label).replace(/^(ds|directia\s+silvica)\s+/i, ''));
            if (cleaned) {
              forecastState.directieVolumes.set(cleaned, vol);
              total += vol;
            }
          }
          forecastState.totalDirectieVol = total;
          if (selectedIdx >= 0 && total > 0) updateForecastUI(countyItems[selectedIdx]);
        }
      } catch (_) {
        // Keep judete-data.json weighted share
      }
    }
    loadLiveForecastData();

    // Forecast box interaction listeners
    if (forecastYearSelect) {
      forecastYearSelect.addEventListener('change', () => {
        forecastState.year = Number(forecastYearSelect.value) || 2026;
        if (selectedIdx >= 0) updateForecastUI(countyItems[selectedIdx]);
      });
    }
    if (forecastYearPills) {
      forecastYearPills.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-year]');
        if (!btn) return;
        forecastState.year = Number(btn.dataset.year) || 2026;
        if (selectedIdx >= 0) updateForecastUI(countyItems[selectedIdx]);
      });
    }
    if (forecastScenarios) {
      forecastScenarios.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-scenario]');
        if (!btn) return;
        forecastState.scenario = btn.dataset.scenario || 'ols';
        if (selectedIdx >= 0) updateForecastUI(countyItems[selectedIdx]);
      });
    }

    // Camera state
    function getOverviewCamPos() {
      const aspect = viewW / Math.max(1, viewH);
      const distFactor = aspect < 1.15 ? 1.15 / Math.max(0.55, aspect) : 1;
      return { x: 0, y: 18.8 * distFactor, z: 2.3 * distFactor };
    }

    const overviewLookAt = { x: 0, y: 0, z: 0 };
    const camPos = getOverviewCamPos();
    const targetCamPos = { ...camPos };
    const currentLookAt = { ...overviewLookAt };
    const targetLookAt = { ...overviewLookAt };

    let hoveredIdx = -1;
    let selectedIdx = -1;
    let activeDiorama = null;

    const orbit = {
      yaw: 0.36,
      pitch: 0.6,
      distance: 3.4,
      minDist: 1.4,
      maxDist: 7.5,
    };

    function updateCameraTarget() {
      if (selectedIdx < 0) {
        const ov = getOverviewCamPos();
        targetCamPos.x = ov.x;
        targetCamPos.y = ov.y;
        targetCamPos.z = ov.z;
        targetLookAt.x = 0;
        targetLookAt.y = 0;
        targetLookAt.z = 0;
        return;
      }
      const item = countyItems[selectedIdx];
      const { cx, cy } = item.county;
      const focusY = item.depth + 0.3;
      targetLookAt.x = cx;
      targetLookAt.y = focusY;
      targetLookAt.z = -cy;

      const horiz = Math.cos(orbit.pitch) * orbit.distance;
      targetCamPos.x = cx + Math.sin(orbit.yaw) * horiz;
      targetCamPos.y = focusY + Math.sin(orbit.pitch) * orbit.distance;
      targetCamPos.z = -cy + Math.cos(orbit.yaw) * horiz;
    }

    function updateCountyTargets() {
      countyItems.forEach((item, idx) => {
        if (idx === selectedIdx) item.targetY = 0.28;
        else if (selectedIdx >= 0) item.targetY = idx === hoveredIdx ? 0.05 : -0.02;
        else item.targetY = idx === hoveredIdx ? 0.08 : 0;
      });
    }

    // --- Diorama Data Generator (Relief + Forestation Trees + Logging Trucks) ---
    function buildForestRoadControlPoints(county, center, reliefProfile) {
      const rFactor = reliefProfile.hasMountain ? 0.48 : 0.52;
      const rBase = Math.max(0.14, center.clearance * rFactor);
      const pts = [];
      const count = 8;

      for (let i = 0; i < count; i += 1) {
        const ang = (i / count) * Math.PI * 2;
        const wobble = 0.84 + 0.22 * Math.sin(ang * 2 + 0.7);
        let r = rBase * wobble;
        let px = center.x + Math.cos(ang) * r;
        let py = center.y + Math.sin(ang) * r;
        while (r > 0.06 && !pointInCounty(px, py, county)) {
          r *= 0.8;
          px = center.x + Math.cos(ang) * r;
          py = center.y + Math.sin(ang) * r;
        }
        pts.push({ x: px, z: -py });
      }
      return pts;
    }

    function spawnCountyDiorama(item) {
      const { county, stats, reliefProfile } = item;
      const rand = seededRandom(hashString(county.name) + 29);
      const indice = stats ? Number(stats.indice_relativ) : 45;
      const forestNorm = Math.max(0.04, Math.min(1, indice / 100));

      const center = findInteriorCenter(county);
      const scale = Math.max(0.42, Math.min(1.12, county.radius * 0.5));
      const { minX, maxX, minY, maxY } = county.bounds;

      // 1. Forest Road Loop
      const roadCtrl = buildForestRoadControlPoints(county, center, reliefProfile);
      const roadSamples = [];
      for (let i = 0; i < 64; i += 1) {
        roadSamples.push(sampleClosedCatmullRom(roadCtrl, i / 64));
      }
      const roadWidth = 0.24 * scale;

      const isNearRoad = (mx, my, minClear) => {
        for (const p of roadSamples) {
          if (Math.hypot(mx - p.x, my - -p.z) < minClear) return true;
        }
        return false;
      };

      // 2. Organic Lakes & Water features
      const waterZones = [];
      const targetLakes = reliefProfile.isDeltaOrSea
        ? 4
        : reliefProfile.type === 'campie' || reliefProfile.type === 'podis'
          ? 2
          : reliefProfile.type === 'deal'
            ? 2
            : county.radius > 0.65
              ? 1
              : 0;
      let waterAttempts = 0;
      while (waterZones.length < targetLakes && waterAttempts < 140) {
        waterAttempts += 1;
        const mx = minX + rand() * (maxX - minX);
        const my = minY + rand() * (maxY - minY);
        const wr =
          (reliefProfile.isDeltaOrSea
            ? 0.25
            : reliefProfile.type === 'campie' || reliefProfile.type === 'podis'
              ? 0.19
              : 0.16) *
          scale *
          (0.85 + rand() * 0.4);
        if (!pointInCounty(mx, my, county)) continue;
        if (distToCountyBorder(mx, my, county) < wr * 0.72) continue;
        if (isNearRoad(mx, my, roadWidth * 1.15 + wr * 0.65)) continue;

        let overlapsLake = false;
        for (const w of waterZones) {
          if (Math.hypot(mx - w.x, my - w.y) < (wr + w.r) * 1.15) {
            overlapsLake = true;
            break;
          }
        }
        if (overlapsLake) continue;

        const rot = rand() * Math.PI;
        const stretch = 1.2 + rand() * 0.45;
        const lobeA = 0.08 + rand() * 0.1;
        const lobeB = 0.05 + rand() * 0.07;
        const phaseA = rand() * Math.PI * 2;
        const phaseB = rand() * Math.PI * 2;

        // Place a small cluster of shoreline reeds
        const reeds = [];
        const cosR = Math.cos(rot);
        const sinR = Math.sin(rot);
        const baseAng = rand() * Math.PI * 2;
        for (let rIdx = 0; rIdx < 5; rIdx += 1) {
          const a = baseAng + (rIdx - 2) * 0.18;
          const org = 1 + lobeA * Math.sin(a * 2 + phaseA) + lobeB * Math.cos(a * 3 + phaseB);
          const lx = Math.cos(a) * wr * stretch * org * 1.04;
          const ly = Math.sin(a) * wr * 0.76 * org * 1.04;
          reeds.push({
            x: mx + lx * cosR - ly * sinR,
            y: my + lx * sinR + ly * cosR,
            h: (0.045 + rand() * 0.03) * scale,
            leanX: (rand() - 0.5) * 0.02 * scale,
            leanZ: (rand() - 0.5) * 0.02 * scale,
          });
        }

        waterZones.push({
          x: mx,
          y: my,
          r: wr,
          stretch,
          rot,
          lobeA,
          lobeB,
          phaseA,
          phaseB,
          scale,
          reeds,
        });
      }

      const isInWater = (mx, my, pad = 0.05) => {
        for (const w of waterZones) {
          if (Math.hypot(mx - w.x, my - w.y) < w.r * 1.22 + pad) return true;
        }
        return false;
      };

      // 3. 3D Mountains (only when dominant relief in judete.xlsx is "munte")
      const mountains = [];
      if (reliefProfile.type === 'munte') {
        const targetPeaks = 5;
        let attempts = 0;
        while (mountains.length < targetPeaks && attempts < 180) {
          attempts += 1;
          const mx = minX + rand() * (maxX - minX);
          const my = minY + rand() * (maxY - minY);
          const mr = 0.27 * scale * (0.85 + rand() * 0.42);
          const mh = 0.56 * scale * (0.85 + rand() * 0.42);
          if (!pointInCounty(mx, my, county)) continue;
          if (distToCountyBorder(mx, my, county) < mr * 0.8) continue;
          if (isNearRoad(mx, my, roadWidth * 0.8 + mr * 0.72)) continue;
          if (isInWater(mx, my, mr * 0.7)) continue;

          let overlaps = false;
          for (const m of mountains) {
            if (Math.hypot(mx - m.x, my - m.y) < (mr + m.r) * 0.72) {
              overlaps = true;
              break;
            }
          }
          if (overlaps) continue;

          const subAng = rand() * Math.PI * 2;
          mountains.push({
            x: mx,
            y: my,
            r: mr,
            h: mh,
            rot: rand() * Math.PI,
            subDx: Math.cos(subAng) * mr * 0.55,
            subDz: Math.sin(subAng) * mr * 0.55,
            snow: mountains.length < 3 || rand() < 0.65,
            delay: 0.04 + rand() * 0.18,
          });
        }
      }

      // 4. 3D Rolling Hills (dominant in "deal", broad plateau mounds in "podis", soft low hills in "campie", foothills in "munte")
      const hills = [];
      const hillConfig = {
        munte: { count: 2, baseR: 0.24, baseH: 0.14, stretchX: 1.05, stretchZ: 0.92 },
        deal: { count: 6, baseR: 0.31, baseH: 0.27, stretchX: 1.08, stretchZ: 0.94 },
        podis: { count: 5, baseR: 0.35, baseH: 0.2, stretchX: 1.24, stretchZ: 1.04 },
        campie: { count: 3, baseR: 0.28, baseH: 0.13, stretchX: 1.18, stretchZ: 1.0 },
      }[reliefProfile.type];

      let hillAttempts = 0;
      while (hills.length < hillConfig.count && hillAttempts < 220) {
        hillAttempts += 1;
        const mx = minX + rand() * (maxX - minX);
        const my = minY + rand() * (maxY - minY);
        const hr = hillConfig.baseR * scale * (0.82 + rand() * 0.44);
        const hh = hillConfig.baseH * scale * (0.82 + rand() * 0.38);
        if (!pointInCounty(mx, my, county)) continue;
        if (distToCountyBorder(mx, my, county) < hr * 0.7) continue;
        if (isNearRoad(mx, my, roadWidth * 0.85 + hr * 0.6)) continue;
        if (isInWater(mx, my, hr * 0.68)) continue;

        let tooClose = false;
        for (const m of mountains) {
          if (Math.hypot(mx - m.x, my - m.y) < m.r + hr * 0.55) {
            tooClose = true;
            break;
          }
        }
        for (const h of hills) {
          if (Math.hypot(mx - h.x, my - h.y) < (h.r + hr) * 0.72) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;

        const subAng = rand() * Math.PI * 2;
        hills.push({
          x: mx,
          y: my,
          r: hr,
          h: hh,
          rot: rand() * Math.PI,
          stretchX: hillConfig.stretchX * (0.92 + rand() * 0.2),
          stretchZ: hillConfig.stretchZ * (0.9 + rand() * 0.2),
          subDx: Math.cos(subAng) * hr * 0.52,
          subDz: Math.sin(subAng) * hr * 0.52,
          rgb: HILL_PALETTE[Math.floor(rand() * HILL_PALETTE.length)],
          delay: 0.05 + rand() * 0.2,
        });
      }

      // 5. Agricultural Field Patches (for "campie" and "podis" counties)
      const fields = [];
      if (reliefProfile.type === 'campie' || reliefProfile.type === 'podis') {
        const targetFields = reliefProfile.type === 'campie' ? 4 : 2;
        let attempts = 0;
        while (fields.length < targetFields && attempts < 90) {
          attempts += 1;
          const mx = minX + rand() * (maxX - minX);
          const my = minY + rand() * (maxY - minY);
          const fw = 0.28 * scale * (0.8 + rand() * 0.5);
          const fd = 0.2 * scale * (0.8 + rand() * 0.5);
          if (!pointInCounty(mx, my, county)) continue;
          if (distToCountyBorder(mx, my, county) < Math.max(fw, fd) * 0.75) continue;
          if (isNearRoad(mx, my, roadWidth + Math.max(fw, fd) * 0.55)) continue;
          if (isInWater(mx, my, Math.max(fw, fd) * 0.6)) continue;

          fields.push({
            x: mx,
            y: my,
            w: fw,
            d: fd,
            rot: rand() * Math.PI,
            color: fields.length % 2 === 0 ? '#cfcf85' : '#b7cc7e',
          });
        }
      }

      const sampleHillElevation = (mx, my) => {
        let elev = 0;
        for (const h of hills) {
          const d = Math.hypot(mx - h.x, my - h.y);
          if (d < h.r * 0.9) {
            const norm = d / h.r;
            const y = h.h * Math.sqrt(Math.max(0, 1 - norm * norm));
            if (y > elev) elev = y;
          }
        }
        return elev;
      };

      const isOnMountainCore = (mx, my) => {
        for (const m of mountains) {
          if (Math.hypot(mx - m.x, my - m.y) < m.r * 0.78) return true;
        }
        return false;
      };

      // 6. Master 3D Trees Pool (supports dynamic growth/multiplication & cutting into stumps per forecast year!)
      const baseTreeCount = Math.max(8, Math.round(8 + Math.pow(forestNorm, 0.92) * 74));
      const maxPoolTrees = Math.min(155, Math.max(baseTreeCount + 45, Math.round(baseTreeCount * 2.1)));
      const pineRatio =
        {
          munte: 0.82,
          deal: 0.4,
          podis: 0.25,
          campie: 0.1,
        }[reliefProfile.type] ?? 0.35;

      const masterTrees = [];
      const minTreeGap = (0.088 + (1 - forestNorm) * 0.055) * scale;
      const roadClearance = roadWidth * 0.9;
      const borderMargin = 0.06 * scale;

      let treeAttempts = 0;
      while (masterTrees.length < maxPoolTrees && treeAttempts < maxPoolTrees * 34) {
        treeAttempts += 1;
        const mx = minX + rand() * (maxX - minX);
        const my = minY + rand() * (maxY - minY);
        if (!pointInCounty(mx, my, county)) continue;
        if (distToCountyBorder(mx, my, county) < borderMargin) continue;
        if (isNearRoad(mx, my, roadClearance)) continue;
        if (isInWater(mx, my, 0.04 * scale)) continue;
        if (isOnMountainCore(mx, my)) continue;

        const isRegenSapling = masterTrees.length >= baseTreeCount;
        const gap = isRegenSapling ? minTreeGap * 0.65 : minTreeGap;
        let tooClose = false;
        for (const t of masterTrees) {
          if (Math.hypot(mx - t.x, my - t.y) < gap) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;

        const isPine = rand() < pineRatio;
        masterTrees.push({
          x: mx,
          y: my,
          hillY: sampleHillElevation(mx, my),
          isPine,
          isRegenSapling,
          scale: scale * (isRegenSapling ? 0.72 + rand() * 0.44 : 0.78 + rand() * 0.48),
          rgb: isRegenSapling
            ? SAPLING_PALETTE[Math.floor(rand() * SAPLING_PALETTE.length)]
            : isPine
              ? PINE_PALETTE[Math.floor(rand() * PINE_PALETTE.length)]
              : LEAF_PALETTE[Math.floor(rand() * LEAF_PALETTE.length)],
          delay: 0.05 + rand() * 0.24,
          animScale: 1,
        });
      }

      // 7. Baseline Stumps (used in balanced/reference years)
      const baselineStumps = [];
      const stumpCount = indice >= 65 ? 5 : indice >= 30 ? 3 : 1;
      let stumpAttempts = 0;
      while (baselineStumps.length < stumpCount && stumpAttempts < 80) {
        stumpAttempts += 1;
        const mx = center.x + (rand() - 0.5) * county.radius * 1.1;
        const my = center.y + (rand() - 0.5) * county.radius * 1.1;
        if (!pointInCounty(mx, my, county)) continue;
        if (isNearRoad(mx, my, roadWidth * 0.68)) continue;
        if (isInWater(mx, my) || isOnMountainCore(mx, my)) continue;
        baselineStumps.push({ x: mx, y: my, hillY: sampleHillElevation(mx, my), scale });
      }

      activeDiorama = {
        countyIdx: selectedIdx,
        county,
        scale,
        isInWater,
        roadCtrl,
        roadSamples,
        roadWidth,
        waterZones,
        fields,
        mountains,
        hills,
        baseTreeCount: Math.min(baseTreeCount, masterTrees.length),
        targetTreeCount: Math.min(baseTreeCount, masterTrees.length),
        masterTrees,
        baselineStumps,
        stumps: [...baselineStumps],
        logPiles: [],
        trucks: [],
        forecastMode: 'balanced',
        time: 0,
      };
    }

    function selectCounty(idx) {
      selectedIdx = idx;
      const item = countyItems[idx];

      orbit.yaw = 0.36;
      orbit.pitch = 0.6;
      orbit.distance = Math.max(2.1, Math.min(5.6, item.county.radius * 3.1));
      orbit.minDist = Math.max(1.2, item.county.radius * 1.45);
      orbit.maxDist = Math.max(4.5, item.county.radius * 5.2);

      updateCountyTargets();
      updateCameraTarget();
      spawnCountyDiorama(item);
      updateForecastUI(item, true);

      hintEl.hidden = true;
      activeBar.hidden = false;
      const countyLabel = formatCountyWithCode(item.county.name);
      countyNameEl.textContent = item.county.name.toLowerCase().includes('bucure')
        ? countyLabel
        : `Județul ${countyLabel}`;

      if (countyMetaEl && item.stats) {
        countyMetaEl.textContent = `Relief dominant: ${item.reliefProfile.label} · Împădurire: ${formatRoNumber(
          item.stats.coef_impadurire_pct,
          1
        )}% (indice ${formatRoNumber(item.stats.indice_relativ, 0)}/100) · Fond forestier: ${formatRoNumber(
          item.stats.fond_forestier_mii_ha,
          1
        )} mii ha`;
        countyMetaEl.hidden = false;
      } else if (countyMetaEl) {
        countyMetaEl.hidden = true;
      }

      tooltip.hidden = true;
    }

    function resetToRomaniaMap() {
      if (selectedIdx < 0) return;
      selectedIdx = -1;
      activeDiorama = null;
      updateCountyTargets();
      updateCameraTarget();
      hintEl.hidden = false;
      activeBar.hidden = true;
      if (forecastCard) forecastCard.hidden = true;
    }

    backBtn.addEventListener('click', resetToRomaniaMap);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && selectedIdx >= 0) resetToRomaniaMap();
    });

    // --- Pointer Ray-Plane Picking & 3D Orbit Controls ---
    let currentBasis = buildCameraBasis(camPos, currentLookAt, viewW, viewH, 40);
    let isPointerDown = false;
    let dragMoved = 0;
    let lastX = 0;
    let lastY = 0;

    function pickCountyAt(clientX, clientY) {
      const rect = container.getBoundingClientRect();
      const mx = clientX - rect.left;
      const my = clientY - rect.top;

      // Check elevated selected county first
      if (selectedIdx >= 0) {
        const sel = countyItems[selectedIdx];
        const hitSel = unprojectToPlaneY(currentBasis, mx, my, sel.currentY + sel.depth);
        if (hitSel && pointInCounty(hitSel.x, -hitSel.z, sel.county)) {
          return selectedIdx;
        }
      }

      // Check all counties at their top plane
      for (let i = countyItems.length - 1; i >= 0; i -= 1) {
        const item = countyItems[i];
        const hit = unprojectToPlaneY(currentBasis, mx, my, item.currentY + item.depth);
        if (hit && pointInCounty(hit.x, -hit.z, item.county)) {
          return i;
        }
      }
      return -1;
    }

    container.addEventListener('pointerdown', (e) => {
      isPointerDown = true;
      dragMoved = 0;
      lastX = e.clientX;
      lastY = e.clientY;
      if (selectedIdx >= 0) container.classList.add('is-dragging');
    });

    container.addEventListener('pointermove', (e) => {
      if (isPointerDown && selectedIdx >= 0) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        dragMoved += Math.hypot(dx, dy);
        lastX = e.clientX;
        lastY = e.clientY;

        orbit.yaw -= dx * 0.0075;
        orbit.pitch = Math.max(0.28, Math.min(1.22, orbit.pitch + dy * 0.006));
        updateCameraTarget();
        tooltip.hidden = true;
        return;
      }

      if (isPointerDown) {
        dragMoved += Math.hypot(e.clientX - lastX, e.clientY - lastY);
        lastX = e.clientX;
        lastY = e.clientY;
        return;
      }

      const hitIdx = pickCountyAt(e.clientX, e.clientY);
      if (hitIdx !== hoveredIdx) {
        hoveredIdx = hitIdx;
        updateCountyTargets();
      }

      if (hitIdx >= 0 && hitIdx !== selectedIdx) {
        const rect = container.getBoundingClientRect();
        const hoveredItem = countyItems[hitIdx];
        const pctSuffix = hoveredItem.stats
          ? ` · ${hoveredItem.reliefProfile.label} · ${formatRoNumber(
              hoveredItem.stats.coef_impadurire_pct,
              1
            )}% împădurire`
          : '';
        tooltip.textContent = `${formatCountyWithCode(hoveredItem.county.name)}${pctSuffix}`;
        tooltip.style.left = `${e.clientX - rect.left}px`;
        tooltip.style.top = `${e.clientY - rect.top}px`;
        tooltip.hidden = false;
      } else {
        tooltip.hidden = true;
      }
    });

    container.addEventListener('pointerup', (e) => {
      if (!isPointerDown) return;
      isPointerDown = false;
      container.classList.remove('is-dragging');

      if (dragMoved < 6) {
        const hitIdx = pickCountyAt(e.clientX, e.clientY);
        if (hitIdx >= 0) {
          if (hitIdx !== selectedIdx) selectCounty(hitIdx);
        } else if (selectedIdx >= 0) {
          resetToRomaniaMap();
        }
      }
    });

    container.addEventListener('pointerleave', () => {
      isPointerDown = false;
      container.classList.remove('is-dragging');
      if (hoveredIdx >= 0) {
        hoveredIdx = -1;
        updateCountyTargets();
      }
      tooltip.hidden = true;
    });

    container.addEventListener(
      'wheel',
      (e) => {
        if (selectedIdx < 0) return;
        e.preventDefault();
        orbit.distance = Math.max(
          orbit.minDist,
          Math.min(orbit.maxDist, orbit.distance + e.deltaY * 0.0028)
        );
        updateCameraTarget();
      },
      { passive: false }
    );

    window.addEventListener('resize', () => {
      resizeCanvas();
      if (selectedIdx < 0) updateCameraTarget();
    });

    // --- Render Single County Slab ---
    function drawCountySlab(item, idx, basis) {
      const isSelected = idx === selectedIdx;
      const isHovered = idx === hoveredIdx;
      const yBottom = item.currentY;
      const yTop = item.currentY + item.depth;

      // Determine top & side colors
      let topRgb;
      let sideRgb;
      let borderAlpha = 0.65;

      if (isSelected) {
        if (item.reliefProfile.type === 'munte') {
          topRgb = hexToRgb(0x5a945d);
          sideRgb = hexToRgb(0x6c655c);
        } else if (item.reliefProfile.type === 'deal') {
          topRgb = hexToRgb(0x71a965);
          sideRgb = hexToRgb(0x7f6b53);
        } else if (item.reliefProfile.type === 'podis') {
          topRgb = hexToRgb(0x84b36d);
          sideRgb = hexToRgb(0x8b755a);
        } else {
          topRgb = hexToRgb(0xa8c27b);
          sideRgb = hexToRgb(0x9a8460);
        }
        borderAlpha = 0.92;
      } else if (selectedIdx >= 0) {
        topRgb = lerpRgb(item.baseRgb, hexToRgb(0xe2eae2), 0.52);
        if (isHovered) topRgb = lerpRgb(topRgb, hexToRgb(0x7cc080), 0.45);
        sideRgb = hexToRgb(0xb1bfb2);
        borderAlpha = 0.35;
      } else {
        topRgb = isHovered ? lerpRgb(item.baseRgb, hexToRgb(0x245c43), 0.28) : item.baseRgb;
        sideRgb = item.reliefProfile.hasMountain ? hexToRgb(0x798075) : hexToRgb(0x96ae96);
        borderAlpha = isHovered ? 0.95 : 0.62;
      }

      for (const poly of item.county.polygons) {
        const ring = poly.outer;
        const projBottom = ring.map(([x, y]) => project3D(basis, x, yBottom, -y));
        const projTop = ring.map(([x, y]) => project3D(basis, x, yTop, -y));
        if (projTop.some((p) => !p) || projBottom.some((p) => !p)) continue;

        // Soft drop shadow for elevated selected county
        if (isSelected) {
          const projShadow = ring.map(([x, y]) => project3D(basis, x + 0.08, 0.01, -y + 0.08));
          if (!projShadow.some((p) => !p)) {
            drawFilledPoly(ctx, projShadow, 'rgba(20, 34, 24, 0.22)');
          }
        }

        // Extruded 3D side walls (facing camera)
        const walls = [];
        for (let i = 0, n = ring.length; i < n; i += 1) {
          const j = (i + 1) % n;
          const [x1, y1] = ring[i];
          const [x2, y2] = ring[j];
          // Since ring is CCW in (x, y), outward normal in 2D is (dy, -dx) -> in world (x, -y) is (dy, 0, dx)
          const ex = x2 - x1;
          const ey = y2 - y1;
          const len = Math.hypot(ex, ey) || 1;
          const nx = ey / len;
          const nz = ex / len;

          const midX = (x1 + x2) * 0.5;
          const midZ = -(y1 + y2) * 0.5;
          const toCamX = basis.pos.x - midX;
          const toCamZ = basis.pos.z - midZ;
          if (nx * toCamX + nz * toCamZ <= 0) continue;

          const light = 0.65 + 0.35 * Math.max(0, nx * SUN_DIR.x + nz * SUN_DIR.z);
          const avgDepth = (projTop[i].depth + projTop[j].depth) * 0.5;
          walls.push({
            depth: avgDepth,
            pts: [projBottom[i], projBottom[j], projTop[j], projTop[i]],
            color: shadeRgb(sideRgb, light),
          });
        }
        walls.sort((a, b) => b.depth - a.depth);
        for (const w of walls) {
          drawFilledPoly(ctx, w.pts, w.color);
        }

        // Top face polygon (including holes via evenodd fill rule)
        ctx.beginPath();
        ctx.moveTo(projTop[0].sx, projTop[0].sy);
        for (let i = 1; i < projTop.length; i += 1) {
          ctx.lineTo(projTop[i].sx, projTop[i].sy);
        }
        ctx.closePath();

        for (const hole of poly.holes) {
          const projHole = hole.map(([x, y]) => project3D(basis, x, yTop, -y));
          if (projHole.some((p) => !p)) continue;
          ctx.moveTo(projHole[0].sx, projHole[0].sy);
          for (let i = 1; i < projHole.length; i += 1) {
            ctx.lineTo(projHole[i].sx, projHole[i].sy);
          }
          ctx.closePath();
        }

        ctx.fillStyle = rgbStr(topRgb);
        ctx.fill('evenodd');

        ctx.strokeStyle = `rgba(38, 66, 48, ${borderAlpha})`;
        ctx.lineWidth = isSelected ? 1.5 : 1;
        ctx.stroke();
      }
    }

    // --- Render Active 3D County Diorama ---
    function drawActiveDiorama(basis, dt) {
      if (!activeDiorama || selectedIdx < 0) return;
      const item = countyItems[selectedIdx];
      const baseY = item.currentY + item.depth + 0.008;

      activeDiorama.time += dt;
      const elapsed = activeDiorama.time;

      // 1. Flat agricultural fields on plains
      for (const f of activeDiorama.fields) {
        const hw = f.w * 0.5;
        const hd = f.d * 0.5;
        const cos = Math.cos(f.rot);
        const sin = Math.sin(f.rot);
        const corners = [
          [-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd],
        ].map(([lx, ly]) => {
          const wx = f.x + lx * cos - ly * sin;
          const wy = f.y + lx * sin + ly * cos;
          return project3D(basis, wx, baseY, -wy);
        });
        if (!corners.some((p) => !p)) {
          drawFilledPoly(ctx, corners, f.color);
        }
      }

      // 2. Organic Lakes & Water bodies (with shoreline, depth gradient, shimmer & reeds)
      for (const w of activeDiorama.waterZones) {
        drawLake3D(ctx, basis, w, baseY, elapsed);
      }

      // 3. Winding Forest Road Loop
      const roadProj = activeDiorama.roadSamples
        .map((p) => project3D(basis, p.x, baseY + 0.004, p.z))
        .filter(Boolean);
      if (roadProj.length >= 3) {
        const avgScale =
          roadProj.reduce((s, p) => s + p.scale, 0) / Math.max(1, roadProj.length);
        const pxWidth = Math.max(5, activeDiorama.roadWidth * avgScale * 0.85);

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(roadProj[0].sx, roadProj[0].sy);
        for (let i = 1; i < roadProj.length; i += 1) {
          ctx.lineTo(roadProj[i].sx, roadProj[i].sy);
        }
        ctx.closePath();
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#a88f67';
        ctx.lineWidth = pxWidth + 2.4;
        ctx.stroke();
        ctx.strokeStyle = '#cfb78d';
        ctx.lineWidth = pxWidth;
        ctx.stroke();
        ctx.restore();
      }

      // 4. Depth-sorted 3D objects (hills, mountains, trees, stumps, log piles, logging trucks)
      const drawables = [];

      const popSpring = (delay) => {
        const localT = (elapsed - delay) / 0.38;
        if (localT <= 0) return 0;
        if (localT >= 1) return 1;
        return Math.max(
          0.01,
          1 - Math.pow(1 - localT, 3) * Math.cos(localT * Math.PI * 1.35)
        );
      };

      for (const h of activeDiorama.hills) {
        const p = project3D(basis, h.x, baseY + h.h * 0.22, -h.y);
        if (!p) continue;
        const ps = popSpring(h.delay);
        drawables.push({
          depth: p.depth + 0.02,
          draw: () => drawHill3D(ctx, basis, h, baseY, ps),
        });
      }

      for (const m of activeDiorama.mountains) {
        const p = project3D(basis, m.x, baseY + m.h * 0.25, -m.y);
        if (!p) continue;
        const ps = popSpring(m.delay);
        drawables.push({
          depth: p.depth,
          draw: () => drawMountain3D(ctx, basis, m, baseY, ps),
        });
      }

      const treeSmooth = 1 - Math.exp(-dt * 8.5);
      for (let i = 0; i < activeDiorama.masterTrees.length; i += 1) {
        const t = activeDiorama.masterTrees[i];
        const desired = i < activeDiorama.targetTreeCount ? 1 : 0;
        t.animScale += (desired - t.animScale) * treeSmooth;
        if (t.animScale < 0.025) continue;
        const y0 = baseY + t.hillY;
        const p = project3D(basis, t.x, y0 + 0.08 * t.scale, -t.y);
        if (!p) continue;
        const ps = popSpring(t.delay) * t.animScale;
        drawables.push({
          depth: p.depth,
          draw: () =>
            t.isPine
              ? drawPineTree3D(ctx, basis, t, y0, ps)
              : drawBroadleafTree3D(ctx, basis, t, y0, ps),
        });
      }

      for (const st of activeDiorama.stumps) {
        const y0 = baseY + st.hillY;
        const p = project3D(basis, st.x, y0, -st.y);
        if (!p) continue;
        drawables.push({
          depth: p.depth,
          draw: () => drawStump3D(ctx, basis, st, y0),
        });
      }

      for (const pile of activeDiorama.logPiles) {
        const p = project3D(basis, pile.x, baseY + 0.03, pile.z);
        if (!p) continue;
        drawables.push({
          depth: p.depth,
          draw: () => drawLogPile3D(ctx, basis, pile, baseY),
        });
      }

      for (const truck of activeDiorama.trucks) {
        // Smoothly transition log count on year/scenario changes
        truck.logCount += (truck.targetLogCount - truck.logCount) * Math.min(1, dt * 10);
        truck.t = (truck.t + truck.speed * dt) % 1;
        const pos = sampleClosedCatmullRom(activeDiorama.roadCtrl, truck.t);
        const nextPos = sampleClosedCatmullRom(activeDiorama.roadCtrl, truck.t + 0.015);
        const bobAmp = truck.logCount >= 13 ? 0.0065 : truck.logCount === 0 ? 0.002 : 0.0035;
        const bob = Math.sin(elapsed * 16 + truck.phase) * bobAmp * truck.scale;
        truck.wx = pos.x;
        truck.wz = pos.z;

        const fwdVec = vNorm({ x: nextPos.x - pos.x, y: 0, z: nextPos.z - pos.z });
        const p = project3D(basis, truck.wx, baseY + 0.07 * truck.scale, truck.wz);
        if (!p) continue;
        drawables.push({
          depth: p.depth - 0.02,
          draw: () => drawLoggingTruck3D(ctx, basis, truck, baseY + 0.004 + bob, fwdVec, elapsed),
        });
      }

      // Painter's Algorithm: back-to-front depth sort
      drawables.sort((a, b) => b.depth - a.depth);
      for (const d of drawables) d.draw();
    }

    // --- Main Animation Loop (requestAnimationFrame) ---
    let prevTime = performance.now();

    function frame(now) {
      requestAnimationFrame(frame);
      const dt = Math.min((now - prevTime) / 1000, 0.05);
      prevTime = now;
      const smooth = 1 - Math.exp(-dt * 5.8);

      vLerp(camPos, targetCamPos, smooth);
      vLerp(currentLookAt, targetLookAt, smooth);

      for (const item of countyItems) {
        item.currentY += (item.targetY - item.currentY) * smooth;
      }

      currentBasis = buildCameraBasis(camPos, currentLookAt, viewW, viewH, 40);

      // Clear background
      const bgGrad = ctx.createRadialGradient(
        viewW * 0.5,
        viewH * 0.42,
        20,
        viewW * 0.5,
        viewH * 0.5,
        Math.max(viewW, viewH) * 0.72
      );
      bgGrad.addColorStop(0, '#e9edc9');
      bgGrad.addColorStop(1, '#dad2bc');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, viewW, viewH);

      // Sort counties back-to-front, keeping the selected county last on top
      const order = countyItems.map((item, idx) => {
        const p = project3D(currentBasis, item.county.cx, item.currentY, -item.county.cy);
        return { idx, depth: p ? p.depth : 999 };
      });
      order.sort((a, b) => {
        if (a.idx === selectedIdx) return 1;
        if (b.idx === selectedIdx) return -1;
        return b.depth - a.depth;
      });

      for (const entry of order) {
        drawCountySlab(countyItems[entry.idx], entry.idx, currentBasis);
      }

      // Draw permanent county abbreviations (GJ, BV, SV, CJ, ...) directly inside each county on the 3D map
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      for (const entry of order) {
        const idx = entry.idx;
        if (idx === selectedIdx) continue;
        const item = countyItems[idx];
        if (!item.code) continue;
        const yTop = item.currentY + item.depth + 0.008;
        const p = project3D(currentBasis, item.labelPos.x, yTop, -item.labelPos.y);
        if (!p || p.sx < -20 || p.sy < -20 || p.sx > viewW + 20 || p.sy > viewH + 20) continue;

        const isHovered = idx === hoveredIdx;
        const isSmallCounty = item.code === 'B' || item.county.radius < 0.35;
        const basePx = isSmallCounty ? p.scale * 0.16 : p.scale * 0.2;
        const fontSize = Math.max(10.5, Math.min(isHovered ? 16 : 14, Math.round(basePx)));
        ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`;

        const alpha = selectedIdx >= 0 ? (isHovered ? 0.85 : 0.42) : 1;
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.82 * alpha).toFixed(2)})`;
        ctx.lineWidth = isHovered ? 3.5 : 2.8;
        ctx.strokeText(item.code, p.sx, p.sy);

        ctx.fillStyle = isHovered
          ? `rgba(14, 46, 33, ${alpha.toFixed(2)})`
          : `rgba(22, 54, 40, ${alpha.toFixed(2)})`;
        ctx.fillText(item.code, p.sx, p.sy);
      }
      ctx.restore();

      drawActiveDiorama(currentBasis, dt);
    }

    // Optional URL deep-link (?judet=suceava&an=2030&scenariu=ols|intens|regenerare)
    const params = new URLSearchParams(window.location.search);
    const paramYear = Number(params.get('an'));
    if (paramYear >= 2026 && paramYear <= 2035) forecastState.year = paramYear;
    const paramScen = params.get('scenariu');
    if (['ols', 'intens', 'regenerare'].includes(paramScen)) forecastState.scenario = paramScen;
    const paramJudet = params.get('judet');
    if (paramJudet) {
      const targetKey = normalizeKey(paramJudet);
      const matchIdx = countyItems.findIndex(
        (it) => normalizeKey(it.county.name) === targetKey || normalizeKey(it.county.name).includes(targetKey)
      );
      if (matchIdx >= 0) selectCounty(matchIdx);
    }

    requestAnimationFrame(frame);
  }

  // --- Bootstrap ---
  document.addEventListener('DOMContentLoaded', async () => {

    const loadingEl = $('map3d-loading');
    const [counties, judeteMap] = await Promise.all([loadRomaniaCounties(), loadJudeteStats()]);
    initRomania3D(counties, judeteMap);

    if (loadingEl) loadingEl.hidden = true;
  });
})();
