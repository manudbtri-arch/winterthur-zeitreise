
(() => {
const $ = id => document.getElementById(id);
const showNoWebgl = (msg) => {
  const q = new URLSearchParams(location.search), out = new URLSearchParams({mode: 'time'});
  const lon = Number(q.get('lon')), lat = Number(q.get('lat')), yr = Math.round(Number(q.get('year')));
  if (lon > 5.5 && lon < 11 && lat > 45.5 && lat < 48) { out.set('lat', lat.toFixed(5)); out.set('lon', lon.toFixed(5)); out.set('z', '16'); }
  if (yr >= 1870 && yr <= 1949) { out.set('t', 'sieg'); out.set('y', String(yr)); }
  if (/^4[5-8]\.\d{1,8},\d{1,2}\.\d{1,8}$/.test(q.get('pin') || '')) out.set('pin', q.get('pin'));   /* 2D-Karte zeigt den markierten Punkt */
  if (/^[a-z0-9-]{1,40}$/.test(q.get('stories') || '')) out.set('stories', q.get('stories'));
  $('noWebgl2d').href = 'karte-2d.html?' + out.toString();
  if (msg) $('noWebglTxt').textContent = msg;
  $('intro').hidden = true;
  document.body.classList.add('intro-on');
  $('noWebgl').hidden = false;
  $('noWebgl2d').focus();
};
if (typeof Cesium === 'undefined') {
  showNoWebgl('Die 3D-Engine (CesiumJS) konnte nicht geladen werden – möglicherweise blockiert eine Firewall den Abruf oder die Verbindung fehlt. Die 2D-Karte funktioniert auch ohne 3D-Ansicht.');
  return;
}
const hasWebgl = (() => {
  try {
    const cv = document.createElement('canvas');
    const gl = cv.getContext('webgl2') || cv.getContext('webgl') || cv.getContext('experimental-webgl');
    if (gl) { const ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); return true; }
  } catch (e) {}
  return false;
})();
if (!hasWebgl) { showNoWebgl(); return; }

const EDITIONS_MARKS = [1880, 1900, 1920, 1940];
const SRC = {
  sieg:  {name:'Siegfriedkarte', layer:'ch.swisstopo.hiks-siegfried', fmt:'png', min:1870, max:1949, ts:y=>String(y), nz:16, def:1880},
  zeit:  {name:'Landeskarte-Zeitreihe', layer:'ch.swisstopo.zeitreihen', fmt:'png', min:1844, max:1960, ts:y=>y+'1231', nz:16, def:1900},
  dufour:{name:'Dufourkarte (1845–65)', layer:'ch.swisstopo.hiks-dufour', fmt:'png', fixed:'current', nz:15},
  luft:  {name:'Luftbild (Archiv)', layer:'ch.swisstopo.swissimage-product', fmt:'png', min:1926, max:2025, ts:y=>String(y===1928?1927:y), nz:18, def:1946},
  foto:  {name:'Heute: Luftbild', layer:'ch.swisstopo.swissimage', fmt:'jpeg', fixed:'current', nz:19},
  karte: {name:'Heute: Landeskarte', layer:'ch.swisstopo.pixelkarte-farbe', fmt:'jpeg', fixed:'current', nz:18}
};
const KIOSK = new URLSearchParams(location.search).get('kiosk') === '1';
const C = Cesium;
/* Höhe über Ellipsoid: Winterthur liegt rund 500 m darüber, also 300 m über Boden */
const HOME = {lon:8.7290, lat:47.4890, h:800, heading:15, pitch:-22};
let WALK_HOME = [8.7300, 47.4995];
/* «Bewegung reduzieren» im System: Kamerafahrten kurz statt lang */
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
const flyDur = d => REDUCE ? Math.min(d, 0.3) : d;
/* Handy (Touch, kleiner Bildschirm): kürzere Sichtweite, weniger Kacheln im Speicher, dichterer Dunst am Rand */
const PHONE = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
/* Permalink: ?lon=&lat=&h=&hdg=&pitch=&year=&mode=(fly|walk|now)&c=lon,lat (Mitte des gebauten Gebiets) */
const LINK = (() => {
  const q = new URLSearchParams(location.search), num = k => (q.has(k) && q.get(k) !== '' ? Number(q.get(k)) : NaN);
  let lon = num('lon'), lat = num('lat'), fromPin = null;
  /* nur pin=<lat>,<lon> (z. B. von Hand aus dem GIS): Blick von Süden auf den Punkt, Höhe folgt aus dem Gelände */
  if (!(lon > 5.5 && lon < 11 && lat > 45.5 && lat < 48)) {
    const pm = /^(4[5-8]\.\d{1,8}),(\d{1,2}\.\d{1,8})$/.exec(q.get('pin') || '');
    const pl = pm ? [Number(pm[2]), Number(pm[1])] : null;
    if (!(pl && pl[0] > 5.5 && pl[0] < 11 && pl[1] > 45.5 && pl[1] < 48)) return null;
    fromPin = pl; lon = pl[0]; lat = pl[1] - 0.0055;
  }
  const h = fromPin ? 1400 : num('h'), hdg = fromPin ? 0 : num('hdg'), pitch = fromPin ? -38 : num('pitch'), year = Math.round(num('year'));
  const cc = String(q.get('c') || '').split(',').map(Number);
  const c = fromPin || (cc.length === 2 && cc[0] > 5.5 && cc[0] < 11 && cc[1] > 45.5 && cc[1] < 48 ? cc : [lon, lat]);
  const ort = (q.get('ort') || '').trim().slice(0, 80);
  return {lon, lat, c, ort, fromPin,
    h: Number.isFinite(h) ? Math.min(20000, Math.max(200, h)) : 1000,
    hdg: Number.isFinite(hdg) ? hdg : 0,
    pitch: Number.isFinite(pitch) ? Math.min(90, Math.max(-90, pitch)) : -30,
    year: year >= 1870 && year <= 1949 ? year : null,
    mode: ['fly', 'walk', 'now'].includes(q.get('mode')) ? q.get('mode') : 'fly'};
})();

/* Ort per Name aus dem Link (?suche=Thun, optional &year=1900; auch ?kiosk=1&suche=Thun): nur ohne Koordinaten und Geschichten; Ziel kommt aus der Ortssuche von geo.admin.ch */
const SUCHE = (() => {
  const q = new URLSearchParams(location.search), t = (q.get('suche') || '').trim().slice(0, 80);
  if (!t || LINK || q.get('stories') || q.get('story')) return null;
  const y = Math.round(Number(q.get('year')));
  return {text: t, year: y >= 1870 && y <= 1949 ? y : null};
})();
let searchStart = null;   /* gefundener Ort aus ?suche=, damit das Bauen nach dem Gelände dort beginnt */
/* markierter Punkt aus dem Link (pin=<lat>,<lon>, z. B. aus dem Lage-Fenster der 2D-Karte) */
const PIN = (() => {
  const m = /^(4[5-8]\.\d{1,8}),(\d{1,2}\.\d{1,8})$/.exec(new URLSearchParams(location.search).get('pin') || '');
  const lat = m ? Number(m[1]) : NaN, lon = m ? Number(m[2]) : NaN;
  return lon > 5.5 && lon < 11 && lat > 45.5 && lat < 48 ? [lon, lat] : null;
})();

let viewer;
try {
  viewer = new C.Viewer('scene', {
    baseLayer:false, geocoder:false, baseLayerPicker:false, timeline:false, animation:false,
    homeButton:false, sceneModePicker:false, navigationHelpButton:false, fullscreenButton:false,
    infoBox:false, selectionIndicator:false
  });
} catch (err) {
  console.error(err);
  showNoWebgl();
  return;
}
const scene = viewer.scene, camera = scene.camera, globe = scene.globe;
viewer.canvas.addEventListener('webglcontextlost', e => {
  e.preventDefault();
  showNoWebgl('Die 3D-Grafik wurde vom Gerät unterbrochen (zu wenig Grafikspeicher). Lade die Seite neu oder wechsle auf die schnelle 2D-Karte.');
});
/* fester Sommervormittag, damit die Hauswände schön schattiert sind */
viewer.clock.currentTime = C.JulianDate.fromIso8601('2026-06-21T13:30:00Z');   /* Sommernachmittag, warmes Licht aus Südwest */
viewer.clock.shouldAnimate = false;
let terrainOk = false;
window.__viewer = viewer;   /* für Fehlersuche in der Konsole */

/* Gelände nachladen; schlägt es fehl, bleibt die Karte flach sichtbar */
if (location.protocol === 'file:') {
  $('hud').textContent = 'Als Datei geöffnet – Gelände braucht eine Webadresse';
}
C.CesiumTerrainProvider.fromUrl('https://3d.geo.admin.ch/ch.swisstopo.terrain.3d/v1/', {requestVertexNormals:true})
  .then(tp => {
    viewer.terrainProvider = tp; terrainOk = true; globe.enableLighting = false;
    /* Link nur mit pin=: Kamera 600 m über dem Gelände am Punkt */
    if (LINK && LINK.fromPin && LINK.mode !== 'walk') C.sampleTerrainMostDetailed(tp, [C.Cartographic.fromDegrees(LINK.c[0], LINK.c[1])]).then(([g]) => {
      if (g && Number.isFinite(g.height)) camera.setView({destination: C.Cartesian3.fromDegrees(LINK.lon, LINK.lat, g.height + 600),
        orientation: {heading: 0, pitch: C.Math.toRadians(-38), roll: 0}});
    }).catch(() => {});
    buildHouses(LINK ? LINK.c : searchStart ? searchStart : (STORY_NAME && stories.length ? [stories[0].story.lon, stories[0].story.lat] : [8.7290, 47.4997]));
    bridgeLayer();
    if (KIOSK_TOUR && kiosk.auto && tourIdx >= 0 && stories[tourIdx] && !Number.isFinite(stories[tourIdx].story._gh)) tourGo(tourIdx, true, 0);
    else if (STORY_NAME && !LINK && !KIOSK_TOUR && stories.length) centerStoryTown(stories[0].story);
  })
  .catch(err => {
    console.error(err);
    $('hud').textContent = 'Gelände nicht erreichbar – flache Ansicht';
    $('terrMsg').hidden = false;
  });
globe.depthTestAgainstTerrain = true;
globe.baseColor = C.Color.fromCssColorString('#cfcabf');
globe.maximumScreenSpaceError = 2;
globe.tileCacheSize = 400;
/* Schatten: macht Gassen und Fassaden plastisch */
viewer.shadows = false;                                /* Schatten zittern beim Bewegen: nur auf Wunsch */
viewer.terrainShadows = C.ShadowMode.RECEIVE_ONLY;
scene.shadowMap.softShadows = true;
scene.shadowMap.size = 2048;
scene.shadowMap.maximumDistance = 150;
scene.shadowMap.darkness = 0.3;
let slowSince = 0;
scene.fog.enabled = true;
scene.postProcessStages.fxaa.enabled = true;          /* Kanten glätten */
if (scene.msaaSupported) scene.msaaSamples = 4;
scene.highDynamicRange = false;
/* Fernsicht (J) und Qualitätsstufen (Niedrig / Mittel / Hoch) für schwächere Geräte */
let farView = true, qual = PHONE ? 'mid' : 'high';
function setFarView(on){
  farView = on;
  globe.maximumScreenSpaceError = on ? 2 : (qual === 'low' ? 5 : 4);
  scene.fog.density = (on ? (walk ? 2e-4 : 1.2e-4) : (qual === 'low' ? 9e-4 : 6e-4)) * (PHONE ? 2 : 1);   /* beim Gehen weniger Gelände am Horizont laden */
  if (bldTs) bldTs.maximumScreenSpaceError = on ? 16 : (qual === 'low' ? 40 : 32);
}
function setQuality(q){
  qual = q;
  $('qLow').setAttribute('aria-pressed', q === 'low');
  $('qMid').setAttribute('aria-pressed', q === 'mid');
  $('qHigh').setAttribute('aria-pressed', q === 'high');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (q === 'low') {
    viewer.shadows = false; $('shadowOn').checked = false;
    scene.msaaSamples = 1;
    viewer.resolutionScale = 0.75;
    setFarView(false);
  } else if (q === 'mid') {
    viewer.shadows = false; $('shadowOn').checked = false;
    scene.msaaSamples = 1;
    viewer.resolutionScale = 1;
    setFarView(false);
  } else {
    if (scene.msaaSupported) scene.msaaSamples = 4;
    viewer.resolutionScale = dpr;
    setFarView(true);
  }
}
$('qLow').addEventListener('click', () => { setQuality('low'); toast('Qualität: Niedrig (schont Akku und Grafik)'); });
$('qMid').addEventListener('click', () => { setQuality('mid'); toast('Qualität: Mittel'); });
$('qHigh').addEventListener('click', () => { setQuality('high'); toast('Qualität: Hoch'); });
let toastT;
function toast(t, ms = 1600){
  const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, ms);
  /* Bildschirmleser: dauerhaft vorhandener Statusbereich; erst leeren, damit gleiche Meldungen erneut angesagt werden */
  const sr = $('srMsg'); sr.textContent = ''; setTimeout(() => { sr.textContent = t; }, 50);
}
/* ohne Internet (z. B. auf der Exkursion): Hinweis, und Meldung, sobald das Netz zurück ist */
addEventListener('offline', () => toast('Keine Internetverbindung – neue Karten laden erst wieder mit Netz; bereits Geladenes bleibt sichtbar.', 6000));
addEventListener('online', () => toast('Wieder verbunden – Karten laden weiter.', 3000));
if (navigator.onLine === false) setTimeout(() => toast('Keine Internetverbindung – neue Karten laden erst wieder mit Netz; bereits Geladenes bleibt sichtbar.', 6000), 1500);

/* Unterlage, damit Lücken nicht schwarz bleiben */
/* nur Kacheln über der Schweiz abfragen: ausserhalb antwortet geo.admin.ch mit Fehler 400 (im Bildtest gefunden) */
const CH_RECT = C.Rectangle.fromDegrees(5.8, 45.7, 10.6, 47.9);
const tile = (key, year) => {
  const s = SRC[key], t = s.fixed || s.ts(year);
  return new C.UrlTemplateImageryProvider({
    url:`https://wmts.geo.admin.ch/1.0.0/${s.layer}/default/${t}/3857/{z}/{x}/{y}.${s.fmt}`,
    tilingScheme:new C.WebMercatorTilingScheme(), maximumLevel:s.nz, credit:'© swisstopo', rectangle: CH_RECT
  });
};
viewer.imageryLayers.addImageryProvider(tile('karte'));
let top = null;
let themeLayers = [];   /* eingeblendete Themen (Bundesdaten), bleiben über der Karte */

/* Oberfläche & Jahr */
$('src').innerHTML = Object.keys(SRC).map(k=>`<option value="${k}">${SRC[k].name}</option>`).join('');
$('src').value = 'sieg';
function setRange(){
  const s = SRC[$('src').value];
  $('yWrap').hidden = !!s.fixed;
  if (!s.fixed){ $('yr').min = s.min; $('yr').max = s.max; $('yr').value = s.def; }
  /* Markierungen: die Kartenausgaben, aus denen Häuser gebaut werden */
  const marks = s.fixed ? [] : (EDITIONS_MARKS.filter(e => e >= s.min && e <= s.max));
  /* als Knöpfe: Antippen springt direkt zur Kartenausgabe (auf dem Handy gross) */
  const tk = $('ticks'); tk.textContent = '';
  for (const e of marks) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = e; b.dataset.y = e;
    b.style.left = ((e - s.min) / (s.max - s.min) * 100).toFixed(2) + '%';
    b.setAttribute('aria-label', `Kartenausgabe ${e}`);
    b.addEventListener('click', () => { $('yr').value = e; $('yBig').textContent = e; applyYear(e); showLayer(); });
    tk.appendChild(b);
  }
  markTicks();
}
function markTicks(){
  const y = +$('yr').value, cur = EDITIONS_MARKS.filter(e => e <= y).pop();
  for (const b of $('ticks').children) b.setAttribute('aria-pressed', +b.dataset.y === cur);
}
function showLayer(){
  const key = $('src').value, s = SRC[key], y = +$('yr').value;
  $('yBig').textContent = s.fixed ? (key==='dufour' ? '1850' : 'heute') : (key==='luft' && y===1928 ? 1927 : y);
  $('yLbl').textContent = s.name + (key === 'sieg' && sheet.txt ? ' · ' + sheet.txt : '');
  const next = viewer.imageryLayers.addImageryProvider(tile(key, y));
  for (const l of themeLayers) viewer.imageryLayers.raiseToTop(l);
  const old = top; top = next;
  /* Zeitsprung sanft überblenden: neue Karte in 0,6 s einblenden (bei «Bewegung reduzieren» sofort) */
  if (old && !REDUCE) {
    next.alpha = 0;
    const t0 = performance.now();
    const step = () => { if (next.isDestroyed()) return; const f = Math.min(1, (performance.now() - t0) / 600); next.alpha = f * f * (3 - 2 * f); if (f < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  if (old) setTimeout(() => { if (old !== top) viewer.imageryLayers.remove(old, true); }, 1500);
}
/* ---------- Abfrage bei geo.admin.ch an einem Punkt (identify); Ergebnisse nur als Text verwenden ---------- */
async function identifyAt(lon, lat, layers, extra = '', tol = 15){
  const [E, N] = toLV95(lon, lat), env = [E - 500, N - 500, E + 500, N + 500].map(v => v.toFixed(1)).join(',');
  const u = `https://api3.geo.admin.ch/rest/services/api/MapServer/identify?geometry=${E.toFixed(1)},${N.toFixed(1)}&geometryType=esriGeometryPoint&sr=2056`
    + `&layers=all:${layers.join(',')}&tolerance=${tol}&mapExtent=${env}&imageDisplay=1000,1000,96&returnGeometry=false&lang=de${extra}`;
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 6000);
  try { const j = await (await fetch(u, {signal: ac.signal})).json(); return Array.isArray(j.results) ? j.results : []; }
  catch (e) { return []; } finally { clearTimeout(t); }
}
/* Bezeichnung eines Treffers: «label», sonst Name, sonst erster kurzer Text */
function hitLabel(r){
  const a = r.attributes || {};
  for (const k of ['label', 'name', 'bezeichnung', 'objektname', 'title', 'titel']) if (typeof a[k] === 'string' && a[k].trim()) return a[k].trim();
  if (typeof r.label === 'string' && r.label.trim()) return r.label.trim();
  for (const v of Object.values(a)) if (typeof v === 'string' && v.trim() && v.length < 80 && !/^https?:/.test(v)) return v.trim();
  return '';
}
/* ---------- Punkt 1: Kartenstand des Blatts der Siegfriedkarte (swisstopo, ch.swisstopo.hiks-siegfried.metadata) ---------- */
const sheet = {txt: '', key: '', t: 0};
async function updateSheet(){
  if ($('src').value !== 'sieg' || present) return;
  const f = world.focus || [HOME.lon, HOME.lat + 0.01], y = +$('yr').value || 1880;
  const key = `${Math.round(lon2x(f[0]) / 2048)}:${Math.round(lat2y(f[1]) / 2048)}:${y}`;
  if (key === sheet.key) return;
  sheet.key = key;
  const res = await identifyAt(f[0], f[1], ['ch.swisstopo.hiks-siegfried.metadata'], `&timeInstant=${y}`, 1);
  if (sheet.key !== key) return;
  const r = res[0];
  let txt = '';
  if (r) {
    const a = r.attributes || {};
    /* Jahr: Feld mit «jahr», «year» oder «date» im Namen, sonst die erste Jahreszahl zwischen 1840 und 1960 */
    let yr = null;
    for (const [k, v] of Object.entries(a)) if (/jahr|year|date|stand/i.test(k)) { const m = String(v).match(/\b(18[4-9]\d|19[0-6]\d)\b/); if (m) { yr = m[1]; break; } }
    if (!yr) for (const v of Object.values(a)) { const m = String(v).match(/^(18[4-9]\d|19[0-6]\d)$/); if (m) { yr = m[1]; break; } }
    const nm = hitLabel(r);
    txt = (nm ? `Blatt ${nm}` : 'Blatt') + (yr ? `, Stand ${yr}` : '');
  }
  sheet.txt = txt;
  if ($('src').value === 'sieg' && !present) $('yLbl').textContent = SRC.sieg.name + (txt ? ' · ' + txt : '');
}
setInterval(updateSheet, 1500);
let deb;
$('src').addEventListener('change', () => { setRange(); showLayer(); });
$('yr').addEventListener('input', () => { $('yBig').textContent = $('yr').value; applyYear(+$('yr').value); clearTimeout(deb); deb = setTimeout(showLayer, 250); });
setRange(); showLayer();
{ const tl = document.querySelector('.timeline'), setTl = () => document.documentElement.style.setProperty('--tl', (tl.offsetHeight + 8) + 'px');
  if (window.ResizeObserver) new ResizeObserver(setTl).observe(tl); setTl(); }

/* Heutige 3D-Objekte (aus, damit 1880 nicht mit Neubauten zugestellt ist) */
const tiles = {};
async function toggleTiles(id, url, on){
  try {
    if (!tiles[id]) { tiles[id] = await C.Cesium3DTileset.fromUrl(url); scene.primitives.add(tiles[id]); }
    tiles[id].show = on;
  } catch(e){ $('hud').textContent = '3D-Daten nicht erreichbar'; }
}
/* swissBUILDINGS3D: echte Häuser, gefiltert nach Baujahr aus dem Gebäuderegister (GWR) */
const BLD_URL = 'https://3d.geo.admin.ch/ch.swisstopo.swissbuildings3d.3d/v1/tileset.json';
const gwr = {years:new Map(), all:new Map(), year:1880};   /* years/all: alle bisher gebauten Gebiete; info: aktuelles Gebiet */
let bldTs = null;
const PLAIN = new Set(['Gebaeude Einzelhaus', 'Hochhaus', 'Im Bau']);   /* nur diese bekommen Wohnhaus-Fenster */
const isSpecial = f => !PLAIN.has(f.getProperty('OBJEKTART'));
const flags = {bld: false, old: true, gen: true, bridge: true};   /* Zustand der Häkchen, damit der Stil nicht für jedes Gebäude im HTML nachschaut */
const yearOk = f => {
  if (flags.bld) return true;
  if (!flags.old) return false;
  const y = gwr.years.get(Number(f.getProperty('EGID')));
  return y !== undefined && y <= gwr.year;
};
let specColor = null, bldShader = null;
async function buildingLayer(){
  flags.bld = $('bld').checked; flags.old = $('oldOn').checked;
  if (!bldTs) {
    bldTs = await C.Cesium3DTileset.fromUrl(BLD_URL);
    scene.primitives.add(bldTs);
    /* Fassaden: Putzfarbe je Haus, Fenster mit Rahmen und Läden pro Geschoss (im Shader, keine Zusatzgeometrie) */
    bldTs.customShader = new C.CustomShader({
      uniforms: { u_up: { type: C.UniformType.VEC3, value: C.Ellipsoid.WGS84.geodeticSurfaceNormal(C.Cartesian3.fromDegrees(8.729, 47.4997), new C.Cartesian3()) },
                  u_blocky: { type: C.UniformType.FLOAT, value: blocky ? 1 : 0 } },
      fragmentShaderText: FACADE_FS
    });
    /* Kirchen, Türme, Kamine, Mauern: im selben Datensatz (nur einmal geladen) mit Steinfarbe als Stilfarbe;
       der Shader erkennt die Stilfarbe und zeichnet dort kein Fensterraster, Wohnhäuser bleiben weiss (ungefärbt) */
    bldTs.colorBlendMode = C.Cesium3DTileColorBlendMode.MIX;
    bldTs.colorBlendAmount = 0.6;
    bldTs.style = new C.Cesium3DTileStyle();
    bldTs.style.show = { evaluate: f => yearOk(f) };
    const stone = C.Color.fromCssColorString('#d9d2c2'), brick = C.Color.fromCssColorString('#9a5a42');
    specColor = { evaluateColor: (f, res) => C.Color.clone(!isSpecial(f) ? C.Color.WHITE : f.getProperty('OBJEKTART') === 'Hochkamin' ? brick : stone, res) };
    bldTs.style.color = specColor;
    bldShader = bldTs.customShader;
    if (analysis) setAnalysis(analysis);
  }
  bldTs.show = $('bld').checked || $('oldOn').checked;
  bldTs.makeStyleDirty();
}
$('bld').addEventListener('change', () => buildingLayer().catch(() => { $('hud').textContent = '3D-Gebäude nicht erreichbar'; }));
$('oldOn').addEventListener('change', () => buildingLayer().catch(() => {}));
$('genOn').addEventListener('change', () => { flags.gen = $('genOn').checked; applyYear(+$('yr').value || gwr.year); });
$('blockOn').addEventListener('change', e => setBlocky(e.target.checked));
$('shadowOn').addEventListener('change', e => { viewer.shadows = e.target.checked; });
$('groundOn').addEventListener('change', () => { syncGroundShow(); if ($('groundOn').checked) for (const c of world.chunks.values()) if (!c.ground && groundWanted(c.eds.get(c.shown))) makeGround(c); });

/* LV95 → WGS84 (Näherungsformel von swisstopo) */
function lv95(E, N){
  const y = (E - 2600000) / 1e6, x = (N - 1200000) / 1e6;
  const l = 2.6779094 + 4.728982*y + 0.791484*y*x + 0.1306*y*x*x - 0.0436*y*y*y;
  const p = 16.9023892 + 3.238272*x - 0.270978*y*y - 0.002528*x*x - 0.0447*y*y*x - 0.0140*x*x*x;
  return [l * 100 / 36, p * 100 / 36];
}
/* Gebäuderegister im Gebiet abfragen: EGID → Baujahr und Lage */
const PERIOD = {8011:1880, 8012:1932, 8013:1953, 8014:1966, 8015:1976, 8016:1983, 8017:1988, 8018:1993, 8019:1998, 8020:2003, 8021:2008, 8022:2013, 8023:2018};
async function loadGwr(w, s, e, n, onProgress, N = 4){
  const boxes = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++)
    boxes.push([w + (e-w)*i/N, s + (n-s)*j/N, w + (e-w)*(i+1)/N, s + (n-s)*(j+1)/N]);
  const out = new Map(); let done = 0;
  const one = async b => {
    const env = b.join(',');
    const page = async off => {
      const u = `https://api3.geo.admin.ch/rest/services/ech/MapServer/identify?layers=all:ch.bfs.gebaeude_wohnungs_register&geometryType=esriGeometryEnvelope&geometry=${env}&sr=4326&tolerance=0&returnGeometry=false&limit=200&offset=${off}&mapExtent=${env}&imageDisplay=100,100,96`;
      try { return (await (await fetch(u)).json()).results || []; } catch (err) { return null; }
    };
    /* zwei Seiten gleichzeitig: dichte Altstädte sind so doppelt so schnell da */
    for (let off = 0; off < 6000; off += 400) {
      const [p1, p2] = await Promise.all([page(off), page(off + 200)]);
      if (!p1) break;
      const res = p2 ? p1.concat(p2) : p1;
      for (const r of res) {
        const a = r.attributes, id = Number(a.egid);
        if (!id || out.has(id) || (a.gstat && a.gstat !== 1004)) continue;
        const y = a.gbauj || PERIOD[a.gbaup];
        if (!y || !a.gkode) continue;
        const [lo, la] = lv95(a.gkode, a.gkodn);
        out.set(id, {y, lon:lo, lat:la, exact: !!a.gbauj, adr: (a.strname_deinr || `${a.strname || ''} ${a.deinr || ''}`).trim()});
      }
      if (p1.length < 200 || !p2 || p2.length < 200) break;
    }
    onProgress(++done, boxes.length);
  };
  const queue = boxes.slice();
  await Promise.all(Array.from({length:6}, async () => { while (queue.length) await one(queue.shift()); }));
  return out;
}
/* Brücken aus swissTLM3D (heutiger Stand): das Geländemodell hat keine Brücken, ohne sie tauchen Strassen ins Flusstal.
   In früheren Jahren nur Brücken, im Heute-Modus auch Seilbahnen und übrige Bauten. */
const TLM_URL = 'https://3d.geo.admin.ch/ch.swisstopo.swisstlm3d.3d/v1/tileset.json';
const BRIDGE_RE = /br(ue|ü)cke|viadukt|passerelle|steg\b/i;
let tlmTs = null;
function isBridge(f){
  if (f.__br !== undefined) return f.__br;
  let b = false;
  try { for (const id of f.getPropertyIds()) { const v = f.getProperty(id); if (typeof v === 'string' && BRIDGE_RE.test(v)) { b = true; break; } } } catch (e) {}
  f.__br = b; return b;
}
async function bridgeLayer(){
  try {
    if (!tlmTs) {
      tlmTs = await C.Cesium3DTileset.fromUrl(TLM_URL);
      scene.primitives.add(tlmTs);
      tlmTs.style = new C.Cesium3DTileStyle();
      tlmTs.style.show = { evaluate: f => present || (flags.bridge && isBridge(f)) };
    }
    tlmTs.show = present || flags.bridge;
    tlmTs.makeStyleDirty();
  } catch (e) { console.warn('Brücken nicht erreichbar', e); }
}
$('bridgeOn').addEventListener('change', e => { flags.bridge = e.target.checked; bridgeLayer(); });
$('veg').addEventListener('change', e => toggleTiles('v','https://3d.geo.admin.ch/ch.swisstopo.vegetation.3d/v1/tileset.json', e.target.checked));

/* ---------- Häuser aus der Siegfriedkarte bauen ---------- */
const Z = 16, TS = 256, WORLD = TS * 2 ** Z, CELL = 2;          /* 2 Pixel ≈ 3 m pro Block */
const lon2x = lon => (lon + 180) / 360 * WORLD;
const lat2y = lat => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * WORLD; };
const x2lon = x => x / WORLD * 360 - 180;
const y2lat = y => 180 / Math.PI * Math.atan(Math.sinh(Math.PI * (1 - 2 * y / WORLD)));
const WALL = ['#d9ccb2','#cdbd9f','#e4d9c3','#c4b393','#d2c8b8','#bfa98a'];
const ROOF = ['#8e4a35','#7c3f2e','#9a5a3f','#6e4636'];
/* ---------- Welt in Kacheln wie in Minecraft: rund um den Standort laden, die nächsten zuerst ---------- */
const CHUNK = TS;          /* eine Kachel = ein Kartenblatt-Ausschnitt der Zoomstufe 16, rund 400 m */
const MARGIN = 32;         /* Rand in Pixeln, damit Häuser an der Kachelgrenze ganz erfasst werden */
let building = false;   /* lädt gerade Kacheln (dann senkt die Ruckel-Erkennung die Qualität nicht) */
const world = {chunks: new Map(), focus: null, forced: null, edition: 1880, busy: 0, want: 0, ready: 0, done: false};
const chunkKey = (tx, ty) => tx + ',' + ty;
const chunkAtXY = (x, y) => world.chunks.get(chunkKey(Math.floor(x / CHUNK), Math.floor(y / CHUNK)));
const chunkReadyAt = (lon, lat) => { const c = chunkAtXY(lon2x(lon), lat2y(lat)); return !!(c && c.shown != null); };
/* Dachhöhe an einem Punkt (Web-Mercator-Pixel); null = frei. Häuser am Kachelrand liegen im Raster der Nachbarkachel */
function roofAtXY(x, y){
  if (present || !flags.gen) return null;
  const tx = Math.floor(x / CHUNK), ty = Math.floor(y / CHUNK);
  let best = null;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const c = world.chunks.get(chunkKey(tx + i, ty + j)); if (!c || c.shown == null) continue;
    const ed = c.eds.get(c.shown); if (!ed) continue;
    const cx = Math.floor((x - c.px0) / CELL), cy = Math.floor((y - c.py0) / CELL);
    if (cx < 0 || cy < 0 || cx >= c.cw || cy >= c.ch) continue;
    const r = ed.roof[cy * c.cw + cx];
    if (!Number.isNaN(r) && (best === null || r > best)) best = r;
  }
  return best;
}
const roofAt = (lon, lat) => roofAtXY(lon2x(lon), lat2y(lat));
const loadImg = url => new Promise(res => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = url; });
const say = t => { $('bStat').textContent = t; if (!$('intro').classList.contains('off')) $('introSt').textContent = t; };
const setProg = f => { const w = Math.round(Math.max(0, Math.min(1, f)) * 100) + '%'; $('progBar').style.width = w; $('introBar').style.width = w; };
const hash = n => ((n * 2654435761) >>> 0) / 4294967296;

function centerLonLat(){
  const ray = camera.getPickRay(new C.Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2));
  const p = ray && globe.pick(ray, scene);
  const c = C.Cartographic.fromCartesian(p || camera.position);
  return [C.Math.toDegrees(c.longitude), C.Math.toDegrees(c.latitude)];
}

/* Siegfried-Ausgaben, zwischen denen der Jahr-Regler sofort umschaltet */
const EDITIONS = [1880, 1900, 1920, 1940];
let buildToken = 0;

/* ---------- Zwischenspeicher im Browser (IndexedDB): zweiter Besuch baut sofort ---------- */
let idbP = null;
function idb(){
  return idbP || (idbP = new Promise(res => {
    try {
      const rq = indexedDB.open('zeitreise-schweiz', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('cache');
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => res(null);
    } catch (e) { res(null); }
  }));
}
async function idbGet(k){
  const db = await idb(); if (!db) return null;
  return new Promise(res => { try { const rq = db.transaction('cache').objectStore('cache').get(k); rq.onsuccess = () => res(rq.result || null); rq.onerror = () => res(null); } catch (e) { res(null); } });
}
async function idbPut(k, v){
  const db = await idb(); if (!db) return;
  try { db.transaction('cache', 'readwrite').objectStore('cache').put(v, k); } catch (e) {}
}

let mapWorker;
try { mapWorker = new Worker('flug-3d-worker.js'); } catch (e) { mapWorker = null; }   /* analyseMap steht in flug-3d-worker.js */
let mapJob = 0;
const mapWait = new Map();
if (mapWorker) {
  mapWorker.onmessage = e => { const f = mapWait.get(e.data.id); mapWait.delete(e.data.id); if (f) f(e.data.r); };
  mapWorker.onerror = () => { mapWorker = null; for (const f of mapWait.values()) f(null); mapWait.clear(); };
}
async function analyseAsync(px, W, H, cw, ch){
  if (mapWorker) {
    const copy = new Uint8ClampedArray(px);   /* Kopie verschicken, das Original bleibt für den Ersatzweg */
    const r = await new Promise(res => { const id = ++mapJob; mapWait.set(id, res); mapWorker.postMessage({id, px: copy, W, H, cw, ch, CELL}, [copy.buffer]); });
    if (r) return r;
  }
  return analyseMap(px, W, H, cw, ch, CELL);
}

/* Nachgebaute Häuser: Fenster als Wandmuster statt als eigene Klötze.
   Jede Box bekommt Texturkoordinaten in Blöcken (st.x, ein Fenster pro Block) und Geschossen (st.y, ab Erdgeschoss);
   st.y = -10 heisst ohne Fenster (Dach, Boden, Tür), +50 = Halle mit breitem Fensterband im Erdgeschoss. */
function wallBox(w, d, hgt, kind, cm){
  const g = C.BoxGeometry.createGeometry(C.BoxGeometry.fromDimensions({dimensions: new C.Cartesian3(w, d, hgt), vertexFormat: C.VertexFormat.POSITION_NORMAL_AND_ST}));
  const P = g.attributes.position.values, Nn = g.attributes.normal.values, S = g.attributes.st.values;
  for (let i = 0, k = 0; k < S.length; i += 3, k += 2) {
    if (!kind || Math.abs(Nn[i + 2]) > 0.5) { S[k] = 0; S[k + 1] = -10; continue; }
    S[k] = (Math.abs(Nn[i]) > 0.5 ? P[i + 1] + d / 2 : P[i] + w / 2) / cm;
    S[k + 1] = (P[i + 2] + hgt / 2 - 1.5) / 3.3 + (kind === 2 ? 50 : 0);   /* 1,5 m der Wand stecken im Boden */
  }
  return g;
}
/* Schräge Dachplatte: Box, deren obere Ecken auf die Dachhöhe zOf(q) gesenkt werden (q = Meter quer zum First), Dachfläche mit Ziegelraster;
   axis 1 = quer ist Nord (y), 0 = quer ist Ost (x); slope = Höhenänderung pro Meter quer, für die Normale der Dachfläche */
function gableBox(w, d, hgt, axis, zOf, slope, a0 = 0){
  const g = C.BoxGeometry.createGeometry(C.BoxGeometry.fromDimensions({dimensions: new C.Cartesian3(w, d, hgt), vertexFormat: C.VertexFormat.POSITION_NORMAL_AND_ST}));
  const P = g.attributes.position.values, Nn = g.attributes.normal.values, S = g.attributes.st.values;
  const len = Math.hypot(slope, 1), nq = -slope / len, nz = 1 / len;
  for (let i = 0, k = 0; k < S.length; i += 3, k += 2) {
    S[k] = 0; S[k + 1] = -10;
    if (P[i + 2] > 0) P[i + 2] = -hgt / 2 + zOf(axis ? P[i + 1] : P[i]);
    if (Nn[i + 2] > 0.5) {
      Nn[i] = axis ? 0 : nq; Nn[i + 1] = axis ? nq : 0; Nn[i + 2] = nz;
      /* Ziegelraster im Wand-Shader: längs ab a0 (Meter, für alle Reihen des Hauses gleich), quer aus der Dachhöhe, damit die Reihen über die Platten durchlaufen */
      S[k] = a0 + (axis ? P[i] : P[i + 1]); S[k + 1] = -100 - (12 - zOf(axis ? P[i + 1] : P[i])) * len / Math.max(Math.abs(slope), 0.05);
    }
  }
  return g;
}
let wallApp = null;
const wallAppearance = () => wallApp || (wallApp = new C.Appearance({
  translucent: false, closed: false, vertexShaderSource: WALL_VS, fragmentShaderSource: WALL_FS,
  renderState: {depthTest: {enabled: true}}
}));

/* Eine Kartenausgabe auswerten: Hausflächen → Blöcke mit Stufendach und Fenstern */
async function buildEdition(area, year, reg, token, emit, lite){
  const {px0, py0, W, H, cw, ch, lat} = area;
  /* Zwischenspeicher: ausgewertete Kartenausgabe (v1 = Stand des Formfilters; bei Änderung hochzählen) */
  const ckey = `ed:v1:${year}:${px0}:${py0}:${W}:${H}`;
  let res = await idbGet(ckey);
  if (!res || !res.occ || res.occ.length !== cw * ch) {
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d', {willReadFrequently:true});
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    const jobs = []; let miss = 0;
    for (let ty = Math.floor(py0 / TS); ty <= Math.floor((py0 + H - 1) / TS); ty++)
      for (let tx = Math.floor(px0 / TS); tx <= Math.floor((px0 + W - 1) / TS); tx++)
        jobs.push(loadImg(`https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.hiks-siegfried/default/${year}/3857/${Z}/${tx}/${ty}.png`)
          .then(img => { if (img) g.drawImage(img, tx * TS - px0, ty * TS - py0); else miss++; }));
    await Promise.all(jobs);
    if (token !== buildToken) return null;
    /* schwarze Flächen, dünne Linien und Schrift wegfiltern */
    const px = g.getImageData(0, 0, W, H).data;
    res = await analyseAsync(px, W, H, cw, ch);
    if (!miss) idbPut(ckey, res);          /* nur vollständige Auswertungen merken */
  }
  if (token !== buildToken) return null;
  /* Kopien: Häuser und Auswahl werden unten verändert, der Zwischenspeicher bleibt unberührt */
  const {occ, wat, comp} = res, comps = res.comps.map(c => ({...c})), keep = res.keep.slice();
  if (token !== buildToken) return null;

  /* heute noch stehende Häuser übernimmt das echte 3D-Modell */
  const real = new Uint8Array(comps.length);
  let nOld = 0;
  for (const r of reg.values()) {
    if (r.y > year) continue;
    nOld++;
    const cx = Math.floor((lon2x(r.lon) - px0) / CELL), cy = Math.floor((lat2y(r.lat) - py0) / CELL);
    for (let k = -2; k <= 2; k++) for (let j = -2; j <= 2; j++) {
      const xx = cx + j, yy = cy + k;
      if (xx >= 0 && yy >= 0 && xx < cw && yy < ch) { const id = comp[yy * cw + xx]; if (id >= 0) real[id] = 1; }
    }
  }
  /* auffällige Formen nur verwerfen, wenn dort kein echtes Haus steht (sonst fehlt dessen Wand) */
  let nDrop = 0;
  comps.forEach((c, i) => { if (keep[i] && c.bad && !real[i]) { keep[i] = false; nDrop++; } });
  /* Zufallswerte am Ort festmachen, damit ein Haus in jeder Kachel und Kartenausgabe gleich aussieht */
  const gk = c => (px0 / CELL + c.x0) * 7919 + (py0 / CELL + c.y0) * 104729;

  /* Bodenhöhe nur für behaltene Häuser abfragen; bei nachgebauten zusätzlich +10 m Ost/Nord gegen Felszeichnungen an Steilhängen */
  const mpp = 156543.03392 * Math.cos(lat * Math.PI / 180) / 2 ** Z, cm = CELL * mpp;
  const mLat = 1 / 111320, mLon = 1 / (111320 * Math.cos(lat * Math.PI / 180));
  const pts = [], ptIdx = new Int32Array(comps.length).fill(-1), slopeIdx = new Int32Array(comps.length).fill(-1);
  comps.forEach((c, i) => {
    if (!keep[i]) return;
    const lo = x2lon(px0 + (c.cx + .5) * CELL), la = y2lat(py0 + (c.cy + .5) * CELL);
    ptIdx[i] = pts.length;
    pts.push(C.Cartographic.fromDegrees(lo, la));
    if (!real[i] && terrainOk) {
      slopeIdx[i] = pts.length;
      pts.push(C.Cartographic.fromDegrees(lo + 10 * mLon, la), C.Cartographic.fromDegrees(lo, la + 10 * mLat));
    }
  });
  if (terrainOk && pts.length) await C.sampleTerrainMostDetailed(viewer.terrainProvider, pts);
  if (token !== buildToken) return null;
  /* Felszeichnungen der alpinen Siegfriedkarte aussortieren: an Steilhängen > 40° (oder steilen Hochalpen-Kleinflecken) stehen keine Häuser */
  if (terrainOk) comps.forEach((c, i) => {
    if (!keep[i] || real[i] || slopeIdx[i] < 0) return;
    const h0 = pts[ptIdx[i]].height, hE = pts[slopeIdx[i]].height, hN = pts[slopeIdx[i] + 1].height;
    if (!Number.isFinite(h0) || !Number.isFinite(hE) || !Number.isFinite(hN)) return;
    const slope = Math.hypot((hE - h0) / 10, (hN - h0) / 10);
    if (slope > 0.85 || (h0 > 1600 && slope > 0.58 && c.n < 30)) { keep[i] = false; nDrop++; }
  });
  /* Gefilterte Hausmaske für den Boden (inkl. Kachelrand, ohne Text, Gleisfelder und Felszeichnungen) */
  const bldg = new Uint8Array(cw * ch);
  for (let i = 0; i < cw * ch; i++) { const id = comp[i]; if (id >= 0 && keep[id]) bldg[i] = 1; }
  /* Kacheln: nur Häuser, deren Mitte in der Kachel liegt (die übrigen baut die Nachbarkachel) */
  if (emit) comps.forEach((c, i) => { if (keep[i] && !emit(c)) keep[i] = false; });

  comps.forEach((c, id) => {
    if (!keep[id]) return;
    const r = hash(gk(c) + 1);
    c.floors = c.n > 700 ? 3 : c.n > 150 ? 3 + Math.round(r) : c.n > 35 ? 2 + Math.round(r * 2) : 2;
    c.base = (ptIdx[id] >= 0 ? pts[ptIdx[id]].height || 0 : 0) - 1.5;
    c.h = c.floors * 3.3 + 1.5;
    c.wall = C.Color.fromCssColorString(WALL[Math.floor(r * WALL.length)]);
    c.roof = C.Color.fromCssColorString(c.n > 700 ? '#5c5a56' : ROOF[Math.floor(hash(gk(c) + 77) * ROOF.length)]);
    c.ew = (c.x1 - c.x0) >= (c.y1 - c.y0);          /* First in Längsrichtung */
    c.half = c.ew ? (c.y1 - c.y0 + 1) / 2 : (c.x1 - c.x0 + 1) / 2;
    c.mid = c.ew ? (c.y0 + c.y1) / 2 : (c.x0 + c.x1) / 2;
    c.hall = c.n > 700;
  });
  /* Minecraft-Stufendach: je Block-Reihe näher am First eine Stufe höher */
  const roofH = (c, line) => {
    if (c.hall) return 1.0;
    const steps = Math.max(0, Math.floor(c.half - Math.abs(line - c.mid) - 0.01));
    return Math.min(7, 0.9 + steps * cm * 0.65);
  };
  /* Satteldach: Höhe über der Traufe an der Stelle t (Kartenzeile/-spalte), 0,3 m an der Traufe, rund 40° steil, höchstens 7,5 m */
  const gableH = (c, t) => {
    const ridge = Math.min(7.2, c.half * cm * 0.85);
    return 0.3 + ridge * Math.max(0, 1 - Math.abs(t - c.mid) / c.half);
  };

  const roof = new Float32Array(cw * ch).fill(NaN);
  const inst = [], parts = [];   /* parts: [id, Farbe, Dach?] für das Hervorheben */
  const box = (lonC, latC, w, d, z0, hgt, col, meta, kind = 0) => {
    inst.push(new C.GeometryInstance({
      id: meta,
      geometry: wallBox(w, d, hgt, kind, cm),
      modelMatrix: C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(lonC, latC, z0 + hgt / 2)),
      attributes: {color: C.ColorGeometryInstanceAttribute.fromColor(col)}
    }));
  };
  const tint = (col, f) => new C.Color(Math.min(1, col.red * f), Math.min(1, col.green * f), Math.min(1, col.blue * f), 1);
  const cellLon = x => x2lon(px0 + (x + .5) * CELL), cellLat = y => y2lat(py0 + (y + .5) * CELL);

  /* Wände und Dach: Ost-West-Häuser zeilenweise, Nord-Süd-Häuser spaltenweise */
  const pass = (alongX) => {
    const outer = alongX ? ch : cw, inner = alongX ? cw : ch;
    for (let a = 0; a < outer; a++) {
      let b = 0;
      while (b < inner) {
        const at = k => alongX ? comp[a * cw + k] : comp[k * cw + a];
        const id = at(b);
        if (id < 0 || !keep[id] || comps[id].ew !== alongX) { b++; continue; }
        let n = 1; while (b + n < inner && at(b + n) === id) n++;
        const c = comps[id], gable = !blocky && !c.hall;
        const rh = gable ? gableH(c, Math.min(a + 0.5, Math.max(a - 0.5, c.mid))) : roofH(c, a), top = c.base + c.h + rh;
        for (let k = 0; k < n; k++) roof[alongX ? a * cw + b + k : (b + k) * cw + a] = top;
        if (!real[id]) {
          const lonC = alongX ? x2lon(px0 + (b + n / 2) * CELL) : cellLon(a);
          const latC = alongX ? cellLat(a) : y2lat(py0 + (b + n / 2) * CELL);
          const w = alongX ? n * cm : cm, d = alongX ? cm : n * cm;
          const shade = 0.94 + hash((a + (alongX ? py0 : px0) / CELL) * 7919 + b + (alongX ? px0 : py0) / CELL) * 0.1;
          const wc = tint(c.wall, shade), rc = tint(c.roof, shade * (gable ? 1 : 1 - 0.06 * ((Math.abs(a - c.mid) | 0) % 2)));
          const far = reg === NO_REG;   /* fern: noch nicht mit dem Register abgeglichen */
          const mw = {gen: year, floors: c.floors, hall: c.hall, far};
          box(lonC, latC, w, d, c.base, c.h, wc, mw, c.hall ? 2 : 1);
          parts.push([mw, wc, 0]);
          if (!gable) {
            const mr = {gen: year, floors: c.floors, hall: c.hall, far};
            box(lonC, latC, w, d, c.base + c.h, rh, rc, mr);
            parts.push([mr, rc, 1]);
          } else {
            /* Satteldach: Reihe als schräge Platte; liegt der First in der Reihe, zwei Platten bis zum First */
            const segs = c.mid > a - 0.5 && c.mid < a + 0.5 ? [[a - 0.5, c.mid], [c.mid, a + 0.5]] : [[a - 0.5, a + 0.5]];
            for (const [s0, s1] of segs) {
              const tc = (s0 + s1) / 2, hmax = Math.max(gableH(c, s0), gableH(c, s1));
              const sw = alongX ? n * cm : (s1 - s0) * cm, sd = alongX ? (s1 - s0) * cm : n * cm;
              /* q: Meter quer zum First in der lokalen Achse (Nord bei Ost-West-Häusern, sonst Ost); Kartenzeilen wachsen nach Süden */
              const tOf = q => alongX ? tc - q / cm : tc + q / cm;
              const slope = (gableH(c, tOf(0.5)) - gableH(c, tOf(-0.5)));
              const mr = {gen: year, floors: c.floors, hall: c.hall, far};
              inst.push(new C.GeometryInstance({
                id: mr,
                geometry: gableBox(sw, sd, hmax, alongX ? 1 : 0, q => gableH(c, tOf(q)), slope, (b + n / 2) * cm * (alongX ? 1 : -1)),
                modelMatrix: C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(alongX ? lonC : cellLon(tc), alongX ? cellLat(tc) : latC, c.base + c.h + hmax / 2)),
                attributes: {color: C.ColorGeometryInstanceAttribute.fromColor(rc)}
              }));
              parts.push([mr, rc, 1]);
            }
          }
        }
        b += n;
      }
    }
  };
  pass(true); pass(false);

  /* Fenster zeichnet der Wand-Shader als Muster (WALL_FS); als Klotz bleibt nur eine Tür pro Haus auf der Südseite */
  const door = C.Color.fromCssColorString('#4a3326');
  let nGen = 0;
  const doorDone = new Uint8Array(comps.length);
  /* ferne Kacheln (lite): ohne Türen */
  if (!lite) for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
    const id = comp[cy * cw + cx];
    if (id < 0 || !keep[id] || real[id] || doorDone[id] || comps[id].hall) continue;
    const ny = cy + 1;
    if (ny < ch && comp[ny * cw + cx] === id) continue;
    const off = cm / 2 + 0.12;
    box(cellLon(cx), cellLat(cy) - off * mLat, 1.1, 0.2, comps[id].base + 1.5, 2.2, door);
    doorDone[id] = 1;
  }
  comps.forEach((c, i) => { if (keep[i] && !real[i]) nGen++; });
  /* für den Export: Mittelpunkt, Fläche und geschätzte Geschosse der rekonstruierten Häuser */
  const recs = [];
  comps.forEach((c, i) => { if (keep[i] && !real[i]) recs.push({lon: x2lon(px0 + (c.cx + .5) * CELL), lat: y2lat(py0 + (c.cy + .5) * CELL), m2: Math.round(c.n * cm * cm), floors: c.hall ? 1 : c.floors}); });

  const prim = inst.length ? scene.primitives.add(new C.Primitive({
    geometryInstances: inst,
    appearance: wallAppearance(),
    compressVertices: false,   /* Texturkoordinaten sind Blöcke und Geschosse, nicht 0–1 */
    asynchronous: true,
    shadows: C.ShadowMode.ENABLED
  })) : null;
  if (prim) prim.show = false;
  return {year, prim, roof, nGen, nOld, occ, bldg, wat, parts, hl: false, nDrop, recs, full: !lite};
}

/* ---------- Boden: Pflaster in Gassen und auf Plätzen, sonst Wiese, Bäche blau ---------- */
let blocky = false;
function setBlocky(on){
  const changed = blocky !== on;
  blocky = on; $('blockOn').checked = on;
  /* Dachform (Stufen- oder Satteldach) steckt in der Geometrie: nachgebaute Häuser neu aufbauen */
  if (changed && world.chunks.size) { buildToken++; for (const [k, c] of [...world.chunks]) unloadChunk(k, c); world.done = false; schedTick(); }
  if (bldTs && bldTs.customShader) bldTs.customShader.setUniform('u_blocky', on ? 1 : 0);
  refreshGrounds();
}
function makeGround(c){
  if (c.ground) { scene.primitives.remove(c.ground); c.ground = null; }
  c.groundFor = c.shown;
  const ed = c.eds.get(c.shown);
  /* Boden auch für mittlere Kacheln (mit Register): sonst endet er mitten im Bild mit einer harten Kante, etwa auf Flüssen und Seen */
  c.groundFull = groundWanted(ed);
  if (!c.groundFull || !$('groundOn').checked) return;
  const {cw, ch} = c, m = MARGIN / CELL, n = CHUNK / CELL, src = ed.bldg || ed.occ;
  /* Abstand zum nächsten Haus über 8-Nachbar-Chamfer-Sweep (Zehntel-Zellen: 10 gerade, 14 diagonal → runde statt treppige Ränder) */
  const dist = new Int16Array(cw * ch);
  for (let i = 0; i < cw * ch; i++) dist[i] = src[i] ? 0 : 999;
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const i = y * cw + x; let v = dist[i]; if (!v) continue;
    if (x > 0 && dist[i - 1] + 10 < v) v = dist[i - 1] + 10;
    if (y > 0) {
      if (dist[i - cw] + 10 < v) v = dist[i - cw] + 10;
      if (x > 0 && dist[i - cw - 1] + 14 < v) v = dist[i - cw - 1] + 14;
      if (x < cw - 1 && dist[i - cw + 1] + 14 < v) v = dist[i - cw + 1] + 14;
    }
    dist[i] = v;
  }
  for (let y = ch - 1; y >= 0; y--) for (let x = cw - 1; x >= 0; x--) {
    const i = y * cw + x; let v = dist[i]; if (!v) continue;
    if (x < cw - 1 && dist[i + 1] + 10 < v) v = dist[i + 1] + 10;
    if (y < ch - 1) {
      if (dist[i + cw] + 10 < v) v = dist[i + cw] + 10;
      if (x < cw - 1 && dist[i + cw + 1] + 14 < v) v = dist[i + cw + 1] + 14;
      if (x > 0 && dist[i + cw - 1] + 14 < v) v = dist[i + cw - 1] + 14;
    }
    dist[i] = v;
  }
  /* Bebauungsdichte (Summenbild, Fenster rund 45 m): in der Stadt sind Gassen und Plätze gepflastert, auf dem Land nur der Hof */
  const S = new Int32Array((cw + 1) * (ch + 1));
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) S[(y + 1) * (cw + 1) + x + 1] = src[y * cw + x] + S[y * (cw + 1) + x + 1] + S[(y + 1) * (cw + 1) + x] - S[y * (cw + 1) + x];
  const dens = (x, y) => { const a = Math.max(0, x - 7), b = Math.max(0, y - 7), e = Math.min(cw, x + 8), f = Math.min(ch, y + 8);
    return (S[f * (cw + 1) + e] - S[b * (cw + 1) + e] - S[f * (cw + 1) + a] + S[b * (cw + 1) + a]) / ((e - a) * (f - b)); };
  /* Wasser: Seen sind auf der Karte schraffiert; Lücken zwischen den blauen Linien schliessen (trennbar 1D-waagrecht + 1D-senkrecht) */
  const grow1 = (arr, r, any, horiz) => { const out = new Uint8Array(cw * ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { let hit = any ? 0 : 1;
      for (let k = -r; k <= r; k++) {
        const xx = horiz ? x + k : x, yy = horiz ? y : y + k;
        const v = xx < 0 || yy < 0 || xx >= cw || yy >= ch ? (any ? 0 : 1) : arr[yy * cw + xx];
        if (any && v) { hit = 1; break; } if (!any && !v) { hit = 0; break; }
      }
      out[y * cw + x] = hit; }
    return out; };
  const grow = (arr, r, any) => grow1(grow1(arr, r, any, true), r, any, false);
  const wat = grow(grow(ed.wat, 2, true), 2, false);
  const cv = document.createElement('canvas'); cv.width = n; cv.height = n;
  const g = cv.getContext('2d'), img = g.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const gx = x + m, gy = y + m, i = gy * cw + gx, o = (y * n + x) * 4;
    const d = dist[i] / 10, wet = wat[i];
    const nb = (gx > 0 ? wat[i - 1] : 0) + (gx < cw - 1 ? wat[i + 1] : 0) + (gy > 0 ? wat[i - cw] : 0) + (gy < ch - 1 ? wat[i + cw] : 0);
    const pRad = 1.6 + Math.min(1, Math.max(0, (dens(gx, gy) - 0.08) / 0.16)) * 4.4;
    img.data[o]     = wet ? 0 : Math.max(0, Math.min(255, Math.round((pRad + 0.8 - d) / 1.6 * 255)));   /* Pflaster: weicher Übergang */
    img.data[o + 1] = wet ? Math.round((0.65 + 0.35 * nb / 4) * 255) : Math.round(nb / 4 * 90);         /* Wasser: weiches Ufer */
    img.data[o + 2] = wet ? 0 : Math.max(0, Math.min(255, Math.round((7.5 - d) / 5.5 * 255)));          /* Garten: weich auslaufend */
    img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const x0 = c.tx * CHUNK, y0 = c.ty * CHUNK;
  const west = x2lon(x0), east = x2lon(x0 + CHUNK), north = y2lat(y0), south = y2lat(y0 + CHUNK);
  const mpp = 156543.03392 * Math.cos(c.lat * Math.PI / 180) / 2 ** Z;
  const stone = 0.22;                                         /* Pflasterstein in Metern */
  const material = new C.Material({ fabric: { uniforms: { blocky: blocky ? 1 : 0, image: cv, repeat: new C.Cartesian2(CHUNK * mpp / stone, CHUNK * mpp / stone) }, source: GROUND_FS } });
  c.ground = scene.primitives.add(new C.GroundPrimitive({
    geometryInstances: new C.GeometryInstance({ geometry: new C.RectangleGeometry({ rectangle: C.Rectangle.fromDegrees(west, south, east, north), vertexFormat: C.MaterialAppearance.MaterialSupport.TEXTURED.vertexFormat }) }),
    appearance: new C.MaterialAppearance({ material, translucent: true, materialSupport: C.MaterialAppearance.MaterialSupport.TEXTURED }),
    classificationType: C.ClassificationType.TERRAIN
  }));
  /* Themen aus Bundesdaten sichtbar lassen: GroundPrimitive liegt über den Kartenebenen und wird bei aktiven Themen oder im Heute-Modus ausgeblendet */
  c.ground.show = !present && $('groundOn').checked && !themeLayers.length;
}
const groundWanted = ed => !!ed && (ed.full || (ed.level ?? 0) >= 1);
function refreshGrounds(){ for (const c of world.chunks.values()) makeGround(c); }
function syncGroundShow(){ const show = !present && $('groundOn').checked && !themeLayers.length; for (const c of world.chunks.values()) if (c.ground) c.ground.show = show; }

/* Rekonstruierte Häuser hervorheben: Wände und Dächer bläulich, damit sie sich von belegten abheben */
const HL_WALL = C.Color.fromCssColorString('#9fbfe0'), HL_ROOF = C.Color.fromCssColorString('#4a74a6');
let recHl = false, recHlDirty = false;
function recolor(ed, on){
  ed.hl = on;
  const tmp = new C.Color();
  for (const [id, col, isRoof] of ed.parts) {
    const at = ed.prim.getGeometryInstanceAttributes(id);
    if (!at) continue;
    const c = on ? C.Color.lerp(col, isRoof ? HL_ROOF : HL_WALL, 0.7, tmp) : col;
    at.color = C.ColorGeometryInstanceAttribute.toValue(c, at.color);
  }
}
$('recHl').addEventListener('change', e => { recHl = e.target.checked; recHlDirty = true; $('lgRec').style.background = recHl ? '#9fbfe0' : '#bfa98a'; });

/* ---------- Analyse-Modus: Gebäude nach Bauepoche (Baujahr bzw. Bauperiode im GWR) ---------- */
const EPOCHS = [
  {max: 1849, label: 'vor 1850', col: '#5b2a1a'}, {max: 1879, label: '1850–1879', col: '#93401f'},
  {max: 1899, label: '1880–1899', col: '#c8662c'}, {max: 1918, label: '1900–1918', col: '#e3a23f'},
  {max: 1945, label: '1919–1945', col: '#cdbf3e'}, {max: 1980, label: '1946–1980', col: '#79ad62'},
  {max: 2000, label: '1981–2000', col: '#348a86'}, {max: Infinity, label: 'ab 2001', col: '#2f5c9c'}];
const EP_OLD = {label: 'vor 1919, Jahr unbekannt', col: '#b67f95'}, EP_NONE = {label: 'ohne Baujahr', col: '#9b9b9b'};
EPOCHS.forEach(e => { e.c = C.Color.fromCssColorString(e.col); }); EP_OLD.c = C.Color.fromCssColorString(EP_OLD.col); EP_NONE.c = C.Color.fromCssColorString(EP_NONE.col);
const epochOf = r => !r ? EP_NONE : (!r.exact && r.y === PERIOD[8011]) ? EP_OLD : EPOCHS.find(e => r.y <= e.max);
const epochColor = { evaluateColor: (f, res) => C.Color.clone(epochOf(gwr.all.get(Number(f.getProperty('EGID')))).c, res) };
/* «Neu seit der letzten Kartenausgabe»: belegte Häuser mit genauem Baujahr zwischen vorheriger Ausgabe und gewähltem Jahr */
let newFrom = null;
const NEW_C = C.Color.fromCssColorString('#22a35a'), OLD_C = C.Color.fromCssColorString('#d6d1c6');
const newColor = { evaluateColor: (f, res) => {
  const r = gwr.all.get(Number(f.getProperty('EGID')));
  return C.Color.clone(newFrom !== null && r && r.exact && r.y > newFrom && r.y <= gwr.year ? NEW_C : OLD_C, res);
} };
let analysis = false;   /* false, 'epoch' oder 'new' */
function setAnalysis(mode){
  analysis = mode;
  const on = !!mode, col = mode === 'new' ? newColor : epochColor;
  $('epochOn').checked = mode === 'epoch'; $('newOn').checked = mode === 'new';
  $('epochBox').hidden = !on;
  if (bldTs) {
    bldTs.customShader = on ? undefined : bldShader;
    bldTs.colorBlendMode = C.Cesium3DTileColorBlendMode.MIX;
    bldTs.colorBlendAmount = on ? 0.85 : 0.6;
    bldTs.style.color = on ? col : specColor;
    bldTs.makeStyleDirty();
  }
  updateStats();
}
let stats = null;   /* letzte Zählung für den CSV-Export */
function updateStats(){
  if (!analysis) return;
  stats = null;
  const list = $('epochList'); list.textContent = '';
  if (analysis === 'new') {
    const cur = present ? Infinity : gwr.year;
    newFrom = present ? EDITIONS[EDITIONS.length - 1] : (EDITIONS.filter(e => e < (EDITIONS.filter(x => x <= cur).pop() ?? EDITIONS[0])).pop() ?? null);
    if (newFrom === null) { $('epochSum').textContent = `Für ${gwr.year} gibt es keine frühere Kartenausgabe zum Vergleich. Zieh den Regler auf 1900 oder später.`; return; }
    let k = 0; if (gwr.info) for (const r of gwr.info.values()) if (r.exact && r.y > newFrom && r.y <= gwr.year) k++;
    const row = document.createElement('div'), sw = document.createElement('i'), lab = document.createElement('span'), num = document.createElement('b');
    sw.style.background = '#22a35a'; lab.textContent = `neu ${newFrom + 1}–${present ? 'heute' : gwr.year}`; num.textContent = k;
    row.append(sw, lab, num); list.appendChild(row);
    let all = 0; if (gwr.info) for (const r of gwr.info.values()) if (r.y <= gwr.year) all++;
    stats = {kind: 'neu', rows: [{label: lab.textContent, n: k}, {label: `bis ${newFrom} oder ohne genaues Baujahr`, n: all - k}], total: all};
    $('epochSum').textContent = `Grün: belegte Gebäude mit genauem Baujahr nach der Kartenausgabe ${newFrom}, die heute noch stehen. Abgerissene Neubauten dieser Zeit fehlen. Quelle: GWR (BFS).`;
    return;
  }
  const all = [...EPOCHS, EP_OLD], n = new Map(all.map(e => [e, 0]));
  let total = 0;
  if (gwr.info) for (const r of gwr.info.values()) if (r.y <= gwr.year) { n.set(epochOf(r), n.get(epochOf(r)) + 1); total++; }
  const mx = Math.max(1, ...n.values());
  for (const e of all) {
    if (!n.get(e)) continue;
    const row = document.createElement('div'), sw = document.createElement('i'), lab = document.createElement('span'), num = document.createElement('b');
    const bar = document.createElement('s'), fill = document.createElement('u');
    sw.style.background = e.col; lab.textContent = e.label; num.textContent = n.get(e);
    fill.style.width = (n.get(e) / mx * 100).toFixed(1) + '%'; fill.style.background = e.col; bar.appendChild(fill);
    row.append(sw, lab, num, document.createElement('span'), bar);
    list.appendChild(row);
  }
  stats = {kind: 'epoche', rows: all.map(e => ({label: e.label, n: n.get(e)})), total};
  const nGen = genCount();
  $('epochSum').textContent = `${total} belegte Gebäude in den geladenen Kacheln bis ${present ? 'heute' : gwr.year}` + (nGen && !present ? ` · dazu ${nGen} rekonstruierte (Karte ${world.edition}), nicht eingefärbt` : '') + '. Quelle: GWR (BFS).';
}
$('epochOn').addEventListener('change', e => setAnalysis(e.target.checked ? 'epoch' : false));
$('newOn').addEventListener('change', e => setAnalysis(e.target.checked ? 'new' : false));
/* Statistik als CSV: Epoche, Anzahl, Anteil, Jahr, Ort, Lage und Quelle (für Forschung und Unterricht) */
$('epochCsv').addEventListener('click', () => {
  if (!stats || !gwr.info || !world.focus) { toast('Zuerst ein Gebiet bauen'); return; }
  const yr = present ? 'heute' : gwr.year, [E, N] = toLV95(world.focus[0], world.focus[1]);
  const esc = v => { const t = String(v ?? ''); return /[;"\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const link = permalink();   /* Link auf die Ansicht beim Export, zum Nachvollziehen */
  const pct = v => stats.total ? (v / stats.total * 100).toFixed(1) : '0.0';
  const lines = [['auswertung', 'kategorie', 'anzahl', 'anteil_prozent', 'stand_jahr', 'ort', 'mitte_e_lv95', 'mitte_n_lv95', 'gebiet', 'quelle', 'siegfried_blatt', 'abgerufen_am', 'ansicht_link'].join(';'),
    ...stats.rows.map(r => [stats.kind, r.label, r.n, pct(r.n), yr, placeName, Math.round(E), Math.round(N), 'geladene Kacheln um den Standort',
      'Gebäuderegister GWR (BFS), nur heute noch stehende Gebäude; Bauperiode «vor 1919» ohne genaues Jahr', sheetTxt(), today(), link].map(esc).join(';')),
    ['summe', 'alle belegten Gebäude', stats.total, '100.0', yr, placeName, Math.round(E), Math.round(N), '', '', sheetTxt(), today(), link].map(esc).join(';')];
  download(`bauepochen-${fileSlug()}-${yr}.csv`, '\ufeff' + lines.join('\r\n'), 'text/csv;charset=utf-8');
  toast('Statistik gespeichert');
});

/* Alle Gebäude neu auswerten ist teuer: beim Ziehen am Regler höchstens alle 150 ms */
let styleT = 0;
function styleDirty(ms = 150){
  if (styleT) return;
  styleT = setTimeout(() => { styleT = 0; if (bldTs) bldTs.makeStyleDirty(); }, ms);
}
/* Jahr anwenden: echte Häuser nach Baujahr, nachgebaute aus der passenden Kartenausgabe jeder Kachel */
/* nur Kacheln mit Gebäuderegister zählen: ferne Klötze sind noch nicht in belegt und rekonstruiert unterschieden */
function genCount(){ let n = 0; for (const c of world.chunks.values()) { const ed = c.eds.get(c.shown); if (ed && ed.level >= 1) n += ed.nGen; } return n; }
function showChunk(c){
  if (!c.eds.size) return;
  const avail = [...c.eds.keys()].sort((a, b) => a - b);
  const pick = c.eds.has(world.edition) ? world.edition : (avail.filter(e => e <= world.edition).pop() ?? avail[0]);
  for (const [e, ed] of c.eds) if (ed.prim) ed.prim.show = e === pick && $('genOn').checked && !present;
  c.shown = pick;
  if (c.groundFor !== pick || c.groundFull !== groundWanted(c.eds.get(pick))) makeGround(c);
}
function applyYear(y){
  gwr.year = y;
  markTicks();
  styleDirty();
  world.edition = EDITIONS.filter(e => e <= y).pop() ?? EDITIONS[0];
  for (const c of world.chunks.values()) showChunk(c);
  updateStories();
  if (present) { say('Heute: Luftbild, alle 3D-Gebäude und Bäume von swisstopo.'); updateStats(); return; }
  if (!world.chunks.size) return;
  sayStatus();
  updateStats();
}

/* Gebäuderegister einer Kachel (mit Rand), 30 Tage zwischengespeichert */
const gwrP = new Map();   /* laufende oder fertige Abfragen je Kachel, damit nichts doppelt geladen wird */
function chunkGwr(c){ return gwrFor(c.tx, c.ty); }
function gwrFor(tx, ty){
  const k = chunkKey(tx, ty);
  if (!gwrP.has(k)) {
    if (gwrP.size > 300) gwrP.clear();
    gwrP.set(k, (async () => {
      const key = `gwrc:v1:${tx}:${ty}`, gc = await idbGet(key);
      if (gc && gc.reg instanceof Map && Date.now() - gc.t < 30 * 864e5) return gc.reg;
      const px0 = tx * CHUNK - MARGIN, W = CHUNK + 2 * MARGIN;
      const reg = await loadGwr(x2lon(px0), y2lat(ty * CHUNK - MARGIN + W), x2lon(px0 + W), y2lat(ty * CHUNK - MARGIN), () => {}, 1);
      if (reg.size) idbPut(key, {t: Date.now(), reg}); else gwrP.delete(k);
      return reg;
    })());
  }
  return gwrP.get(k);
}
let infoT = 0;
function scheduleInfo(){
  clearTimeout(infoT);
  infoT = setTimeout(() => { gwr.info = new Map(); for (const c of world.chunks.values()) if (c.reg) for (const [id, r] of c.reg) gwr.info.set(id, r); updateStats(); }, 300);
}
/* Detailstufen: 2 = nah (Register, Fenster, Pflaster), 1 = mittel (Register, ohne Fenster), 0 = fern (nur Kartenhäuser) */
const NO_REG = new Map();
async function loadChunk(tx, ty, e, level){
  const k = chunkKey(tx, ty);
  let c = world.chunks.get(k);
  if (!c) {
    const W = CHUNK + 2 * MARGIN;
    c = {tx, ty, px0: tx * CHUNK - MARGIN, py0: ty * CHUNK - MARGIN, W, H: W, cw: W / CELL, ch: W / CELL, lat: y2lat((ty + 0.5) * CHUNK),
         eds: new Map(), pending: new Set(), reg: null, ground: null, groundFor: null, shown: null, fail: 0};
    world.chunks.set(k, c);
  }
  const token = buildToken;
  c.pending.add(e);
  try {
    if (!c.reg && level >= 1) {
      const reg = await chunkGwr(c);
      if (token !== buildToken || world.chunks.get(k) !== c) return;
      c.reg = reg;
      for (const [id, r] of reg) { gwr.years.set(id, r.y); gwr.all.set(id, r); }
      styleDirty(600); scheduleInfo();   /* beim Laden seltener neu auswerten, sonst ruckelt es */
    }
    const m0 = MARGIN / CELL, m1 = (MARGIN + CHUNK) / CELL;
    /* fern ohne Register: alle Häuser der Karte als Klötze; heute noch stehende zeigt erst die mittlere Stufe echt */
    const ed = await buildEdition({px0: c.px0, py0: c.py0, W: c.W, H: c.H, cw: c.cw, ch: c.ch, lat: c.lat}, e, c.reg || NO_REG, token,
      cc => cc.cx + 0.5 >= m0 && cc.cx + 0.5 < m1 && cc.cy + 0.5 >= m0 && cc.cy + 0.5 < m1, level < 2);
    if (!ed) return;
    ed.level = c.reg ? Math.max(1, level) : 0;
    if (token !== buildToken || world.chunks.get(k) !== c) { if (ed.prim) scene.primitives.remove(ed.prim); return; }
    const prev = c.eds.get(e);
    c.eds.set(e, ed);
    showChunk(c);
    /* die vereinfachte Fassung erst entfernen, wenn die neue gezeichnet ist: kein Aufblitzen */
    if (prev && prev.prim) { const pp = prev.prim; setTimeout(() => scene.primitives.remove(pp), 400); }
    if (world.pendingWalk && chunkReadyAt(world.pendingWalk[0], world.pendingWalk[1])) {
      const pt = world.pendingWalk; world.pendingWalk = null; spawn(densestStreet(pt[0], pt[1]));
    }
    $('introWalk').disabled = false;
  } catch (err) { console.error(err); c.fail++; }
  finally { c.pending.delete(e); }
}
function unloadChunk(k, c){
  for (const ed of c.eds.values()) if (ed.prim) scene.primitives.remove(ed.prim);
  if (c.ground) scene.primitives.remove(c.ground);
  world.chunks.delete(k);
  scheduleInfo();
}
/* Wo geladen wird: beim Gehen am Standort, beim Fliegen in der Bildmitte; hoch oben bleibt alles, wie es ist */
function currentFocus(){
  if (world.forced) {
    if (C.Cartesian3.distance(world.forced.cam, camera.position) < 150) return world.forced.pt;
    world.forced = null;
  }
  const c = C.Cartographic.fromCartesian(camera.position), g = globe.getHeight(c);
  if (g === undefined || c.height - g > 1500) return world.focus;
  if (walk) return [C.Math.toDegrees(c.longitude), C.Math.toDegrees(c.latitude)];
  return centerLonLat();
}
const NEAR = 2;           /* rundherum volle Details (Fenster, Türen, Pflaster) */
const MID = 5;            /* bis hier mit Gebäuderegister: echte Altbauten statt Klötzen */
const MAX_CHUNKS = PHONE ? 140 : 320;   /* Obergrenze, damit der Speicher nicht vollläuft (Handy: weniger) */
const KM = 410;           /* eine Kachel in Metern (Zoomstufe 16, Schweiz) */
function sayStatus(){
  if (present) return;
  if (!world.done) { say(`Lade die Umgebung: ${world.ready} von ${world.want} Kacheln …`); return; }
  let nOldNow = 0; if (gwr.info) for (const r of gwr.info.values()) if (r.y <= gwr.year) nOldNow++;
  say(`${gwr.year}: ${nOldNow} echte Altbauten und ${genCount()} nachgebaute Häuser (Karte ${world.edition}) in der Umgebung. Zieh am Jahr-Regler für den Zeitsprung.`);
}
/* Wie weit reicht der Blick? Strahl durch den oberen Bildrand bis zum Boden, sonst bis zur Obergrenze (Horizont) */
function reach(){
  const cap = PHONE ? (walk ? 2500 : 3500) : (walk ? 6000 : 8000);
  try {
    const ray = camera.getPickRay(new C.Cartesian2(canvas.clientWidth / 2, Math.max(2, canvas.clientHeight * 0.02)));
    const hit = ray && globe.pick(ray, scene);
    if (hit) return Math.min(cap, C.Cartesian3.distance(hit, camera.position) + 300);
  } catch (e) {}
  return cap;
}
const needLevel = d => d <= NEAR + 0.5 ? 2 : d <= MID + 0.5 ? 1 : 0;
const _sph = new C.BoundingSphere(new C.Cartesian3(), 320);
const _cartoSched = new C.Cartographic();
function schedTick(){
  if (!terrainOk || present) { building = false; return; }
  const f = currentFocus(); if (!f) return;
  world.focus = f;
  C.Cartographic.fromCartesian(camera.position, C.Ellipsoid.WGS84, _cartoSched);
  const gh = globe.getHeight(_cartoSched);
  const R = Math.max(NEAR + 1, reach() / KM), Rc = Math.ceil(R), Rkeep = Math.max(R, PHONE ? 5 : 8) + 1.5;
  const fx = lon2x(f[0]) / CHUNK, fy = lat2y(f[1]) / CHUNK;
  const dOf = (tx, ty) => Math.hypot(tx + 0.5 - fx, ty + 0.5 - fy);
  const inCH = (tx, ty) => { const lo = x2lon((tx + 0.5) * CHUNK), la = y2lat((ty + 0.5) * CHUNK); return lo >= 5.8 && lo <= 10.6 && la >= 45.7 && la <= 47.9; };
  /* im Bild? Kachel als Kugel auf Bodenhöhe gegen den Sichtkegel der Kamera prüfen */
  let cull = null;
  try { cull = camera.frustum.computeCullingVolume(camera.position, camera.direction, camera.up); } catch (e) {}
  const visible = (tx, ty) => {
    if (!cull) return true;
    C.Cartesian3.fromDegrees(x2lon((tx + .5) * CHUNK), y2lat((ty + .5) * CHUNK), gh ?? 450, C.Ellipsoid.WGS84, _sph.center);
    return cull.computeVisibility(_sph) !== C.Intersect.OUTSIDE;
  };
  /* weit entfernte Kacheln entladen (mit Spielraum, damit beim Umschauen nichts neu lädt), mittlere nur mit der aktuellen Kartenausgabe */
  for (const [k, c] of world.chunks) {
    const d = dOf(c.tx, c.ty);
    if (d > Rkeep && !c.pending.size) unloadChunk(k, c);
    else if (d > 2.2) for (const [e, ed] of c.eds) if (e !== c.shown && !c.pending.has(e)) { if (ed.prim) scene.primitives.remove(ed.prim); c.eds.delete(e); }
  }
  if (world.chunks.size > MAX_CHUNKS) {
    const far = [...world.chunks].filter(([, c]) => !c.pending.size && dOf(c.tx, c.ty) > NEAR + 1 && !visible(c.tx, c.ty))
      .sort((a, b) => dOf(b[1].tx, b[1].ty) - dOf(a[1].tx, a[1].ty));
    for (const [k, c] of far.slice(0, world.chunks.size - MAX_CHUNKS)) unloadChunk(k, c);
  }
  /* nächste fehlende Kachel: zuerst rundherum, dann was im Bild liegt, die nächste zuerst */
  let best = null, bestS = 1e9, want = 0, ready = 0;
  for (let j = -Rc - 1; j <= Rc + 1; j++) for (let i = -Rc - 1; i <= Rc + 1; i++) {
    const tx = Math.floor(fx) + i, ty = Math.floor(fy) + j, d = dOf(tx, ty);
    if (d > R + 0.5 || !inCH(tx, ty)) continue;
    const lv = needLevel(d);
    if (lv < 2 && !visible(tx, ty)) continue;
    want++;
    const c = world.chunks.get(chunkKey(tx, ty)), ed = c && c.eds.get(world.edition);
    if (ed && ed.level >= lv) { ready++; continue; }
    if (c && (c.pending.has(world.edition) || c.fail >= 2)) continue;
    const sc = d + (ed ? 2 : 0);   /* fehlende Kacheln vor dem Verfeinern vorhandener */
    if (sc < bestS) { bestS = sc; best = [tx, ty, world.edition, lv]; }
  }
  /* alles da: für die nahen Kacheln die übrigen Kartenausgaben vorbereiten, damit der Zeitregler sofort umschaltet */
  if (!best) for (const c of world.chunks.values()) {
    const d = dOf(c.tx, c.ty);
    if (d > 1.6 || c.fail >= 2 || d >= bestS) continue;
    const e = EDITIONS.find(x => !c.eds.has(x) && !c.pending.has(x));
    if (e !== undefined) { bestS = d; best = [c.tx, c.ty, e, 2]; }
  }
  world.want = want; world.ready = ready;
  const wasDone = world.done; world.done = ready >= want;
  building = !world.done;
  if (!world.done) setProg(ready / Math.max(1, want));
  if (!world.done || !wasDone) { if (world.done) setProg(1); sayStatus(); }
  if (!best || world.busy >= 4) return;
  world.busy++;
  loadChunk(best[0], best[1], best[2], best[3]).finally(() => { world.busy--; schedTick(); });
}
setInterval(schedTick, 300);
/* An einem Ort sofort mit dem Laden beginnen (Suche, Start, Teleport) */
function buildHouses(center){
  const [lon, lat] = center || centerLonLat();
  if (bldTs && bldTs.customShader) bldTs.customShader.setUniform('u_up', C.Ellipsoid.WGS84.geodeticSurfaceNormal(C.Cartesian3.fromDegrees(lon, lat), new C.Cartesian3()));
  world.forced = {pt: [lon, lat], cam: C.Cartesian3.clone(camera.position)};
  if (!present) $('bld').checked = false;   /* im Heute-Modus (z. B. Link mit mode=now) bleiben alle heutigen Gebäude an */
  buildingLayer().catch(() => {});
  schedTick();
}
/* Gebäuderegister rund um den Startort schon abfragen, während Cesium noch das Gelände lädt */
{ const st = LINK ? LINK.c : [8.7290, 47.4997], tx = Math.floor(lon2x(st[0]) / CHUNK), ty = Math.floor(lat2y(st[1]) / CHUNK);
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) gwrFor(tx + i, ty + j); }
/* «Hier neu bauen»: alle Kacheln verwerfen und um die Bildmitte neu laden */
$('build').addEventListener('click', () => { buildToken++; for (const [k, c] of [...world.chunks]) unloadChunk(k, c); world.done = false; buildHouses(); });

/* ---------- Ortssuche ganze Schweiz (geo.admin.ch) ---------- */
const plain = t => String(t || '').replace(/<[^>]+>/g, '').replace(/^[a-z_]+_\s*/, '').trim();
/* Zuletzt gewählte Orte (bis fünf): nur Name und Lage, nur in diesem Browser gespeichert; im Kiosk nichts */
const RECENT_K = 'zr-orte';
function loadRecent(){
  if (KIOSK) return [];
  try {
    const a = JSON.parse(localStorage.getItem(RECENT_K) || '[]');
    return (Array.isArray(a) ? a : []).filter(it => it && typeof it.name === 'string' && it.name.trim() && it.lon > 5.5 && it.lon < 11 && it.lat > 45.5 && it.lat < 48)
      .slice(0, 5).map(it => ({name: it.name.slice(0, 120), kind: 'Zuletzt gesucht', lon: +it.lon, lat: +it.lat}));
  } catch (e) { return []; }
}
function saveRecent(it){
  if (KIOSK || it.clear) return;
  try {
    const a = [{name: it.name, lon: it.lon, lat: it.lat}, ...loadRecent().filter(x => x.name !== it.name).map(x => ({name: x.name, lon: x.lon, lat: x.lat}))];
    localStorage.setItem(RECENT_K, JSON.stringify(a.slice(0, 5)));
  } catch (e) {}
}
function attachSearch(inp, list, onPick){
  let timer, items = [], sel = -1, recent = false;
  /* leeres Suchfeld: zuletzt gewählte Orte und «Liste löschen» */
  const showRecent = () => {
    const r = loadRecent();
    items = r.length ? [...r, {clear: true, name: 'Liste löschen', kind: 'Zuletzt gesuchte Orte von diesem Gerät entfernen'}] : [];
    recent = true; sel = -1; render();
  };
  const render = () => {
    list.innerHTML = '';
    items.forEach((it, i) => {
      const li = document.createElement('li');
      li.setAttribute('role', 'option'); li.setAttribute('aria-selected', i === sel);
      li.textContent = it.name;
      const sm = document.createElement('small'); sm.textContent = it.kind; li.appendChild(sm);
      li.addEventListener('mousedown', e => { e.preventDefault(); pick(i); });
      list.appendChild(li);
    });
    list.hidden = !items.length;
  };
  const pick = i => {
    const it = items[i]; if (!it) return;
    if (it.clear) { try { localStorage.removeItem(RECENT_K); } catch (e) {} items = []; render(); toast('Zuletzt gesuchte Orte gelöscht'); return; }
    list.hidden = true; inp.value = it.name; inp.blur(); saveRecent(it); onPick(it);
  };
  inp.addEventListener('focus', () => { if (inp.value.trim().length < 2) showRecent(); });
  inp.addEventListener('input', () => {
    clearTimeout(timer);
    const q = inp.value.trim();
    if (q.length < 2) { showRecent(); return; }
    recent = false;
    timer = setTimeout(async () => {
      try {
        const u = `https://api3.geo.admin.ch/rest/services/api/SearchServer?searchText=${encodeURIComponent(q)}&type=locations&sr=4326&limit=8`;
        const j = await (await fetch(u)).json();
        const KIND = {gg25: 'Gemeinde', address: 'Adresse', zipcode: 'Postleitzahl', sn25: 'Ort/Flurname', kantone: 'Kanton', district: 'Bezirk', parcel: 'Parzelle', gazetteer: 'Ort'};
        const found = (j.results || []).map(r => ({name: plain(r.attrs.label), kind: KIND[r.attrs.origin] || 'Ort', lon: +r.attrs.lon, lat: +r.attrs.lat}))
          .filter(it => Number.isFinite(it.lon) && Number.isFinite(it.lat));
        if (inp.value.trim().length < 2) return;   /* inzwischen geleert: zuletzt gesuchte Orte bleiben */
        items = found; recent = false; sel = -1; render();
      } catch (e) { if (inp.value.trim().length >= 2) { items = []; render(); } }
    }, 220);
  });
  inp.addEventListener('keydown', e => {
    e.stopPropagation();                        /* WASD beim Tippen nicht als Steuerung werten */
    if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); render(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); render(); e.preventDefault(); }
    if (e.key === 'Enter') { if (!(recent && sel < 0)) pick(sel < 0 ? 0 : sel); e.preventDefault(); }
    if (e.key === 'Escape') { list.hidden = true; }
  });
  inp.addEventListener('blur', () => setTimeout(() => { list.hidden = true; }, 150));
}
let placeName = (LINK && LINK.ort) || 'Winterthur', placeKey = '';
/* Gemeinde am aktuellen Standort abfragen (swissBOUNDARIES3D), damit Bilder, Exporte und Karte auch nach Permalink oder Teleport den richtigen Ort tragen */
async function resolvePlace(lon, lat){
  const k = `${Math.round(lon * 50)}:${Math.round(lat * 50)}`;
  if (k === placeKey) return;
  placeKey = k;
  const yr = new Date().getFullYear();
  let res = await identifyAt(lon, lat, ['ch.swisstopo.swissboundaries3d-gemeinde-flaeche.fill'], `&timeInstant=${yr}`, 1);
  if (!res.length) res = await identifyAt(lon, lat, ['ch.swisstopo.swissboundaries3d-gemeinde-flaeche.fill'], `&timeInstant=${yr - 1}`, 1);
  if (placeKey !== k) return;
  const nm = res[0] && res[0].attributes && res[0].attributes.gemname;
  if (typeof nm === 'string' && nm.trim()) placeName = nm.trim();
}
if (LINK && !LINK.ort && Math.hypot(LINK.c[0] - 8.7290, LINK.c[1] - 47.4997) > 0.04) resolvePlace(LINK.c[0], LINK.c[1]);
function goPlace(it){
  closeIntro && closeIntro();
  setMode(false);
  const dest = C.Cartesian3.fromDegrees(it.lon, it.lat - 0.0055, 1050);
  camera.flyTo({destination: dest, orientation: {heading: 0, pitch: C.Math.toRadians(-38), roll: 0}, duration: flyDur(2.5),
    complete: () => { if (!present) buildHouses([it.lon, it.lat]); }});
  toast(it.name);
  placeName = it.name;
  placeKey = `${Math.round(it.lon * 50)}:${Math.round(it.lat * 50)}`;
}
attachSearch($('q'), $('qres'), goPlace);
attachSearch($('q2'), $('qres2'), goPlace);

/* «Mein Standort»: einmalig abfragen (nur auf Knopfdruck), nur innerhalb der Schweiz, nichts wird gespeichert oder übermittelt */
if (navigator.geolocation && window.isSecureContext && !KIOSK) {
  $('geoMe').hidden = $('introGeo').hidden = false;
  /* Meldung als Einblendung, solange der Startbildschirm offen ist zusätzlich dort (er liegt über der Einblendung) */
  const geoMsg = (t, ms) => { toast(t, ms); if (!$('intro').classList.contains('off')) $('introSt').textContent = t; };
  $('introGeo').addEventListener('click', () => $('geoMe').click());
  $('geoMe').addEventListener('click', () => {
    const b = $('geoMe'), ib = $('introGeo'); b.disabled = ib.disabled = true; b.textContent = 'Standort wird abgefragt …';
    const done = () => { b.disabled = ib.disabled = false; b.textContent = 'Mein Standort'; };
    navigator.geolocation.getCurrentPosition(pos => {
      done();
      const lon = pos.coords.longitude, lat = pos.coords.latitude;
      if (!(lon > 5.95 && lon < 10.5 && lat > 45.8 && lat < 47.82)) { geoMsg('Ihr Standort liegt ausserhalb der Schweiz.', 3000); return; }
      closeIntro && closeIntro();
      if (present) { camera.flyTo({destination: C.Cartesian3.fromDegrees(lon, lat - 0.0055, 1050), orientation: {heading: 0, pitch: C.Math.toRadians(-38), roll: 0}, duration: flyDur(2.5)}); resolvePlace(lon, lat); }
      else teleport(lon, lat);
      toast('Ihr Standort' + (pos.coords.accuracy > 200 ? ` (ungenau, ± ${Math.round(pos.coords.accuracy)} m)` : ''), 3000);
    }, err => {
      done();
      geoMsg(err.code === 1 ? 'Standort nicht freigegeben – bitte im Browser erlauben.' : 'Standort nicht verfügbar.', 3500);
    }, {enableHighAccuracy: true, timeout: 15000, maximumAge: 60000});
  });
}

/* ---------- «Heute»: saubere Gegenwart mit Luftbild, allen Gebäuden und Bäumen ---------- */
let present = false, savedYear = 1880;
function setPresent(on){
  if (on && !present) savedYear = +$('yr').value || savedYear;
  present = on;
  $('nowBtn').setAttribute('aria-pressed', on);
  $('nowBtn').textContent = on ? 'Zurück in die Zeit' : 'Heute';
  $('src').value = on ? 'foto' : 'sieg';
  setRange();
  if (!on && savedYear >= 1870 && savedYear <= 1949) $('yr').value = savedYear;
  showLayer();
  $('yWrap').hidden = on;
  $('bld').checked = on;
  $('genOn').checked = !on;
  $('groundOn').checked = !on;
  $('veg').checked = on;
  buildingLayer().catch(() => {});
  toggleTiles('v', 'https://3d.geo.admin.ch/ch.swisstopo.vegetation.3d/v1/tileset.json', on);
  bridgeLayer();
  syncGroundShow();
  applyYear(on ? 2100 : +$('yr').value);
  $('yBig').textContent = on ? 'Heute' : $('yr').value;
  $('yLbl').textContent = on ? 'Luftbild und 3D-Gebäude von swisstopo' : (SRC.sieg.name + (sheet.txt ? ' · ' + sheet.txt : ''));
}
$('nowBtn').addEventListener('click', () => setPresent(!present));

/* ---------- Übersichtskarte mit Teleport (wie bei «Blocks») ---------- */
let omap = null, photoLayer = null, siegLayer = null, meMark = null, areaRect = null;
const loadCss = href => new Promise(res => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; l.onload = res; l.onerror = res; document.head.appendChild(l); });
const loadJs = src => new Promise((res, rej) => { const t = document.createElement('script'); t.src = src; t.onload = res; t.onerror = rej; document.head.appendChild(t); });
let leafP = null;
const needLeaflet = () => leafP || (leafP = window.L ? Promise.resolve()
  : loadCss('https://unpkg.com/leaflet@1.9.4/dist/leaflet.css').then(() => loadJs('https://unpkg.com/leaflet@1.9.4/dist/leaflet.js')));
async function openMap(){
  if (document.pointerLockElement) document.exitPointerLock();
  $('mapTitle').textContent = placeName + ' von oben';
  $('mapov').hidden = false;
  await needLeaflet();
  const here = C.Cartographic.fromCartesian(camera.position);
  const lat = C.Math.toDegrees(here.latitude), lon = C.Math.toDegrees(here.longitude);
  const year = Math.min(1949, Math.max(1870, +$('yr').value || 1880));
  const wm = (layer, t, fmt) => `https://wmts.geo.admin.ch/1.0.0/${layer}/default/${t}/3857/{z}/{x}/{y}.${fmt}`;
  if (!omap) {
    omap = L.map('omap', {minZoom: 11, maxZoom: 19, zoomControl: true}).setView([lat, lon], 16);
    photoLayer = L.tileLayer(wm('ch.swisstopo.swissimage', 'current', 'jpeg'), {maxNativeZoom: 19, maxZoom: 19, opacity: 0, attribution: '© swisstopo'});
    omap.on('mousemove', e => {
      const [E, N] = toLV95(e.latlng.lng, e.latlng.lat);
      $('mapCoord').textContent = `E ${fmt(E)}  N ${fmt(N)}  · Klick = hierhin teleportieren`;
    });
    omap.on('click', e => { closeMap(); teleport(e.latlng.lng, e.latlng.lat); });
    $('mapPhoto').addEventListener('input', () => {
      const v = +$('mapPhoto').value / 100;
      if (v > 0 && !omap.hasLayer(photoLayer)) photoLayer.addTo(omap);   /* Luftbild erst laden, wenn gewünscht */
      photoLayer.setOpacity(v);
    });
  } else {
    omap.setView([lat, lon], omap.getZoom());
  }
  if (siegLayer) omap.removeLayer(siegLayer);
  siegLayer = L.tileLayer(wm('ch.swisstopo.hiks-siegfried', String(year), 'png'), {maxNativeZoom: 16, maxZoom: 19, attribution: '© swisstopo'}).addTo(omap);
  siegLayer.bringToBack();
  if (meMark) omap.removeLayer(meMark);
  const hdg = (C.Math.toDegrees(camera.heading) + 360) % 360;
  meMark = L.marker([lat, lon], {icon: L.divIcon({className: '', iconSize: [28, 28], iconAnchor: [14, 14],
    html: `<svg width="28" height="28" viewBox="0 0 28 28" style="transform:rotate(${hdg}deg)"><circle cx="14" cy="14" r="7" fill="#c8803f" stroke="#fff" stroke-width="2"/><path d="M14 1 L19 10 L9 10Z" fill="#c8803f" stroke="#fff" stroke-width="1.5"/></svg>`})}).addTo(omap);
  if (areaRect) omap.removeLayer(areaRect);
  if (world.chunks.size) {
    let x0 = 1e12, x1 = -1e12, y0 = 1e12, y1 = -1e12;
    for (const c of world.chunks.values()) { x0 = Math.min(x0, c.tx); x1 = Math.max(x1, c.tx + 1); y0 = Math.min(y0, c.ty); y1 = Math.max(y1, c.ty + 1); }
    areaRect = L.rectangle([[y2lat(y1 * CHUNK), x2lon(x0 * CHUNK)], [y2lat(y0 * CHUNK), x2lon(x1 * CHUNK)]],
      {color: '#8a5a2b', weight: 2, dashArray: '8 6', fill: false, interactive: false}).addTo(omap);
  }
  setTimeout(() => omap.invalidateSize(), 50);
}
function closeMap(){ $('mapov').hidden = true; }
$('mapClose').addEventListener('click', closeMap);
$('mapBtn').addEventListener('click', openMap);
const goFull = () => { try { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); } catch (e) {} };
$('fullBtn').addEventListener('click', goFull);
$('mapFull').addEventListener('click', goFull);

/* Teleport: im gebauten Gebiet auf eine freie Strassenstelle, sonst einfach auf den Boden */
async function teleport(lon, lat){
  resolvePlace(lon, lat);
  if (chunkReadyAt(lon, lat)) { await spawn([lon, lat]); return; }
  const p = C.Cartographic.fromDegrees(lon, lat);
  if (terrainOk) await C.sampleTerrainMostDetailed(viewer.terrainProvider, [p]);
  p.height = (p.height || 0) + 1.7;
  camera.setView({destination: C.Cartographic.toCartesian(p), orientation: {heading: camera.heading, pitch: 0, roll: 0}});
  setMode(true); setPanel(false);
  buildHouses([lon, lat]);
  say('Die Häuser rundherum werden geladen …');
}

/* Die engste, dichteste Gasse in der Nähe suchen: freie Stelle mit möglichst vielen Häusern rundherum */
function densestStreet(lon, lat){
  if (!world.chunks.size) return [lon, lat];
  const cx0 = Math.floor(lon2x(lon) / CELL), cy0 = Math.floor(lat2y(lat) / CELL);
  const occ = (x, y) => roofAtXY((x + 0.5) * CELL, (y + 0.5) * CELL) === null ? 0 : 1;
  /* echte Altbauten des gewählten Jahres je Rasterzelle: dort ist die Altstadt */
  const old = new Map(), K = 1e7;
  if (gwr.info) for (const r of gwr.info.values()) if (r.y <= gwr.year) {
    const i = Math.floor(lat2y(r.lat) / CELL) * K + Math.floor(lon2x(r.lon) / CELL);
    old.set(i, (old.get(i) || 0) + 1);
  }
  let best = null, bestS = -1;
  for (let y = cy0 - 60; y <= cy0 + 60; y++) for (let x = cx0 - 60; x <= cx0 + 60; x++) {
    /* frei, mit Durchgang in einer Richtung (Gassen sind auf der Karte schmal) */
    if (occ(x, y) || !((!occ(x - 1, y) && !occ(x + 1, y)) || (!occ(x, y - 1) && !occ(x, y + 1)))) continue;
    let sc = 0;
    for (let k = -5; k <= 5; k++) for (let j = -5; j <= 5; j++) sc += old.get((y + k) * K + x + j) || 0;
    sc -= Math.hypot(x - cx0, y - cy0) * 0.15;                 /* nahe der Mitte bevorzugen */
    if (sc > bestS) { bestS = sc; best = [x, y]; }
  }
  return best ? [x2lon((best[0] + .5) * CELL), y2lat((best[1] + .5) * CELL)] : [lon, lat];
}

/* Auf eine freie Strassenstelle setzen, Blick nach Osten */
async function spawn(at){
  let [lon, lat] = at || centerLonLat();
  if (!chunkReadyAt(lon, lat)) {
    /* noch nicht geladen: in die nächste fertige Kachel */
    const x = lon2x(lon), y = lat2y(lat); let near = null, nd = Infinity;
    for (const c of world.chunks.values()) if (c.shown != null) { const d = Math.hypot((c.tx + .5) * CHUNK - x, (c.ty + .5) * CHUNK - y); if (d < nd) { nd = d; near = c; } }
    if (!near) { say('Die Umgebung lädt noch – gleich nochmals versuchen.'); return; }
    lon = x2lon((near.tx + .5) * CHUNK); lat = y2lat((near.ty + .5) * CHUNK);
  }
  const sx = Math.floor(lon2x(lon) / CELL), sy = Math.floor(lat2y(lat) / CELL);
  const cellReady = (x, y) => { const c = chunkAtXY((x + .5) * CELL, (y + .5) * CELL); return !!(c && c.shown != null); };
  const isOcc = (x, y) => !cellReady(x, y) || roofAtXY((x + .5) * CELL, (y + .5) * CELL) !== null;
  const free = (x, y) => !isOcc(x, y) && ((!isOcc(x - 1, y) && !isOcc(x + 1, y)) || (!isOcc(x, y - 1) && !isOcc(x, y + 1)));
  let best = null;
  for (let r = 0; r < 80 && !best; r++)
    for (let dy = -r; dy <= r && !best; dy++) for (let dx = -r; dx <= r; dx++)
      if ((Math.abs(dx) === r || Math.abs(dy) === r) && free(sx + dx, sy + dy)) { best = [sx + dx, sy + dy]; break; }
  if (!best) { say('Keine freie Stelle gefunden.'); return; }
  const p = C.Cartographic.fromDegrees(x2lon((best[0] + .5) * CELL), y2lat((best[1] + .5) * CELL));
  if (terrainOk) await C.sampleTerrainMostDetailed(viewer.terrainProvider, [p]);
  p.height = (p.height || 0) + 1.7;
  camera.setView({destination:C.Cartographic.toCartesian(p), orientation:{heading:C.Math.toRadians(90), pitch:0, roll:0}});
  setMode(true);
  /* in die Richtung schauen, in der die Gasse am längsten frei ist */
  let bestH = 90, bestD = -1;
  for (let h = 0; h < 360; h += 20) {
    camera.setView({orientation:{heading:C.Math.toRadians(h), pitch:0, roll:0}});
    try {
      const hit = scene.pickFromRay(new C.Ray(C.Cartesian3.clone(camera.position), C.Cartesian3.clone(camera.direction)), [...world.chunks.values()].map(c => c.ground).filter(Boolean));
      const d = hit && hit.object && hit.position ? C.Cartesian3.distance(hit.position, camera.position) : 300;
      if (d > bestD && d <= 300) { bestD = d; bestH = h; }
    } catch (e) {}
  }
  camera.setView({orientation:{heading:C.Math.toRadians(bestH), pitch:C.Math.toRadians(2), roll:0}});
  setPanel(false);
  say('Du stehst in der Gasse. WASD zum Gehen, ins Bild klicken zum Umschauen, Tab für das Menü.');
  showHint('walk');
}
$('spawn').addEventListener('click', () => spawn());
const closeIntro = () => { $('intro').classList.add('off'); document.body.classList.remove('intro-on'); };

/* Einbettungsmodus (?embed=1): ohne Startbildschirm, Menü eingeklappt, Knopf für das Vollbild */
if (new URLSearchParams(location.search).get('embed') === '1') {
  $('skipMenu').hidden = true;
  closeIntro();
  setPanel(false);
  $('openFull').hidden = false;
  goHome(0);
}
$('introWalk').addEventListener('click', async () => {
  closeIntro();
  /* noch nicht geladen: losgehen, sobald die ersten Häuser stehen */
  if (!chunkReadyAt(WALK_HOME[0], WALK_HOME[1])) { world.pendingWalk = [...WALK_HOME]; say('Gleich geht es los – die ersten Häuser laden …'); return; }
  await spawn(densestStreet(WALK_HOME[0], WALK_HOME[1]));
});
$('introFly').addEventListener('click', () => { closeIntro(); goHome(1.5); showHint('fly'); });

/* Kamera */
function goHome(dur){
  camera.flyTo({destination:C.Cartesian3.fromDegrees(HOME.lon,HOME.lat,HOME.h),
    orientation:{heading:C.Math.toRadians(HOME.heading),pitch:C.Math.toRadians(HOME.pitch),roll:0}, duration:flyDur(dur)});
}
goHome(0);
$('home').addEventListener('click', () => goHome(2));

/* Ego-Steuerung wie in Minecraft */
let walk = false, locked = false;
const keys = {};
const canvas = viewer.canvas;
function setMode(w){
  walk = w;
  setFarView(farView);
  $('mFly').setAttribute('aria-pressed', !w); $('mWalk').setAttribute('aria-pressed', w);
}
$('mFly').addEventListener('click', () => setMode(false));
$('mWalk').addEventListener('click', () => setMode(true));
$('go').addEventListener('click', () => { try { canvas.requestPointerLock(); } catch(e){} });
/* Klick auf ein Haus: Infokarte. Mit übernommener Maus zählt das Fadenkreuz. */
let infoTimer, infoStory = null, infoLV = null, infoMeas = null, infoPin = null, infoCite = null;
function showInfo(p, at){
  let title = '', text = '', badge = '', src = '', rec = false, link = '', linkTxt = 'Quelle öffnen', hold = 7000, story = null, ll = null, pin = null, cite = null, citeSrc = '';
  if (p && p.id instanceof C.Entity && p.id.story) {
    const st = p.id.story;
    title = st.titel; text = st.text; badge = 'Geschichte' + (storyRange(st) ? ' · ' + storyRange(st) : ''); hold = KIOSK ? 60000 : 20000;   /* im Kiosk-Rundgang bis zur nächsten Station */
    src = 'Quelle: ' + st.quelle;
    link = !KIOSK && /^https:\/\//.test(st.url || '') ? st.url : '';
    story = STORY_ID_RE.test(String(st.id || '')) ? String(st.id) : null;
    if (Number.isFinite(st.lon) && Number.isFinite(st.lat)) ll = [st.lon, st.lat];
    /* «Angaben kopieren»: Geschichte mit Zeitraum, Quelle und Direktlink für Bericht oder Arbeitsblatt */
    cite = [title, storyRange(st) ? `Zeitraum: ${storyRange(st)}` : '', text, src, story ? `Direktlink: ${storyUrl(story)}` : ''];
    citeSrc = `Abgerufen am ${today()} über Zeitreise Schweiz`;
  } else if (p && p.id instanceof C.Entity && p.id.pin) {
    title = 'Markierter Punkt'; badge = 'Punkt'; ll = pin = p.id.pin; hold = 20000;
    text = 'Dieser Punkt kommt aus dem Link (z. B. aus dem Lage-Fenster der 2D-Karte).';
    src = 'Umrechnung mit der Näherungsformel von swisstopo, Abweichung im Meterbereich';
  } else if (p instanceof C.Cesium3DTileFeature && tlmTs && p.tileset === tlmTs) {
    title = isBridge(p) ? 'Brücke' : 'Bauwerk';
    text = 'Heutiger Stand aus dem Landschaftsmodell swissTLM3D. Ob es im gewählten Jahr schon stand, zeigt die Karte darunter.';
    badge = 'Heute'; src = 'Quelle: swissTLM3D (swisstopo)';
  } else if (p instanceof C.Cesium3DTileFeature) {
    const egid = Number(p.getProperty('EGID')), r = gwr.all.get(egid);
    const art = p.getProperty('OBJEKTART'), hgt = Math.round(p.getProperty('GESAMTHOEHE') || 0);
    const kind = art === 'Sakrales Gebaeude' ? 'Kirche' : art === 'Hochkamin' ? 'Hochkamin' : art === 'Gebaeude Einzelhaus' ? 'Gebäude' : art;
    title = (r && r.adr) ? r.adr : kind;
    const bj = r ? (r.exact ? `Baujahr ${r.y}` : 'Baujahr vor 1919') : 'Baujahr unbekannt';
    /* Alter im gewählten Jahr, nur bei genauem Baujahr */
    const age = r && r.exact && !present && gwr.year >= r.y ? gwr.year - r.y : null;
    const ageTxt = age === null ? '' : age === 0 ? ` · ${gwr.year} erbaut` : ` · ${gwr.year} war es ${age} ${age === 1 ? 'Jahr' : 'Jahre'} alt`;
    text = `${kind} · ${bj}${ageTxt} · steht heute noch${hgt ? ` · ${hgt} m hoch` : ''}`;
    badge = 'Belegt';
    src = `Quelle: swissBUILDINGS3D (swisstopo), Gebäuderegister GWR (BFS)${egid ? ` · EGID ${egid}` : ''}`;
    /* zum Nachprüfen: Gebäuderegister auf map.geo.admin.ch an der Lage des Gebäudes (nicht im Kiosk) */
    if (r && !KIOSK) { link = gwrLink(r.lon, r.lat); linkTxt = 'Im Gebäuderegister prüfen ↗'; hold = 15000; }
    if (r && Number.isFinite(r.lon) && Number.isFinite(r.lat)) ll = [r.lon, r.lat];
    /* «Angaben kopieren»: Zeilen für Bericht oder Inventar, mit Quelle und Abrufdatum */
    cite = [`${title}${r && r.adr ? '' : ' (ohne Adresse im Gebäuderegister)'}`, `${kind} · ${bj} · steht heute noch${hgt ? ` · ${hgt} m hoch` : ''}`,
      egid ? `EGID ${egid}` : ''];
  } else if (p && p.id && p.id.gen && p.id.far) {
    title = 'Haus aus der Karte';
    text = `Auf der Siegfriedkarte ${p.id.gen} eingezeichnet · noch nicht mit dem Gebäuderegister abgeglichen – näher heran, dann zeigt sich, ob es heute noch steht`;
    badge = 'Fernsicht'; rec = true; ll = at || null;
    src = `Quelle: Siegfriedkarte, Kartenstand ${p.id.gen} (swisstopo) · vereinfachte Darstellung, Höhe geschätzt`;
  } else if (p && p.id && p.id.gen) {
    title = p.id.hall ? 'Abgerissene Fabrikhalle' : 'Abgerissenes Haus';
    text = `Nachgebaut nach der Siegfriedkarte ${p.id.gen}` + (p.id.hall ? '' : ` · ${p.id.floors} Geschosse geschätzt`) + ' · steht heute nicht mehr';
    badge = 'Rekonstruiert'; rec = true; ll = at || null;
    src = `Quelle: Siegfriedkarte, Kartenstand ${p.id.gen} (swisstopo) · Grundriss aus der Karte, Höhe geschätzt`;
  } else return false;
  /* Lage in LV95 (Näherungsformel swisstopo, auf 1 m gerundet) für Forschung und GIS; nicht im Kiosk */
  infoMeas = null;
  infoLV = ll && !KIOSK ? toLV95(ll[0], ll[1]).map(Math.round) : null;
  if (infoLV) src += ` · Lage LV95: E ${infoLV[0]}, N ${infoLV[1]}`;
  infoCite = cite && !KIOSK ? [...cite, infoLV ? `Lage LV95: E ${infoLV[0]}, N ${infoLV[1]} (Näherungsformel swisstopo, gerundet auf 1 m)` : '',
    link ? `Nachprüfen: ${link}` : '', citeSrc || `Quelle: swissBUILDINGS3D (swisstopo), Gebäuderegister GWR (BFS); abgerufen am ${today()} über Zeitreise Schweiz`].filter(Boolean).join('\n') : null;
  $('iCite').hidden = !infoCite; $('iCite').textContent = CAN_SHARE ? 'Angaben teilen' : 'Angaben kopieren';
  $('iCite').title = story ? 'Titel, Zeitraum, Text, Quelle, Lage und Direktlink als Text für Bericht oder Arbeitsblatt' : 'Adresse, EGID, Baujahr, Lage und Quelle als Text für Bericht oder Inventar';
  $('iTitle').textContent = title; $('iText').textContent = text; $('iSrc').textContent = src;
  $('iBadge').textContent = badge; $('iBadge').classList.toggle('rec', rec);
  $('iLink').hidden = !link; if (link) $('iLink').href = link; $('iLink').textContent = linkTxt;
  infoStory = story; infoPin = KIOSK ? null : pin; $('iQr').hidden = !story; $('iShare').hidden = $('iTl').hidden = !story && !infoPin;
  const verb = matchMedia('(pointer:coarse)').matches && navigator.share ? 'teilen' : 'kopieren';
  $('iShare').textContent = `Link zu ${story ? 'dieser Geschichte' : 'diesem Punkt'} ${verb}`;
  $('iTl').title = story ? 'Entwicklung rund um diese Geschichte in Luftbildern und Karten' : 'Entwicklung rund um diesen Punkt in Luftbildern und Karten';
  $('iCoord').hidden = !infoLV; $('iCoord').textContent = CAN_SHARE ? 'Koordinaten teilen' : 'Koordinaten kopieren';
  $('info').hidden = false;
  clearTimeout(infoTimer); infoTimer = setTimeout(() => { $('info').hidden = true; }, hold);
  return true;
}
/* Lage des Klickpunkts (Oberfläche des Hauses, sonst Gelände) als [lon, lat] */
function clickLonLat(pos){
  let c = null;
  try { if (scene.pickPositionSupported) c = scene.pickPosition(pos); } catch (e) {}
  if (!c) { const ray = camera.getPickRay(pos); c = ray && globe.pick(ray, scene); }
  if (!c) return null;
  const cg = C.Cartographic.fromCartesian(c);
  return cg ? [C.Math.toDegrees(cg.longitude), C.Math.toDegrees(cg.latitude)] : null;
}
canvas.addEventListener('click', e => {
  const pos = locked ? new C.Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2) : new C.Cartesian2(e.offsetX, e.offsetY);
  if (meas.on) { measureAt(pos); return; }
  let hit = null; try { hit = scene.pick(pos); } catch (err) {}
  if (hit && showInfo(hit, hit.id && hit.id.gen ? clickLonLat(pos) : null)) return;
  /* Themen eingeschaltet: Klick auf den Boden fragt ab, was dort verzeichnet ist */
  if (THEMES.some(t => t.on)) {
    const ray = camera.getPickRay(pos), gp = ray && globe.pick(ray, scene);
    if (gp) { const cg = C.Cartographic.fromCartesian(gp); themeInfo(C.Math.toDegrees(cg.longitude), C.Math.toDegrees(cg.latitude)); return; }
  }
  if (!locked) try { canvas.requestPointerLock(); } catch (err) {}
});

/* ---------- Themen aus Bundesdaten: als Kartenebene über der Siegfriedkarte, Klick zeigt den Eintrag ---------- */
/* z: Flächen (1) immer unter Linien (2) und Punkten/Namen (3), damit Arealstatistik/ISOS nie LUBIS oder IVS verdecken */
const THEMES = [
  {key: 'ivs', name: 'Historische Verkehrswege (IVS)', z: 2, draw: ['ch.astra.ivs-nat', 'ch.astra.ivs-reg_loc', 'ch.astra.ivs-nat_wegbegleiter'], ask: ['ch.astra.ivs-nat', 'ch.astra.ivs-reg_loc'], src: 'Bundesamt für Strassen ASTRA, Inventar historischer Verkehrswege (IVS)'},
  {key: 'isos', name: 'Schützenswerte Ortsbilder (ISOS)', z: 1, draw: ['ch.bak.bundesinventar-schuetzenswerte-ortsbilder'], alpha: 0.7, src: 'Bundesamt für Kultur BAK, ISOS'},
  {key: 'kgs', name: 'Kulturgüter (KGS-Inventar)', z: 3, draw: ['ch.babs.kulturgueter'], src: 'Bundesamt für Bevölkerungsschutz BABS, KGS-Inventar'},
  {key: 'lubis', name: 'Luftbilder swisstopo: Aufnahmeorte', z: 3, draw: ['ch.swisstopo.lubis-luftbilder_schwarzweiss', 'ch.swisstopo.lubis-luftbilder_farbe'], time: '99991231', src: 'swisstopo, Luftbilder (LUBIS)'},
  {key: 'names', name: 'Ortsnamen (swissNAMES3D)', z: 3, draw: ['ch.swisstopo.swissnames3d'], src: 'swisstopo, swissNAMES3D'},
  {key: 'gew', name: 'Heutige Gewässer (swissTLM3D)', z: 2, draw: ['ch.swisstopo.swisstlm3d-gewaessernetz'], src: 'swisstopo, swissTLM3D Gewässernetz'},
  {key: 'areal', name: 'Bodennutzung (Arealstatistik)', z: 1, draw: ['ch.bfs.arealstatistik'], time: '2024', identTime: 2024, alpha: 0.6, src: 'Bundesamt für Statistik BFS, Arealstatistik'}
];
for (const t of THEMES) { t.on = false; t.imgs = []; if (!t.ask) t.ask = t.draw; }
function setTheme(t, on){
  t.on = on;
  for (const l of t.imgs) { viewer.imageryLayers.remove(l, true); themeLayers = themeLayers.filter(x => x !== l); }
  t.imgs = [];
  if (on) for (const id of t.draw) {
    const l = viewer.imageryLayers.addImageryProvider(new C.UrlTemplateImageryProvider({
      url: `https://wmts.geo.admin.ch/1.0.0/${id}/default/${t.time || 'current'}/3857/{z}/{x}/{y}.png`,
      tilingScheme: new C.WebMercatorTilingScheme(), maximumLevel: 18, credit: t.src, rectangle: CH_RECT}));
    if (t.alpha) l.alpha = t.alpha;
    l.__z = t.z || 2;
    t.imgs.push(l); themeLayers.push(l);
  }
  themeLayers.sort((a, b) => (a.__z || 2) - (b.__z || 2));
  for (const l of themeLayers) viewer.imageryLayers.raiseToTop(l);
  syncGroundShow();
}
{
  const box = $('themeList');
  for (const t of THEMES) {
    const lab = document.createElement('label'), cb = document.createElement('input');
    lab.className = 'chk'; cb.type = 'checkbox';
    cb.addEventListener('change', () => setTheme(t, cb.checked));
    lab.append(cb, document.createTextNode(' ' + t.name));
    box.appendChild(lab);
    t.cb = cb;
  }
  /* ?themen=ivs,isos,… schaltet Themen gleich ein (Link teilen, Bildtest) */
  const want = String(new URLSearchParams(location.search).get('themen') || '').split(',');
  for (const t of THEMES) if (want.includes(t.key)) { t.cb.checked = true; setTheme(t, true); }
}
/* Jahreszahl in einem Eintrag (z. B. Aufnahmedatum eines Luftbilds) */
function hitYear(r){
  for (const [k, v] of Object.entries(r.attributes || {})) if (/date|datum|jahr|year/i.test(k)) { const m = String(v).match(/\b(1[89]\d\d|20\d\d)\b/); if (m) return m[1]; }
  return '';
}
async function themeInfo(lon, lat){
  const on = THEMES.filter(t => t.on);
  $('iTitle').textContent = 'Abfrage läuft …'; $('iText').textContent = on.map(t => t.name).join(' · ');
  $('iSrc').textContent = ''; $('iBadge').textContent = 'Bundesdaten'; $('iBadge').classList.remove('rec');
  $('iLink').hidden = true; $('iShare').hidden = $('iQr').hidden = $('iTl').hidden = true; infoStory = null; $('info').hidden = false;
  infoLV = infoMeas = infoCite = null; $('iCoord').hidden = $('iCite').hidden = true;
  clearTimeout(infoTimer);
  const res = await Promise.all(on.map(t => identifyAt(lon, lat, t.ask, t.identTime ? `&timeInstant=${t.identTime}` : '', 12).then(r => r.map(x => ({t, x})))));
  const hits = res.flat();
  const lines = [], seen = new Set();
  for (const {t, x} of hits) {
    const lb = hitLabel(x), yr = hitYear(x), line = `${t.name}: ${lb || 'Eintrag'}${yr && !lb.includes(yr) ? ` (${yr})` : ''}`;
    if (!seen.has(line)) { seen.add(line); lines.push(line); }
  }
  const [E, N] = toLV95(lon, lat), ids = on.flatMap(t => t.draw).join(',');
  if (!lines.length) {
    $('iTitle').textContent = 'Hier nichts verzeichnet';
    $('iText').textContent = `In den eingeschalteten Themen gibt es an dieser Stelle keinen Eintrag (Umkreis rund 12 m).`;
  } else {
    $('iTitle').textContent = lines[0];
    $('iText').textContent = lines.slice(1, 6).join(' · ') + (lines.length > 6 ? ` · und ${lines.length - 6} weitere` : '');
  }
  $('iSrc').textContent = 'Quelle: ' + [...new Set(on.map(t => t.src))].join('; ') + ' · via geo.admin.ch';
  if (!KIOSK) {
    $('iLink').href = `https://map.geo.admin.ch/#/map?lang=de&center=${E.toFixed(0)},${N.toFixed(0)}&z=10&layers=${ids}`;
    $('iLink').textContent = 'Im Kartenportal des Bundes ansehen'; $('iLink').hidden = false;
  }
  infoTimer = setTimeout(() => { $('info').hidden = true; }, 25000);
}

/* ---------- Messen: zwei Punkte im 3D-Bild, Distanz und Höhenunterschied ---------- */
const meas = {on: false, pts: [], ents: [], seq: 0};
const f3H = {E: 0, N: 0, off: null, busy: false};   /* Höhe über Meer für F3: Abstand Ellipsoid → Höhendienst */
const MEAS_C = C.Color.fromCssColorString('#c8803f');
function measClear(){ for (const e of meas.ents) viewer.entities.remove(e); meas.ents = []; meas.pts = []; }
function setMeasure(on){
  meas.on = on; measClear();
  $('measBtn').setAttribute('aria-pressed', on);
  $('measBtn').textContent = on ? 'Messen beenden (L)' : 'Messen (L)';
  /* Leiste mit «Beenden», auch für Touch-Geräte ohne Taste L oder Esc */
  $('measBar').hidden = !on; if (on) measLabel();
  if (on) { if (!locked) setPanel(false); toast('Messen: zwei Punkte im Bild anklicken'); }
  else $('info').hidden = true;
}
function measLabel(){
  const n = meas.pts.length, verb = COARSE ? 'antippen' : 'anklicken';
  $('measLbl').textContent = n === 0 ? `Messen · Punkt 1 von 2 ${verb}` : n === 1 ? `Messen · Punkt 2 von 2 ${verb}` : `Messen · fertig – nächster Punkt startet neu`;
}
function measureAt(pos){
  let p = null;
  try { if (scene.pickPositionSupported) p = scene.pickPosition(pos); } catch (e) {}
  if (!p) { const ray = camera.getPickRay(pos); p = ray && globe.pick(ray, scene); }
  if (!p) { toast('Dort ist kein Boden – nochmals versuchen'); return; }
  if (meas.pts.length >= 2) measClear();
  meas.pts.push(p);
  meas.ents.push(viewer.entities.add({position: p, point: {pixelSize: 11, color: MEAS_C, outlineColor: C.Color.WHITE, outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY}}));
  measLabel();
  if (meas.pts.length < 2) { toast('Erster Punkt gesetzt – jetzt den zweiten'); return; }
  const [a, b] = meas.pts;
  meas.ents.push(viewer.entities.add({polyline: {positions: [a, b], width: 3, arcType: C.ArcType.NONE,
    material: MEAS_C, depthFailMaterial: new C.PolylineDashMaterialProperty({color: MEAS_C})}}));
  const ca = C.Cartographic.fromCartesian(a), cb = C.Cartographic.fromCartesian(b);
  const flat = new C.EllipsoidGeodesic(ca, cb).surfaceDistance || 0, dz = cb.height - ca.height;
  const d3 = C.Cartesian3.distance(a, b), m = v => v >= 1000 ? (v / 1000).toFixed(2).replace('.', ',') + ' km' : Math.round(v) + ' m';
  const slope = flat > 1 ? ` · Steigung ${Math.round(dz / flat * 100)} %` : '';
  $('iTitle').textContent = m(d3);
  $('iText').textContent = `waagrecht ${m(flat)} · Höhenunterschied ${dz >= 0 ? '+' : '−'}${Math.round(Math.abs(dz))} m${slope}`;
  /* Lage beider Punkte in LV95 (Näherungsformel, auf 1 m gerundet) */
  const lv = [ca, cb].map(c => toLV95(C.Math.toDegrees(c.longitude), C.Math.toDegrees(c.latitude)).map(Math.round));
  const lvTxt = `Punkt 1: E ${lv[0][0]}, N ${lv[0][1]} · Punkt 2: E ${lv[1][0]}, N ${lv[1][1]} (LV95)`;
  $('iSrc').textContent = `${lvTxt} · Gemessen im 3D-Bild (Gelände und Gebäude von swisstopo). Richtwert, keine amtliche Vermessung.`;
  $('iBadge').textContent = 'Messung'; $('iBadge').classList.remove('rec');
  $('iLink').hidden = true; $('iShare').hidden = $('iQr').hidden = $('iTl').hidden = true; infoStory = null; $('info').hidden = false;
  /* «Messung kopieren»: alle Werte als Text für Bericht oder Arbeitsblatt (nicht im Kiosk) */
  infoLV = infoCite = null; $('iCite').hidden = true; infoMeas = KIOSK ? null : [
    `Messung Zeitreise Schweiz – ${placeName}, ${present ? 'heute' : 'Jahr ' + (+$('yr').value || 1880)}`,
    `Distanz ${m(d3)} · ${$('iText').textContent}`, lvTxt,
    `Quelle: Gelände und Gebäude © swisstopo, gemessen im 3D-Bild am ${today()}; Richtwert, keine amtliche Vermessung`].join('\n');
  $('iCoord').hidden = !infoMeas; $('iCoord').textContent = CAN_SHARE ? 'Messung teilen' : 'Messung kopieren';
  clearTimeout(infoTimer); infoTimer = setTimeout(() => { $('info').hidden = true; }, 30000);
  /* Geländehöhe über Meer beider Punkte (Höhendienst geo.admin.ch, swissALTI3D); kommt nach, wenn verfügbar */
  const seq = ++meas.seq, base = $('iSrc').textContent;
  Promise.all(lv.map(([E, N]) => groundHeight(E, N))).then(hs => {
    if (seq !== meas.seq || !meas.on || meas.pts.length !== 2 || hs.some(h => h === null)) return;
    const hTxt = `Geländehöhe Punkt 1: ${Math.round(hs[0])} m ü. M. · Punkt 2: ${Math.round(hs[1])} m ü. M. (Höhendienst swisstopo, swissALTI3D)`;
    $('iSrc').textContent = base.replace(' · Gemessen', ` · ${hTxt} · Gemessen`);
    if (infoMeas) { const L4 = infoMeas.split('\n'); L4.splice(3, 0, hTxt); infoMeas = L4.join('\n'); }
  });
}
async function groundHeight(E, N){
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 4000);
  try {
    const j = await (await fetch(`https://api3.geo.admin.ch/rest/services/height?easting=${E.toFixed(1)}&northing=${N.toFixed(1)}&sr=2056`, {signal: ac.signal})).json();
    const h = Number(j && j.height);
    return Number.isFinite(h) && h > 150 && h < 4700 ? h : null;
  } catch (e) { return null; } finally { clearTimeout(t); }
}
$('measBtn').addEventListener('click', () => setMeasure(!meas.on));
$('measEnd').addEventListener('click', () => setMeasure(false));
$('iClose').addEventListener('click', () => { clearTimeout(infoTimer); $('info').hidden = true; });

function setPanel(show){
  $('panel').classList.toggle('off', !show);
  $('keys').classList.toggle('off', !show);
  $('pill').hidden = show;
}
$('pill').addEventListener('click', () => setPanel(true));
/* Tastatur: Menü öffnen und Fokus auf das Suchfeld bzw. das erste Bedienelement */
function focusMenu(){
  closeIntro(); setPanel(true);
  const f = $('q').offsetParent !== null ? $('q') : [...$('panel').querySelectorAll('input, button, select, a[href], summary')].find(el => !el.disabled && el.tabIndex >= 0 && el.offsetParent !== null);
  if (f) f.focus({preventScroll: true});
}
$('skipMenu').addEventListener('click', e => { e.preventDefault(); focusMenu(); });
/* Fokus landet im geschlossenen Menü (Tab von aussen): Menü öffnen; Esc im Menü schliesst es wieder */
$('panel').addEventListener('focusin', () => { if ($('panel').classList.contains('off')) setPanel(true); });
$('panel').addEventListener('keydown', e => {
  if (e.key !== 'Escape' || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  setPanel(false); if (document.activeElement) document.activeElement.blur();
});
/* Handy: Seitenleiste als unteres Blatt, halb oder ganz offen */
$('sheetSize').addEventListener('click', () => {
  const full = $('panel').classList.toggle('full');
  $('sheetSize').textContent = full ? '▾ Weniger' : '▴ Mehr';
  $('sheetSize').setAttribute('aria-expanded', full);
});
$('sheetClose').addEventListener('click', () => setPanel(false));
/* Menü in Reitern (Ort, Zeit, Themen, Export); Pfeiltasten wechseln, gewählter Reiter wird im Browser gemerkt */
{
  const tabs = [...document.querySelectorAll('.tabs [role=tab]')].filter(t => !(KIOSK && t.classList.contains('nokiosk')));
  const pick = (t, focus) => {
    for (const b of tabs) { const on = b === t; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; $(b.getAttribute('aria-controls')).hidden = !on; }
    if (focus) t.focus();
    try { localStorage.setItem('zr-tab', t.id); } catch (e) {}
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => pick(t));
    t.addEventListener('keydown', e => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (d) { e.preventDefault(); e.stopPropagation(); pick(tabs[(i + d + tabs.length) % tabs.length], true); }
    });
  });
  let saved = null; try { saved = localStorage.getItem('zr-tab'); } catch (e) {}
  const st = tabs.find(t => t.id === saved); if (st) pick(st);
}
const ctl = scene.screenSpaceCameraController;
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === canvas;
  ctl.enableInputs = !locked;
  $('cross').hidden = !locked;
  if (locked) setPanel(false);
});
/* Blickziel: die Maus setzt das Ziel, die Kamera folgt weich */
const look = {h: 0, p: 0, active: false};
document.addEventListener('mousemove', e => {
  if (!locked) return;
  if (!look.active) { look.h = camera.heading; look.p = camera.pitch; look.active = true; }
  look.h += e.movementX * 0.0022;
  look.p = C.Math.clamp(look.p - e.movementY * 0.0022, -1.55, 1.55);
});
document.addEventListener('keydown', e => {
  if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
  if (e.key === 'Escape' && !$('info').hidden) { $('info').hidden = true; }
  /* Tab: beim Gehen mit gefangener Maus Menü ein/aus; sonst gewöhnliche Tastaturbedienung (Fokus weitergeben),
     bei geschlossenem Menü öffnet die erste Tab-Taste das Menü und setzt den Fokus hinein */
  if (e.code === 'Tab') {
    if (locked) { e.preventDefault(); setPanel($('panel').classList.contains('off')); return; }
    const a = document.activeElement;
    const free = !a || a === document.body || a === canvas || $('scene').contains(a);
    if (free && $('panel').classList.contains('off') && !document.body.classList.contains('intro-on')) { e.preventDefault(); focusMenu(); }
    return;
  }
  keys[e.code] = true;
  if (e.code === 'KeyF') setMode(!walk);
  if (e.code === 'KeyI') { speedIdx = Math.min(SPEEDS.length - 1, speedIdx + 1); toast(`Fluggeschwindigkeit ${SPEEDS[speedIdx]}×`); }
  if (e.code === 'KeyU') { speedIdx = Math.max(0, speedIdx - 1); toast(`Fluggeschwindigkeit ${SPEEDS[speedIdx]}×`); }
  if (e.code === 'KeyJ') { setFarView(!farView); toast(`Fernsicht ${farView ? 'an' : 'aus'}`); }
  if (e.code === 'F3') { e.preventDefault(); $('f3').hidden = !$('f3').hidden; $('f3On').checked = !$('f3').hidden; }
  if (e.code === 'KeyM') { e.preventDefault(); $('mapov').hidden ? openMap() : closeMap(); }
  if (e.code === 'KeyP') { saveShot(); }
  if (e.code === 'KeyL') { setMeasure(!meas.on); }
  if (e.code === 'KeyN') { faceNorth(); }
  if (e.code === 'KeyH' && !KIOSK) { showHelp(); }
  if (e.key === 'Escape' && meas.on) { setMeasure(false); }
  if (e.code === 'KeyB') { setBlocky(!blocky); toast(`Minecraft-Look ${blocky ? 'an' : 'aus'}`); }
  if (locked && e.code === 'Space') e.preventDefault();
});
document.addEventListener('keyup', e => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

/* ---------- Handy-Steuerung: Joystick zum Gehen, Wischen zum Umschauen ---------- */
const COARSE = matchMedia('(pointer:coarse)').matches;
const joy = {on: false, x: 0, y: 0, id: null};
{
  const pad = $('joy'), knob = $('joyKnob');
  const move = e => {
    const r = pad.getBoundingClientRect(), R = r.width * 0.38;
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy); if (d > R) { dx *= R / d; dy *= R / d; }
    joy.x = dx / R; joy.y = -dy / R;
    knob.style.transform = `translate(${dx}px,${dy}px)`;
  };
  pad.addEventListener('pointerdown', e => {
    e.preventDefault(); joy.on = true; joy.id = e.pointerId; pad.setPointerCapture(e.pointerId);
    if (!walk && world.chunks.size) spawn(centerLonLat()); else if (!walk) setMode(true);
    move(e);
  });
  pad.addEventListener('pointermove', e => { if (joy.on && e.pointerId === joy.id) move(e); });
  const end = e => { if (e.pointerId !== joy.id) return; joy.on = false; joy.x = joy.y = 0; knob.style.transform = ''; };
  pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
  /* ein Finger auf dem Bild: Blick drehen (nur beim Gehen) */
  const sw = {id: null, x: 0, y: 0};
  canvas.addEventListener('pointerdown', e => { if (e.pointerType === 'touch' && walk && sw.id === null) { sw.id = e.pointerId; sw.x = e.clientX; sw.y = e.clientY; } });
  canvas.addEventListener('pointermove', e => {
    if (e.pointerId !== sw.id || !walk) return;
    const dx = e.clientX - sw.x, dy = e.clientY - sw.y; sw.x = e.clientX; sw.y = e.clientY;
    camera.setView({orientation: {heading: camera.heading + dx * 0.006, pitch: C.Math.clamp(camera.pitch - dy * 0.004, -1.4, 1.4), roll: 0}});
  });
  const swEnd = e => { if (e.pointerId === sw.id) sw.id = null; };
  canvas.addEventListener('pointerup', swEnd); canvas.addEventListener('pointercancel', swEnd);
}

/* ---------- Hinweis beim ersten Start: wie man sich bewegt (je einmal für Gehen und Fliegen, im Browser gemerkt) ---------- */
const HINTS = {
  walk: COARSE ? ['Joystick links unten: gehen', 'Mit einem Finger übers Bild wischen: umschauen', 'Zeitregler unten: Jahr wählen', '☰ Menü: Ort suchen, Karte, Einstellungen']
               : ['W A S D: gehen, Shift: rennen', 'Ins Bild klicken, dann Maus bewegen: umschauen (Esc gibt die Maus frei)', 'F: fliegen oder gehen · M: Karte', 'Zeitregler unten: Jahr wählen · Tab: Menü'],
  fly: COARSE ? ['Mit einem Finger ziehen: verschieben', 'Zwei Finger: zoomen und drehen', 'Joystick links unten: in der Gasse losgehen', 'Zeitregler unten: Jahr wählen']
              : ['Maus ziehen: verschieben · Mausrad: näher oder weiter', 'Strg + Maus ziehen: drehen und neigen', '«Losgehen» oder F: in die Gasse', 'Zeitregler unten: Jahr wählen · Tab: Menü']
};
let hintT = 0;
function hideHint(){ $('hint').hidden = true; clearTimeout(hintT); }
function showHint(kind){
  if (KIOSK || new URLSearchParams(location.search).get('embed') === '1') return;
  const k = 'zr-hint-' + kind;
  try { if (localStorage.getItem(k)) return; localStorage.setItem(k, '1'); } catch (e) {}
  const ul = $('hintL'); ul.textContent = '';
  for (const t of HINTS[kind]) { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); }
  $('hintT').textContent = kind === 'walk' ? 'So gehst du durch die Gassen' : 'So bewegst du dich von oben';
  $('hint').hidden = false;
  clearTimeout(hintT); hintT = setTimeout(hideHint, 15000);
}
$('hintOk').addEventListener('click', hideHint);
/* ---------- Übersicht aller Tasten (Computer) bzw. Gesten (Handy): Taste H oder Knopf in den Einstellungen ---------- */
const HELP = COARSE ? [
  ['Joystick links unten', 'gehen'], ['Ein Finger übers Bild wischen', 'umschauen (beim Gehen)'],
  ['Ein Finger ziehen', 'verschieben (beim Fliegen)'], ['Zwei Finger', 'zoomen und drehen'],
  ['Haus oder Marker antippen', 'Infokarte, ✕ schliesst sie · «Koordinaten teilen» gibt die Lage in LV95, «Angaben teilen» Adresse, Baujahr und Quelle bzw. bei einer Geschichte Zeitraum, Quelle und Direktlink'], ['Zeitregler, Jahrzahlen', 'Jahr wählen · «Heute» zeigt die Gegenwart'],
  ['Kompass', 'Blick nach Norden drehen'], ['Blaue Markierung antippen', 'Punkt aus dem Link: Lage in LV95, Link teilen, Zeitraffer'], ['Mein Standort', 'im Menü (Reiter «Ort») oder auf dem Startbildschirm: dorthin springen, wo Sie stehen'],
  ['☰ Menü', 'Ort suchen, Karte, Rundgang, Export, Einstellungen · «Orte mit Geschichten» wechselt nach Winterthur, Basel oder Grindelwald'],
  ['Reiter «Export»', 'Bild, Vorher-Nachher-Bild und QR-Code öffnen das Teilen (Nachricht, Mail, Fotos) · «Zitiervorschlag teilen»: Ort, Jahr, Kartenstand, Link und Abrufdatum als Text']
] : [
  ['W A S D', 'bewegen'], ['Maus', 'umschauen (erst ins Bild klicken)'], ['Leertaste / C', 'hoch / runter'],
  ['Shift', 'rennen'], ['F', 'Fliegen oder Gehen'], ['I / U', 'Flugtempo schneller / langsamer (1–100×)'],
  ['J', 'Fernsicht an/aus'], ['M', 'grosse Karte mit Teleport'], ['N', 'Blick nach Norden'],
  ['L', 'Messen (zwei Punkte anklicken)'], ['P', 'Bild mit Quellenangabe speichern'], ['B', 'Minecraft-Look'],
  ['F3', 'Koordinaten'], ['Klick auf Haus oder Marker', 'Infokarte, mit Lage in LV95 zum Kopieren · «Angaben kopieren»: Adresse, Baujahr, Quelle bzw. bei einer Geschichte Zeitraum, Quelle, Direktlink'], ['Orte mit Geschichten', 'Reiter «Ort»: Winterthur, Basel oder Grindelwald mit Rundgang'], ['Blaue Markierung', 'Punkt aus dem Link (pin=), Klick zeigt die Lage'], ['Mein Standort', 'Knopf im Reiter «Ort»: an den eigenen Standort springen'], ['Reiter «Export»', '«Zitiervorschlag kopieren»: Ort, Jahr, Kartenstand, Link und Abrufdatum für Bericht oder Arbeit'], ['Tab', 'Menü ein/aus'],
  ['Esc', 'Maus freigeben, Infokarte oder Fenster schliessen'], ['H', 'diese Übersicht']
];
function showHelp(){
  if (document.pointerLockElement) document.exitPointerLock();
  const ul = $('helpL'); ul.textContent = '';
  for (const [k, t] of HELP) { const li = document.createElement('li'), b = document.createElement('b'); b.textContent = k; li.append(b, ' ' + t); ul.appendChild(li); }
  $('helpDlg').hidden = false; $('helpClose').focus();
}
$('helpBtn').addEventListener('click', showHelp);
/* Koordinatenanzeige auch ohne Tastatur (Handy, Tablet) */
$('f3On').addEventListener('change', () => { $('f3').hidden = !$('f3On').checked; });
$('helpClose').addEventListener('click', () => { $('helpDlg').hidden = true; });
$('helpDlg').addEventListener('click', e => { if (e.target === $('helpDlg')) $('helpDlg').hidden = true; });
$('helpDlg').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape' || e.code === 'KeyH') $('helpDlg').hidden = true; });

document.addEventListener('keydown', e => { if (!$('hint').hidden && /^(Key[WASD]|Arrow|Escape)/.test(e.code)) hideHint(); });
$('joy').addEventListener('pointerdown', () => { if (!$('hint').hidden) hideHint(); });
const up = new C.Cartesian3(), vel = new C.Cartesian3();   /* vel: x = rechts, y = vorwärts, z = hoch (m/s) */
const _want = new C.Cartesian3(), _disp = new C.Cartesian3(), _fw = new C.Cartesian3(), _tmp = new C.Cartesian3();
const _cTo = new C.Cartesian3(), _cE = new C.Cartesian3(), _cN = new C.Cartesian3(), _cDe = new C.Cartesian3(), _cDn = new C.Cartesian3(), _cRest = new C.Cartesian3(), _cTry = new C.Cartesian3();
const _cEnu = new C.Matrix4(), _carto = new C.Cartographic(), _cartoG = new C.Cartographic();
const SPEEDS = [1, 2, 5, 10, 20, 50, 100];
let speedIdx = 2, smoothH = null, bob = 0, fps = 60, hudTxt = '', sceneLbl = '';
let last = performance.now();
const gridFree = pos => {
  C.Cartographic.fromCartesian(pos, C.Ellipsoid.WGS84, _cartoG);
  const r = roofAt(C.Math.toDegrees(_cartoG.longitude), C.Math.toDegrees(_cartoG.latitude));
  return r === null || _cartoG.height >= r + 0.5;
};
/* Minecraft-artig: Ost- und Nordanteil getrennt prüfen, dann gleitet man an Wänden entlang */
function collide(from, disp){
  C.Cartesian3.add(from, disp, _cTo);
  if (gridFree(_cTo) || !gridFree(from)) return C.Cartesian3.clone(_cTo, from);   /* steht man schon in einem Haus, darf man hinaus */
  C.Transforms.eastNorthUpToFixedFrame(from, C.Ellipsoid.WGS84, _cEnu);
  C.Cartesian3.fromElements(_cEnu[0], _cEnu[1], _cEnu[2], _cE);
  C.Cartesian3.fromElements(_cEnu[4], _cEnu[5], _cEnu[6], _cN);
  C.Cartesian3.multiplyByScalar(_cE, C.Cartesian3.dot(disp, _cE), _cDe);
  C.Cartesian3.multiplyByScalar(_cN, C.Cartesian3.dot(disp, _cN), _cDn);
  C.Cartesian3.subtract(disp, _cDe, _cRest);
  C.Cartesian3.subtract(_cRest, _cDn, _cRest);
  C.Cartesian3.add(from, _cRest, _cTo);
  if (gridFree(C.Cartesian3.add(_cTo, _cDe, _cTry))) C.Cartesian3.clone(_cTry, _cTo);
  if (gridFree(C.Cartesian3.add(_cTo, _cDn, _cTry))) C.Cartesian3.clone(_cTry, _cTo);
  return C.Cartesian3.clone(_cTo, from);
}
/* WGS84 → LV95 (Näherungsformel swisstopo) */
function toLV95(lon, lat){
  const p = (lat * 3600 - 169028.66) / 10000, l = (lon * 3600 - 26782.5) / 10000;
  const E = 2600072.37 + 211455.93*l - 10938.51*l*p - 0.36*l*p*p - 44.54*l*l*l;
  const N = 1200147.07 + 308807.95*p + 3745.25*l*l + 76.63*p*p - 194.56*l*l*p + 119.79*p*p*p;
  return [E, N];
}
/* Link zum Gebäuderegister auf map.geo.admin.ch an der Lage eines Gebäudes (zum Nachprüfen) */
function gwrLink(lon, lat){
  const [E, N] = toLV95(lon, lat);
  return `https://map.geo.admin.ch/?lang=de&topic=ech&bgLayer=ch.swisstopo.pixelkarte-grau&layers=ch.bfs.gebaeude_wohnungs_register&E=${Math.round(E)}&N=${Math.round(N)}&zoom=13&crosshair=marker`;
}
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/* Blatt und Kartenstand der Siegfriedkarte am Standort (leer, solange unbekannt oder ein anderer Kartengrund gewählt ist) */
const sheetTxt = () => ($('src').value === 'sieg' && !present ? sheet.txt : '') || '';
const fmt = n => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, "'");
const DIRS = ['N','NO','O','SO','S','SW','W','NW'];
scene.preRender.addEventListener(() => {
  const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
  fps = fps * 0.95 + (dt > 0 ? 1 / dt : 60) * 0.05;
  /* ruckelt es länger als 3 s (nicht während des Bauens): Schritt für Schritt Qualität senken */
  if (!document.hidden && !building && fps < 30 && (viewer.shadows || scene.msaaSamples > 1 || farView)) {
    if (!slowSince) slowSince = now;
    else if (now - slowSince > 3000) {
      if (viewer.shadows) { viewer.shadows = false; $('shadowOn').checked = false; toast('Schatten aus, damit es flüssig bleibt'); }
      else if (scene.msaaSamples > 1) { scene.msaaSamples = 1; toast('Kantenglättung vereinfacht, damit es flüssig bleibt'); }
      else { setFarView(false); toast('Fernsicht aus, damit es flüssig bleibt (J schaltet sie wieder ein)', 3000); }
      slowSince = 0; fps = 45;
    }
  } else slowSince = 0;
  if (recHl || recHlDirty) {
    let left = false;
    for (const c of world.chunks.values()) {
      const ed = c.eds.get(c.shown);
      if (ed && ed.prim && ed.hl !== recHl) { if (ed.prim.ready) recolor(ed, recHl); else left = true; }
    }
    if (!recHl && !left) recHlDirty = false;
  }
  C.Cartographic.fromCartesian(camera.position, C.Ellipsoid.WGS84, _carto);
  const rawGnd = globe.getHeight(_carto);
  const gnd = rawGnd !== undefined && rawGnd > 0 && rawGnd < 5500 ? rawGnd : undefined;
  let agl = gnd === undefined ? Math.max(0, _carto.height - 450) : _carto.height - gnd;

  /* weiches Umschauen */
  if (locked && look.active) {
    const k = 1 - Math.exp(-dt * 30);
    let dh = look.h - camera.heading;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    camera.setView({orientation:{heading: camera.heading + dh * k, pitch: camera.pitch + (look.p - camera.pitch) * k, roll:0}});
  } else look.active = false;

  /* Tempo mit Trägheit: beschleunigen und ausrollen statt ruckartig */
  const sprint = keys.ShiftLeft || keys.ShiftRight;
  const top = walk ? (sprint ? 9 : 4.5) : 10 * SPEEDS[speedIdx] * (sprint ? 3 : 1);
  _want.x = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  _want.y = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
  _want.z = walk ? 0 : (keys.Space ? 1 : 0) - (keys.KeyC ? 1 : 0);
  const wMag = C.Cartesian3.magnitude(_want);
  if (wMag > 0) C.Cartesian3.multiplyByScalar(_want, top / wMag, _want);
  else if (joy.on) { _want.x = joy.x * top; _want.y = joy.y * top; }   /* Handy: Joystick, stufenlos */
  /* Handy: beim Gehen dreht Wischen den Blick, Cesium-Gesten nur beim Fliegen */
  if (COARSE && !locked) ctl.enableInputs = !walk;
  const k = 1 - Math.exp(-dt * (wMag > 0 || joy.on ? 9 : 7));
  C.Cartesian3.lerp(vel, _want, k, vel);
  const speed = C.Cartesian3.magnitude(vel);

  if (speed > 0.02) {
    C.Ellipsoid.WGS84.geodeticSurfaceNormal(camera.position, up);
    let fw = camera.direction;
    if (walk) {                         /* beim Gehen nur waagrecht */
      C.Cartesian3.multiplyByScalar(up, C.Cartesian3.dot(camera.direction, up), _tmp);
      C.Cartesian3.subtract(camera.direction, _tmp, _fw);
      fw = C.Cartesian3.normalize(_fw, _fw);
    }
    C.Cartesian3.multiplyByScalar(fw, vel.y * dt, _disp);
    C.Cartesian3.add(_disp, C.Cartesian3.multiplyByScalar(camera.right, vel.x * dt, _tmp), _disp);
    C.Cartesian3.add(_disp, C.Cartesian3.multiplyByScalar(up, vel.z * dt, _tmp), _disp);
    collide(camera.position, _disp);
    C.Cartographic.fromCartesian(camera.position, C.Ellipsoid.WGS84, _carto);
  }

  /* Boden halten: Gehen weich auf Augenhöhe mit leichtem Wippen, Fliegen nie unter 3 m */
  const rawG2 = speed > 0.02 ? globe.getHeight(_carto) : gnd;
  const g2 = rawG2 !== undefined && rawG2 > 0 && rawG2 < 5500 ? rawG2 : undefined;
  if (g2 !== undefined) {
    if (walk) {
      bob += speed * dt * 1.9;
      const target = g2 + 1.7;
      smoothH = smoothH === null || Math.abs(smoothH - target) > 8 ? target : smoothH + (target - smoothH) * (1 - Math.exp(-dt * 14));
      _carto.height = Math.max(smoothH, g2 + 1.2);
      C.Cartographic.toCartesian(_carto, C.Ellipsoid.WGS84, camera.position);
    } else {
      smoothH = null;
      if (_carto.height < g2 + 3) { _carto.height = g2 + 3; C.Cartographic.toCartesian(_carto, C.Ellipsoid.WGS84, camera.position); }
    }
    agl = _carto.height - g2;
  }

  /* Anzeige */
  if (terrainOk || !$('terrMsg').hidden) {
    const ht = (walk ? `Gehen${sprint ? ' · rennen' : ''}` : `Fliegen ${SPEEDS[speedIdx]}× · ${Math.round(agl / 5) * 5} m über Boden`)
      + (!world.done && world.want && !present ? ` · lädt ${Math.round(world.ready / world.want * 100)} %` : '');
    if (ht !== hudTxt) { hudTxt = ht; $('hud').textContent = ht; }   /* nur bei Änderung: jedes Schreiben kostet Layout */
  }
  /* Beschriftung des Bildbereichs für Bildschirmleser: Ort und Jahr bzw. heute (nur bei Änderung) */
  const sl = `3D-Ansicht ${placeName}, ${present ? 'heute' : 'Kartenstand ' + $('yBig').textContent}`;
  if (sl !== sceneLbl) { sceneLbl = sl; $('scene').setAttribute('aria-label', sl); }
  if (!$('f3').hidden) {
    const lon = C.Math.toDegrees(_carto.longitude), lat = C.Math.toDegrees(_carto.latitude);
    const [E, N] = toLV95(lon, lat);
    const hdg = (C.Math.toDegrees(camera.heading) + 360) % 360;
    /* Höhe über Meer: das 3D-Gelände rechnet über dem Ellipsoid (in der Schweiz rund 50 m mehr);
       Abstand einmal je 100 m beim Höhendienst von swisstopo abfragen und hier abziehen */
    if (g2 !== undefined && !f3H.busy && (f3H.off === null || Math.hypot(E - f3H.E, N - f3H.N) > 100)) {
      f3H.busy = true; const qE = E, qN = N, qG = g2;
      groundHeight(qE, qN).then(h => { f3H.busy = false; f3H.E = qE; f3H.N = qN; if (h !== null) f3H.off = h - qG; });
    }
    const hTxt = f3H.off !== null && Math.abs(f3H.off) < 120 ? `Höhe ${Math.round(_carto.height + f3H.off)} m ü. M.` : `Höhe ${Math.round(_carto.height)} m über Ellipsoid`;
    $('f3').textContent = `E ${fmt(E)}   N ${fmt(N)}\n${hTxt} · ${Math.round(agl)} m über Boden\nBlick ${DIRS[Math.round(hdg / 45) % 8]} (${Math.round(hdg)}°) · Tempo ${speed.toFixed(1)} m/s\n${Math.round(fps)} Bilder/s · Fernsicht ${farView ? 'an' : 'aus'}`;
  }
});

/* ---------- Kompass: zeigt die Blickrichtung, Antippen dreht nach Norden ---------- */
let compassDeg = null;
scene.postRender.addEventListener(() => {
  const d = Math.round(C.Math.toDegrees(camera.heading));
  if (d === compassDeg) return;
  compassDeg = d;
  $('compassRose').setAttribute('transform', `rotate(${-d} 20 20)`);
  $('compass').title = `Blick ${DIRS[Math.round(((d % 360) + 360) % 360 / 45) % 8]} – Antippen dreht nach Norden (N)`;
});
function faceNorth(){
  look.active = false;
  const pitch = camera.pitch, dur = flyDur(0.8);
  /* von oben: um den Punkt in der Bildmitte drehen, damit der Ort im Bild bleibt; beim Gehen am Platz drehen */
  let target = null;
  if (!walk && pitch < C.Math.toRadians(-10)) {
    const ray = camera.getPickRay(new C.Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2));
    target = ray && globe.pick(ray, scene);
  }
  if (target) {
    const range = C.Cartesian3.distance(camera.position, target);
    camera.flyToBoundingSphere(new C.BoundingSphere(target, 1), {offset: new C.HeadingPitchRange(0, pitch, range), duration: dur});
  } else {
    camera.flyTo({destination: C.Cartesian3.clone(camera.position), orientation: {heading: 0, pitch, roll: 0}, duration: dur});
  }
}
$('compass').addEventListener('click', faceNorth);

/* Markierung für den Punkt aus dem Link; Antippen zeigt die Lage in LV95 */
if (PIN) {
  const pe = viewer.entities.add({
    position: C.Cartesian3.fromDegrees(PIN[0], PIN[1]),
    point: {pixelSize: 16, color: C.Color.fromCssColorString('#1f5fa8'), outlineColor: C.Color.WHITE, outlineWidth: 3,
      heightReference: C.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY},
    label: {text: 'Markierter Punkt', font: '600 15px Archivo, sans-serif', fillColor: C.Color.WHITE, outlineColor: C.Color.BLACK, outlineWidth: 3,
      style: C.LabelStyle.FILL_AND_OUTLINE, pixelOffset: new C.Cartesian2(0, -20), verticalOrigin: C.VerticalOrigin.BOTTOM,
      heightReference: C.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY}
  });
  pe.pin = PIN;
}
/* ---------- Permalink: Ort, Jahr, Blick und Modus als Link ---------- */
function permalink(){
  const c = C.Cartographic.fromCartesian(camera.position), r = (v, d) => Number(v.toFixed(d));
  const q = new URLSearchParams({
    lon: r(C.Math.toDegrees(c.longitude), 6), lat: r(C.Math.toDegrees(c.latitude), 6), h: r(c.height, 1),
    hdg: r((C.Math.toDegrees(camera.heading) + 360) % 360, 1), pitch: r(C.Math.toDegrees(camera.pitch), 1),
    year: +$('yr').value || 1880, mode: present ? 'now' : walk ? 'walk' : 'fly'});
  if (world.focus) q.set('c', world.focus.map(v => v.toFixed(5)).join(','));
  if (placeName && placeName !== 'Winterthur') q.set('ort', placeName);
  if (STORY_NAME) q.set('stories', STORY_NAME);
  if (PIN) q.set('pin', PIN[1].toFixed(6) + ',' + PIN[0].toFixed(6));
  const th = THEMES.filter(t => t.on).map(t => t.key).join(','); if (th) q.set('themen', th);
  return location.origin + location.pathname + '?' + q.toString();
}
/* Link weitergeben: auf Touch-Geräten mit Teilen-Funktion das System-Teilen (Nachricht, Mail), sonst kopieren */
const CAN_SHARE = matchMedia('(pointer:coarse)').matches && !!navigator.share;
async function shareLink(url, title, label){
  if (CAN_SHARE) {
    try { await navigator.share({title, url}); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }   /* abgebrochen: nichts weiter tun */
  }
  try { await navigator.clipboard.writeText(url); toast(label + ' kopiert'); }
  catch (e) { window.prompt(label + ':', url); }
}
if (CAN_SHARE) { $('linkBtn').textContent = 'Link teilen'; $('iShare').textContent = 'Link zu dieser Geschichte teilen'; }
$('linkBtn').addEventListener('click', () => {
  shareLink(permalink(), `Zeitreise Schweiz – ${placeName} ${present ? 'heute' : +$('yr').value || 1880}`, 'Link');
});
/* Zitiervorschlag dieser Ansicht (wie in methodik.html#zitieren, mit Ort, Jahr, Kartenstand, Link und Abrufdatum) */
function citeText(){
  const yearTxt = present ? 'heute' : 'Kartenstand ' + $('yBig').textContent;
  const note = !present && $('genOn').checked ? '\nAbgerissene Häuser aus der Karte rekonstruiert, Höhe geschätzt; Methodik: ' + new URL('methodik.html', location.href).href : '';
  return `Zeitreise Schweiz: 3D-Ansicht ${placeName}, ${yearTxt} (${$('yLbl').textContent}).\n${permalink()} (abgerufen am ${today()}).\n` +
    'Daten: © swisstopo (Siegfriedkarte, swissBUILDINGS3D, Geländemodell, SWISSIMAGE);\nBundesamt für Statistik, Eidg. Gebäude- und Wohnungsregister (GWR).' + note;
}
if (CAN_SHARE) $('citeBtn').textContent = 'Zitiervorschlag teilen';
$('citeBtn').addEventListener('click', async () => {
  const t = citeText();
  /* Handy: System-Teilen (Mail, Notizen), sonst Zwischenablage */
  if (CAN_SHARE) {
    try { await navigator.share({title: 'Zeitreise Schweiz – Zitiervorschlag', text: t}); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(t); toast('Zitiervorschlag kopiert'); }
  catch (e) { window.prompt('Zitiervorschlag:', t.replace(/\n/g, ' ')); }
});
/* BibTeX dieser Ansicht: gleiche Angaben wie der Zitiervorschlag; Sonderzeichen für LaTeX maskiert */
/* Gemeinsame Angaben für BibTeX und RIS */
function refData(){
  const yr = present ? 'heute' : $('yBig').textContent;
  const key = 'zeitreise_' + (placeName.normalize('NFD').replace(/[^A-Za-z0-9]/g, '').toLowerCase() || 'ort') + '_' + String(yr).replace(/\W/g, '');
  const note = 'Kartenstand: ' + $('yLbl').textContent + '. Daten: swisstopo (Siegfriedkarte, swissBUILDINGS3D, Geländemodell, SWISSIMAGE); Bundesamt für Statistik, Eidg. Gebäude- und Wohnungsregister (GWR)' +
    (!present && $('genOn').checked ? '. Abgerissene Häuser aus der Karte rekonstruiert, Höhe geschätzt' : '');
  return {yr, key, note, url: permalink()};
}
$('bibBtn').addEventListener('click', async () => {
  const tex = t => String(t).replace(/[{}\\]/g, '').replace(/([&%#_$])/g, '\\$1');
  const {yr, key, note, url} = refData();
  const bib = `@misc{${key},\n  title = {Zeitreise Schweiz: 3D-Ansicht ${tex(placeName)}, ${present ? 'heute' : 'Kartenstand ' + tex(yr)}},\n` +
    `  howpublished = {\\url{${url}}},\n  url = {${url}},\n  urldate = {${today()}},\n  note = {${tex(note)}},\n  language = {german}\n}\n`;
  try { await navigator.clipboard.writeText(bib); toast('BibTeX kopiert'); }
  catch (e) { window.prompt('BibTeX:', bib.replace(/\n/g, ' ')); }
});
/* RIS dieser Ansicht als Datei (Citavi, EndNote, Zotero importieren sie direkt) */
$('risBtn').addEventListener('click', () => {
  const {yr, key, note, url} = refData();
  const one = t => String(t).replace(/[\r\n]+/g, ' ');
  const ris = ['TY  - ELEC', 'TI  - ' + one(`Zeitreise Schweiz: 3D-Ansicht ${placeName}, ${present ? 'heute' : 'Kartenstand ' + yr}`),
    'UR  - ' + url, 'Y2  - ' + today().replace(/-/g, '/'), 'N1  - ' + one(note), 'LA  - de', 'ER  - ', ''].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ris], {type: 'application/x-research-info-systems;charset=utf-8'}));
  a.download = key.replace(/_/g, '-') + '.ris';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('RIS-Datei gespeichert');
});
/* ---------- Geschichten an Orten: stories/<ort>.json, Marker im 3D-Bild ---------- */
const stories = [];
let storyPlace = '';
async function geocodeAddr(adr){
  const u = `https://api3.geo.admin.ch/rest/services/api/SearchServer?searchText=${encodeURIComponent(adr)}&type=locations&origins=address&sr=4326&limit=1`;
  const r = ((await (await fetch(u)).json()).results || [])[0];
  return r && Number.isFinite(+r.attrs.lon) ? [+r.attrs.lon, +r.attrs.lat] : null;
}
async function loadStories(file, check){
  let data;
  try { const r = await fetch(file); if (!r.ok) throw new Error(r.status); data = await r.json(); }
  catch (e) { if (check) toast(`Story-Datei ${file} nicht gefunden oder kein gültiges JSON`, 8000); return; }
  storyPlace = typeof data.ort === 'string' ? data.ort.trim() : '';
  const skipped = [];
  for (const st of (data.geschichten || [])) {
    const nm = String(st.id || st.titel || '?');
    if (typeof st.titel !== 'string' || typeof st.text !== 'string' || typeof st.quelle !== 'string') { skipped.push(`${nm}: titel, text oder quelle fehlt`); continue; }
    let ll = Number.isFinite(st.lon) && Number.isFinite(st.lat) ? [st.lon, st.lat] : null;
    if (!ll && typeof st.adresse === 'string') { try { ll = await geocodeAddr(st.adresse); } catch (e) {} }
    if (!ll) { skipped.push(`${nm}: Lage nicht gefunden (adresse oder lon/lat prüfen)`); continue; }
    st.lon = ll[0]; st.lat = ll[1];
    const ent = viewer.entities.add({
      position: C.Cartesian3.fromDegrees(ll[0], ll[1]),
      point: {pixelSize: 14, color: C.Color.fromCssColorString('#c8803f'), outlineColor: C.Color.WHITE, outlineWidth: 2,
        heightReference: C.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY},
      label: {text: st.titel, font: '600 15px Archivo, sans-serif', fillColor: C.Color.WHITE, outlineColor: C.Color.BLACK, outlineWidth: 3,
        style: C.LabelStyle.FILL_AND_OUTLINE, pixelOffset: new C.Cartesian2(0, -18), verticalOrigin: C.VerticalOrigin.BOTTOM,
        heightReference: C.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY,
        distanceDisplayCondition: new C.DistanceDisplayCondition(0, 2500)}
    });
    ent.story = st;
    stories.push(ent);
  }
  updateStories();
  /* ?story=<id>: direkt zur Geschichte fliegen und die Infokarte öffnen */
  if (STORY_ID) {
    const i = stories.findIndex(e => String(e.story.id) === STORY_ID);
    if (i >= 0) { closeIntro(); tourGo(i, false); }
    else toast(`Geschichte «${STORY_ID}» nicht gefunden`, 6000);
  }
  if (check && !KIOSK) {
    /* Prüfmodus für Partner: Ergebnis kurz melden, Details in der Browser-Konsole */
    toast(`${stories.length} Geschichten geladen` + (skipped.length ? `, ${skipped.length} übersprungen (Details: Konsole)` : ''), 8000);
    if (skipped.length) console.warn('Übersprungene Geschichten in ' + file + ':\n' + skipped.join('\n'));
  }
  $('tourBtn').disabled = !stories.length;
  if (stories.length && storyPlace) $('tourBtn').textContent = `Rundgang: ${storyPlace}`;
  /* bekannte Orte als Sprungziele */
  const pl = $('places'); pl.textContent = '';
  if (storyPlace) pl.setAttribute('aria-label', `Geschichten in ${storyPlace}`);
  stories.forEach((ent, i) => {
    const b = document.createElement('button');
    const rg = storyRange(ent.story);
    b.textContent = ent.story.titel + (rg ? ` · ${rg}` : ''); b.title = storyPlace ? `Hinfliegen (${storyPlace})` : 'Hinfliegen';
    b.addEventListener('click', () => { closeIntro(); if (storyPlace) placeName = storyPlace; tourGo(i, false); });
    pl.appendChild(b);
  });
  /* Orte mit Geschichten: aktuellen Ort markieren, im Einbettungsmodus mitgeben */
  for (const a of $('storyTowns').querySelectorAll('a')) {
    const cur = (STORY_NAME || 'winterthur') === a.dataset.st;
    a.style.color = 'var(--blue)'; a.style.fontWeight = cur ? '700' : '';
    if (cur) a.setAttribute('aria-current', 'page');
    if (new URLSearchParams(location.search).get('embed') === '1') { const u = new URL(a.href); u.searchParams.set('embed', '1'); a.href = u.toString(); }
  }
  /* Eigene Story-Datei ohne explizite Koordinaten: Ort, Startbildschirm, Kamera und Kacheln auf diesen Ort ausrichten */
  if (STORY_NAME && stories.length && !LINK) {
    const s0 = stories[0].story;
    if (storyPlace) { placeName = storyPlace; $('introTitle').textContent = `${storyPlace} um 1880`; $('bStat').textContent = `Baue ${storyPlace} …`; }
    WALK_HOME = [s0.lon, s0.lat];
    if (terrainOk) buildHouses([s0.lon, s0.lat]);
    if (!KIOSK_TOUR && !STORY_ID) centerStoryTown(s0);
  }
}
async function centerStoryTown(st){
  let gh = 450;
  if (terrainOk) {
    try {
      const [p] = await C.sampleTerrainMostDetailed(viewer.terrainProvider, [C.Cartographic.fromDegrees(st.lon, st.lat)]);
      if (Number.isFinite(p.height) && p.height > 150 && p.height < 4800) gh = p.height;
    } catch (e) {}
  }
  HOME.lon = st.lon; HOME.lat = st.lat - 0.008; HOME.h = Math.round(gh + 360); HOME.heading = 10; HOME.pitch = -24;
  goHome(0);
}
/* Zeitraum einer Geschichte (von/bis) als kurzer Text und erste Kartenausgabe, in der sie gilt */
const storyRange = st => st.von != null && st.bis != null ? `${st.von}–${st.bis}` : st.von != null ? `ab ${st.von}` : st.bis != null ? `bis ${st.bis}` : '';
const storyFits = (st, y) => (st.von == null || st.von <= y) && (st.bis == null || st.bis >= y);
const storyYear = st => EDITIONS.find(e => storyFits(st, e));
/* gilt die Geschichte im gewählten Jahr nicht, zur ersten passenden Kartenausgabe (oder nach heute) wechseln */
function storyFitYear(st){
  if (storyFits(st, present ? 9999 : gwr.year)) return;
  const y = storyYear(st);
  if (y != null) {
    if (present) setPresent(false);
    $('yr').value = y; $('yBig').textContent = y; applyYear(y); showLayer();
    toast(`Jahr ${y}: «${st.titel}» gilt ${storyRange(st)}`, 4000);
  } else if (st.bis == null && !present) {
    setPresent(true);
    toast(`Heute: «${st.titel}» gilt ${storyRange(st)}`, 4000);
  }
}
/* Geführte Tour: Kamera fliegt die Geschichten der Reihe nach an */
let tourIdx = -1;
function tourGo(i, bar = true, dur = 2.5, onDone){
  if (!stories.length) return;
  tourIdx = (i + stories.length) % stories.length;
  const ent = stories[tourIdx], st = ent.story;
  storyFitYear(st);
  if (document.pointerLockElement) document.exitPointerLock();
  setMode(false); setPanel(false);
  if (!$('storyOn').checked) { $('storyOn').checked = true; updateStories(); }
  const c = C.Cartographic.fromDegrees(st.lon, st.lat);
  const h0 = globe.getHeight(c);
  const okH = h0 !== undefined && h0 > 150 && h0 < 4800;
  const gh = Number.isFinite(st._gh) ? st._gh : (okH ? h0 : 450);
  if (okH && globe.tilesLoaded) st._gh = h0;
  else if (!Number.isFinite(st._gh) && terrainOk) {
    const reqIdx = tourIdx;
    C.sampleTerrainMostDetailed(viewer.terrainProvider, [c]).then(([p]) => {
      if (Number.isFinite(p.height) && p.height > 150 && p.height < 4800) {
        st._gh = p.height;
        if (tourIdx === reqIdx && stories[tourIdx] === ent && Math.abs(p.height - gh) > 40) tourGo(reqIdx, bar, dur <= 0 ? 0 : 1.0, onDone);
      }
    }).catch(() => {});
  }
  const finish = () => { if (tourIdx >= 0 && stories[tourIdx] === ent) showInfo({id: ent}); if (onDone) onDone(); };
  if (dur <= 0) {
    camera.viewBoundingSphere(new C.BoundingSphere(C.Cartesian3.fromDegrees(st.lon, st.lat, gh + 10), 30),
      new C.HeadingPitchRange(C.Math.toRadians(20), C.Math.toRadians(-32), 320));
    camera.lookAtTransform(C.Matrix4.IDENTITY);
    finish();
  } else {
    camera.flyToBoundingSphere(new C.BoundingSphere(C.Cartesian3.fromDegrees(st.lon, st.lat, gh + 10), 30),
      {offset: new C.HeadingPitchRange(C.Math.toRadians(20), C.Math.toRadians(-32), 320), duration: flyDur(dur), complete: finish});
  }
  $('tourLbl').textContent = `${tourIdx + 1}/${stories.length} · ${st.titel}`;
  $('tour').hidden = !bar;
}
function tourEnd(){ tourIdx = -1; $('tour').hidden = true; }
$('tourBtn').addEventListener('click', () => { closeIntro(); if (storyPlace) placeName = storyPlace; tourGo(0); });
$('tourNext').addEventListener('click', () => tourGo(tourIdx + 1));
$('tourPrev').addEventListener('click', () => tourGo(tourIdx - 1));
$('tourEnd').addEventListener('click', tourEnd);
function updateStories(){
  const y = present ? 9999 : gwr.year, on = $('storyOn').checked;
  for (const e of stories) e.show = on && (e.story.von == null || e.story.von <= y) && (e.story.bis == null || e.story.bis >= y);
}
$('storyOn').addEventListener('change', updateStories);
/* ?stories=<name> lädt stories/<name>.json (zum Prüfen einer Partner-Datei), sonst Winterthur */
const STORY_Q = new URLSearchParams(location.search).get('stories');
const STORY_NAME = /^[a-z0-9-]{1,40}$/.test(STORY_Q || '') ? STORY_Q : null;
const STORY_ID_RE = /^[A-Za-z0-9_-]{1,60}$/;
const STORY_ID = STORY_ID_RE.test(new URLSearchParams(location.search).get('story') || '') ? new URLSearchParams(location.search).get('story') : null;
/* Link zu einer Geschichte: öffnet den 3D-Flug direkt dort, mit Infokarte */
const storyUrl = id => { const q = new URLSearchParams({story: id}); if (STORY_NAME) q.set('stories', STORY_NAME); return location.origin + location.pathname + '?' + q.toString(); };
$('iShare').addEventListener('click', async () => {
  clearTimeout(infoTimer);
  if (infoStory) shareLink(storyUrl(infoStory), `Zeitreise Schweiz – ${$('iTitle').textContent}`, 'Link zur Geschichte');
  else if (infoPin) shareLink(permalink(), 'Zeitreise Schweiz – Markierter Punkt', 'Link zum Punkt');   /* aktueller Blick samt Markierung */
});
/* Koordinaten (LV95, E/N in Metern) in die Zwischenablage, z. B. für QGIS oder einen Bericht */
$('iCoord').addEventListener('click', async () => {
  clearTimeout(infoTimer);
  if (infoMeas) {
    /* Handy: System-Teilen (Nachricht, Mail, Notizen), sonst Zwischenablage */
    if (CAN_SHARE) {
      try { await navigator.share({title: 'Zeitreise Schweiz – Messung', text: infoMeas}); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(infoMeas); $('iCoord').textContent = 'Messung kopiert'; }
    catch (e) { window.prompt('Messung:', infoMeas.replace(/\n/g, ' · ')); }
    return;
  }
  if (!infoLV) return;
  const t = `${infoLV[0]}, ${infoLV[1]}`;
  /* Handy: System-Teilen (Nachricht, Mail, Notizen), sonst Zwischenablage */
  if (CAN_SHARE) {
    try { await navigator.share({title: 'Zeitreise Schweiz – ' + $('iTitle').textContent, text: `${$('iTitle').textContent}: Lage LV95 E ${infoLV[0]}, N ${infoLV[1]} (Näherungsformel swisstopo, gerundet auf 1 m)`}); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(t); $('iCoord').textContent = 'Kopiert: ' + t + ' (LV95)'; }
  catch (e) { window.prompt('Koordinaten LV95 (E, N):', t); }
});
/* Angaben eines belegten Gebäudes (Adresse, EGID, Baujahr, Lage, Quelle, Abrufdatum) bzw. einer Geschichte als Text */
$('iCite').addEventListener('click', async () => {
  clearTimeout(infoTimer);
  if (!infoCite) return;
  /* Handy: System-Teilen (Nachricht, Mail, Notizen), sonst Zwischenablage */
  if (CAN_SHARE) {
    try { await navigator.share({title: 'Zeitreise Schweiz – ' + $('iTitle').textContent, text: infoCite}); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(infoCite); $('iCite').textContent = 'Angaben kopiert'; }
  catch (e) { window.prompt(infoStory ? 'Angaben zur Geschichte:' : 'Angaben zum Gebäude:', infoCite.replace(/\n/g, ' · ')); }
});
/* QR-Code zur Geschichte, z. B. für eine Tafel am Ort: öffnet den 3D-Flug dort mit Infokarte */
$('iQr').addEventListener('click', () => {
  if (!infoStory) return;
  clearTimeout(infoTimer);
  const t = $('iTitle').textContent, slug = infoStory.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  showQr(storyUrl(infoStory), t, `qr-geschichte-${slug}.png`, `Öffnet den 3D-Flug bei der Geschichte «${t}» mit Infokarte. Geeignet für eine Tafel am Ort oder einen Ausstellungstext.`);
});
/* Zeitraffer von oben rund um die Geschichte (Luftbilder bis heute) */
$('iTl').addEventListener('click', () => {
  const ent = infoStory && stories.find(e => e.story && e.story.id === infoStory);
  const ll = ent ? [ent.story.lon, ent.story.lat] : infoPin;   /* Geschichte oder markierter Punkt */
  if (!ll) return;
  clearTimeout(infoTimer);
  const q = new URLSearchParams({lat: ll[1].toFixed(5), lon: ll[0].toFixed(5), z: 16, mode: 'luft', name: $('iTitle').textContent.slice(0, 70)});
  if (STORY_NAME) q.set('stories', STORY_NAME);
  $('iTl').href = 'zeitraffer.html?' + q.toString();
});
loadStories(`stories/${STORY_NAME || 'winterthur'}.json`, !!STORY_NAME);

/* ---------- Minikarte unten links: Standort und Blickrichtung ---------- */
const mini = {map: null, layer: null, key: '', viewKey: '', hdg: null, needSize: true, busy: false};
const miniVisible = () => $('miniOn').checked && matchMedia('(min-width:1200px)').matches && $('intro').classList.contains('off');
async function miniTick(){
  if (!miniVisible() || mini.busy) return;
  if (!mini.map) {
    mini.busy = true;
    try { await needLeaflet(); } catch (e) { mini.busy = false; return; }
    mini.map = L.map('miniMap', {zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false,
      doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false, zoomSnap: 0});
    mini.needSize = true; mini.busy = false;
  }
  const yr = Math.min(1949, Math.max(1870, +$('yr').value || 1880));
  const key = present ? 'now' : String(yr);
  if (key !== mini.key) {
    mini.key = key;
    const url = present ? 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-farbe/default/current/3857/{z}/{x}/{y}.jpeg'
                        : `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.hiks-siegfried/default/${yr}/3857/{z}/{x}/{y}.png`;
    if (mini.layer) mini.layer.setUrl(url); else mini.layer = L.tileLayer(url, {maxNativeZoom: present ? 18 : 16, maxZoom: 19}).addTo(mini.map);
  }
  if (mini.needSize) { mini.needSize = false; mini.map.invalidateSize({pan: false}); }
  C.Cartographic.fromCartesian(camera.position, C.Ellipsoid.WGS84, _cartoG);
  const lat = C.Math.toDegrees(_cartoG.latitude), lon = C.Math.toDegrees(_cartoG.longitude);
  const agl = _cartoG.height - (globe.getHeight(_cartoG) ?? _cartoG.height - 300);
  const z = agl < 60 ? 16 : agl < 600 ? 15 : agl < 2500 ? 14 : 12;
  const vk = `${lat.toFixed(5)},${lon.toFixed(5)},${z}`;
  if (vk !== mini.viewKey) { mini.viewKey = vk; mini.map.setView([lat, lon], z, {animate: false}); }
  const hdg = Math.round((C.Math.toDegrees(camera.heading) + 360) % 360);
  if (hdg !== mini.hdg) { mini.hdg = hdg; $('miniArrow').style.transform = `rotate(${hdg}deg)`; }
}
setInterval(miniTick, 300);
window.addEventListener('resize', () => { mini.needSize = true; });
$('miniOn').addEventListener('change', e => { $('mini').classList.toggle('on', e.target.checked); mini.needSize = true; });
$('mini').addEventListener('click', () => openMap());

/* ---------- Bild speichern: PNG mit Jahr, Ort und Quellenangabe ---------- */
function saveShot(){
  let src;
  try { viewer.render(); src = viewer.canvas.toDataURL('image/png'); } catch (e) { toast('Bild konnte nicht erstellt werden'); return; }
  const img = new Image();
  img.onload = () => {
    const W = img.width, H = img.height, u = Math.max(1, W / 1400);
    const band = Math.round(78 * u);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H + band;
    const g = cv.getContext('2d');
    g.drawImage(img, 0, 0);
    g.fillStyle = '#fbfaf7'; g.fillRect(0, H, W, band);
    g.fillStyle = '#e2e0da'; g.fillRect(0, H, W, Math.max(1, u));
    const yearTxt = present ? 'Heute' : $('yBig').textContent;
    const c = C.Cartographic.fromCartesian(camera.position);
    const [E, N] = toLV95(C.Math.toDegrees(c.longitude), C.Math.toDegrees(c.latitude));
    const pad = Math.round(22 * u);
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#8a5a2b'; g.font = `800 ${Math.round(38 * u)}px Archivo, system-ui, sans-serif`;
    g.fillText(yearTxt, pad, H + Math.round(50 * u));
    const yw = g.measureText(yearTxt).width + pad;
    g.fillStyle = '#16161a'; g.font = `600 ${Math.round(19 * u)}px Archivo, system-ui, sans-serif`;
    g.fillText(`${placeName} · ${$('yLbl').textContent} · LV95 ${fmt(E)} / ${fmt(N)}`, pad + yw, H + Math.round(34 * u), W - yw - 2 * pad);
    g.fillStyle = '#5a5a5f'; g.font = `400 ${Math.round(15 * u)}px Archivo, system-ui, sans-serif`;
    const note = present ? '' : ($('genOn').checked ? ' · Abgerissene Häuser aus der Karte rekonstruiert, Höhe geschätzt' : '');
    g.fillText(`Daten: © swisstopo (Karten, swissBUILDINGS3D, Gelände), BFS Gebäuderegister${note} · Zeitreise Schweiz`, pad + yw, H + Math.round(60 * u), W - yw - 2 * pad);
    cv.toBlob(b => {
      if (!b) { toast('Bild konnte nicht erstellt werden'); return; }
      sharePng(`zeitreise-${fileSlug()}-${String(yearTxt).toLowerCase()}.png`, b, `Zeitreise Schweiz – ${placeName} ${yearTxt}`)
        .then(r => { if (r !== 'abort') toast(r === 'shared' ? 'Bild geteilt' : 'Bild gespeichert'); });
    }, 'image/png');
  };
  img.src = src;
}
$('shotBtn').addEventListener('click', saveShot);

/* ---------- Vorher-Nachher-Bild: gleicher Blick im gewählten Jahr und heute nebeneinander, mit Jahr, Ort und Quellen ---------- */
const grab = () => { viewer.render(); return viewer.canvas.toDataURL('image/png'); };
const loadData = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
/* warten, bis Gelände, Karte und Gebäude geladen sind (mindestens 1,5 s wegen Überblenden, höchstens 20 s) */
async function settle(){
  const t0 = performance.now();
  while (performance.now() - t0 < 20000) {
    await new Promise(r => setTimeout(r, 300));
    const ok = globe.tilesLoaded && (!bldTs || !bldTs.show || bldTs.tilesLoaded) && (!tiles.v || !tiles.v.show || tiles.v.tilesLoaded);
    if (ok && performance.now() - t0 > 1500) return;
  }
}
let cmpBusy = false;
async function saveCompare(){
  if (cmpBusy) return;
  if (present || $('src').value !== 'sieg') { toast('Für den Vergleich zuerst ein Jahr der Siegfriedkarte wählen', 2600); return; }
  cmpBusy = true; $('cmpBtn').disabled = true;
  const keep = ['bld', 'genOn', 'groundOn', 'veg'].map(id => [id, $(id).checked]);
  const yearTxt = $('yBig').textContent, lblA = $('yLbl').textContent, recNote = $('genOn').checked;
  try {
    const a = await loadData(grab());
    toast('Lade die heutige Ansicht …', 20000);
    setPresent(true);
    await settle();
    const b = await loadData(grab());
    setPresent(false);
    for (const [id, v] of keep) if ($(id).checked !== v) { $(id).checked = v; $(id).dispatchEvent(new Event('change')); }
    const W = a.width, H = a.height, u = Math.max(1, W / 1400), gap = Math.round(8 * u), band = Math.round(96 * u), pad = Math.round(22 * u);
    const cv = document.createElement('canvas'); cv.width = 2 * W + gap; cv.height = H + band;
    const g = cv.getContext('2d');
    g.fillStyle = '#fbfaf7'; g.fillRect(0, 0, cv.width, cv.height);
    g.drawImage(a, 0, 0); g.drawImage(b, W + gap, 0);
    g.fillStyle = '#e2e0da'; g.fillRect(0, H, cv.width, Math.max(1, u));
    const c = C.Cartographic.fromCartesian(camera.position);
    const [E, N] = toLV95(C.Math.toDegrees(c.longitude), C.Math.toDegrees(c.latitude));
    g.textBaseline = 'alphabetic';
    for (const [x, big, small] of [[0, yearTxt, lblA], [W + gap, 'Heute', 'Luftbild und 3D-Gebäude von swisstopo']]) {
      g.fillStyle = '#8a5a2b'; g.font = `800 ${Math.round(34 * u)}px Archivo, system-ui, sans-serif`;
      g.fillText(big, x + pad, H + Math.round(44 * u));
      const bw = g.measureText(big).width;
      g.fillStyle = '#16161a'; g.font = `600 ${Math.round(17 * u)}px Archivo, system-ui, sans-serif`;
      g.fillText(small, x + pad + bw + pad, H + Math.round(42 * u), W - bw - 3 * pad);
    }
    g.fillStyle = '#5a5a5f'; g.font = `400 ${Math.round(15 * u)}px Archivo, system-ui, sans-serif`;
    const note = recNote ? ' · Links: abgerissene Häuser aus der Karte rekonstruiert, Höhe geschätzt' : '';
    g.fillText(`${placeName} · LV95 ${fmt(E)} / ${fmt(N)} · Daten: © swisstopo (Siegfriedkarte, SWISSIMAGE, swissBUILDINGS3D, Gelände), BFS Gebäuderegister${note} · Zeitreise Schweiz`,
      pad, H + Math.round(76 * u), cv.width - 2 * pad);
    await new Promise(res => cv.toBlob(async bl => {
      if (!bl) { toast('Bild konnte nicht erstellt werden'); res(); return; }
      const r = await sharePng(`zeitreise-${fileSlug()}-${String(yearTxt).toLowerCase()}-heute.png`, bl, `Zeitreise Schweiz – ${placeName} ${yearTxt} und heute`);
      if (r !== 'abort') toast(r === 'shared' ? 'Vorher-Nachher-Bild geteilt' : 'Vorher-Nachher-Bild gespeichert'); res();
    }, 'image/png'));
  } catch (e) {
    console.error(e); if (present) setPresent(false);
    toast('Bild konnte nicht erstellt werden');
  } finally { cmpBusy = false; $('cmpBtn').disabled = false; }
}
$('cmpBtn').addEventListener('click', saveCompare);

/* ---------- Rundblick 360°: die Kamera kreist einmal ganz um den Ort, die Jahre laufen von 1880 bis heute ----------
   Echte Häuser erscheinen im Jahr ihres Baujahrs (GWR), nachgebaute mit der Kartenausgabe; ab 1950 nur Häuser mit Baujahr
   auf dem heutigen Luftbild (für spätere Jahre gibt es keine Siegfriedkarte), am Schluss der heutige Stand mit allen Gebäuden.
   Live im Reiter «Zeit» oder als Video (Reiter «Export»). Während eine Karte lädt, steht der Rundblick still (und die Aufnahme pausiert).
   Render-Modus für die GitHub Action «Rundblick-Videos» (tools/rundblick-video.mjs): Bild für Bild ohne Zeitdruck, auch als
   360°-Video (Rundumbild, die Kamera steht über dem Ort). Nur aktiv, wenn das Aufnahmeprogramm window.__zrFrame bereitstellt. */
const NOW_Y = new Date().getFullYear();
const TOUR = [
  {from: 1880, to: 1899, ms: 3200, base: 1880},
  {from: 1900, to: 1919, ms: 3200, base: 1900},
  {from: 1920, to: 1939, ms: 3200, base: 1920},
  {from: 1940, to: 1949, ms: 2400, base: 1940},
  {from: 1950, to: NOW_Y, ms: 7000, base: 'foto'},
  {from: NOW_Y, to: NOW_Y, ms: 4000, base: 'heute'}
];
const TOUR_MS = TOUR.reduce((t, s) => t + s.ms, 0);
const vid = {rec: null, cancel: false, ctr: null, h0: 0, pitch: 0, r: 0, t: 0, last: 0, on: false, run: false, out: null, fmt: '', label: '',
  render: null, scale: 1};
const CAN_VIDEO = typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function';
if (!CAN_VIDEO) { $('vidHoch').disabled = $('vidQuer').disabled = true; $('vidNote').textContent = 'Dieser Browser kann keine Videos aufnehmen (z. B. ältere Safari-Versionen); bitte Chrome, Edge oder Firefox verwenden.'; }
/* genau eine volle Umdrehung über die ganze Dauer (bei «Bewegung reduzieren» eine halbe) */
const tourTurn = () => (REDUCE && !vid.render ? Math.PI : 2 * Math.PI) / (TOUR_MS * vid.scale / 1000);
function vidCenter(){
  /* Punkt in der Bildmitte; fehlt er (Blick in den Himmel) oder ist er zu weit weg, der Boden unter der Kamera */
  const cv = viewer.canvas, ray = camera.getPickRay(new C.Cartesian2(cv.clientWidth / 2, cv.clientHeight / 2));
  let p = ray && globe.pick(ray, scene), r = p ? C.Cartesian3.distance(p, camera.position) : 0;
  let pitch = C.Math.clamp(C.Math.toDegrees(camera.pitch), -60, -20);
  if (!p || r < 150 || r > 6000) {
    const c = C.Cartographic.fromCartesian(camera.position);
    c.height = globe.getHeight(c) ?? 450;
    p = C.Cartographic.toCartesian(c); r = 900; pitch = -30;
  }
  return {enu: C.Transforms.eastNorthUpToFixedFrame(p), r: Math.min(r, 2500), pitch};
}
scene.preRender.addEventListener(() => {
  if (!vid.on || vid.fmt === '360') return;
  const now = performance.now();
  if (vid.run && !vid.render) vid.t += now - vid.last;   /* im Render-Modus zählt jedes Bild einen festen Schritt */
  vid.last = now;
  const h = vid.h0 + tourTurn() * vid.t / 1000, p = C.Math.toRadians(vid.pitch), r = vid.r;
  const local = new C.Cartesian3(-Math.sin(h) * Math.cos(p) * r, -Math.cos(h) * Math.cos(p) * r, -Math.sin(p) * r);
  camera.setView({destination: C.Matrix4.multiplyByPoint(vid.ctr, local, new C.Cartesian3()), orientation: {heading: h, pitch: p, roll: 0}});
});
const tourCredit = () => `${vid.label} · © swisstopo, BFS GWR · ${location.host}${location.pathname.replace(/[^/]*$/, '')}`;
/* Video: jedes gerenderte Bild in die Videoleinwand kopieren (Ausschnitt im gewählten Format) und beschriften */
scene.postRender.addEventListener(() => {
  if (!vid.on || !vid.out || vid.fmt === '360') return;
  const src = viewer.canvas, out = vid.out, g = out.getContext('2d'), W = out.width, H = out.height;
  const a = W / H, sw = Math.min(src.width, src.height * a), sh = sw / a;
  g.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, W, H);
  const u = Math.min(W, H) / 720, pad = Math.round(36 * u), band = Math.round((vid.fmt === 'hoch' ? 300 : 190) * u);
  const gr = g.createLinearGradient(0, H - band, 0, H);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,.72)');
  g.fillStyle = gr; g.fillRect(0, H - band, W, band);
  /* Fortschritt der Umdrehung als feine Linie am oberen Rand */
  g.fillStyle = 'rgba(255,255,255,.8)'; g.fillRect(0, 0, W * Math.min(1, vid.t / (TOUR_MS * vid.scale)), Math.max(3, Math.round(4 * u)));
  g.textBaseline = 'alphabetic'; g.fillStyle = '#fff';
  g.font = `800 ${Math.round(84 * u)}px Archivo, system-ui, sans-serif`;
  g.fillText(present ? 'Heute' : $('yBig').textContent, pad, H - Math.round(96 * u));
  g.font = `600 ${Math.round(30 * u)}px Archivo, system-ui, sans-serif`;
  g.fillText(placeName, pad, H - Math.round(56 * u), W - 2 * pad);
  g.fillStyle = 'rgba(255,255,255,.85)'; g.font = `400 ${Math.round(17 * u)}px Archivo, system-ui, sans-serif`;
  g.fillText(tourCredit(), pad, H - Math.round(26 * u), W - 2 * pad);
});
const setChk = (id, v) => { if ($(id).checked !== v) { $(id).checked = v; $(id).dispatchEvent(new Event('change')); } };
/* Abschnitt des Rundblicks vorbereiten: Kartengrund und Ebenen */
function tourBase(seg){
  if (seg.base === 'heute') { if (!present) setPresent(true); vid.label = 'Luftbild und alle 3D-Gebäude heute'; return; }
  if (present) setPresent(false);
  if (seg.base === 'foto') {
    setChk('genOn', false); setChk('groundOn', false);
    $('src').value = 'foto'; showLayer(); setRange();
    vid.label = 'Gebäude nach Baujahr (GWR) auf dem heutigen Luftbild';
  } else {
    $('src').value = 'sieg'; setRange(); $('yr').value = seg.base; showLayer();
    vid.label = 'Siegfriedkarte ' + seg.base + ($('genOn').checked ? ', abgerissene Häuser rekonstruiert' : '');
  }
  tourYear(seg.from);
}
function tourYear(y){
  if (gwr.year === y && $('yBig').textContent === String(y)) return;
  if (y <= 1949) $('yr').value = y;
  applyYear(y);
  $('yBig').textContent = y;
}

/* ---- Render-Modus: Bild für Bild (eigene Renderschleife), flach oder als 360°-Rundumbild ---- */
const loadedNow = () => globe.tilesLoaded && (!bldTs || !bldTs.show || bldTs.tilesLoaded) && (!tiles.v || !tiles.v.show || tiles.v.tilesLoaded);
const sleep = ms => new Promise(r => setTimeout(r, ms));
/* 360°: sechs Würfelseiten (Blick nach N, O, S, W, oben, unten), dann in ein Rundumbild (2:1) umrechnen */
const CUBE = [{h: 0, p: 0}, {h: 90, p: 0}, {h: 180, p: 0}, {h: 270, p: 0}, {h: 0, p: 90}, {h: 0, p: -90}];
const cube = {faces: null, map: null, W: 0, H: 0, S: 0, out: null};
function cubeSetup(S, W){
  const H = W / 2, rad = Math.PI / 180;
  /* Achsen je Seite in ENU (Ost, Nord, Oben): Blickrichtung d, rechts r, oben u */
  const ax = CUBE.map(f => {
    const h = f.h * rad, p = f.p * rad;
    const d = [Math.sin(h) * Math.cos(p), Math.cos(h) * Math.cos(p), Math.sin(p)];
    const r = [Math.cos(h), -Math.sin(h), 0];
    const u = [r[1] * d[2] - r[2] * d[1], r[2] * d[0] - r[0] * d[2], r[0] * d[1] - r[1] * d[0]];   /* oben = rechts × Blick */
    return {d, r, u};
  });
  const map = new Int32Array(W * H);
  for (let y = 0; y < H; y++) {
    const lat = Math.PI / 2 - (y + 0.5) / H * Math.PI;
    for (let x = 0; x < W; x++) {
      const lon = (x + 0.5) / W * 2 * Math.PI - Math.PI;   /* Bildmitte = Norden */
      const v = [Math.cos(lat) * Math.sin(lon), Math.cos(lat) * Math.cos(lon), Math.sin(lat)];
      let best = 0, bd = -2;
      for (let i = 0; i < 6; i++) { const t = v[0] * ax[i].d[0] + v[1] * ax[i].d[1] + v[2] * ax[i].d[2]; if (t > bd) { bd = t; best = i; } }
      const A = ax[best];
      const sx = (v[0] * A.r[0] + v[1] * A.r[1] + v[2] * A.r[2]) / bd, sy = (v[0] * A.u[0] + v[1] * A.u[1] + v[2] * A.u[2]) / bd;
      const px = Math.min(S - 1, Math.max(0, Math.floor((sx + 1) / 2 * S))), py = Math.min(S - 1, Math.max(0, Math.floor((1 - sy) / 2 * S)));
      map[y * W + x] = (best * S + py) * S + px;
    }
  }
  cube.faces = new Uint8ClampedArray(6 * S * S * 4);
  cube.map = map; cube.W = W; cube.H = H; cube.S = S;
  cube.out = document.createElement('canvas'); cube.out.width = W; cube.out.height = H;
}
const _scratch = document.createElement('canvas');
function grabFace(i){
  const S = cube.S, src = viewer.canvas;
  _scratch.width = S; _scratch.height = S;
  const g = _scratch.getContext('2d', {willReadFrequently: true});
  g.drawImage(src, 0, 0, src.width, src.height, 0, 0, S, S);
  cube.faces.set(g.getImageData(0, 0, S, S).data, i * S * S * 4);
}
/* eine Würfelseite rendern, bei fehlenden Kacheln kurz nachladen lassen */
async function renderFace(i, pos, wait = 10){
  camera.setView({destination: pos, orientation: {heading: C.Math.toRadians(CUBE[i].h), pitch: C.Math.toRadians(CUBE[i].p), roll: 0}});
  viewer.render();
  for (let k = 0; k < wait && !loadedNow(); k++) { await sleep(150); viewer.render(); }
  return loadedNow();
}
function compose360(){
  const {W, H, map, faces} = cube, g = cube.out.getContext('2d'), img = g.createImageData(W, H), d = img.data;
  for (let j = 0, n = W * H; j < n; j++) { const s = map[j] * 4, o = j * 4; d[o] = faces[s]; d[o + 1] = faces[s + 1]; d[o + 2] = faces[s + 2]; d[o + 3] = 255; }
  g.putImageData(img, 0, 0);
  /* Jahr, Ort und Quelle viermal rundum knapp unter dem Horizont, damit man sie in jeder Blickrichtung findet */
  const u = W / 3840;
  for (let k = 0; k < 4; k++) {
    const x = (k + 0.5) / 4 * W, y = H * 0.62;
    g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(x - 300 * u, y - 70 * u, 600 * u, 120 * u);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.font = `800 ${Math.round(56 * u)}px Archivo, system-ui, sans-serif`; g.fillText(`${present ? 'Heute' : $('yBig').textContent} · ${placeName}`, x, y, 580 * u);
    g.font = `400 ${Math.round(18 * u)}px Archivo, system-ui, sans-serif`; g.fillText(tourCredit(), x, y + 34 * u, 580 * u);
  }
  g.textAlign = 'start';
  return cube.out;
}
/* ein Bild des Render-Modus erzeugen; prewarm: nur laden, nichts senden */
async function renderStep(pos360, wait){
  if (vid.fmt === '360') {
    let ok = true;
    for (let i = 0; i < 6; i++) { ok = (await renderFace(i, pos360, wait)) && ok; grabFace(i); }
    return {ok, cv: compose360()};
  }
  viewer.render();
  for (let k = 0; k < wait && !loadedNow(); k++) { await sleep(150); viewer.render(); }
  return {ok: loadedNow(), cv: vid.out};
}

const tourBtns = () => [$('rundBtn'), $('vidHoch'), $('vidQuer')];
async function runTour(fmt, opt = {}){
  if (vid.on) { vid.cancel = true; return; }
  if (cmpBusy) return;
  const render = opt.render && typeof window.__zrFrame === 'function' ? opt : null;
  if (fmt === '360' && !render) return;
  const btn = $(fmt === 'hoch' ? 'vidHoch' : fmt === 'quer' ? 'vidQuer' : 'rundBtn'), label = btn.textContent;
  const keep = ['bld', 'genOn', 'groundOn', 'veg'].map(id => [id, $(id).checked]);
  const was = {present, year: +$('yr').value || 1880, src: $('src').value, walk,
    pos: C.Cartesian3.clone(camera.position), hdg: camera.heading, pitch: camera.pitch, roll: camera.roll};
  if (document.pointerLockElement) document.exitPointerLock();
  if (walk) setMode(false);
  const c = vidCenter();
  Object.assign(vid, {ctr: c.enu, r: c.r, pitch: c.pitch, h0: camera.heading, t: 0, last: performance.now(), cancel: false, fmt: fmt || '', run: false, rec: null, out: null,
    render, scale: render && render.scale > 0 ? render.scale : 1});
  let rec = null, mime = '', pos360 = null, oldFov = null;
  const chunks = [];
  if (fmt && fmt !== '360') {
    vid.out = document.createElement('canvas');
    [vid.out.width, vid.out.height] = fmt === 'hoch' ? [720, 1280] : [1280, 720];
  }
  if (fmt === '360') {
    /* Standpunkt über der Bildmitte; die Würfelseiten brauchen 90° Blickwinkel bei quadratischem Bild */
    pos360 = C.Matrix4.multiplyByPoint(c.enu, new C.Cartesian3(0, 0, render.height360 || 120), new C.Cartesian3());
    oldFov = camera.frustum.fov; camera.frustum.fov = C.Math.PI_OVER_TWO;
    cubeSetup(render.face || 1024, render.width360 || 3840);
  }
  if (render) viewer.useDefaultRenderLoop = false;
  else if (fmt) {
    if (!CAN_VIDEO) return;
    mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(m => MediaRecorder.isTypeSupported(m)) || '';
    try {
      const stream = vid.out.captureStream(30);
      rec = mime ? new MediaRecorder(stream, {mimeType: mime, videoBitsPerSecond: 5000000}) : new MediaRecorder(stream);
    } catch (e) { toast('Video-Aufnahme wird von diesem Browser nicht unterstützt', 4000); vid.out = null; return; }
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    vid.rec = rec;
  }
  const stopped = rec ? new Promise(res => { rec.onstop = res; }) : null;
  vid.on = true; ctl.enableInputs = false;
  for (const b of tourBtns()) if (b !== btn) b.disabled = true;
  btn.textContent = 'Abbrechen'; $('cmpBtn').disabled = true;
  const hold = () => { vid.run = false; if (rec && rec.state === 'recording') rec.pause(); };
  const go = () => { if (rec) { if (rec.state === 'inactive') rec.start(500); else if (rec.state === 'paused') rec.resume(); } vid.last = performance.now(); vid.run = true; };
  let frames = 0;
  try {
    let t0 = 0;
    for (let i = 0; i < TOUR.length && !vid.cancel; i++) {
      const seg = TOUR[i], ms = seg.ms * vid.scale;
      hold();
      if (!render) toast(`Rundblick: lade ${seg.base === 'heute' ? 'heute' : seg.from} …`, 20000);
      tourBase(seg);
      if (render) {
        /* ohne eigene Renderschleife laden: so lange Bilder rendern, bis alles da ist (höchstens 90 s) */
        const tl = performance.now();
        while (performance.now() - tl < 90000) { await sleep(400); if ((await renderStep(pos360, 4)).ok && performance.now() - tl > 2000) break; }
      } else await settle();
      if (vid.cancel) break;
      if (!render) toast(`Rundblick ${seg.base === 'heute' ? 'heute' : seg.from + '–' + seg.to}${rec ? ' · Aufnahme' : ''}`, 1600);
      go();
      while (vid.t - t0 < ms && !vid.cancel) {
        const f = Math.min(1, (vid.t - t0) / ms);
        if (seg.base !== 'heute') tourYear(Math.round(seg.from + (seg.to - seg.from) * f));
        if (render) {
          const {cv} = await renderStep(pos360, render.wait ?? 2);   /* kurz nachladen lassen, nicht auf jede Kachel warten */
          await window.__zrFrame(cv.toDataURL('image/jpeg', 0.92), frames++);
          vid.t += 1000 / (render.fps || 24);
        } else await sleep(120);
      }
      t0 += ms;
    }
  } catch (e) { console.error(e); vid.cancel = true; }
  vid.run = false;
  if (rec && rec.state !== 'inactive') { rec.stop(); await stopped; }
  if (render) viewer.useDefaultRenderLoop = true;
  if (oldFov !== null) camera.frustum.fov = oldFov;
  vid.on = false; vid.out = null; vid.rec = null; vid.render = null; ctl.enableInputs = !locked;
  btn.textContent = label; for (const b of tourBtns()) b.disabled = (b !== $('rundBtn') && !CAN_VIDEO); $('cmpBtn').disabled = false;
  const startLink = (() => { camera.setView({destination: was.pos, orientation: {heading: was.hdg, pitch: was.pitch, roll: was.roll}}); return permalink(); })();
  /* Ausgangslage wiederherstellen: Jahr bzw. heute, Kartengrund, Ebenen, Blick und Modus */
  if (was.present) { if (!present) setPresent(true); }
  else {
    if (present) setPresent(false);
    $('src').value = was.src; setRange();
    if (!SRC[was.src].fixed) $('yr').value = was.year;
    showLayer(); applyYear(was.year);
  }
  for (const [id, v] of keep) setChk(id, v);
  if (was.walk) setMode(true);
  if (render) return {ok: !vid.cancel, frames, fps: render.fps || 24, ort: placeName, link: startLink, bis: NOW_Y};
  if (!fmt) { toast(vid.cancel ? 'Rundblick abgebrochen' : 'Rundblick fertig'); return; }
  if (vid.cancel || !chunks.length) { toast('Video abgebrochen'); return; }
  const type = (mime || 'video/webm').split(';')[0], ext = type === 'video/mp4' ? 'mp4' : 'webm';
  const name = `zeitreise-${fileSlug()}-rundblick-360-${fmt === 'hoch' ? '9x16' : '16x9'}.${ext}`, blob = new Blob(chunks, {type});
  /* Handy: über das System-Teilen direkt an Nachricht oder soziale Medien; sonst speichern */
  if (matchMedia('(pointer:coarse)').matches && navigator.share && navigator.canShare && window.File) {
    try {
      const f = new File([blob], name, {type});
      if (navigator.canShare({files: [f]})) { await navigator.share({files: [f], title: `Zeitreise Schweiz – ${placeName}`}); toast('Video geteilt'); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  download(name, blob, type); toast('Video gespeichert');
}
$('rundBtn').addEventListener('click', () => runTour(''));
$('vidHoch').addEventListener('click', () => runTour('hoch'));
$('vidQuer').addEventListener('click', () => runTour('quer'));
/* Schnittstelle für das Aufnahmeprogramm der GitHub Action (nur wenn es window.__zrFrame bereitstellt) */
if (typeof window.__zrFrame === 'function') {
  window.__zrRender = (fmt, opt) => runTour(fmt, Object.assign({render: true}, opt || {}));
  window.__zrReady = () => terrainOk && loadedNow();
}

/* ---------- Gebäude-Export: belegte und rekonstruierte Häuser des gebauten Gebiets zum gewählten Jahr ---------- */
const SRC_OLD = 'swissBUILDINGS3D (swisstopo), Gebäuderegister GWR (BFS)';
function exportRows(){
  if (!world.chunks.size || !gwr.info) return null;
  const year = +$('yr').value || 1880, rows = [];
  for (const [egid, r] of gwr.info) if (r.y <= year) {
    const [E, N] = toLV95(r.lon, r.lat);
    rows.push({status: 'belegt', egid, adresse: r.adr, baujahr: r.exact ? r.y : '', bauperiode: r.exact ? '' : 'vor 1919', alter_im_jahr: r.exact ? year - r.y : '',
      kartenstand: '', geschosse_geschaetzt: '', flaeche_m2: '', lon: +r.lon.toFixed(6), lat: +r.lat.toFixed(6), e_lv95: Math.round(E), n_lv95: Math.round(N), quelle: SRC_OLD, gwr_link: gwrLink(r.lon, r.lat), siegfried_blatt: sheetTxt(), abgerufen_am: today()});
  }
  for (const c of world.chunks.values()) { const ed = c.eds.get(c.shown); if (ed && ed.level >= 1) for (const h of ed.recs) {
    const [E, N] = toLV95(h.lon, h.lat);
    rows.push({status: 'rekonstruiert', egid: '', adresse: '', baujahr: '', bauperiode: '', alter_im_jahr: '', kartenstand: ed.year,
      geschosse_geschaetzt: h.floors, flaeche_m2: h.m2, lon: +h.lon.toFixed(6), lat: +h.lat.toFixed(6), e_lv95: Math.round(E), n_lv95: Math.round(N),
      quelle: `Siegfriedkarte ${ed.year} (swisstopo), Grundriss aus der Karte, Höhe geschätzt`, gwr_link: '', siegfried_blatt: sheetTxt(), abgerufen_am: today()});
  } }
  return {year, rows};
}
function download(name, text, type){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], {type}));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
/* Handy: PNG über das System-Teilen (Nachricht, Mail, Fotos), wenn der Browser Dateien teilen kann; sonst wie bisher speichern */
async function sharePng(name, blob, title){
  if (matchMedia('(pointer:coarse)').matches && navigator.share && navigator.canShare && window.File) {
    try {
      const f = new File([blob], name, {type: 'image/png'});
      if (navigator.canShare({files: [f]})) { await navigator.share({files: [f], title}); return 'shared'; }
    } catch (e) { if (e && e.name === 'AbortError') return 'abort'; }
  }
  download(name, blob, 'image/png'); return 'saved';
}
const fileSlug = () => placeName.toLowerCase().replace(/[^a-z0-9äöü]+/g, '-').replace(/^-|-$/g, '') || 'ort';
$('csvBtn').addEventListener('click', () => {
  const x = exportRows(); if (!x) { toast('Zuerst ein Gebiet bauen'); return; }
  const cols = [...Object.keys(x.rows[0] || {status: ''}), 'ansicht_link'], link = permalink();   /* Link auf die Ansicht beim Export */
  const esc = v => { const t = String(v ?? ''); return /[;"\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const csv = '\ufeff' + [cols.join(';'), ...x.rows.map(r => cols.map(k => esc(k === 'ansicht_link' ? link : r[k])).join(';'))].join('\r\n');
  download(`gebaeude-${fileSlug()}-${x.year}.csv`, csv, 'text/csv;charset=utf-8');
  toast(`${x.rows.length} Gebäude exportiert`);
});
$('geoBtn').addEventListener('click', () => {
  const x = exportRows(); if (!x) { toast('Zuerst ein Gebiet bauen'); return; }
  const gj = {type: 'FeatureCollection', name: `Zeitreise Schweiz – ${placeName} ${x.year}`,
    quelle: 'Daten: © swisstopo (Siegfriedkarte, swissBUILDINGS3D), BFS Gebäuderegister GWR; Methodik: methodik.html', abgerufen_am: today(), siegfried_blatt: sheetTxt(), ansicht_link: permalink(),
    features: x.rows.map(r => { const {lon, lat, ...props} = r; return {type: 'Feature', geometry: {type: 'Point', coordinates: [lon, lat]}, properties: props}; })};
  download(`gebaeude-${fileSlug()}-${x.year}.geojson`, JSON.stringify(gj, null, 1), 'application/geo+json');
  toast(`${x.rows.length} Gebäude exportiert`);
});
/* ---------- Einbetten: iframe-Code mit der aktuellen Ansicht ---------- */
$('embedBtn').addEventListener('click', () => {
  if (document.pointerLockElement) document.exitPointerLock();
  const url = permalink().replace('?', '?embed=1&').replace(/&/g, '&amp;');
  $('embedCode').value = `<iframe src="${url}" width="100%" height="560" style="border:0;border-radius:8px" allow="fullscreen; geolocation" allowfullscreen loading="lazy" title="Zeitreise Schweiz – 3D-Ansicht"></iframe>`;
  $('kioskUrl').value = kioskLink();
  $('embedDlg').hidden = false;
  $('embedCode').focus(); $('embedCode').select();
});
/* Kiosk-Link: Rundflug um den Bodenpunkt in der Bildmitte (sonst Mitte des gebauten Gebiets bzw. Kameraort), mit Ort und Geschichten */
function kioskLink(){
  let ll = null;
  try {
    const cv = scene.canvas, g = globe.pick(camera.getPickRay(new C.Cartesian2(cv.clientWidth / 2, cv.clientHeight / 2)), scene);
    if (g) { const k = C.Cartographic.fromCartesian(g); ll = [C.Math.toDegrees(k.longitude), C.Math.toDegrees(k.latitude)]; }
  } catch (e) {}
  if (!(ll && ll[0] > 5.5 && ll[0] < 11 && ll[1] > 45.5 && ll[1] < 48)) {
    const k = C.Cartographic.fromCartesian(camera.position);
    ll = world.focus || [C.Math.toDegrees(k.longitude), C.Math.toDegrees(k.latitude)];
  }
  const q = new URLSearchParams({kiosk: 1, lon: ll[0].toFixed(5), lat: ll[1].toFixed(5)});
  if (placeName && placeName !== 'Winterthur') q.set('ort', placeName);
  if (STORY_NAME) q.set('stories', STORY_NAME);
  return location.origin + location.pathname + '?' + q.toString();
}
$('kioskCopy').addEventListener('click', () => shareLink($('kioskUrl').value, 'Zeitreise Schweiz – Kiosk ' + placeName, 'Kiosk-Link'));
$('embedCopy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('embedCode').value); toast('Code kopiert'); }
  catch (e) { $('embedCode').select(); toast('Markiert – mit Strg+C kopieren'); }
});
$('embedClose').addEventListener('click', () => { $('embedDlg').hidden = true; });
$('embedDlg').addEventListener('click', e => { if (e.target === $('embedDlg')) $('embedDlg').hidden = true; });
$('embedDlg').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') $('embedDlg').hidden = true; });
/* ---------- QR-Code: Link als Bild zum Aushängen (Bibliothek qrcode-generator, erst beim ersten Gebrauch geladen) ---------- */
let qrLib = null;
const loadQrLib = () => qrLib || (qrLib = new Promise((res, rej) => {
  const s = document.createElement('script');
  s.src = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
  s.onload = () => typeof window.qrcode === 'function' ? res(window.qrcode) : rej(new Error('qrcode fehlt'));
  s.onerror = () => { qrLib = null; rej(new Error('nicht geladen')); };
  document.head.appendChild(s);
}));
const qr = {url: '', title: '', file: ''};
/* QR-Code mit Titel und Quellenzeile auf eine Leinwand zeichnen (weisser Rand, damit Handys ihn sicher lesen) */
function drawQr(cv, url, title){
  const q = window.qrcode(0, 'M'); q.addData(url); q.make();
  const n = q.getModuleCount(), cell = Math.max(6, Math.floor(480 / (n + 8))), pad = 4 * cell, side = n * cell + 2 * pad, band = 96;
  cv.width = side; cv.height = side + band;
  const g = cv.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, cv.width, cv.height);
  g.fillStyle = '#16161a';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(pad + c * cell, pad + r * cell, cell, cell);
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillStyle = '#8a5a2b'; g.font = '800 24px Archivo, system-ui, sans-serif';
  g.fillText(title, side / 2, side + 30, side - 24);
  g.fillStyle = '#16161a'; g.font = '600 15px Archivo, system-ui, sans-serif';
  g.fillText('Mit der Handykamera scannen: 3D-Zeitreise öffnen', side / 2, side + 56, side - 24);
  g.fillStyle = '#5a5a5f'; g.font = '400 12px Archivo, system-ui, sans-serif';
  g.fillText('Daten: © swisstopo, BFS Gebäuderegister · Zeitreise Schweiz', side / 2, side + 80, side - 24);
}
async function showQr(url, title, file, intro){
  if (document.pointerLockElement) document.exitPointerLock();
  try { await loadQrLib(); } catch (e) { toast('QR-Code konnte nicht geladen werden – Internet prüfen', 2600); return; }
  try { drawQr($('qrCv'), url, title); } catch (e) { toast('Link zu lang für einen QR-Code', 2600); return; }
  Object.assign(qr, {url, title, file});
  $('qrTxt').textContent = intro;
  $('qrDlg').hidden = false; $('qrSave').focus();
}
$('qrBtn').addEventListener('click', () => {
  const y = present ? 'heute' : String(+$('yr').value || 1880);
  showQr(permalink(), `${placeName} ${y}`, `qr-${fileSlug()}-${y}.png`, `Öffnet den 3D-Flug mit diesem Blick: ${placeName}, ${present ? 'heute' : 'im Jahr ' + y}. Zum Ausdrucken für Ausstellung, Schulzimmer oder Arbeitsblatt.`);
});
$('qrSave').addEventListener('click', () => {
  $('qrCv').toBlob(b => {
    if (!b) { toast('Bild konnte nicht erstellt werden'); return; }
    sharePng(qr.file || 'qr-zeitreise.png', b, 'Zeitreise Schweiz – QR-Code')
      .then(r => { if (r !== 'abort') toast(r === 'shared' ? 'QR-Code geteilt' : 'QR-Code gespeichert'); });
  }, 'image/png');
});
$('qrClose').addEventListener('click', () => { $('qrDlg').hidden = true; });
$('qrDlg').addEventListener('click', e => { if (e.target === $('qrDlg')) $('qrDlg').hidden = true; });
$('qrDlg').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') $('qrDlg').hidden = true; });
/* ---------- Fenster (Einbetten, QR-Code, Tasten): Tab bleibt im Fenster, beim Schliessen zurück zum auslösenden Knopf ---------- */
{
  /* nur nach Klick auf einen dieser Knöpfe zurückspringen (nicht nach Taste H, sonst löst die Leertaste beim Gehen den Knopf aus) */
  let lastOutside = null;
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('#qrBtn, #iQr, #embedBtn, #helpBtn'); if (b) lastOutside = b; }, true);
  document.addEventListener('keydown', e => { if (e.code === 'KeyH') lastOutside = null; }, true);
  for (const id of ['embedDlg', 'qrDlg', 'helpDlg']) {
    const dlg = $(id);
    dlg.addEventListener('keydown', e => {
      if (e.key !== 'Tab') return;
      const f = [...dlg.querySelectorAll('button, textarea, input, a[href]')].filter(el => !el.disabled && el.offsetParent !== null);
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (i === f.length - 1 || i < 0)) { e.preventDefault(); f[0].focus(); }
    });
    new MutationObserver(() => {
      if (!dlg.hidden) return;
      const b = lastOutside; lastOutside = null;
      if (b && b.isConnected && b.offsetParent !== null && (!document.activeElement || document.activeElement === document.body || dlg.contains(document.activeElement))) b.focus();
    }).observe(dlg, {attributes: true, attributeFilter: ['hidden']});
  }
  /* Zurück-Taste (Handy, Browser): schliesst zuerst ein offenes Fenster oder die Kartenansicht, statt die Seite zu verlassen */
  const DLGS = ['embedDlg', 'qrDlg', 'helpDlg', 'mapov'];
  for (const id of DLGS) new MutationObserver(() => {
    const dlg = $(id), mine = history.state && history.state.zrDlg === id;
    if (!dlg.hidden && !mine) { try { history.pushState({zrDlg: id}, ''); } catch (e) {} }
    else if (dlg.hidden && mine) history.back();
  }).observe($(id), {attributes: true, attributeFilter: ['hidden']});
  addEventListener('popstate', e => { const keep = e.state && e.state.zrDlg; for (const id of DLGS) if (id !== keep && !$(id).hidden) $(id).hidden = true; });
}
$('openFull').addEventListener('click', () => { $('openFull').href = permalink(); });
/* 2D-Karte am aktuellen Ort und im gewählten Jahr öffnen */
$('to2d').addEventListener('click', () => {
  const [lon, lat] = centerLonLat(), q = new URLSearchParams({lat: lat.toFixed(5), lon: lon.toFixed(5), z: 16, mode: 'time'});
  if (!present) { q.set('t', 'sieg'); q.set('y', +$('yr').value || 1880); }
  if (STORY_NAME) q.set('stories', STORY_NAME);
  $('to2d').href = 'karte-2d.html?' + q.toString();
});
/* Zeitraffer von oben am aktuellen Ort öffnen (Luftbilder heute, sonst Karten-Epochen) */
$('toTl').addEventListener('click', () => {
  const [lon, lat] = centerLonLat(), q = new URLSearchParams({lat: lat.toFixed(5), lon: lon.toFixed(5), z: 15, mode: present ? 'luft' : 'karte'});
  if (placeName) q.set('name', placeName);
  $('toTl').href = 'zeitraffer.html?' + q.toString();
});
/* ---------- Kiosk-Modus (?kiosk=1): Rundflug oder Story-Rundgang (?kiosk=1&stories=<name>) im Leerlauf, Neustart nach 2 Min. ---------- */
const kiosk = {auto: false, last: performance.now(), hdg: 0, yearT: 0, ei: 0, si: 0, tour: false, startedAt: performance.now()};
/* Mittelpunkt des Rundflugs: Altstadt Winterthur, oder mit Link (?kiosk=1&lon=&lat=, bzw. c=) der Ort aus dem Link; Höhe aus dem Gelände */
let KIOSK_LL = LINK ? LINK.c : [8.7290, 47.4997];
let KIOSK_ENU = C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(KIOSK_LL[0], KIOSK_LL[1], 450));
/* Höhe des Mittelpunkts aus dem Gelände; mit ?suche= erneut, sobald der Ort gefunden ist */
async function kioskGround(){
  const ll = KIOSK_LL;
  while (!terrainOk) await new Promise(r => setTimeout(r, 500));
  try {
    const [p] = await C.sampleTerrainMostDetailed(viewer.terrainProvider, [C.Cartographic.fromDegrees(ll[0], ll[1])]);
    if (Number.isFinite(p.height) && ll === KIOSK_LL) KIOSK_ENU = C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(ll[0], ll[1], p.height - 40));
  } catch (e) {}
}
if (KIOSK) kioskGround();
/* Kamera im Kreis um die Altstadt: Blickrichtung aus Kurs und Neigung, Abstand r */
function kioskView(h, pDeg, r){
  const p = C.Math.toRadians(pDeg);
  const local = new C.Cartesian3(-Math.sin(h) * Math.cos(p) * r, -Math.cos(h) * Math.cos(p) * r, -Math.sin(p) * r);
  const pos = C.Matrix4.multiplyByPoint(KIOSK_ENU, local, new C.Cartesian3());
  camera.setView({destination: pos, orientation: {heading: h, pitch: p, roll: 0}});
}
/* Kiosk mit eigener Story-Datei (?kiosk=1&stories=<name>): Rundgang statt Rundflug, alle 24 Sekunden die nächste Station.
   Jahr je Station: erste Kartenausgabe, in der die Geschichte gilt (von/bis); passt keine, wird die Station übersprungen. */
const KIOSK_TOUR = KIOSK && !!STORY_NAME;
const kioskYear = storyYear;
function kioskStation(instant = false){
  const n = stories.length;
  for (let k = 0; k < n; k++) {
    const i = (kiosk.si + k) % n, y = kioskYear(stories[i].story);
    if (y == null) continue;
    kiosk.si = (i + 1) % n;
    $('yr').value = y; $('yBig').textContent = y; applyYear(y); showLayer();
    tourGo(i, true, instant ? 0 : 2.5);   /* Leiste mit Station x/n; nach einer Berührung blättern Besucher selbst weiter */
    return true;
  }
  return false;
}
function kioskStart(){
  kiosk.auto = true; kiosk.hdg = 0; kiosk.yearT = performance.now(); kiosk.ei = 0; kiosk.si = 0; kiosk.tour = false;
  if (document.pointerLockElement) document.exitPointerLock();
  tourEnd(); closeMap(); $('embedDlg').hidden = true; $('qrDlg').hidden = true; $('helpDlg').hidden = true; $('info').hidden = true;
  if (meas.on) setMeasure(false);
  if (present) setPresent(false);
  setMode(false); setPanel(false);
  $('yr').value = EDITIONS[0]; $('yBig').textContent = EDITIONS[0]; applyYear(EDITIONS[0]); showLayer();
  $('attract').hidden = false;
}
function kioskStop(){
  if (!kiosk.auto) return;
  kiosk.auto = false;
  if (kiosk.tour) { camera.cancelFlight(); kiosk.tour = false; }
  $('attract').hidden = true;
}
if (KIOSK) {
  document.body.classList.add('kiosk');
  $('skipMenu').hidden = true;
  closeIntro();
  /* Bildschirm wach halten (Screen Wake Lock), wo der Browser es kann; nach Rückkehr ins Fenster neu anfordern */
  if ('wakeLock' in navigator) {
    let wl = null;
    const awake = () => { if (document.visibilityState !== 'visible' || (wl && !wl.released)) return; navigator.wakeLock.request('screen').then(s => { wl = s; }).catch(() => {}); };
    awake(); document.addEventListener('visibilitychange', awake); addEventListener('pointerdown', awake, {passive: true});
  }
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart'])
    window.addEventListener(ev, () => { kiosk.last = performance.now(); kioskStop(); }, {capture: true, passive: true});
  setInterval(() => { if (!kiosk.auto && performance.now() - kiosk.last > 120000) kioskStart(); }, 2000);
  scene.preRender.addEventListener((sc, time) => {
    if (!kiosk.auto) return;
    /* Rundgang: sobald die Geschichten geladen sind, Station um Station; sonst kurz warten und auf Rundflug ausweichen */
    if (KIOSK_TOUR) {
      if (stories.some(e => kioskYear(e.story) != null)) {
        if (!kiosk.tour || performance.now() - kiosk.yearT > 24000) { kiosk.yearT = performance.now(); kiosk.tour = kioskStation(!kiosk.tour); }
        return;
      }
      if (!stories.length && performance.now() - kiosk.startedAt < 5000) return;
    }
    kiosk.hdg += REDUCE ? 0.0004 : 0.0012;
    kioskView(kiosk.hdg, -28, 1100);
    /* alle 20 Sekunden die nächste Kartenausgabe zeigen */
    if (performance.now() - kiosk.yearT > 20000) {
      kiosk.yearT = performance.now(); kiosk.ei = (kiosk.ei + 1) % EDITIONS.length;
      const y = EDITIONS[kiosk.ei];
      $('yr').value = y; $('yBig').textContent = y; applyYear(y); showLayer();
    }
  });
  kioskStart();
}
if (PHONE) setQuality('mid');
if (LINK) {
  closeIntro();
  camera.setView({destination: C.Cartesian3.fromDegrees(LINK.lon, LINK.lat, LINK.h),
    orientation: {heading: C.Math.toRadians(LINK.hdg), pitch: C.Math.toRadians(LINK.pitch), roll: 0}});
  if (LINK.year) { $('yr').value = LINK.year; $('yBig').textContent = LINK.year; applyYear(LINK.year); showLayer(); }
  if (LINK.mode === 'now') setPresent(true);
  if (LINK.mode === 'walk') { setMode(true); setPanel(false); }
} else if (SUCHE) {
  /* ?suche=: erster Treffer der Ortssuche (Gemeinden zuerst), Name nur als Text */
  if (SUCHE.year) { $('yr').value = SUCHE.year; $('yBig').textContent = SUCHE.year; applyYear(SUCHE.year); showLayer(); }
  $('q').value = SUCHE.text;
  fetch(`https://api3.geo.admin.ch/rest/services/api/SearchServer?searchText=${encodeURIComponent(SUCHE.text)}&type=locations&sr=4326&limit=5`)
    .then(r => r.json()).then(j => {
      const rs = (j.results || []).filter(r => r.attrs && Number.isFinite(+r.attrs.lon) && Number.isFinite(+r.attrs.lat));
      const r = rs.find(r => r.attrs.origin === 'gg25') || rs[0];
      if (!r) { toast(`«${SUCHE.text}» nicht gefunden – bitte im Menü suchen`, 4000); return; }
      const it = {name: plain(r.attrs.label), lon: +r.attrs.lon, lat: +r.attrs.lat};
      searchStart = [it.lon, it.lat];
      $('q').value = it.name;
      if (KIOSK) {
        /* Kiosk: Rundflug um den gefundenen Ort statt Flug dorthin */
        KIOSK_LL = searchStart;
        KIOSK_ENU = C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(it.lon, it.lat, 450));
        kioskGround();
        placeName = it.name; placeKey = `${Math.round(it.lon * 50)}:${Math.round(it.lat * 50)}`;
        if (terrainOk && !present) buildHouses(searchStart);
      } else goPlace(it);
    }).catch(() => toast('Ortssuche nicht erreichbar – bitte im Menü suchen', 4000));
}
})();
