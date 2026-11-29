
(() => {
  'use strict';

  const W = 960, H = 640;
  const $ = id => document.getElementById(id);
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (REDUCED) $('fadeChk').checked = false;

  /* Kuratierte Schweizer Entwicklungs-Orte mit starkem, dokumentiertem Wandel von oben */
  const SPOTS = [
    {
      id: 'sulzer',
      short: 'Winterthur · Sulzer-Areal',
      title: 'Winterthur – Sulzer-Areal & Lokstadt',
      lat: 47.4980, lon: 8.7185, z: 16,
      desc: 'Vom weitläufigen Maschinenbau-Fabrikgelände westlich des Bahnhofs zum neuen Stadtquartier mit Wohnbauten, Hochschulen und erhaltenen Industriehallen.'
    },
    {
      id: 'flughafen',
      short: 'Flughafen Zürich-Kloten',
      title: 'Flughafen Zürich-Kloten',
      lat: 47.4582, lon: 8.5555, z: 14,
      desc: 'Vom offenen Riedland bei Kloten zum heutigen Landesflughafen mit Pistenkreuz, Terminals und Autobahnanschluss.'
    },
    {
      id: 'zuerich-west',
      short: 'Zürich-West',
      title: 'Zürich-West & Escher-Wyss',
      lat: 47.3905, lon: 8.5175, z: 16,
      desc: 'Vom Industrie- und Gleisgebiet zwischen Limmat und Bahnlinie zum dicht bebauten Wohn-, Kultur- und Dienstleistungsquartier.'
    },
    {
      id: 'rheinhafen',
      short: 'Basel · Rheinhafen',
      title: 'Basel – Rheinhafen Kleinhüningen',
      lat: 47.5805, lon: 7.5855, z: 15,
      desc: 'Vom Dorf an der Wiesemündung zum internationalen Rheinhafen mit Hafenbecken, Silos und Dreiländereck.'
    },
    {
      id: 'dixence',
      short: 'Grande Dixence',
      title: 'Grande Dixence & Lac des Dix (VS)',
      lat: 46.0740, lon: 7.4025, z: 14,
      desc: 'Im Walliser Val d’Hérémence entsteht ab den 1950er-Jahren mit der neuen Staumauer der grösste Stausee der Schweiz.'
    },
    {
      id: 'grindelwald',
      short: 'Grindelwaldgletscher',
      title: 'Unterer Grindelwaldgletscher (BE)',
      lat: 46.5920, lon: 8.0595, z: 14,
      desc: 'Der Rückzug der Gletscherzunge oberhalb von Grindelwald wird über die Jahrzehnte aus der Vogelperspektive unmittelbar sichtbar.'
    },
    {
      id: 'aletsch',
      short: 'Aletschgletscher',
      title: 'Grosser Aletschgletscher – Gletscherzunge (VS)',
      lat: 46.4040, lon: 8.0050, z: 14,
      desc: 'Am unteren Ende des längsten Alpengletschers weicht das Eis sichtbar zurück und legt die Felsschlucht der Massa frei.'
    },
    {
      id: 'wankdorf',
      short: 'Bern · Wankdorf',
      title: 'Bern – Wankdorf & Autobahnkreuz',
      lat: 46.9648, lon: 7.4660, z: 15,
      desc: 'Vom offenen Landwirtschafts- und Exerziergebiet am Stadtrand zum Verkehrsknoten mit Autobahnverzweigung, Stadion und Stadtquartier.'
    }
  ];

  const LAYER_MAX_Z = {
    'ch.swisstopo.zeitreihen': 16,
    'ch.swisstopo.swissimage-product': 18,
    'ch.swisstopo.pixelkarte-farbe': 18,
    'ch.swisstopo.swissimage': 19
  };

  /* Zustand */
  const st = {
    spotId: 'sulzer',
    title: SPOTS[0].title,
    desc: SPOTS[0].desc,
    lat: SPOTS[0].lat,
    lon: SPOTS[0].lon,
    z: SPOTS[0].z,
    mode: 'luft',       /* 'luft' | 'karte' | 'cmp' */
    cmpBase: 'luft',    /* welche Epochenliste für Vorher/Jetzt geladen ist */
    density: 'key',     /* 'key' | 'all' */
    speedMs: 950,       /* Verweildauer pro Epoche in ms */
    frames: [],         /* [{year, label, epoch, sub, layer, ts, fmt, cv, ready}] */
    pos: 0,             /* Fliesskomma-Index 0..(frames.length-1) */
    playing: false,
    recording: false,
    wipeFrac: 0.5,
    cmpL: 0,
    cmpR: 0,
    dragDx: 0,
    dragDy: 0,
    loadSeq: 0,
    lastTick: 0,
    rafId: 0
  };

  /* Koordinaten & Kartenmathematik (WGS84 <-> LV95 & WebMercator EPSG:3857) */
  function toLV95(lon, lat){
    const p = (lat * 3600 - 169028.66) / 10000, l = (lon * 3600 - 26782.5) / 10000;
    return [
      2600072.37 + 211455.93*l - 10938.51*l*p - 0.36*l*p*p - 44.54*l*l*l,
      1200147.07 + 308807.95*p + 3745.25*l*l + 76.63*p*p - 194.56*l*l*p + 119.79*p*p*p
    ];
  }
  function latLonToWorld(lat, lon, z){
    const scale = 256 * Math.pow(2, z);
    const s = Math.sin(lat * Math.PI / 180);
    return [
      ((lon + 180) / 360) * scale,
      (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * scale
    ];
  }
  function worldToLatLon(wx, wy, z){
    const scale = 256 * Math.pow(2, z);
    const lon = (wx / scale) * 360 - 180;
    const n = Math.PI - 2 * Math.PI * (wy / scale);
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return [lat, lon];
  }
  function metersPerPixel(lat, z){
    return (156543.03392 * Math.cos(lat * Math.PI / 180)) / Math.pow(2, z);
  }
  function epochName(y){
    if (y < 1870) return 'Dufour-Epoche';
    if (y <= 1914) return 'Gründerzeit & Eisenbahn';
    if (y <= 1945) return 'Zwischenkriegszeit';
    if (y <= 1973) return 'Nachkriegsboom';
    if (y <= 1999) return 'Spätes 20. Jahrhundert';
    if (y <= 2019) return '21. Jahrhundert';
    return 'Gegenwart';
  }

  /* Gleichmässige Auswahl von Schlüsselepochen nach Jahresabstand (behält ersten & letzten Stand) */
  function pickKeyEpochs(list, target = 11){
    if (list.length <= target) return list;
    const out = [list[0]];
    const firstY = list[0].year, lastY = list[list.length - 1].year;
    const used = new Set([0, list.length - 1]);
    for (let k = 1; k < target - 1; k++) {
      const wantY = firstY + (lastY - firstY) * (k / (target - 1));
      let bestI = -1, bestD = Infinity;
      for (let i = 1; i < list.length - 1; i++) {
        if (used.has(i)) continue;
        const d = Math.abs(list[i].year - wantY);
        if (d < bestD) { bestD = d; bestI = i; }
      }
      if (bestI >= 0) { used.add(bestI); out.push(list[bestI]); }
    }
    out.push(list[list.length - 1]);
    return out.sort((a, b) => a.year - b.year);
  }

  /* Verfügbare Epochen für den aktuellen Bereich von swisstopo abfragen */
  async function fetchEpochList(kind){
    const [E, N] = toLV95(st.lon, st.lat);
    const half = Math.max(400, Math.round(metersPerPixel(st.lat, st.z) * W * 0.45));
    const env = `${(E - half).toFixed(0)},${(N - half).toFixed(0)},${(E + half).toFixed(0)},${(N + half).toFixed(0)}`;

    if (kind === 'luft') {
      const u = `https://api3.geo.admin.ch/rest/services/all/MapServer/identify?geometry=${E.toFixed(0)},${N.toFixed(0)}&geometryType=esriGeometryPoint&sr=2056`
        + `&layers=all:ch.swisstopo.swissimage-product.metadata&tolerance=1&mapExtent=${env}&imageDisplay=800,600,96&returnGeometry=false`;
      const res = await fetch(u);
      const j = await res.json();
      const byYear = new Map();
      for (const r of (j.results || [])) {
        const a = r.attributes || {};
        const fy = Number(a.flightyear), bg = Number(a.bgdi_flugjahr);
        if (!Number.isFinite(fy) || !Number.isFinite(bg)) continue;
        const prev = byYear.get(fy);
        if (!prev || bg < prev.bg) {
          byYear.set(fy, {
            year: fy,
            bg,
            mode: a.colormode === 'BW' ? 'SW' : (a.colormode === 'RGB' ? 'Farbe' : ''),
            gsd: typeof a.gsd === 'string' ? a.gsd : ''
          });
        }
      }
      let items = [...byYear.values()].sort((a, b) => a.year - b.year).map(it => {
        const ts = it.bg > 2025 ? 'current' : (it.bg === 1928 ? '1927' : String(it.bg));
        const det = [it.mode, it.gsd].filter(Boolean).join(' · ');
        return {
          year: it.year,
          label: String(it.year),
          epoch: epochName(it.year),
          sub: 'Luftbild' + (det ? ' (' + det + ')' : ''),
          color: it.mode, gsd: it.gsd,
          layer: 'ch.swisstopo.swissimage-product',
          ts,
          fmt: 'jpeg'
        };
      });
      if (!items.length) return [];
      if (st.density === 'key') items = pickKeyEpochs(items, 11);
      /* Sicherstellen, dass ganz am Schluss der aktuellste SWISSIMAGE-Stand verfügbar ist */
      const last = items[items.length - 1];
      if (last && last.year < 2024) {
        items.push({
          year: 2025, label: 'Heute', epoch: 'Gegenwart', sub: 'Aktuelles Luftbild · SWISSIMAGE',
          layer: 'ch.swisstopo.swissimage', ts: 'current', fmt: 'jpeg'
        });
      }
      return items;
    }

    /* Karten-Epochen: ch.swisstopo.zeitreihen/releases + Landeskarte heute (+ optional Luftbild heute) */
    let raw = [];
    try {
      const u = `https://api3.geo.admin.ch/rest/services/all/MapServer/ch.swisstopo.zeitreihen/releases?imageDisplay=800,600,96&mapExtent=${env}&geometry=${E.toFixed(0)},${N.toFixed(0)}&geometryType=esriGeometryPoint&sr=2056`;
      const j = await (await fetch(u)).json();
      raw = (j.results || []).filter(s => /^\d{8}$/.test(s));
    } catch (e) {}
    const fallback = !raw.length;
    if (!raw.length) raw = ['18601231','18801231','19001231','19201231','19451231','19601231','19781231','19921231','20061231','20181231'];

    let items = raw.map(ts => {
      const y = Number(ts.slice(0, 4));
      const src = y < 1870 ? 'Dufourkarte' : (y <= 1945 ? 'Siegfriedkarte' : 'Landeskarte');
      return {
        year: y, label: String(y), epoch: epochName(y), sub: src + ' · Zeitreihe',
        layer: 'ch.swisstopo.zeitreihen', ts, fmt: 'png', fallback
      };
    });
    if (st.density === 'key') items = pickKeyEpochs(items, 10);
    items.push({
      year: 2025, label: 'Heute', epoch: 'Gegenwart', sub: 'Aktuelle Landeskarte',
      layer: 'ch.swisstopo.pixelkarte-farbe', ts: 'current', fmt: 'jpeg'
    });
    if ($('endAerial').checked) {
      items.push({
        year: 2026, label: 'Heute', epoch: 'Gegenwart · Luftbild', sub: 'Aktuelles Luftbild · SWISSIMAGE',
        layer: 'ch.swisstopo.swissimage', ts: 'current', fmt: 'jpeg'
      });
    }
    return items;
  }

  /* Ein einzelnes Epochen-Bild (960×640) aus WMTS-Kacheln zusammensetzen (mit Parallelitätsgrenze & Retry) */
  const imgCache = new Map();
  let activeTiles = 0;
  const tileQueue = [];
  function runTileSlot(fn){
    return new Promise(res => {
      const start = () => {
        activeTiles++;
        fn().finally(() => {
          activeTiles--;
          if (tileQueue.length) tileQueue.shift()();
        }).then(res);
      };
      if (activeTiles < 8) start(); else tileQueue.push(start);
    });
  }
  function fetchImgOnce(url){
    return new Promise(res => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => res(im.naturalWidth > 0 ? im : null);
      im.onerror = () => res(null);
      im.src = url;
    });
  }
  function loadTile(url){
    if (imgCache.has(url)) return imgCache.get(url);
    const p = runTileSlot(async () => {
      let im = await fetchImgOnce(url);
      if (!im) {
        await new Promise(r => setTimeout(r, 350));
        im = await fetchImgOnce(url);
      }
      if (!im) imgCache.delete(url);
      return im;
    });
    if (imgCache.size > 900) imgCache.clear();
    imgCache.set(url, p);
    return p;
  }

  async function renderFrameCanvas(fr){
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    g.fillStyle = '#dcd6c8';
    g.fillRect(0, 0, W, H);

    const maxZ = LAYER_MAX_Z[fr.layer] || 18;
    const tz = Math.min(st.z, maxZ);
    const zScale = Math.pow(2, st.z - tz);
    const tilePx = 256 * zScale;
    const [cx, cy] = latLonToWorld(st.lat, st.lon, st.z);
    const left = cx - W / 2, top = cy - H / 2;
    const x0 = Math.floor(left / tilePx), x1 = Math.floor((left + W - 1) / tilePx);
    const y0 = Math.floor(top / tilePx), y1 = Math.floor((top + H - 1) / tilePx);

    const jobs = [];
    for (let tx = x0; tx <= x1; tx++) {
      for (let ty = y0; ty <= y1; ty++) {
        const u = `https://wmts.geo.admin.ch/1.0.0/${fr.layer}/default/${fr.ts}/3857/${tz}/${tx}/${ty}.${fr.fmt}`;
        jobs.push(loadTile(u).then(im => ({im, dx: tx * tilePx - left, dy: ty * tilePx - top})));
      }
    }
    const tiles = await Promise.all(jobs);
    for (const t of tiles) {
      if (t.im) g.drawImage(t.im, Math.round(t.dx), Math.round(t.dy), Math.ceil(tilePx), Math.ceil(tilePx));
    }
    fr.cv = cv;
    fr.ready = true;
    return cv;
  }

  /* Massstabsbalken berechnen */
  function scaleBar(){
    const mpp = metersPerPixel(st.lat, st.z);
    const steps = [50, 100, 200, 250, 500, 1000, 2000, 5000];
    let meters = 500;
    for (const s of steps) {
      const px = s / mpp;
      if (px >= 72 && px <= 155) { meters = s; break; }
    }
    return {px: Math.round(meters / mpp), label: meters >= 1000 ? (meters / 1000) + ' km' : meters + ' m'};
  }

  /* Haupt-Canvas zeichnen (Zeitraffer mit optionalem Crossfade ODER Vorher/Jetzt-Wischvergleich) */
  const stageCv = $('stage'), ctx = stageCv.getContext('2d');

  function drawOverlay(g, fr, alphaFr){
    /* Optionaler Fokus-Rahmen für den Kernbereich */
    if ($('focusChk').checked) {
      const mx = 74, my = 54, rw = W - 2 * mx, rh = H - 2 * my;
      g.save();
      g.fillStyle = 'rgba(14,16,20,0.22)';
      g.fillRect(0, 0, W, my);
      g.fillRect(0, H - my, W, my);
      g.fillRect(0, my, mx, rh);
      g.fillRect(W - mx, my, mx, rh);
      g.strokeStyle = 'rgba(255,255,255,0.72)';
      g.lineWidth = 1.5;
      g.strokeRect(mx + 0.5, my + 0.5, rw - 1, rh - 1);
      /* Ecken-Markierungen wie auf einem Luftbild-Messrahmen */
      const c = 14;
      g.strokeStyle = '#ffffff';
      g.lineWidth = 2.5;
      for (const [x, y, sx, sy] of [[mx,my,1,1],[mx+rw,my,-1,1],[mx,my+rh,1,-1],[mx+rw,my+rh,-1,-1]]) {
        g.beginPath(); g.moveTo(x, y + sy * c); g.lineTo(x, y); g.lineTo(x + sx * c, y); g.stroke();
      }
      g.restore();
    }

    /* Jahr & Epochen-Badge (oben links im Zeitraffer-Modus; im Vergleichsmodus links & rechts) */
    if (st.mode === 'cmp') {
      const fl = st.frames[st.cmpL], frR = st.frames[st.cmpR];
      if (fl) drawBadge(g, 16, 16, 'Vorher · ' + fl.label, fl.sub, '#1f5fa8');
      if (frR) drawBadgeRight(g, W - 16, 16, 'Nachher · ' + frR.label, frR.sub, '#9a4a2c');
    } else if (fr) {
      g.save();
      const padX = 16, padY = 14;
      g.font = '800 44px Archivo, system-ui, sans-serif';
      const yrTxt = fr.label;
      const yrW = g.measureText(yrTxt).width;
      g.font = '600 13px Archivo, system-ui, sans-serif';
      const subTxt = fr.epoch + ' · ' + fr.sub;
      const subW = g.measureText(subTxt).width;
      const bw = Math.max(yrW, subW) + 32, bh = 74;
      roundRect(g, padX, padY, bw, bh, 10);
      g.fillStyle = 'rgba(18,20,24,0.80)';
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.18)';
      g.lineWidth = 1;
      g.stroke();
      g.fillStyle = '#ffffff';
      g.font = '800 40px Archivo, system-ui, sans-serif';
      g.fillText(yrTxt, padX + 16, padY + 42);
      g.fillStyle = '#e5dfd4';
      g.font = '600 13px Archivo, system-ui, sans-serif';
      g.fillText(subTxt, padX + 16, padY + 62);
      g.restore();
    }

    /* Massstabsbalken & Nordpfeil (unten links) */
    const sb = scaleBar();
    g.save();
    const sx = 18, sy = H - 22;
    roundRect(g, sx - 8, sy - 24, sb.px + 52, 32, 7);
    g.fillStyle = 'rgba(18,20,24,0.72)';
    g.fill();
    g.fillStyle = '#ffffff';
    g.fillRect(sx, sy - 6, sb.px, 3);
    g.fillRect(sx, sy - 10, 2, 7);
    g.fillRect(sx + sb.px - 2, sy - 10, 2, 7);
    g.font = '700 12px Archivo, system-ui, sans-serif';
    g.fillText(sb.label, sx, sy - 12);
    /* Nordpfeil */
    const nx = sx + sb.px + 22, ny = sy - 9;
    g.beginPath(); g.moveTo(nx, ny - 10); g.lineTo(nx + 5, ny + 4); g.lineTo(nx, ny + 1); g.lineTo(nx - 5, ny + 4); g.closePath();
    g.fill();
    g.font = '800 10px Archivo, system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText('N', nx, ny + 13);
    g.restore();

    /* Quellenangabe (unten rechts) */
    g.save();
    const attr = '© swisstopo · ' + st.title;
    g.font = '600 12px Archivo, system-ui, sans-serif';
    const aw = g.measureText(attr).width + 18;
    roundRect(g, W - aw - 14, H - 34, aw, 22, 6);
    g.fillStyle = 'rgba(18,20,24,0.68)';
    g.fill();
    g.fillStyle = '#f2efe8';
    g.fillText(attr, W - aw - 5, H - 19);
    g.restore();
  }

  function drawBadge(g, x, y, title, sub, accent){
    g.save();
    g.font = '800 17px Archivo, system-ui, sans-serif';
    const w1 = g.measureText(title).width;
    g.font = '600 12px Archivo, system-ui, sans-serif';
    const w2 = g.measureText(sub).width;
    const bw = Math.max(w1, w2) + 28;
    roundRect(g, x, y, bw, 48, 8);
    g.fillStyle = 'rgba(18,20,24,0.82)'; g.fill();
    g.fillStyle = accent; g.fillRect(x, y + 6, 4, 36);
    g.fillStyle = '#fff'; g.font = '800 17px Archivo, system-ui, sans-serif'; g.fillText(title, x + 14, y + 23);
    g.fillStyle = '#dcd6c8'; g.font = '600 12px Archivo, system-ui, sans-serif'; g.fillText(sub, x + 14, y + 40);
    g.restore();
  }
  function drawBadgeRight(g, rightX, y, title, sub, accent){
    g.save();
    g.font = '800 17px Archivo, system-ui, sans-serif';
    const w1 = g.measureText(title).width;
    g.font = '600 12px Archivo, system-ui, sans-serif';
    const w2 = g.measureText(sub).width;
    const bw = Math.max(w1, w2) + 28;
    const x = Math.max(16, rightX - bw);
    roundRect(g, x, y, bw, 48, 8);
    g.fillStyle = 'rgba(18,20,24,0.82)'; g.fill();
    g.fillStyle = accent; g.fillRect(x + bw - 4, y + 6, 4, 36);
    g.fillStyle = '#fff'; g.font = '800 17px Archivo, system-ui, sans-serif'; g.fillText(title, x + 12, y + 23);
    g.fillStyle = '#dcd6c8'; g.font = '600 12px Archivo, system-ui, sans-serif'; g.fillText(sub, x + 12, y + 40);
    g.restore();
  }
  function roundRect(g, x, y, w, h, r){
    g.beginPath();
    g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  /* Zeitachsen-Mathematik: st.pos liegt immer in [0..1] (echte Kalenderjahre oder gleichmässig pro Aufnahme) */
  function frameToPos(idx){
    const n = st.frames.length;
    if (n <= 1) return 0;
    const i = Math.max(0, Math.min(n - 1, idx));
    if (!$('realTimeChk').checked) return i / (n - 1);
    const t0 = st.frames[0].t, t1 = st.frames[n - 1].t;
    return t1 > t0 ? (st.frames[i].t - t0) / (t1 - t0) : i / (n - 1);
  }
  function posToState(p){
    const n = st.frames.length;
    if (n <= 1) return {i0: 0, i1: 0, alpha: 0, active: 0};
    const clamped = Math.max(0, Math.min(1, p));
    if (clamped >= 0.9999) return {i0: n - 1, i1: n - 1, alpha: 0, active: n - 1};
    let i0 = 0;
    for (let i = 0; i < n - 1; i++) {
      if (clamped >= frameToPos(i)) i0 = i; else break;
    }
    const i1 = Math.min(n - 1, i0 + 1);
    const p0 = frameToPos(i0), p1 = frameToPos(i1);
    const u = p1 > p0 ? Math.max(0, Math.min(1, (clamped - p0) / (p1 - p0))) : 0;
    if (!$('fadeChk').checked) return {i0, i1, alpha: 0, active: i0};
    const gapY = st.frames[i1].t - st.frames[i0].t;
    const hold = ($('realTimeChk').checked && gapY > 3) ? 0.5 : 0.15;
    const alpha = Math.max(0, Math.min(1, (u - hold) / (1 - hold)));
    return {i0, i1, alpha, active: alpha >= 0.5 ? i1 : i0};
  }
  function totalPlayMs(){
    return Math.max(2000, (st.frames.length - 1) * st.speedMs);
  }

  function drawStage(){
    ctx.fillStyle = '#dcd6c8';
    ctx.fillRect(0, 0, W, H);
    if (!st.frames.length) return;

    if (st.mode === 'cmp') {
      const fl = st.frames[st.cmpL], fr = st.frames[st.cmpR];
      const splitX = Math.round(W * st.wipeFrac);
      if (fl && fl.ready) {
        ctx.save(); ctx.beginPath(); ctx.rect(0, 0, splitX, H); ctx.clip();
        ctx.drawImage(fl.cv, st.dragDx, st.dragDy);
        ctx.restore();
      }
      if (fr && fr.ready) {
        ctx.save(); ctx.beginPath(); ctx.rect(splitX, 0, W - splitX, H); ctx.clip();
        ctx.drawImage(fr.cv, st.dragDx, st.dragDy);
        ctx.restore();
      }
      drawOverlay(ctx, null, 0);
      return;
    }

    const {i0, i1, alpha, active} = posToState(st.pos);
    const f0 = st.frames[i0], f1 = st.frames[i1];

    if (f0 && f0.ready) {
      ctx.drawImage(f0.cv, st.dragDx, st.dragDy);
    }
    if (alpha > 0.005 && f1 && f1.ready && i1 !== i0) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(f1.cv, st.dragDx, st.dragDy);
      ctx.restore();
    }
    st.activeIdx = active;
    drawOverlay(ctx, st.frames[active] || f0, alpha);
    highlightActive(active);
  }

  function highlightActive(idx){
    $('dotTrack').querySelectorAll('button').forEach(b => b.classList.toggle('on', Number(b.dataset.i) === idx));
    $('ticks').querySelectorAll('button').forEach(b => b.classList.toggle('on', Number(b.dataset.i) === idx));
    $('strip').querySelectorAll('.thumb').forEach(t => t.classList.toggle('active', Number(t.dataset.i) === idx));
  }

  /* Epochen-Zeitachse (Markierungspunkt je echte Aufnahme + überlappungsfreie Jahresmarken) */
  function buildTimeline(){
    const n = st.frames.length;
    const scr = $('scrubber');
    scr.min = 0; scr.max = 1; scr.value = st.pos;

    const dt = $('dotTrack'); dt.textContent = '';
    const tk = $('ticks'); tk.textContent = '';
    if (!n) return;

    /* Jeder echte Bildflug / Kartenstand als anklickbarer Punkt auf der Zeitachse */
    for (let i = 0; i < n; i++) {
      const fr = st.frames[i];
      const pct = frameToPos(i) * 100;
      const d = document.createElement('button');
      d.type = 'button'; d.dataset.i = i;
      d.style.left = pct.toFixed(3) + '%';
      d.title = `${fr.label} · ${fr.sub}`;
      d.setAttribute('aria-label', `${fr.label} (${fr.sub})`);
      d.addEventListener('click', () => { pause(); st.pos = frameToPos(i); scr.value = st.pos; drawStage(); });
      dt.appendChild(d);
    }

    /* Jahresmarken darunter: Start, Ende und dazwischen nur Marken mit genug Abstand (kein Überlappen) */
    const placed = [];
    const addTick = (idx, cls = '') => {
      const pct = frameToPos(idx) * 100;
      if (placed.some(p => Math.abs(p - pct) < 11)) return false;
      placed.push(pct);
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.i = idx; b.textContent = st.frames[idx].label;
      if (cls) b.className = cls;
      b.style.left = pct.toFixed(3) + '%';
      b.addEventListener('click', () => { pause(); st.pos = frameToPos(idx); scr.value = st.pos; drawStage(); });
      tk.appendChild(b);
      return true;
    };
    addTick(0, 'first');
    if (n > 1) addTick(n - 1, 'last');
    for (const target of [0.18, 0.34, 0.50, 0.66, 0.82]) {
      let best = -1, bestD = Infinity;
      for (let i = 1; i < n - 1; i++) {
        const d = Math.abs(frameToPos(i) - target);
        if (d < bestD) { bestD = d; best = i; }
      }
      if (best > 0) addTick(best);
    }

    /* Vergleichs-Dropdowns füllen */
    const fillSel = (sel, val) => {
      sel.textContent = '';
      st.frames.forEach((fr, i) => {
        const o = document.createElement('option');
        o.value = i; o.textContent = `${fr.label} – ${fr.sub}`;
        sel.appendChild(o);
      });
      sel.value = Math.max(0, Math.min(n - 1, val));
    };
    st.cmpL = 0;
    st.cmpR = Math.max(0, n - 1);
    fillSel($('cmpLeft'), st.cmpL);
    fillSel($('cmpRight'), st.cmpR);
  }

  function buildStrip(){
    const box = $('strip'); box.textContent = '';
    const n = st.frames.length;
    if (!n) return;
    const count = Math.min(5, n);
    const idxs = [];
    for (let k = 0; k < count; k++) {
      const idx = count === 1 ? 0 : Math.round(k * (n - 1) / (count - 1));
      if (!idxs.includes(idx)) idxs.push(idx);
    }
    for (const idx of idxs) {
      const fr = st.frames[idx];
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'thumb'; btn.dataset.i = idx;
      const cv = document.createElement('canvas'); cv.width = 240; cv.height = 160;
      const cap = document.createElement('div'); cap.className = 'tc';
      const b = document.createElement('b'); b.textContent = fr.label;
      const sm = document.createElement('small'); sm.textContent = fr.epoch;
      cap.append(b, sm);
      btn.append(cv, cap);
      btn.addEventListener('click', () => {
        if (st.mode === 'cmp') setMode(st.cmpBase, false);
        pause();
        st.pos = frameToPos(idx);
        $('scrubber').value = st.pos;
        drawStage();
      });
      box.appendChild(btn);
      fr.thumbCv = cv;
      if (fr.ready) cv.getContext('2d').drawImage(fr.cv, 0, 0, 240, 160);
    }
  }

  /* Epoche aus dem Link (?e=<jahr>): wird einmal nach dem ersten Laden angesprungen */
  let wantYear = NaN;
  function frameYear(){
    const fr = st.mode === 'cmp' ? st.frames[st.cmpL] : st.frames[posToState(st.pos).active];
    return fr ? Number(fr.year) : NaN;
  }
  function jumpToYear(y){
    let bi = -1, bd = Infinity;
    st.frames.forEach((fr, i) => { const d = Math.abs(Number(fr.year) - y); if (d < bd) { bd = d; bi = i; } });
    if (bi < 0) return false;
    if (st.mode === 'cmp') { st.cmpL = Math.min(bi, Math.max(0, st.cmpR - 1)); $('cmpLeft').value = st.cmpL; }
    else { st.pos = frameToPos(bi); $('scrubber').value = st.pos; }
    return true;
  }

  /* Haupt-Laderoutine für den aktuellen Ausschnitt */
  async function loadArea(autoPlay){
    const seq = ++st.loadSeq;
    pause();
    const kind = st.mode === 'cmp' ? st.cmpBase : st.mode;
    $('loadFill').style.width = '6%';
    $('status').textContent = 'Frage verfügbare swisstopo-Epochen für diesen Bereich ab …';
    updatePlaceMeta();
    updateLinks();

    let list = [];
    try {
      list = await fetchEpochList(kind);
    } catch (e) {
      if (seq !== st.loadSeq) return;
      $('status').textContent = 'Abruf bei swisstopo fehlgeschlagen – bitte Internetverbindung prüfen.';
      $('loadFill').style.width = '0%';
      return;
    }
    if (seq !== st.loadSeq) return;
    if (!list.length) {
      st.frames = [];
      ctx.fillStyle = '#dcd6c8'; ctx.fillRect(0, 0, W, H);
      $('strip').textContent = '';
      $('dotTrack').textContent = '';
      $('ticks').textContent = '';
      $('loadFill').style.width = '0%';
      $('status').textContent = 'Für diesen Ausschnitt liegen bei swisstopo keine Luftbilder vor – wählen Sie einen Ort in der Schweiz oder wechseln Sie auf «Karten».';
      return;
    }

    st.frames = list.map((it, i) => ({...it, t: it.year, cv: null, ready: false, thumbCv: null}));
    for (let i = 1; i < st.frames.length; i++) {
      const fr = st.frames[i], prev = st.frames[i - 1].t;
      if (fr.epoch === 'Gegenwart · Luftbild') fr.t = Math.max(fr.t, prev + 4);
      else if (fr.t <= prev) fr.t = prev + 1;
    }
    st.pos = 0;
    buildTimeline();
    buildStrip();
    updatePlaceMeta();
    if (Number.isFinite(wantYear)) { if (jumpToYear(wantYear)) autoPlay = false; wantYear = NaN; }

    /* Zuerst angefragten Stand (falls ?e=), dann ersten und letzten Stand laden */
    const order = [];
    const wantIdx = st.mode === 'cmp' ? st.cmpL : posToState(st.pos).active;
    if (st.frames.length > 0 && wantIdx >= 0 && wantIdx < st.frames.length) order.push(wantIdx);
    if (st.frames.length > 0 && !order.includes(0)) order.push(0);
    if (st.frames.length > 1 && !order.includes(st.frames.length - 1)) order.push(st.frames.length - 1);
    for (let i = 1; i < st.frames.length - 1; i++) if (!order.includes(i)) order.push(i);

    let done = 0;
    const total = order.length;
    const kindLbl = kind === 'luft' ? 'echte Bildflüge' : 'echte Kartenstände';
    const gapHint = kind === 'luft' ? 'dazwischen keine Aufnahme' : 'dazwischen keine Neuausgabe';
    /* Parallel in 3er-Gruppen laden: schnell und schonend für swisstopo */
    let cursor = 0;
    async function worker(){
      while (cursor < order.length) {
        if (seq !== st.loadSeq) return;
        const idx = order[cursor++];
        const fr = st.frames[idx];
        await renderFrameCanvas(fr);
        if (seq !== st.loadSeq) return;
        if (fr.thumbCv) fr.thumbCv.getContext('2d').drawImage(fr.cv, 0, 0, 240, 160);
        done++;
        $('loadFill').style.width = Math.round((done / total) * 100) + '%';
        $('status').textContent = done < total
          ? `Lade Epochen … ${done} / ${total} (${fr.label})`
          : `${total} ${kindLbl} bereit (${st.frames[0].label} bis ${st.frames[total - 1].label}; ${gapHint}). ${st.mode === 'cmp' ? 'Trennlinie nach links oder rechts ziehen.' : 'Leertaste startet/pausiert, Punkte auf der Achse wählen einzelne Jahre.'}`;
        if (idx === 0 || idx === st.frames.length - 1 || posToState(st.pos).i0 === idx || (st.mode === 'cmp' && idx === st.cmpL)) drawStage();
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    if (seq !== st.loadSeq) return;
    drawStage();
    setTimeout(() => { if (seq === st.loadSeq) $('loadFill').style.width = '0%'; }, 600);
    if (autoPlay && !REDUCED && st.mode !== 'cmp' && st.frames.length > 1) play();
  }

  function updatePlaceMeta(){
    $('placeTitle').textContent = st.title;
    $('placeDesc').textContent = st.desc;
    const ss = st.storyRef && st.storyRef.id === st.spotId ? st.storyRef.story : null;
    $('placeSrc').hidden = !(ss && ss.url);
    if (ss && ss.url) $('placeSrcLink').href = ss.url;
    const widthKm = (metersPerPixel(st.lat, st.z) * W / 1000).toFixed(1).replace('.', ',');
    const span = st.frames.length ? `${st.frames[0].label} – ${st.frames[st.frames.length - 1].label} (${st.frames.length} Stände)` : 'wird ermittelt …';
    $('placeMeta').textContent = '';
    const [E, N] = toLV95(st.lon, st.lat).map(Math.round);
    for (const txt of [`Ausschnitt: ca. ${widthKm} km breit`, span, `Mitte LV95: E ${E}, N ${N}`]) {
      const s = document.createElement('span'); s.textContent = txt;
      $('placeMeta').appendChild(s);
    }
    /* Mitte in Landeskoordinaten kopieren, z. B. für Bildlegende oder GIS (Näherungsformel swisstopo) */
    const share = matchMedia('(pointer:coarse)').matches && !!navigator.share;
    const cb = document.createElement('button'); cb.type = 'button'; cb.textContent = share ? 'Koordinaten teilen' : 'Koordinaten kopieren';
    cb.style.cssText = 'font:600 13px Archivo,sans-serif;color:inherit;background:none;border:0;padding:0;min-height:28px;cursor:pointer;text-decoration:underline';
    cb.addEventListener('click', async () => {
      const t = `${E}, ${N}`;
      /* Handy: System-Teilen (Nachricht, Mail, Notizen), sonst Zwischenablage */
      if (share) {
        try { await navigator.share({title: 'Zeitraffer von oben – ' + st.title, text: `${st.title}: Mitte LV95 E ${E}, N ${N}`}); return; }
        catch (e) { if (e && e.name === 'AbortError') return; }
      }
      try { await navigator.clipboard.writeText(t); cb.textContent = 'Kopiert: ' + t; }
      catch (e) { window.prompt('Mitte des Ausschnitts, LV95 (E, N):', t); }
    });
    $('placeMeta').appendChild(cb);
  }

  /* Wiedergabe-Schleife */
  function stepLoop(now){
    if (!st.playing) return;
    const dt = st.lastTick ? Math.min(120, now - st.lastTick) : 16;
    st.lastTick = now;
    if (st.frames.length <= 1) { pause(); return; }

    const nextPos = st.pos + dt / totalPlayMs();
    if (nextPos >= 1) {
      st.pos = 1;
      $('scrubber').value = 1;
      drawStage();
      if (st.recording) { pause(); return; }
      /* Am Schluss kurz auf «Heute» stehen bleiben, dann von vorn */
      st.playing = false;
      setTimeout(() => {
        if ($('playBtn').dataset.want === '1') {
          st.pos = 0; st.playing = true; st.lastTick = 0;
          st.rafId = requestAnimationFrame(stepLoop);
        }
      }, 1500);
      return;
    }
    st.pos = nextPos;
    $('scrubber').value = st.pos;
    drawStage();
    st.rafId = requestAnimationFrame(stepLoop);
  }
  function play(){
    if (st.frames.length < 2) return;
    if (st.mode === 'cmp') setMode(st.cmpBase, false);
    if (st.pos >= 0.995) st.pos = 0;
    st.playing = true;
    st.lastTick = 0;
    $('playBtn').textContent = '❚❚ Pause';
    $('playBtn').dataset.want = '1';
    st.rafId = requestAnimationFrame(stepLoop);
  }
  function pause(){
    st.playing = false;
    cancelAnimationFrame(st.rafId);
    $('playBtn').textContent = '▶ Abspielen';
    $('playBtn').dataset.want = '0';
  }

  /* Modus wechseln */
  function setMode(m, reload = true){
    const prevBase = st.cmpBase;
    if (m === 'luft' || m === 'karte') st.cmpBase = m;
    st.mode = m;
    $('mLuft').setAttribute('aria-pressed', m === 'luft');
    $('mKarte').setAttribute('aria-pressed', m === 'karte');
    $('mCmp').setAttribute('aria-pressed', m === 'cmp');
    $('cmpSrcLuft').setAttribute('aria-pressed', st.cmpBase === 'luft');
    $('cmpSrcKarte').setAttribute('aria-pressed', st.cmpBase === 'karte');
    $('cmpGrp').hidden = m !== 'cmp';
    $('todayWrap').hidden = !(m === 'karte' || (m === 'cmp' && st.cmpBase === 'karte'));
    $('playerBox').hidden = m === 'cmp';
    $('wipeHandle').hidden = m !== 'cmp';
    stageCv.classList.toggle('wipe-mode', m === 'cmp');
    updateWipePos();
    updateLinks();
    if (m === 'cmp') {
      pause();
      if (st.frames.length) drawStage(); else if (reload) loadArea(false);
    } else if (reload && (prevBase !== m || !st.frames.length)) {
      loadArea(true);
    } else {
      drawStage();
    }
  }

  /* Vorher/Jetzt-Trennlinie */
  function updateWipePos(){
    const pct = Math.round(st.wipeFrac * 100);
    $('wipeHandle').style.left = (st.wipeFrac * 100) + '%';
    $('wipeHandle').setAttribute('aria-valuenow', pct);
  }
  function setWipeFromClientX(clientX){
    const r = $('viewport').getBoundingClientRect();
    st.wipeFrac = Math.max(0.05, Math.min(0.95, (clientX - r.left) / r.width));
    updateWipePos();
    drawStage();
  }
  $('wipeHandle').addEventListener('pointerdown', e => {
    e.stopPropagation();
    $('wipeHandle').setPointerCapture(e.pointerId);
    const mv = ev => setWipeFromClientX(ev.clientX);
    const up = () => $('wipeHandle').removeEventListener('pointermove', mv);
    $('wipeHandle').addEventListener('pointermove', mv);
    $('wipeHandle').addEventListener('pointerup', up, {once: true});
  });
  $('wipeHandle').addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') { st.wipeFrac = Math.max(0.05, st.wipeFrac - 0.04); updateWipePos(); drawStage(); e.preventDefault(); }
    if (e.key === 'ArrowRight') { st.wipeFrac = Math.min(0.95, st.wipeFrac + 0.04); updateWipePos(); drawStage(); e.preventDefault(); }
  });

  /* Canvas ziehen: im Vergleichsmodus Wischlinie, im Zeitraffer Ausschnitt verschieben */
  stageCv.addEventListener('pointerdown', e => {
    if (st.mode === 'cmp') {
      stageCv.setPointerCapture(e.pointerId);
      setWipeFromClientX(e.clientX);
      const mv = ev => setWipeFromClientX(ev.clientX);
      const up = () => stageCv.removeEventListener('pointermove', mv);
      stageCv.addEventListener('pointermove', mv);
      stageCv.addEventListener('pointerup', up, {once: true});
      return;
    }
    const r = stageCv.getBoundingClientRect();
    const scaleX = W / r.width, scaleY = H / r.height;
    const x0 = e.clientX, y0 = e.clientY;
    let moved = false;
    stageCv.setPointerCapture(e.pointerId);
    stageCv.classList.add('dragging');
    const mv = ev => {
      const dx = (ev.clientX - x0) * scaleX, dy = (ev.clientY - y0) * scaleY;
      if (Math.hypot(dx, dy) > 4) moved = true;
      st.dragDx = dx; st.dragDy = dy;
      drawStage();
    };
    const up = () => {
      stageCv.removeEventListener('pointermove', mv);
      stageCv.classList.remove('dragging');
      const dx = st.dragDx, dy = st.dragDy;
      st.dragDx = 0; st.dragDy = 0;
      if (moved && Math.hypot(dx, dy) > 10) {
        const [cx, cy] = latLonToWorld(st.lat, st.lon, st.z);
        const [nLat, nLon] = worldToLatLon(cx - dx, cy - dy, st.z);
        if (nLat > 45.7 && nLat < 47.9 && nLon > 5.8 && nLon < 10.6) {
          st.lat = nLat; st.lon = nLon;
          st.spotId = '';
          updateSpotButtons();
          if (!st.title.includes('(angepasst)')) {
            st.desc = `Verschobener Ausschnitt (${st.lat.toFixed(4)}° N, ${st.lon.toFixed(4)}° E).`;
          }
          loadArea(false);
          return;
        }
      }
      drawStage();
    };
    stageCv.addEventListener('pointermove', mv);
    stageCv.addEventListener('pointerup', up, {once: true});
  });

  /* Ortswahl-Leiste */
  function updateSpotButtons(){
    $('spots').querySelectorAll('.spot').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === st.spotId));
  }
  function selectSpot(sp, autoPlay = false){
    st.spotId = sp.id;
    st.storyRef = sp.story ? sp : null;
    st.title = sp.title;
    st.desc = sp.desc;
    st.lat = sp.lat;
    st.lon = sp.lon;
    st.z = sp.z;
    $('zoomSel').value = String(Math.max(13, Math.min(17, sp.z)));
    updateSpotButtons();
    loadArea(autoPlay);
  }
  SPOTS.forEach(sp => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'spot'; b.dataset.id = sp.id;
    b.textContent = sp.short;
    b.addEventListener('click', () => selectSpot(sp, st.mode !== 'cmp'));
    $('spots').appendChild(b);
  });

  /* ?stories=<name>: Geschichten aus stories/<name>.json als Ausschnitte (wie 3D-Flug und 2D-Karte); Inhalte nur als Text */
  const STORY_Q = new URLSearchParams(location.search).get('stories');
  const STORY_NAME = /^[a-z0-9-]{1,40}$/.test(STORY_Q || '') ? STORY_Q : null;
  /* Orte mit Geschichten: aktuellen Ort hervorheben */
  for (const a of $('storyTowns').querySelectorAll('a')) if ((STORY_NAME || '') === a.dataset.st) { a.style.color = 'var(--ink)'; a.style.textDecoration = 'none'; a.setAttribute('aria-current', 'page'); }
  if (STORY_NAME) (async () => {
    const file = `stories/${STORY_NAME}.json`;
    let data;
    try { const r = await fetch(file); if (!r.ok) throw new Error(r.status); data = await r.json(); }
    catch (e) { $('status').textContent = `Story-Datei ${file} nicht gefunden oder kein gültiges JSON.`; return; }
    const ort = typeof data.ort === 'string' ? data.ort.trim().slice(0, 60) : '';
    const spots = [];
    for (const g of (data.geschichten || [])) {
      if (typeof g.titel !== 'string' || typeof g.text !== 'string' || typeof g.quelle !== 'string') continue;
      let ll = Number.isFinite(g.lon) && Number.isFinite(g.lat) ? [g.lat, g.lon] : null;
      if (!ll && typeof g.adresse === 'string') {
        try {
          const u = `https://api3.geo.admin.ch/rest/services/api/SearchServer?searchText=${encodeURIComponent(g.adresse)}&type=locations&origins=address&sr=4326&limit=1`;
          const r = ((await (await fetch(u)).json()).results || [])[0];
          if (r && Number.isFinite(+r.attrs.lat)) ll = [+r.attrs.lat, +r.attrs.lon];
        } catch (e) {}
      }
      if (!ll || !(ll[0] > 45.7 && ll[0] < 47.9 && ll[1] > 5.8 && ll[1] < 10.6)) continue;
      const titel = g.titel.trim().slice(0, 70);
      /* Zeitraum, Link zur Quelle (nur https) und Kennung für den Direktsprung in den 3D-Flug */
      const von = Number.isFinite(g.von) ? g.von : null, bis = Number.isFinite(g.bis) ? g.bis : null;
      const span = von != null && bis != null ? `${von}–${bis}` : von != null ? `ab ${von}` : bis != null ? `bis ${bis}` : '';
      spots.push({
        story: {id: /^[A-Za-z0-9_-]{1,60}$/.test(String(g.id || '')) ? String(g.id) : '', url: /^https:\/\/[^\s]+$/.test(g.url || '') ? g.url : ''},
        id: 's:' + spots.length, short: titel.length > 32 ? titel.slice(0, 31) + '…' : titel,
        title: (ort ? ort + ' – ' : '') + titel, lat: ll[0], lon: ll[1], z: 16,
        desc: (span ? `Zeitraum: ${span}. ` : '') + g.text.trim().slice(0, 400) + ' (Quelle: ' + g.quelle.trim().slice(0, 200) + ')'
      });
    }
    if (!spots.length) { $('status').textContent = `In ${file} keine Geschichte mit Lage gefunden.`; return; }
    const box = $('spots'); box.textContent = '';
    box.setAttribute('aria-label', (ort ? ort + ': ' : '') + 'Geschichten aus der Story-Datei');
    for (const sp of spots) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'spot'; b.dataset.id = sp.id; b.title = sp.title;
      b.textContent = sp.short;
      b.addEventListener('click', () => selectSpot(sp, st.mode !== 'cmp'));
      box.appendChild(b);
    }
    const sq = new URLSearchParams(location.search);
    if (!sq.has('lat') && !sq.has('lon') && !sq.has('ort')) selectSpot(spots[0], false);
    else updateSpotButtons();
  })();

  /* Ortssuche ganze Schweiz (geo.admin.ch) */
  {
    const inp = $('q'), list = $('qres');
    const KIND = {gg25:'Gemeinde', address:'Adresse', zipcode:'PLZ', sn25:'Ort/Flurname', kantone:'Kanton', district:'Bezirk', gazetteer:'Ort'};
    const plain = t => String(t || '').replace(/<[^>]+>/g, '').trim();
    let timer, items = [], sel = -1;
    const render = () => {
      list.textContent = '';
      items.forEach((it, i) => {
        const li = document.createElement('li');
        li.setAttribute('role', 'option'); li.setAttribute('aria-selected', i === sel);
        li.textContent = it.name;
        const sm = document.createElement('small'); sm.textContent = it.kind; li.appendChild(sm);
        li.addEventListener('mousedown', e => { e.preventDefault(); pick(i); });
        list.appendChild(li);
      });
      list.hidden = !items.length; inp.setAttribute('aria-expanded', !list.hidden);
    };
    const pick = i => {
      const it = items[i]; if (!it) return;
      list.hidden = true; inp.value = it.name; inp.blur();
      st.spotId = '';
      st.title = it.name;
      st.desc = `Gewählter Ausschnitt rund um ${it.name} (${it.kind}). Ziehen Sie die Karte, um den Kernbereich fein auszurichten.`;
      st.lat = it.lat; st.lon = it.lon;
      st.z = it.kind === 'Adresse' ? 16 : (it.kind === 'Kanton' ? 13 : 15);
      $('zoomSel').value = String(st.z);
      updateSpotButtons();
      loadArea(false);
    };
    inp.addEventListener('input', () => {
      clearTimeout(timer);
      const q = inp.value.trim();
      if (q.length < 2) { items = []; render(); return; }
      timer = setTimeout(async () => {
        try {
          const j = await (await fetch(`https://api3.geo.admin.ch/rest/services/api/SearchServer?searchText=${encodeURIComponent(q)}&type=locations&sr=4326&limit=8`)).json();
          items = (j.results || []).map(r => ({name: plain(r.attrs.label), kind: KIND[r.attrs.origin] || 'Ort', lon: +r.attrs.lon, lat: +r.attrs.lat}))
            .filter(it => Number.isFinite(it.lon) && Number.isFinite(it.lat));
        } catch (e) { items = []; }
        sel = -1; render();
      }, 220);
    });
    inp.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); render(); e.preventDefault(); }
      if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); render(); e.preventDefault(); }
      if (e.key === 'Enter') { pick(sel < 0 ? 0 : sel); e.preventDefault(); }
      if (e.key === 'Escape') { list.hidden = true; }
    });
    inp.addEventListener('blur', () => setTimeout(() => { list.hidden = true; }, 150));
  }

  /* «Mein Standort»: nur auf Knopfdruck, nur innerhalb der Schweiz; nichts wird gespeichert oder übermittelt */
  if (navigator.geolocation && window.isSecureContext) {
    $('geoMe').hidden = false;
    $('geoMe').addEventListener('click', () => {
      const b = $('geoMe'); b.disabled = true; b.textContent = 'Standort wird abgefragt …';
      const done = () => { b.disabled = false; b.textContent = 'Mein Standort'; };
      navigator.geolocation.getCurrentPosition(pos => {
        done();
        const lon = pos.coords.longitude, lat = pos.coords.latitude;
        if (!(lon > 5.95 && lon < 10.5 && lat > 45.8 && lat < 47.82)) { $('status').textContent = ('Ihr Standort liegt ausserhalb der Schweiz.'); return; }
        $('status').textContent = ('Ihr Standort' + (pos.coords.accuracy > 200 ? ` (ungenau, ± ${Math.round(pos.coords.accuracy)} m)` : '') + '.');
        st.spotId = '';
        st.title = 'Mein Standort';
        st.desc = 'Ausschnitt rund um Ihren Standort. Ziehen Sie die Karte, um den Kernbereich fein auszurichten.';
        st.lat = lat; st.lon = lon; st.z = 16;
        $('zoomSel').value = String(st.z);
        updateSpotButtons();
        loadArea(false);
      }, err => {
        done();
        $('status').textContent = (err.code === 1 ? 'Standort nicht freigegeben – bitte im Browser erlauben.' : 'Standort nicht verfügbar.');
      }, {enableHighAccuracy: true, timeout: 15000, maximumAge: 60000});
    });
  }

  /* Steuerungs-Events */
  $('playBtn').addEventListener('click', () => { if (st.playing || $('playBtn').dataset.want === '1') pause(); else play(); });
  $('prevBtn').addEventListener('click', () => {
    pause();
    const cur = posToState(st.pos).active;
    st.pos = frameToPos(Math.max(0, cur - 1));
    $('scrubber').value = st.pos; drawStage();
  });
  $('nextBtn').addEventListener('click', () => {
    pause();
    const cur = posToState(st.pos).active;
    st.pos = frameToPos(Math.min(st.frames.length - 1, cur + 1));
    $('scrubber').value = st.pos; drawStage();
  });
  $('scrubber').addEventListener('input', e => { pause(); st.pos = Number(e.target.value); drawStage(); });

  const setSpeed = (id, ms) => {
    st.speedMs = ms;
    ['spSlow','spMid','spFast'].forEach(k => $(k).setAttribute('aria-pressed', k === id));
  };
  $('spSlow').addEventListener('click', () => setSpeed('spSlow', 1650));
  $('spMid').addEventListener('click', () => setSpeed('spMid', 950));
  $('spFast').addEventListener('click', () => setSpeed('spFast', 450));

  $('mLuft').addEventListener('click', () => setMode('luft', true));
  $('mKarte').addEventListener('click', () => setMode('karte', true));
  $('mCmp').addEventListener('click', () => setMode('cmp', true));
  $('cmpSrcLuft').addEventListener('click', () => { if (st.cmpBase === 'luft') return; st.cmpBase = 'luft'; $('cmpSrcLuft').setAttribute('aria-pressed', 'true'); $('cmpSrcKarte').setAttribute('aria-pressed', 'false'); $('todayWrap').hidden = true; loadArea(false); });
  $('cmpSrcKarte').addEventListener('click', () => { if (st.cmpBase === 'karte') return; st.cmpBase = 'karte'; $('cmpSrcLuft').setAttribute('aria-pressed', 'false'); $('cmpSrcKarte').setAttribute('aria-pressed', 'true'); $('todayWrap').hidden = false; loadArea(false); });
  $('cmpLeft').addEventListener('change', e => { st.cmpL = Number(e.target.value); drawStage(); });
  $('cmpRight').addEventListener('change', e => { st.cmpR = Number(e.target.value); drawStage(); });

  function changeZoom(nz){
    const clamped = Math.max(13, Math.min(17, nz));
    if (clamped === st.z) return;
    st.z = clamped;
    $('zoomSel').value = String(st.z);
    loadArea(false);
  }
  $('zoomSel').addEventListener('change', e => changeZoom(Number(e.target.value)));
  $('zoomIn').addEventListener('click', () => changeZoom(st.z + 1));
  $('zoomOut').addEventListener('click', () => changeZoom(st.z - 1));
  $('densSel').addEventListener('change', e => { st.density = e.target.value; loadArea(false); });
  $('endAerial').addEventListener('change', () => { if (st.mode === 'karte' || (st.mode === 'cmp' && st.cmpBase === 'karte')) loadArea(false); });
  $('realTimeChk').addEventListener('change', () => {
    /* Beim Umschalten der Zeitachse die aktuell gezeigte Epoche beibehalten */
    st.pos = frameToPos(st.activeIdx || 0);
    buildTimeline();
    $('scrubber').value = st.pos;
    drawStage();
  });
  $('fadeChk').addEventListener('change', () => drawStage());
  $('focusChk').addEventListener('change', () => drawStage());

  /* Tastaturkürzel */
  document.addEventListener('keydown', e => {
    if (e.target.matches('input,select,textarea,button') && e.target.id !== 'scrubber') return;
    if (!$('qrDlg').hidden) return;   /* offenes QR-Fenster: keine Wiedergabe-Tasten */
    if (e.code === 'Space' && st.mode !== 'cmp') { e.preventDefault(); if (st.playing) pause(); else play(); }
    if (e.key === 'ArrowLeft' && st.mode !== 'cmp') { e.preventDefault(); $('prevBtn').click(); }
    if (e.key === 'ArrowRight' && st.mode !== 'cmp') { e.preventDefault(); $('nextBtn').click(); }
  });

  /* Export: Liste der gezeigten Stände als CSV (zum Zitieren der Bildreihe) */
  $('csvBtn').addEventListener('click', () => {
    if (!st.frames.length) { $('status').textContent = 'Noch keine Stände geladen.'; return; }
    const d = new Date(), today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const [E, N] = toLV95(st.lon, st.lat);
    const widthKm = (metersPerPixel(st.lat, st.z) * W / 1000).toFixed(2);
    const esc = v => { const t = String(v ?? ''); return /[;"\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    const cols = ['jahr', 'bezeichnung', 'kartenwerk', 'ebene', 'zeitstand', 'farbe', 'bodenaufloesung', 'ort', 'mitte_e_lv95', 'mitte_n_lv95', 'ausschnitt_km', 'stand_geprueft', 'quelle', 'abgerufen_am', 'ansicht_link'];
    const link = permalink();   /* Link auf diesen Zeitraffer, zum Nachvollziehen der Bildreihe */
    const rows = st.frames.map(fr => [
      fr.label === 'Heute' ? 'heute' : fr.year, fr.epoch, fr.sub, fr.layer, fr.ts, fr.color || '', fr.gsd || '', st.title,
      Math.round(E), Math.round(N), widthKm,
      fr.fallback ? 'nein (Ersatzliste, Dienst nicht erreichbar)' : 'ja',
      'swisstopo, geo.admin.ch (' + fr.layer + ')', today, link
    ].map(esc).join(';'));
    const csv = '\ufeff' + [cols.join(';'), ...rows].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], {type: 'text/csv;charset=utf-8'}));
    const slug = (st.spotId && !st.spotId.startsWith('s:') ? st.spotId : st.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    a.download = `zeitraffer-staende-${slug || 'schweiz'}-${st.mode === 'cmp' ? st.cmpBase : st.mode}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    $('status').textContent = `Liste mit ${st.frames.length} Ständen als CSV gespeichert.`;
  });

  /* Export 1: Epochen-Streifen als druckfertiges PNG (4 Stationen nebeneinander) */
  $('pngBtn').addEventListener('click', () => {
    const ready = st.frames.filter(f => f.ready);
    if (!ready.length) return;
    const count = Math.min(4, ready.length);
    const pick = [];
    for (let k = 0; k < count; k++) {
      const idx = count === 1 ? 0 : Math.round(k * (ready.length - 1) / (count - 1));
      if (!pick.includes(ready[idx])) pick.push(ready[idx]);
    }
    const cw = 390, ch = 260, gap = 16, pad = 28, topH = 74, botH = 54;
    const out = document.createElement('canvas');
    out.width = pad * 2 + pick.length * cw + (pick.length - 1) * gap;
    out.height = topH + ch + botH + 34;
    const g = out.getContext('2d');
    g.fillStyle = '#fbfaf7'; g.fillRect(0, 0, out.width, out.height);

    g.fillStyle = '#16161a'; g.font = '800 24px Archivo, system-ui, sans-serif';
    g.fillText(st.title + ' – Entwicklung von oben', pad, 38, out.width - pad * 2);
    g.fillStyle = '#5a5a5f'; g.font = '600 14px Archivo, system-ui, sans-serif';
    const sb = scaleBar();
    const widthKm = (metersPerPixel(st.lat, st.z) * W / 1000).toFixed(1).replace('.', ',');
    const [E0, N0] = toLV95(st.lon, st.lat), d0 = new Date();
    const abg = `${d0.getDate()}.${d0.getMonth() + 1}.${d0.getFullYear()}`;
    g.fillText(`${pick[0].label} bis ${pick[pick.length - 1].label} · Ausschnitt ca. ${widthKm} km breit · Mitte LV95 ${Math.round(E0)} / ${Math.round(N0)} · abgerufen am ${abg}`, pad, 60, out.width - pad * 2);

    pick.forEach((fr, i) => {
      const x = pad + i * (cw + gap), y = topH;
      g.drawImage(fr.cv, x, y, cw, ch);
      g.strokeStyle = '#dcd6c8'; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
      g.fillStyle = '#9a4a2c'; g.font = '800 22px Archivo, system-ui, sans-serif';
      g.fillText(fr.label, x, y + ch + 28, 72);
      g.fillStyle = '#5a5a5f'; g.font = '600 13px Archivo, system-ui, sans-serif';
      g.fillText(`${fr.epoch} · ${fr.sub}`, x + 78, y + ch + 26, cw - 80);
    });

    g.fillStyle = '#5a5a5f'; g.font = '400 13px Archivo, system-ui, sans-serif';
    g.fillText(`Daten: © swisstopo (SWISSIMAGE Zeitreise / Landeskarte-Zeitreihe) · Zeitreise Schweiz · Massstab pro Bild: ${sb.label}`, pad, out.height - 16, out.width - pad * 2);

    out.toBlob(blob => {
      if (!blob) return;
      const slug = (st.spotId && !st.spotId.startsWith('s:') ? st.spotId : st.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const name = `zeitraffer-${slug || 'schweiz'}.png`;
      const save = () => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        $('status').textContent = 'Epochen-Streifen als PNG gespeichert.';
      };
      /* Handy: über das System-Teilen, wenn der Browser Dateien teilen kann; sonst speichern */
      let f = null;
      try { if (matchMedia('(pointer:coarse)').matches && navigator.share && navigator.canShare && window.File) { f = new File([blob], name, {type: 'image/png'}); if (!navigator.canShare({files: [f]})) f = null; } } catch (e) { f = null; }
      if (!f) { save(); return; }
      navigator.share({files: [f], title: 'Zeitraffer von oben – ' + st.title})
        .then(() => { $('status').textContent = 'Epochen-Streifen geteilt.'; })
        .catch(e => { if (!(e && e.name === 'AbortError')) save(); });
    }, 'image/png');
  });

  /* Export 2: Zeitraffer direkt als WebM-Video aufnehmen */
  const canRecord = typeof MediaRecorder !== 'undefined' && typeof stageCv.captureStream === 'function';
  if (!canRecord) $('vidBtn').hidden = true;
  $('vidBtn').addEventListener('click', () => {
    if (!canRecord || st.recording || st.frames.length < 2) return;
    if (st.frames.some(f => !f.ready)) {
      $('status').textContent = 'Bitte warten, bis alle Epochen geladen sind.';
      return;
    }
    if (st.mode === 'cmp') setMode(st.cmpBase, false);
    pause();
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m)) || '';
    let rec;
    try {
      const stream = stageCv.captureStream(30);
      rec = mime ? new MediaRecorder(stream, {mimeType: mime, videoBitsPerSecond: 4000000}) : new MediaRecorder(stream);
    } catch (e) {
      $('status').textContent = 'Video-Aufnahme wird von diesem Browser nicht unterstützt – nutzen Sie den PNG-Streifen.';
      return;
    }
    const chunks = [];
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      st.recording = false;
      $('vidBtn').disabled = false;
      $('vidBtn').textContent = 'Zeitraffer als Video (WebM)';
      const blob = new Blob(chunks, {type: mime || 'video/webm'});
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      const slug = (st.spotId && !st.spotId.startsWith('s:') ? st.spotId : st.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      a.download = `zeitraffer-${slug || 'schweiz'}.webm`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 6000);
      $('status').textContent = 'Zeitraffer-Video (WebM) gespeichert.';
    };

    st.recording = true;
    $('vidBtn').disabled = true;
    $('vidBtn').textContent = 'Nehme Video auf …';
    $('status').textContent = 'Nehme einen vollständigen Durchlauf als Video auf …';
    st.pos = 0;
    drawStage();
    rec.start();
    const startMs = performance.now();
    const totalMs = Math.max(3000, Math.min(24000, totalPlayMs()));
    const holdEnd = 900;
    function recTick(now){
      const el = now - startMs;
      if (el <= totalMs) {
        st.pos = el / totalMs;
        $('scrubber').value = st.pos;
        drawStage();
        requestAnimationFrame(recTick);
      } else if (el <= totalMs + holdEnd) {
        st.pos = 1;
        $('scrubber').value = 1;
        drawStage();
        requestAnimationFrame(recTick);
      } else {
        rec.stop();
      }
    }
    requestAnimationFrame(recTick);
  });

  /* Permalink, Weiterführen (3D/2D) und QR-Code */
  function permalink(){
    const q = new URLSearchParams();
    if (st.spotId && !st.spotId.startsWith('s:')) q.set('ort', st.spotId);
    else {
      q.set('lat', st.lat.toFixed(5));
      q.set('lon', st.lon.toFixed(5));
      if (st.title) q.set('name', st.title);
    }
    q.set('z', String(st.z));
    q.set('mode', st.mode);
    if (st.mode === 'cmp') q.set('base', st.cmpBase);
    if (STORY_NAME) q.set('stories', STORY_NAME);
    const fy = frameYear();
    if (Number.isFinite(fy)) q.set('e', String(fy));
    return location.origin + location.pathname + '?' + q.toString();
  }
  function updateLinks(){
    const q2 = new URLSearchParams({lat: st.lat.toFixed(5), lon: st.lon.toFixed(5), z: String(st.z), mode: 'cmp'});
    $('to2d').href = 'karte-2d.html?' + q2.toString();
  }
  $('to3d').addEventListener('click', async () => {
    const [E, N] = toLV95(st.lon, st.lat);
    let ground = 500;
    $('to3d').disabled = true;
    try {
      const ac = new AbortController(), t = setTimeout(() => ac.abort(), 3000);
      const j = await (await fetch(`https://api3.geo.admin.ch/rest/services/height?easting=${E.toFixed(1)}&northing=${N.toFixed(1)}&sr=2056`, {signal: ac.signal})).json();
      clearTimeout(t);
      if (Number.isFinite(+j.height)) ground = +j.height;
    } catch (e) {}
    const q3 = new URLSearchParams({
      lon: st.lon.toFixed(6), lat: (st.lat - 0.0055).toFixed(6), h: Math.round(ground + 650), hdg: '0', pitch: '-38',
      c: st.lon.toFixed(5) + ',' + st.lat.toFixed(5), mode: 'fly', year: '1900'
    });
    /* Jahr der gezeigten Epoche mitnehmen: Stand 1870–1949 → dieses Jahr, später → Heute (bei Vorher/Jetzt das linke Bild) */
    const fr = st.mode === 'cmp' ? st.frames[st.cmpL] : st.frames[posToState(st.pos).active];
    const fy = fr ? Number(fr.year) : NaN;
    if (Number.isFinite(fy) && fy >= 1870 && fy <= 1949) q3.set('year', String(fy));
    else if (Number.isFinite(fy) && fy > 1949) { q3.set('mode', 'now'); q3.delete('year'); }
    if (st.title && st.title !== 'Gewählter Ausschnitt') q3.set('ort', st.title);
    if (STORY_NAME) q3.set('stories', STORY_NAME);
    /* Ausschnitt einer Geschichte: direkt zur Geschichte mit Infokarte (der 3D-Flug wählt bei Bedarf ein passendes Jahr) */
    const ss = st.storyRef && st.storyRef.id === st.spotId ? st.storyRef.story : null;
    if (ss && ss.id) q3.set('story', ss.id);
    location.href = 'flug-3d.html?' + q3.toString();
  });
  window.addEventListener('pageshow', () => { $('to3d').disabled = false; });

  /* Handy mit Teilen-Funktion: System-Teilen (Nachricht, Mail), sonst Link kopieren */
  const CAN_SHARE = matchMedia('(pointer:coarse)').matches && !!navigator.share;
  if (CAN_SHARE) $('linkBtn').textContent = 'Link teilen';
  $('linkBtn').addEventListener('click', async () => {
    const url = permalink();
    if (CAN_SHARE) {
      try { await navigator.share({title: 'Zeitraffer von oben – ' + st.title, url}); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); $('status').textContent = 'Link zu diesem Zeitraffer kopiert.'; }
    catch (e) { window.prompt('Link zu diesem Zeitraffer:', url); }
  });

  /* Zitiervorschlag der Bildreihe (wie in methodik.html#zitieren): Ort, erster bis letzter Stand, Mitte LV95, Ebenen, Link, Abrufdatum */
  if (CAN_SHARE) $('citeBtn').textContent = 'Zitiervorschlag teilen';
  $('citeBtn').addEventListener('click', async () => {
    if (!st.frames.length) { $('status').textContent = 'Noch keine Stände geladen.'; return; }
    const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const [E, N] = toLV95(st.lon, st.lat), f0 = st.frames[0].label, f1 = st.frames[st.frames.length - 1].label;
    const layers = [...new Set(st.frames.map(fr => fr.layer).filter(Boolean))].join(', ');
    const t = `Zeitreise Schweiz: Zeitraffer von oben, ${st.title}, Stände ${f0 === f1 ? f0 : f0 + '–' + f1} (Mitte LV95 E ${Math.round(E)}, N ${Math.round(N)}).\n` +
      `${permalink()} (abgerufen am ${day}).\nDaten: © swisstopo (${layers || 'geo.admin.ch'}).`;
    if (CAN_SHARE) {
      try { await navigator.share({title: 'Zeitraffer von oben – Zitiervorschlag', text: t}); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(t); $('status').textContent = 'Zitiervorschlag kopiert.'; }
    catch (e) { window.prompt('Zitiervorschlag:', t.replace(/\n/g, ' ')); }
  });

  let qrLib = null, qrFile = '';
  const loadQrLib = () => qrLib || (qrLib = new Promise((res, rej) => {
    const sc = document.createElement('script');
    sc.src = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
    sc.onload = () => typeof window.qrcode === 'function' ? res() : rej(new Error('qrcode fehlt'));
    sc.onerror = () => { qrLib = null; rej(new Error('nicht geladen')); };
    document.head.appendChild(sc);
  }));
  function drawQr(cv, url, title){
    const q = window.qrcode(0, 'M'); q.addData(url); q.make();
    const n = q.getModuleCount(), cell = Math.max(6, Math.floor(460 / (n + 8))), pad = 4 * cell, side = n * cell + 2 * pad, band = 92;
    cv.width = side; cv.height = side + band;
    const g = cv.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, cv.width, cv.height);
    g.fillStyle = '#151515';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(pad + c * cell, pad + r * cell, cell, cell);
    g.textAlign = 'center';
    g.fillStyle = '#9a4a2c'; g.font = '800 22px Archivo, system-ui, sans-serif';
    g.fillText(title, side / 2, side + 28, side - 24);
    g.fillStyle = '#151515'; g.font = '600 14px Archivo, system-ui, sans-serif';
    g.fillText('Scannen: Zeitraffer von oben öffnen', side / 2, side + 54, side - 24);
    g.fillStyle = '#5b5b5b'; g.font = '400 12px Archivo, system-ui, sans-serif';
    g.fillText('Daten: © swisstopo · Zeitreise Schweiz', side / 2, side + 76, side - 24);
  }
  $('qrBtn').addEventListener('click', async () => {
    try { await loadQrLib(); drawQr($('qrCv'), permalink(), st.title); }
    catch (e) { $('status').textContent = 'QR-Code konnte nicht erstellt werden – Internet prüfen.'; return; }
    const slug = (st.spotId && !st.spotId.startsWith('s:') ? st.spotId : (st.title || 'ort')).toLowerCase().replace(/[^a-z0-9]+/g, '-');
    qrFile = 'qr-zeitraffer-' + slug + '.png';
    $('qrTxt').textContent = 'Öffnet den Zeitraffer direkt für: ' + st.title + '.';
    $('qrDlg').hidden = false; $('qrSave').focus();
  });
  $('qrSave').addEventListener('click', () => {
    $('qrCv').toBlob(b => {
      if (!b) return;
      const name = qrFile || 'qr-zeitraffer.png';
      const save = () => {
        const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      };
      /* Handy: über das System-Teilen, wenn der Browser Dateien teilen kann; sonst speichern */
      let f = null;
      try { if (CAN_SHARE && navigator.canShare && window.File) { f = new File([b], name, {type: 'image/png'}); if (!navigator.canShare({files: [f]})) f = null; } } catch (e) { f = null; }
      if (!f) { save(); return; }
      navigator.share({files: [f], title: 'Zeitraffer von oben – QR-Code'})
        .catch(e => { if (!(e && e.name === 'AbortError')) save(); });
    }, 'image/png');
  });
  /* QR-Fenster: Fokus bleibt beim Tabben im Fenster und kehrt beim Schliessen (Knopf, Esc, Klick daneben) zum Knopf zurück */
  const closeQr = () => { $('qrDlg').hidden = true; $('qrBtn').focus(); };
  $('qrClose').addEventListener('click', closeQr);
  $('qrDlg').addEventListener('click', e => { if (e.target === $('qrDlg')) closeQr(); });
  $('qrDlg').addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeQr(); return; }
    if (e.key !== 'Tab') return;
    const f = [...$('qrDlg').querySelectorAll('button, a[href], input, select, [tabindex]:not([tabindex="-1"])')].filter(el => !el.disabled && el.offsetParent !== null);
    if (!f.length) return;
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && (i === f.length - 1 || i < 0)) { e.preventDefault(); f[0].focus(); }
  });

  /* URL-Parameter auslesen & initial starten */
  const Q = new URLSearchParams(location.search);
  const qSpot = SPOTS.find(s => s.id === Q.get('ort'));
  const qLat = Number(Q.get('lat')), qLon = Number(Q.get('lon')), qZ = Number(Q.get('z'));
  const qMode = Q.get('mode');
  if (Q.get('base') === 'karte') st.cmpBase = 'karte';
  const qE = Math.round(Number(Q.get('e')));
  if (Q.get('e') && qE >= 1800 && qE <= 2100) wantYear = qE;

  if (qSpot) {
    st.spotId = qSpot.id; st.title = qSpot.title; st.desc = qSpot.desc;
    st.lat = qSpot.lat; st.lon = qSpot.lon; st.z = qSpot.z;
  } else if (Number.isFinite(qLat) && Number.isFinite(qLon) && qLat > 45.7 && qLat < 47.9 && qLon > 5.8 && qLon < 10.6) {
    st.spotId = '';
    st.title = (Q.get('name') || 'Gewählter Ausschnitt').slice(0, 70);
    st.desc = `Ausgewählter Bereich (${qLat.toFixed(4)}° N, ${qLon.toFixed(4)}° E). Ziehen Sie die Karte, um den Rahmen zu verschieben.`;
    st.lat = qLat; st.lon = qLon; st.z = 15;
  }
  if (Number.isFinite(qZ) && qZ >= 13 && qZ <= 17) st.z = Math.round(qZ);
  $('zoomSel').value = String(st.z);
  updateSpotButtons();
  setMode(['luft','karte','cmp'].includes(qMode) ? qMode : 'luft', false);
  loadArea(st.mode !== 'cmp');
})();
