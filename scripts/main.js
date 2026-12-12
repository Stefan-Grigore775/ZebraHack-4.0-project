(() => {
  'use strict';

  // URL-ul API și cheia echipei vin din configurația comună: js/config.js.
  const { apiUrl: API_BASE, appKey: APP_KEY } = window.ZEBRAHACK_CONFIG;

  const state = {
    appKey:
      new URLSearchParams(window.location.search).get('app_key') ||
      (window.APP_CONFIG && window.APP_CONFIG.appKey) ||
      APP_KEY,
    page: 1,
    cursors: [null],
    nextCursor: null,
    limit: 15,
    filters: {
      fel: '',
      judet: '',
      ocol: '',
    },
    ocoaleByJudet: {},
    charts: {
      volum: null,
      verificabilitate: null,
    },
  };

  const STRAT_LABELS = {
    natura2000: 'Natura 2000',
    'arii-protejate': 'Arii protejate',
    'zonare-parcuri': 'Zonare parcuri',
    'zone-conservare': 'Zone de conservare',
    'paduri-virgine': 'Păduri virgine',
    unesco: 'Situri UNESCO',
  };

  const COUNTY_CODES = {
    alba: 'AB',
    arad: 'AR',
    arges: 'AG',
    bacau: 'BC',
    bihor: 'BH',
    bistritanasaud: 'BN',
    botosani: 'BT',
    braila: 'BR',
    brasov: 'BV',
    bucuresti: 'B',
    buzau: 'BZ',
    calarasi: 'CL',
    carasseverin: 'CS',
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
    satumare: 'SM',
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
    const key = String(name)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');
    return COUNTY_CODES[key] || '';
  }

  function formatCountyWithCode(name) {
    const code = getCountyCode(name);
    return code ? `${name} - ${code}` : name;
  }

  // --- DOM Helpers ---
  const $ = (id) => document.getElementById(id);

  function showBanner(msg) {
    const banner = $('global-banner');
    $('global-banner-text').textContent = msg;
    banner.hidden = false;
  }

  function hideBanner() {
    $('global-banner').hidden = true;
  }

  function formatNumber(n) {
    if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
    return new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 1 }).format(Number(n));
  }

  function formatPercent(pct) {
    if (pct === null || pct === undefined || Number.isNaN(Number(pct))) return '0,0%';
    return `${new Intl.NumberFormat('ro-RO', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(Number(pct))}%`;
  }

  function debounce(fn, wait = 350) {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), wait);
    };
  }

  // --- API Client ---
  async function apiFetch(path, params = {}) {
    if (!state.appKey) {
      throw new Error('Cheia API (APP_KEY) nu este configurată în js/config.js.');
    }

    const url = new URL(`${API_BASE}${path}`);
    Object.entries(params).forEach(([k, v]) => {
      if (v !== '' && v !== null && v !== undefined) {
        url.searchParams.set(k, String(v));
      }
    });

    const res = await fetch(url.toString(), {
      headers: {
        'X-App-Key': state.appKey,
      },
    });

    if (!res.ok) {
      let msg = `Eroare API (${res.status})`;
      try {
        const errData = await res.json();
        if (errData?.eroare?.mesaj) msg = errData.eroare.mesaj;
      } catch (_) {
        // ignore json parse error
      }
      throw new Error(msg);
    }

    return res.json();
  }

  // --- Statistics section links ---
  function initNavigation() {
    $('global-banner-close').addEventListener('click', hideBanner);
    const dropdown = $('page-dropdown');
    const button = $('page-dropdown-btn');
    const links = dropdown.querySelectorAll('.page-dropdown-item');

    function highlightSection() {
      const current = location.hash || '#intro';
      links.forEach((link) => {
        if (link.hash === current) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    }
    function setOpen(open) {
      dropdown.classList.toggle('open', open);
      button.setAttribute('aria-expanded', String(open));
    }
    highlightSection();
    window.addEventListener('hashchange', highlightSection);
    button.addEventListener('click', () => setOpen(!dropdown.classList.contains('open')));
    links.forEach((link) => link.addEventListener('click', () => setOpen(false)));
    dropdown.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
        button.focus();
      }
    });
    dropdown.addEventListener('focusout', (event) => {
      if (!dropdown.contains(event.relatedTarget)) setOpen(false);
    });
    document.addEventListener('click', (event) => {
      if (!dropdown.contains(event.target)) setOpen(false);
    });
  }

  // --- MapLibre GL JS ---
  const LAYER_CONFIG = {
    natura2000: {
      checkbox: 'layer-natura2000',
      color: '#16a34a',
      fillOpacity: 0.22,
      label: 'Natura 2000',
    },
    'zonare-parcuri': {
      checkbox: 'layer-zonare-parcuri',
      color: '#d97706',
      fillOpacity: 0.25,
      label: 'Zonare parcuri',
    },
    'paduri-virgine': {
      checkbox: 'layer-paduri-virgine',
      color: '#7c3aed',
      fillOpacity: 0.3,
      label: 'Păduri virgine',
    },
    unesco: {
      checkbox: 'layer-unesco',
      color: '#0284c7',
      fillOpacity: 0.28,
      label: 'Situri UNESCO',
    },
  };

  // Map is implemented separately; placeholder container is in index.html.

  async function loadOcoaleData() {
    try {
      const res = await fetch('./scripts/ocoale-data.json');
      if (!res.ok) return;
      const data = await res.json();
      state.ocoaleByJudet = data || {};

      const judetSelect = $('filter-judet');
      Object.entries(state.ocoaleByJudet).forEach(([judetName, info]) => {
        const opt = document.createElement('option');
        opt.value = info.directie || judetName;
        opt.dataset.judet = judetName;
        opt.textContent = formatCountyWithCode(judetName);
        judetSelect.appendChild(opt);
      });
    } catch (err) {
      console.warn('Nu s-au putut încărca ocoalele:', err);
    }
  }

  // --- Filters ---
  function updateStatsHeading() {
    const heading = $('stats-heading');
    const judetSelect = $('filter-judet');
    const ocolSelect = $('filter-ocol');
    if (!heading || !judetSelect || !ocolSelect) return;

    const selectedJudetOpt = judetSelect.options[judetSelect.selectedIndex];
    const judetName = judetSelect.value ? selectedJudetOpt?.dataset?.judet || selectedJudetOpt?.textContent || '' : '';

    if (!judetName) {
      heading.textContent = 'Imagine de ansamblu la nivel național';
      return;
    }

    const countyLabel = formatCountyWithCode(judetName);
    const baseTitle = judetName.toLowerCase().includes('bucure')
      ? `Statistici pentru ${countyLabel}`
      : `Statistici pentru județul ${countyLabel}`;

    const selectedOcolOpt = ocolSelect.options[ocolSelect.selectedIndex];
    const ocolLabel = ocolSelect.value ? (selectedOcolOpt?.textContent || '').trim() : '';

    heading.textContent = ocolLabel ? `${baseTitle} (${ocolLabel})` : baseTitle;
  }

  function initFilters() {
    const judetSelect = $('filter-judet');
    const ocolSelect = $('filter-ocol');

    judetSelect.addEventListener('change', () => {
      const selectedOpt = judetSelect.options[judetSelect.selectedIndex];
      const judetName = selectedOpt?.dataset?.judet || '';
      const entry = state.ocoaleByJudet[judetName];
      const ocoale = entry?.ocoale || [];
      ocolSelect.innerHTML = '<option value="">Toate ocoalele</option>';
      ocoale.forEach((ocol) => {
        const opt = document.createElement('option');
        opt.value = ocol.cheie;
        opt.textContent = ocol.label;
        ocolSelect.appendChild(opt);
      });
      ocolSelect.disabled = !judetName || ocoale.length === 0;
      updateStatsHeading();
    });

    ocolSelect.addEventListener('change', updateStatsHeading);

    $('btn-apply-filters').addEventListener('click', () => {
      state.filters.fel = $('filter-fel').value;
      state.filters.judet = judetSelect.value;
      state.filters.ocol = ocolSelect.value;
      state.page = 1;
      state.cursors = [null];
      state.nextCursor = null;
      updateStatsHeading();
      loadStatistics();
      loadApvList();
    });

    $('btn-reset-filters').addEventListener('click', () => {
      $('filter-fel').value = '';
      judetSelect.value = '';
      ocolSelect.innerHTML = '<option value="">Toate ocoalele</option>';
      ocolSelect.disabled = true;
      state.filters = { fel: '', judet: '', ocol: '' };
      state.page = 1;
      state.cursors = [null];
      state.nextCursor = null;
      updateStatsHeading();
      loadStatistics();
      loadApvList();
    });
  }

  // --- National Statistics & Charts ---
  async function loadStatistics() {
    if (!state.appKey) return;
    $('stats-loading').hidden = false;
    $('stats-error').hidden = true;

    try {
      const statsParams = {
        grupare: 'strat_zona',
        fel_taiere: state.filters.fel,
      };
      if (state.filters.ocol) {
        statsParams.ocol = state.filters.ocol;
      } else if (state.filters.judet) {
        statsParams.directie = state.filters.judet;
      }

      const data = await apiFetch('/apv-2026/statistici', statsParams);

      const ac = data.acoperire || {};
      const totalApv = ac.nr_apv ?? 0;
      const localizate = ac.nr_apv_localizate ?? 0;
      const nelocalizate = Math.max(0, totalApv - localizate);
      const volumTotal = ac.volum_mc ?? null;

      $('kpi-total-apv').textContent = formatNumber(totalApv);
      $('kpi-localizate').textContent = formatNumber(localizate);
      $('kpi-nelocalizate').textContent = formatNumber(nelocalizate);
      $('kpi-volum-total').textContent = volumTotal !== null ? `${formatNumber(volumTotal)} m³` : '—';

      const groups = data.date || data.grupuri || data.rezultate || [];
      renderCharts(groups, localizate, nelocalizate);
    } catch (err) {
      $('stats-error').textContent = `Nu s-au putut încărca statisticile: ${err.message}`;
      $('stats-error').hidden = false;
    } finally {
      $('stats-loading').hidden = true;
    }
  }

  // --- Pure Vanilla Canvas 2D Charts (No External Libraries) ---
  function setupCanvas(canvas) {
    const parent = canvas.parentElement;
    const width = Math.max(240, parent ? parent.clientWidth : 400);
    const height = Math.max(200, parent ? parent.clientHeight : 290);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, width, height };
  }

  function drawCanvasTooltip(ctx, width, height, x, y, lines) {
    ctx.save();
    ctx.font = '600 12px Inter, system-ui, sans-serif';
    const padX = 10;
    const padY = 7;
    const lineH = 16;
    const boxW =
      Math.max(...lines.map((l) => ctx.measureText(l).width)) + padX * 2;
    const boxH = lines.length * lineH + padY * 2 - 2;

    let bx = x - boxW / 2;
    let by = y - boxH - 12;
    if (bx < 6) bx = 6;
    if (bx + boxW > width - 6) bx = width - boxW - 6;
    if (by < 6) by = y + 14;
    if (by + boxH > height - 6) by = height - boxH - 6;

    ctx.fillStyle = 'rgba(24, 34, 28, 0.92)';
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 7);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    lines.forEach((line, i) => {
      ctx.fillText(line, bx + padX, by + padY + i * lineH);
    });
    ctx.restore();
  }

  function renderVanillaBarChart(canvas, labels, values) {
    const total = values.reduce((sum, v) => sum + v, 0);
    let hoverIdx = -1;
    let mousePos = { x: 0, y: 0 };
    let barRects = [];

    function draw() {
      const { ctx, width, height } = setupCanvas(canvas);
      ctx.clearRect(0, 0, width, height);

      const pad = { top: 28, right: 14, bottom: 52, left: 56 };
      const plotW = Math.max(40, width - pad.left - pad.right);
      const plotH = Math.max(40, height - pad.top - pad.bottom);
      const maxVal = Math.max(1, ...values);

      // Horizontal grid lines & Y axis ticks
      const ticks = 4;
      ctx.save();
      ctx.font = '500 11px Inter, system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let i = 0; i <= ticks; i += 1) {
        const frac = i / ticks;
        const y = pad.top + plotH * (1 - frac);
        const val = maxVal * frac;

        ctx.strokeStyle = i === 0 ? '#b7c7bb' : '#e6ede7';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(pad.left + plotW, y);
        ctx.stroke();

        ctx.fillStyle = '#4b5b52';
        ctx.fillText(formatNumber(Math.round(val)), pad.left - 8, y);
      }
      ctx.restore();

      // Bars
      const count = Math.max(1, labels.length);
      const slotW = plotW / count;
      const barW = Math.min(54, Math.max(16, slotW * 0.56));
      barRects = [];

      labels.forEach((lbl, idx) => {
        const val = Number(values[idx] || 0);
        const h = (val / maxVal) * plotH;
        const x = pad.left + slotW * idx + (slotW - barW) / 2;
        const y = pad.top + plotH - h;
        const isHover = idx === hoverIdx;

        barRects.push({ x, y, w: barW, h, idx });

        ctx.save();
        ctx.fillStyle = isHover ? '#1b4332' : '#2d6a4f';
        if (h > 0) {
          ctx.beginPath();
          ctx.roundRect(x, y, barW, h, [6, 6, 0, 0]);
          ctx.fill();
        }

        // Percentage label above bar (sum of bars = 100%)
        if (val > 0 && total > 0) {
          const pct = (val / total) * 100;
          ctx.font = '600 11px Inter, system-ui, sans-serif';
          ctx.fillStyle = '#1b4332';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillText(formatPercent(pct), x + barW / 2, y - 5);
        }

        // X-axis label (wrap up to 2 short lines if needed)
        ctx.font = '500 11px Inter, system-ui, sans-serif';
        ctx.fillStyle = '#4b5b52';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        const words = String(lbl).split(' ');
        const midX = x + barW / 2;
        if (words.length > 1 && ctx.measureText(lbl).width > slotW - 4) {
          const split = Math.ceil(words.length / 2);
          ctx.fillText(words.slice(0, split).join(' '), midX, pad.top + plotH + 8);
          ctx.fillText(words.slice(split).join(' '), midX, pad.top + plotH + 22);
        } else {
          ctx.fillText(lbl, midX, pad.top + plotH + 10);
        }
        ctx.restore();
      });

      if (hoverIdx >= 0 && hoverIdx < labels.length) {
        const val = Number(values[hoverIdx] || 0);
        const pct = total > 0 ? (val / total) * 100 : 0;
        drawCanvasTooltip(ctx, width, height, mousePos.x, mousePos.y, [
          labels[hoverIdx],
          `${formatNumber(val)} m³ (${formatPercent(pct)})`,
        ]);
      }
    }

    const onMove = (e) => {
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      mousePos = { x: mx, y: my };
      let found = -1;
      for (const b of barRects) {
        if (mx >= b.x - 4 && mx <= b.x + b.w + 4 && my >= b.y - 16 && my <= b.y + b.h) {
          found = b.idx;
          break;
        }
      }
      if (found !== hoverIdx || found >= 0) {
        hoverIdx = found;
        canvas.style.cursor = found >= 0 ? 'pointer' : 'default';
        draw();
      }
    };

    const onLeave = () => {
      if (hoverIdx !== -1) {
        hoverIdx = -1;
        canvas.style.cursor = 'default';
        draw();
      }
    };

    canvas.addEventListener('mousemove', onMove);
    canvas.addEventListener('mouseleave', onLeave);
    window.addEventListener('resize', draw);
    draw();

    return {
      destroy() {
        canvas.removeEventListener('mousemove', onMove);
        canvas.removeEventListener('mouseleave', onLeave);
        window.removeEventListener('resize', draw);
      },
    };
  }

  function renderVanillaDoughnutChart(canvas, labels, values, colors) {
    const total = values.reduce((sum, v) => sum + v, 0);
    let hoverIdx = -1;
    let mousePos = { x: 0, y: 0 };
    let geom = { cx: 0, cy: 0, outerR: 0, innerR: 0, slices: [] };

    function draw() {
      const { ctx, width, height } = setupCanvas(canvas);
      ctx.clearRect(0, 0, width, height);

      const legendH = 44;
      const cx = width / 2;
      const cy = legendH + (height - legendH) / 2;
      const outerR = Math.max(36, Math.min(width / 2 - 18, (height - legendH) / 2 - 10));
      const innerR = outerR * 0.52;

      // Top legend
      ctx.save();
      ctx.font = '500 11.5px Inter, system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      const legendItems = labels.map((lbl, idx) => {
        const pct = total > 0 ? (values[idx] / total) * 100 : 0;
        const text = `${lbl} (${formatPercent(pct)})`;
        return { text, color: colors[idx], w: ctx.measureText(text).width + 20 };
      });

      const totalLegendW = legendItems.reduce((s, it) => s + it.w + 14, -14);
      if (totalLegendW <= width - 16) {
        let lx = (width - totalLegendW) / 2;
        legendItems.forEach((it) => {
          ctx.fillStyle = it.color;
          ctx.fillRect(lx, 12, 12, 12);
          ctx.fillStyle = '#3c4a42';
          ctx.fillText(it.text, lx + 17, 18);
          lx += it.w + 14;
        });
      } else {
        legendItems.forEach((it, idx) => {
          const lx = Math.max(8, (width - it.w) / 2);
          const ly = 8 + idx * 18;
          ctx.fillStyle = it.color;
          ctx.fillRect(lx, ly, 11, 11);
          ctx.fillStyle = '#3c4a42';
          ctx.fillText(it.text, lx + 16, ly + 6);
        });
      }
      ctx.restore();

      const slices = [];
      let startAngle = -Math.PI / 2;
      values.forEach((val, idx) => {
        const sweep = total > 0 ? (val / total) * Math.PI * 2 : 0;
        const endAngle = startAngle + sweep;
        const isHover = idx === hoverIdx;
        const rOut = isHover ? outerR + 4 : outerR;

        slices.push({ startAngle, endAngle, idx });

        if (sweep > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, rOut, startAngle, endAngle);
          ctx.arc(cx, cy, innerR, endAngle, startAngle, true);
          ctx.closePath();
          ctx.fillStyle = colors[idx];
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.stroke();

          if (sweep >= 0.22) {
            const pct = (val / total) * 100;
            const mid = (startAngle + endAngle) / 2;
            const midR = (innerR + rOut) / 2;
            ctx.font = '700 13px Inter, system-ui, sans-serif';
            ctx.fillStyle = '#ffffff';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
            ctx.shadowBlur = 3;
            ctx.fillText(
              formatPercent(pct),
              cx + Math.cos(mid) * midR,
              cy + Math.sin(mid) * midR
            );
          }
          ctx.restore();
        }
        startAngle = endAngle;
      });

      geom = { cx, cy, outerR, innerR, slices };

      if (hoverIdx >= 0 && hoverIdx < labels.length) {
        const val = Number(values[hoverIdx] || 0);
        const pct = total > 0 ? (val / total) * 100 : 0;
        drawCanvasTooltip(ctx, width, height, mousePos.x, mousePos.y, [
          `${labels[hoverIdx]}: ${formatNumber(val)} (${formatPercent(pct)})`,
        ]);
      }
    }

    const onMove = (e) => {
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      mousePos = { x: mx, y: my };

      const dx = mx - geom.cx;
      const dy = my - geom.cy;
      const dist = Math.hypot(dx, dy);
      let found = -1;

      if (dist >= geom.innerR && dist <= geom.outerR + 6) {
        let ang = Math.atan2(dy, dx);
        if (ang < -Math.PI / 2) ang += Math.PI * 2;
        for (const s of geom.slices) {
          if (ang >= s.startAngle && ang <= s.endAngle) {
            found = s.idx;
            break;
          }
        }
      }

      if (found !== hoverIdx || found >= 0) {
        hoverIdx = found;
        canvas.style.cursor = found >= 0 ? 'pointer' : 'default';
        draw();
      }
    };

    const onLeave = () => {
      if (hoverIdx !== -1) {
        hoverIdx = -1;
        canvas.style.cursor = 'default';
        draw();
      }
    };

    canvas.addEventListener('mousemove', onMove);
    canvas.addEventListener('mouseleave', onLeave);
    window.addEventListener('resize', draw);
    draw();

    return {
      destroy() {
        canvas.removeEventListener('mousemove', onMove);
        canvas.removeEventListener('mouseleave', onLeave);
        window.removeEventListener('resize', draw);
      },
    };
  }

  function renderCharts(groups, localizate, nelocalizate) {
    const labels = groups.map(
      (g) => STRAT_LABELS[g.strat_zona] || g.strat_zona || g.zona || g.categorie || 'Necunoscut'
    );
    const volumes = groups.map((g) => Number(g.volum_in_zona_mc ?? g.volum_mc ?? g.volum ?? 0));
    const barLabels = labels.length
      ? labels
      : ['Natura 2000', 'Zonare parcuri', 'Păduri virgine', 'UNESCO'];
    const barData = volumes.length ? volumes : [0, 0, 0, 0];

    if (state.charts.volum) state.charts.volum.destroy();
    state.charts.volum = renderVanillaBarChart($('chart-volum-zone'), barLabels, barData);

    const donutData = [localizate, nelocalizate];
    const donutBaseLabels = [
      'Localizate exact (păduri stat)',
      'Doar ocol silvic (neverificabile)',
    ];

    if (state.charts.verificabilitate) state.charts.verificabilitate.destroy();
    state.charts.verificabilitate = renderVanillaDoughnutChart(
      $('chart-verificabilitate'),
      donutBaseLabels,
      donutData,
      ['#40916c', '#d97706']
    );
  }

  // --- APV List ---
  async function loadApvList() {
    if (!state.appKey) return;
    $('list-loading').hidden = false;
    $('list-error').hidden = true;
    $('list-empty').hidden = true;

    try {
      const currentCursor = state.cursors[state.page - 1] || null;
      const params = {
        limita: state.limit,
        cursor: currentCursor,
        fel_taiere: state.filters.fel,
      };
      // If a specific ocol is chosen, filter by ocol key directly (works for both stat & privat).
      // Otherwise filter by directie (județ).
      if (state.filters.ocol) {
        params.ocol = state.filters.ocol;
      } else if (state.filters.judet) {
        params.directie = state.filters.judet;
      }

      const data = await apiFetch('/apv-2026', params);
      const items = data.date || data.items || data.rezultate || (Array.isArray(data) ? data : []);
      state.nextCursor = data.pagina?.urmator || null;
      const total = data.pagina?.total;

      const tbody = $('apv-table-body');
      tbody.innerHTML = '';

      if (items.length === 0) {
        $('list-empty').hidden = false;
      } else {
        items.forEach((apv) => {
          const id = apv.apv_id || apv.id || apv.nr_apv;
          const ocolName = apv.ocol?.denumire || apv.ocol_silvic || (typeof apv.ocol === 'string' ? apv.ocol : '—');
          const felLabel = apv.fel_taiere?.eticheta || apv.fel_taiere?.grupa?.eticheta || (typeof apv.fel_taiere === 'string' ? apv.fel_taiere : '—');
          const straturi = Array.isArray(apv.zone_protejate?.straturi) ? apv.zone_protejate.straturi : [];
          const pct = apv.zone_protejate?.procent;
          const zoneHtml = straturi.length
            ? straturi
                .map((s) => `<span class="zone-pill">${STRAT_LABELS[s] || s}${pct != null ? ` (${formatNumber(pct)}%)` : ''}</span>`)
                .join('')
            : apv.localizare === 'ua'
              ? '<span class="zone-pill safe">Fără suprapunere</span>'
              : '<span class="zone-pill">Nelocalizat (nivel ocol)</span>';

          const tr = document.createElement('tr');
          tr.innerHTML = `
            <td><strong>${id}</strong></td>
            <td>${ocolName}</td>
            <td>${felLabel}</td>
            <td>${formatNumber(apv.volum_mc ?? apv.volum)}</td>
            <td>${zoneHtml}</td>
            <td><button type="button" class="btn btn-secondary btn-sm">Vezi fișa</button></td>
          `;
          tr.querySelector('button').addEventListener('click', () => openApvDrawer(id));
          tbody.appendChild(tr);
        });
      }

      $('page-indicator').textContent =
        total !== undefined ? `Pagina ${state.page} (${formatNumber(total)} rezultate)` : `Pagina ${state.page}`;
      $('btn-prev-page').disabled = state.page <= 1;
      $('btn-next-page').disabled = !state.nextCursor;
    } catch (err) {
      $('list-error').textContent = `Eroare la încărcarea listei: ${err.message}`;
      $('list-error').hidden = false;
    } finally {
      $('list-loading').hidden = true;
    }
  }

  // --- APV Detail Drawer ---
  async function openApvDrawer(id) {
    const drawer = $('apv-drawer');
    drawer.hidden = false;
    $('drawer-title').textContent = `APV ${id}`;
    $('drawer-loading').hidden = false;
    $('drawer-error').hidden = true;
    $('drawer-content').hidden = true;

    try {
      const apv = await apiFetch(`/apv-2026/${encodeURIComponent(id)}`);
      const ocolName = apv.ocol?.denumire || '—';
      const directieName = apv.directie?.denumire || 'Ocol privat / fără direcție';
      const felLabel = apv.fel_taiere?.eticheta || apv.fel_taiere?.grupa?.eticheta || '—';
      const propTip = apv.proprietar?.tip || '—';

      $('drawer-meta').innerHTML = `
        <div class="detail-item"><span>Ocol silvic</span><strong>${ocolName}</strong></div>
        <div class="detail-item"><span>Direcție / Județ</span><strong>${directieName}</strong></div>
        <div class="detail-item"><span>Fel tăiere</span><strong>${felLabel}</strong></div>
        <div class="detail-item"><span>Natura produsului</span><strong>${apv.natura_produs || '—'}</strong></div>
        <div class="detail-item"><span>Volum / Suprafață</span><strong>${formatNumber(apv.volum_mc)} m³ · ${formatNumber(apv.suprafata_ha)} ha</strong></div>
        <div class="detail-item"><span>Proprietar / Stare</span><strong>${propTip} · ${apv.stare || '—'}</strong></div>
      `;

      const intersectii = Array.isArray(apv.intersectii) ? apv.intersectii : [];
      const reguliGenerale = Array.isArray(apv.restrictii?.reguli) ? apv.restrictii.reguli : [];

      if (intersectii.length > 0) {
        $('drawer-zones').innerHTML = intersectii
          .map(
            (z) => `
            <div class="zone-card">
              <h4>${z.denumire || z.cod || 'Zonă protejată'} (${z.strat?.eticheta || z.tip || '—'})</h4>
              <p><strong>Suprafață afectată:</strong> ${z.procent != null ? `${formatNumber(z.procent)}%` : '—'}${z.suprafata_ha != null ? ` (${formatNumber(z.suprafata_ha)} ha)` : ''}</p>
              <p><strong>Reguli / Restricții:</strong> ${z.restrictie?.text || 'Consultați planul de management.'}</p>
            </div>
          `
          )
          .join('');
      } else if (reguliGenerale.length > 0) {
        $('drawer-zones').innerHTML = reguliGenerale
          .map(
            (r) => `
            <div class="zone-card">
              <h4>${STRAT_LABELS[r.strat] || r.strat || 'Restricție'}</h4>
              <p>${r.text || ''}</p>
            </div>
          `
          )
          .join('');
      } else if (apv.localizare !== 'ua') {
        $('drawer-zones').innerHTML =
          '<p>Acest APV este localizat doar la nivel de ocol silvic (fără contur UA), deci suprapunerea exactă cu zonele protejate nu poate fi determinată.</p>';
      } else {
        $('drawer-zones').innerHTML = '<p>Acest APV nu atinge zone protejate cunoscute.</p>';
      }

      const species = Array.isArray(apv.specii) ? apv.specii : [];
      $('drawer-species').innerHTML = species.length
        ? `<ul>${species
            .map(
              (s) =>
                `<li><strong>${s.specie || s.nume || s}</strong>${s.volum_marcat_mc != null ? ` — ${formatNumber(s.volum_marcat_mc)} m³` : ''}${s.nr_arbori != null ? ` (${formatNumber(s.nr_arbori)} arbori)` : ''}</li>`
            )
            .join('')}</ul>`
        : '<p>Nu există date despre specii pentru acest APV.</p>';

      const centerBtn = $('btn-center-apv');
      if (centerBtn) {
        if (apv.localizare === 'ua') {
          centerBtn.hidden = false;
          centerBtn.onclick = () => {
            $('apv-drawer').hidden = true;
            const mapSection = $('harta');
            if (mapSection) mapSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
            const frame = $('interactive-map-frame');
            if (frame && frame.contentWindow) {
              frame.contentWindow.postMessage({ type: 'focus-apv', apvId: id }, '*');
            }
          };
        } else {
          centerBtn.hidden = true;
          centerBtn.onclick = null;
        }
      }

      $('drawer-content').hidden = false;
    } catch (err) {
      $('drawer-error').textContent = `Nu s-a putut încărca fișa APV: ${err.message}`;
      $('drawer-error').hidden = false;
    } finally {
      $('drawer-loading').hidden = true;
    }
  }

  function initDrawer() {
    $('drawer-close').addEventListener('click', () => { $('apv-drawer').hidden = true; });
    $('drawer-backdrop').addEventListener('click', () => { $('apv-drawer').hidden = true; });
  }

  function initPagination() {
    $('btn-prev-page').addEventListener('click', () => {
      if (state.page > 1) {
        state.page -= 1;
        loadApvList();
      }
    });
    $('btn-next-page').addEventListener('click', () => {
      if (state.nextCursor) {
        state.cursors[state.page] = state.nextCursor;
        state.page += 1;
        loadApvList();
      }
    });
    $('btn-refresh-stats').addEventListener('click', loadStatistics);
  }

  function loadAllData() {
    loadStatistics();
    loadApvList();
  }

  function initMapEmbedControls() {
    const shell = $('map-embed-shell');
    const fsBtn = $('btn-map-fullscreen');
    if (!shell) return;

    const toggleMapFullscreen = () => {
      if (document.fullscreenElement === shell) {
        document.exitFullscreen().catch(() => {});
        return;
      }
      if (shell.classList.contains('is-fullscreen')) {
        shell.classList.remove('is-fullscreen');
        document.body.style.overflow = '';
        if (fsBtn) fsBtn.textContent = 'Ecran complet';
        return;
      }
      if (shell.requestFullscreen) {
        shell.requestFullscreen().catch(() => {
          shell.classList.add('is-fullscreen');
          document.body.style.overflow = 'hidden';
          if (fsBtn) fsBtn.textContent = 'Ieși din ecran complet';
        });
      } else {
        shell.classList.add('is-fullscreen');
        document.body.style.overflow = 'hidden';
        if (fsBtn) fsBtn.textContent = 'Ieși din ecran complet';
      }
    };

    if (fsBtn) fsBtn.addEventListener('click', toggleMapFullscreen);

    document.addEventListener('fullscreenchange', () => {
      if (fsBtn) {
        fsBtn.textContent =
          document.fullscreenElement === shell ? 'Ieși din ecran complet' : 'Ecran complet';
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && shell.classList.contains('is-fullscreen')) {
        shell.classList.remove('is-fullscreen');
        document.body.style.overflow = '';
        if (fsBtn) fsBtn.textContent = 'Ecran complet';
      }
    });

    window.addEventListener('message', (event) => {
      if (event.data && event.data.type === 'map-toggle-fullscreen') {
        toggleMapFullscreen();
      }
    });
  }

  // --- Bootstrap ---
  document.addEventListener('DOMContentLoaded', () => {
    initNavigation();
    initMapEmbedControls();
    loadOcoaleData();
    initFilters();
    initDrawer();
    initPagination();

    if (state.appKey) {
      loadStatistics();
      loadApvList();
    }
  });
})();
