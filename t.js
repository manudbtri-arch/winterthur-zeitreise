
{
const SRC = {
  zeit:  {name:'Landeskarte-Zeitreihe', layer:'ch.swisstopo.zeitreihen', fmt:'png', min:1844, max:1960, ts:y=>y+'1231', nz:16},
  sieg:  {name:'Siegfriedkarte', layer:'ch.swisstopo.hiks-siegfried', fmt:'png', min:1870, max:1949, ts:y=>String(y), nz:16},
  luft:  {name:'Luftbild (Archiv)', layer:'ch.swisstopo.swissimage-product', fmt:'png', min:1926, max:2025, ts:y=>String(y===1928?1927:y), nz:18},
  dufour:{name:'Dufourkarte', layer:'ch.swisstopo.hiks-dufour', fmt:'png', fixed:'current', nz:15},
  karte: {name:'Heute: Landeskarte', layer:'ch.swisstopo.pixelkarte-farbe', fmt:'jpeg', fixed:'current', nz:18},
  foto:  {name:'Heute: Luftbild', layer:'ch.swisstopo.swissimage', fmt:'jpeg', fixed:'current', nz:19}
};
const PLACES = [
  ['Altstadt',[47.4998,8.7290]],['Bahnhof & Sulzer-Areal',[47.4985,8.7215]],
  ['Töss',[47.4880,8.7080]],['Wülflingen',[47.5100,8.6880]],
  ['Veltheim',[47.5150,8.7180]],['Oberwinterthur',[47.5080,8.7590]]
];
const ATTR = '© <a href="https://www.swisstopo.admin.ch">swisstopo</a>';
const $ = id => document.getElementById(id);
/* Kiosk für Ausstellungen (?kiosk=1): ohne Navigation, Export und Links nach aussen;
   nach zwei Minuten ohne Berührung beginnt die Seite wieder im Ausgangszustand, wie der Zeitraffer */
/* kleine Bildschirme: Handy hoch oder quer – dort klappt die Steuerung zum Messen ein */
const SMALL = '(max-width:600px), (orientation:landscape) and (max-height:500px)';
const EMBED = new URLSearchParams(location.search).get('embed') === '1';
if (EMBED) document.documentElement.classList.add('embed');
const KIOSK = new URLSearchParams(location.search).get('kiosk') === '1';
if (KIOSK) {
  document.documentElement.classList.add('kiosk');
  let idleT = 0;
  const idle = () => { clearTimeout(idleT); idleT = setTimeout(() => location.replace(location.href), 120000); };
  ['pointerdown', 'keydown', 'wheel'].forEach(ev => addEventListener(ev, idle, {passive: true}));
  addEventListener('contextmenu', e => e.preventDefault());
  /* Bildschirm wach halten (Screen Wake Lock), wo der Browser es kann; nach Rückkehr ins Fenster neu anfordern */
  if ('wakeLock' in navigator) {
    let wl = null;
    const awake = () => { if (document.visibilityState !== 'visible' || (wl && !wl.released)) return; navigator.wakeLock.request('screen').then(s => { wl = s; }).catch(() => {}); };
    awake(); document.addEventListener('visibilitychange', awake); addEventListener('pointerdown', awake, {passive: true});
  }
}

const map = L.map('map',{zoomControl:true,minZoom:12,maxZoom:19}).setView(PLACES[0][1],15);
/* Massstabsleiste in Metern und Kilometern (Leaflet), für Schule und Bericht; erscheint auch beim Drucken */
L.control.scale({position: 'bottomright', metric: true, imperial: false, maxWidth: 140}).addTo(map);
const mk = (key,year,pane) => {
  const s = SRC[key], t = s.fixed || s.ts(year);
  return L.tileLayer(`https://wmts.geo.admin.ch/1.0.0/${s.layer}/default/${t}/3857/{z}/{x}/{y}.${s.fmt}`,
    {maxNativeZoom:s.nz,maxZoom:19,attribution:ATTR,pane:pane||'tilePane',crossOrigin:'anonymous'});   /* CORS, damit «Bild speichern» die Kacheln zeichnen darf */
};
const fill = (sel,keys,val) => { sel.innerHTML = keys.map(k=>`<option value="${k}">${SRC[k].name}</option>`).join(''); sel.value = val; };
const setRange = (inp,key,keep) => {
  const s = SRC[key];
  inp.disabled = !!s.fixed;
  if (s.fixed) return;
  inp.min = s.min; inp.max = s.max;
  inp.value = Math.min(s.max, Math.max(s.min, +keep || s.min));
};

/* weicher Wechsel: neue Ebene erst einblenden, wenn sie geladen ist */
function swap(holder, layer, onReady){
  const old = holder.cur;
  holder.cur = layer;
  layer.addTo(map);
  layer.once('load', () => { if (old && old !== holder.cur) map.removeLayer(old); onReady && onReady(); });
  if (old) setTimeout(() => { if (old !== holder.cur && map.hasLayer(old)) map.removeLayer(old); }, 4000);
}
const debounce = (fn,ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(()=>fn(...a), ms); }; };

/* ---------- Zeitregler ---------- */
const base = mk('karte').addTo(map);
const hist = {cur:null};
const tKeys = ['zeit','sieg','luft'];
fill($('tSrc'), tKeys, 'zeit');
setRange($('tYear'),'zeit',1900);

/* Geschichten, die im gezeigten Jahr nicht gelten, blass zeigen (wie der 3D-Flug sie ausblendet); im Vergleich und bei der Dufourkarte alle normal */
const storyMarks = [];
function updateStoryMarks(){
  const key = $('tSrc').value, s = SRC[key];
  const y = !$('pCmp').hidden || key === 'dufour' ? null : s.fixed ? new Date().getFullYear() : +$('tYear').value;
  for (const sm of storyMarks) {
    const fits = y == null || ((sm.von == null || sm.von <= y) && (sm.bis == null || sm.bis >= y));
    sm.m.setStyle({opacity: fits ? 1 : .55, fillOpacity: fits ? 1 : .3});
    sm.m.setTooltipContent(document.createTextNode(fits ? sm.titel : `${sm.titel} (${sm.span}, nicht im Jahr ${y})`));
  }
}

function showTime(after){
  const key = $('tSrc').value, y = +$('tYear').value, s = SRC[key];
  $('yBig').textContent = (key==='luft' && y===1928) ? '1927' : y;
  $('yLbl').textContent = s.name;
  const l = mk(key,y); l.setOpacity(1 - $('tOp').value/100);
  swap(hist, l, after);
  updateSheetD();
  updateStoryMarks();
}
const showTimeD = debounce(()=>showTime(),180);
$('tSrc').addEventListener('change', () => { setRange($('tYear'),$('tSrc').value,$('tYear').value); showTime(); });
$('tYear').addEventListener('input', () => { $('yBig').textContent = $('tYear').value; showTimeD(); updateStoryMarks(); });
$('tOp').addEventListener('input', () => { $('opV').textContent = $('tOp').value+' %'; hist.cur && hist.cur.setOpacity(1 - $('tOp').value/100); });
const step = d => { const i = $('tYear'); const v = Math.min(+i.max, Math.max(+i.min, +i.value + d)); if (v === +i.value) return false; i.value = v; return true; };
$('prev').addEventListener('click', () => { if (step(-1)) showTime(); });
$('next').addEventListener('click', () => { if (step(1)) showTime(); });

let playing = false, kioskLoop = false;   /* kioskLoop: Kiosk spielt im Leerlauf in Schleife */
function tick(){
  if (!playing) return;
  if (!step(1)) { if (kioskLoop) $('tYear').value = $('tYear').min; else { stop(); return; } }
  showTime(() => setTimeout(tick, 500));
}
function stop(){ playing = false; $('play').textContent = '▶ Abspielen'; }
$('play').addEventListener('click', () => {
  if (playing) return stop();
  const i = $('tYear'); if (+i.value >= +i.max) i.value = i.min;
  playing = true; $('play').textContent = '❚❚ Pause';
  showTime(() => setTimeout(tick, 500));
});

/* ---------- Vergleich (Wischen) ---------- */
map.createPane('left').style.zIndex = 250;
map.createPane('right').style.zIndex = 251;
const L_ = {cur:null}, R_ = {cur:null};
const cKeys = ['zeit','sieg','dufour','luft','karte','foto'];
fill($('lSrc'), cKeys, 'sieg'); setRange($('lYear'),'sieg',1880);
fill($('rSrc'), cKeys, 'foto'); setRange($('rYear'),'foto');
let frac = 0.5;

function label(side){
  const key = $(side+'Src').value, s = SRC[key];
  const y = s.fixed ? (key==='dufour' ? '1845–65' : 'heute') : $(side+'Year').value;
  $(side+'Yv').textContent = s.fixed ? '–' : y;
  $(side==='l'?'tagL':'tagR').textContent = s.name.replace('Heute: ','') + ' · ' + y;
}
function showSide(side){
  label(side);
  swap(side==='l'?L_:R_, mk($(side+'Src').value, +$(side+'Year').value, side==='l'?'left':'right'));
  updateSheetD();
}
function clip(){
  if ($('pCmp').hidden) return;
  const size = map.getSize(), nw = map.containerPointToLayerPoint([0,0]), se = map.containerPointToLayerPoint(size);
  const x = nw.x + size.x*frac;
  map.getPane('left').style.clip  = `rect(${nw.y}px, ${x}px, ${se.y}px, ${nw.x}px)`;
  map.getPane('right').style.clip = `rect(${nw.y}px, ${se.x}px, ${se.y}px, ${x}px)`;
  $('divider').style.left = (size.x*frac)+'px';
  const tl = $('tagL'), tr = $('tagR');
  tl.style.left = Math.max(8, size.x*frac - tl.offsetWidth - 12)+'px';
  tr.style.left = Math.min(size.x - tr.offsetWidth - 8, size.x*frac + 12)+'px';
}
map.on('move zoom resize zoomend', clip);
['l','r'].forEach(s => {
  $(s+'Src').addEventListener('change', () => { setRange($(s+'Year'),$(s+'Src').value,$(s+'Year').value); showSide(s); clip(); });
  const d = debounce(()=>{ showSide(s); clip(); },180);
  $(s+'Year').addEventListener('input', () => { label(s); clip(); d(); });
});
const dv = $('divider');
dv.addEventListener('pointerdown', e => {
  dv.setPointerCapture(e.pointerId); map.dragging.disable();
  const mv = ev => { const r = map.getContainer().getBoundingClientRect(); frac = Math.min(.98, Math.max(.02, (ev.clientX - r.left)/r.width)); clip(); };
  const up = () => { dv.removeEventListener('pointermove', mv); map.dragging.enable(); };
  dv.addEventListener('pointermove', mv);
  dv.addEventListener('pointerup', up, {once:true});
});

/* ---------- Modus ---------- */
function mode(cmp){
  stop();
  $('mTime').setAttribute('aria-pressed', !cmp); $('mCmp').setAttribute('aria-pressed', cmp);
  $('pTime').hidden = cmp; $('pCmp').hidden = !cmp;
  [dv,$('tagL'),$('tagR')].forEach(el => el.hidden = !cmp);
  if (cmp){
    map.removeLayer(base); if (hist.cur) { map.removeLayer(hist.cur); hist.cur = null; }
    showSide('l'); showSide('r'); clip(); updateStoryMarks();
  } else {
    [L_,R_].forEach(h => { if (h.cur) { map.removeLayer(h.cur); h.cur = null; } });
    base.addTo(map); showTime();
  }
}
$('mTime').addEventListener('click', () => mode(false));
$('mCmp').addEventListener('click', () => mode(true));

$('places').innerHTML = PLACES.map((p,i)=>`<button class="btn" data-i="${i}">${p[0]}</button>`).join('');
$('places').addEventListener('click', e => { const b = e.target.closest('button'); if (b) map.setView(PLACES[+b.dataset.i][1], 16); });

/* ---------- Geschichten an Orten: gleiche Datei wie im 3D-Flug, Inhalte nur als Text ---------- */
const storyLayer = L.layerGroup().addTo(map);
/* ?stories=<name> lädt stories/<name>.json (eigene Datei eines Partners), sonst Winterthur */
const STORY_Q = new URLSearchParams(location.search).get('stories');
const STORY_NAME = /^[a-z0-9-]{1,40}$/.test(STORY_Q || '') ? STORY_Q : null;
async function loadStories(file){
  let data;
  try { const r = await fetch(file); if (!r.ok) throw new Error(r.status); data = await r.json(); }
  catch (e) { if (STORY_NAME) $('linkMsg').textContent = `Story-Datei ${file} nicht gefunden oder kein gültiges JSON.`; return; }
  let n = 0; const jumps = [];
  for (const st of (data.geschichten || [])) {
    if (typeof st.titel !== 'string' || typeof st.text !== 'string' || typeof st.quelle !== 'string') continue;
    let ll = Number.isFinite(st.lon) && Number.isFinite(st.lat) ? [st.lat, st.lon] : null;
    if (!ll && typeof st.adresse === 'string') {
      try {
        const u = `https://api3.geo.admin.ch/rest/services/api/SearchServer?searchText=${encodeURIComponent(st.adresse)}&type=locations&origins=address&sr=4326&limit=1`;
        const r = ((await (await fetch(u)).json()).results || [])[0];
        if (r && Number.isFinite(+r.attrs.lat)) ll = [+r.attrs.lat, +r.attrs.lon];
      } catch (e) {}
    }
    if (!ll) continue;
    const box = document.createElement('div'); box.className = 'story';
    const t = document.createElement('b'); t.textContent = st.titel;
    const p = document.createElement('p'); p.textContent = st.text;
    const q = document.createElement('small'); q.textContent = 'Quelle: ' + st.quelle;
    /* Zeitraum aus der Story-Datei, wie im 3D-Flug («1869–1900», «ab 1869») */
    const von = Number.isFinite(st.von) ? st.von : null, bis = Number.isFinite(st.bis) ? st.bis : null;
    const span = von != null && bis != null ? `${von}–${bis}` : von != null ? `ab ${von}` : bis != null ? `bis ${bis}` : '';
    if (span) { const z = document.createElement('small'); z.textContent = 'Zeitraum: ' + span; box.append(t, z, p, q); }
    else box.append(t, p, q);
    const hasUrl = /^https:\/\//.test(st.url || '');
    if (hasUrl) {
      const a = document.createElement('a'); a.href = st.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Quelle öffnen';
      box.appendChild(a);
    }
    /* Direktlink in den 3D-Flug: fliegt zur Geschichte und öffnet ihre Infokarte */
    let direct = '';
    if (/^[A-Za-z0-9_-]{1,60}$/.test(String(st.id || ''))) {
      const a3 = document.createElement('a'); a3.href = 'flug-3d.html?story=' + encodeURIComponent(st.id) + (STORY_NAME ? '&stories=' + encodeURIComponent(STORY_NAME) : ''); a3.textContent = 'Im 3D-Flug ansehen';
      box.appendChild(a3); direct = a3.href;
    }
    /* Zeitraffer von oben rund um die Geschichte (Luftbilder bis heute), wie im 3D-Flug */
    const tq = new URLSearchParams({lat: ll[0].toFixed(5), lon: ll[1].toFixed(5), z: 16, mode: 'luft', name: st.titel.slice(0, 70)});
    if (STORY_NAME) tq.set('stories', STORY_NAME);
    const at = document.createElement('a'); at.href = 'zeitraffer.html?' + tq.toString(); at.textContent = 'Zeitraffer von oben';
    at.title = 'Entwicklung rund um diese Geschichte in Luftbildern und Karten';
    box.appendChild(at);
    /* «Angaben kopieren»: Titel, Zeitraum, Text, Quelle, Lage LV95, Direktlink und Abrufdatum für Bericht oder Arbeitsblatt */
    const cb = document.createElement('button'); cb.type = 'button'; cb.textContent = SHARE ? 'Angaben teilen' : 'Angaben kopieren';
    cb.addEventListener('click', async () => {
      const [E, N] = toLV95(ll[1], ll[0]).map(Math.round), d = new Date();
      const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const txt = [st.titel, span ? `Zeitraum: ${span}` : '', st.text, 'Quelle: ' + st.quelle, hasUrl ? `Nachprüfen: ${st.url}` : '',
        `Lage LV95: E ${E}, N ${N} (Näherungsformel swisstopo, gerundet auf 1 m)`, direct ? `Direktlink: ${direct}` : '',
        `Abgerufen am ${day} über Zeitreise Schweiz`].filter(Boolean).join('\n');
      if (SHARE) { try { await navigator.share({title: 'Zeitreise Schweiz – ' + st.titel, text: txt}); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
      try { await navigator.clipboard.writeText(txt); cb.textContent = 'Angaben kopiert'; }
      catch (e) { window.prompt('Angaben zur Geschichte:', txt.replace(/\n/g, ' · ')); }
    });
    box.append(document.createElement('br'), cb);
    const m = L.circleMarker(ll, {radius: 8, color: '#fff', weight: 2, fillColor: '#c8803f', fillOpacity: 1})
      .bindTooltip(document.createTextNode(st.titel)).bindPopup(box, {maxWidth: 300}).addTo(storyLayer);
    if (span) storyMarks.push({m, von, bis, span, titel: st.titel});
    n++; jumps.push([st.titel, ll]);
  }
  updateStoryMarks();
  if (STORY_NAME) $('linkMsg').textContent = `${n} Geschichten aus ${file} geladen.`;
  /* bei eigener Story-Datei: Sprungziele aus der Datei statt der Winterthurer Quartiere; Namen nur als Text */
  if (STORY_NAME && jumps.length) {
    const pl = $('places'); pl.textContent = '';
    for (const [name, ll] of jumps) {
      const b = document.createElement('button'); b.className = 'btn'; b.type = 'button'; b.textContent = name;
      b.addEventListener('click', () => map.setView(ll, 17));
      pl.appendChild(b);
    }
    $('placesLbl').textContent = (typeof data.ort === 'string' && data.ort.trim() ? data.ort.trim() + ': ' : '') + 'springen zu';
    const sq = new URLSearchParams(location.search);
    if (!sq.has('lat') && !sq.has('lon')) map.setView(jumps[0][1], 15);
  }
}
loadStories(`stories/${STORY_NAME || 'winterthur'}.json`);
/* Orte mit Geschichten: aktuellen Ort hervorheben */
for (const a of $('storyTowns').querySelectorAll('a')) if ((STORY_NAME || 'winterthur') === a.dataset.st) { a.style.fontWeight = '700'; a.setAttribute('aria-current', 'page'); }
$('storyOn').addEventListener('change', e => { if (e.target.checked) storyLayer.addTo(map); else map.removeLayer(storyLayer); });

/* ---------- Handy: Seitenleiste einklappen, damit die Karte ganz sichtbar ist ---------- */
$('pTog').addEventListener('click', () => {
  const min = $('panel').classList.toggle('min');
  $('pTog').setAttribute('aria-expanded', !min);
  $('pTog').textContent = ptogText(min);
});
function ptogText(min){ return min ? `Steuerung zeigen ▴ · ${meas.on ? 'Messen läuft' : $('yBig').textContent}` : 'Karte ganz zeigen ▾'; }

/* ---------- Ortssuche ganze Schweiz (geo.admin.ch); Ergebnisse nur als Text ---------- */
{
  const inp = $('q'), list = $('qres');
  const KIND = {gg25: 'Gemeinde', address: 'Adresse', zipcode: 'Postleitzahl', sn25: 'Ort/Flurname', kantone: 'Kanton', district: 'Bezirk', parcel: 'Parzelle', gazetteer: 'Ort'};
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
    map.setView([it.lat, it.lon], it.kind === 'Adresse' ? 18 : it.kind === 'Kanton' ? 12 : 16);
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

/* ---------- Kartenstand des Blatts der Siegfriedkarte am Kartenmittelpunkt (swisstopo, ch.swisstopo.hiks-siegfried.metadata), wie im 3D-Flug ---------- */
const sheetCache = new Map();
function sheetAt(lon, lat, y){
  const [E, N] = toLV95(lon, lat), k = `${Math.round(E / 2000)}:${Math.round(N / 2000)}:${y}`;
  if (sheetCache.has(k)) return sheetCache.get(k);
  const env = [E - 500, N - 500, E + 500, N + 500].map(v => v.toFixed(1)).join(',');
  const u = `https://api3.geo.admin.ch/rest/services/api/MapServer/identify?geometry=${E.toFixed(1)},${N.toFixed(1)}&geometryType=esriGeometryPoint&sr=2056`
    + `&layers=all:ch.swisstopo.hiks-siegfried.metadata&tolerance=1&mapExtent=${env}&imageDisplay=1000,1000,96&returnGeometry=false&lang=de&timeInstant=${y}`;
  const p = (async () => {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 6000);
    try {
      const r = ((await (await fetch(u, {signal: ac.signal})).json()).results || [])[0];
      if (!r) return '';
      const a = r.attributes || {};
      /* Jahr: Feld mit «jahr», «year», «date» oder «stand» im Namen, sonst die erste Jahreszahl zwischen 1840 und 1960 */
      let yr = null;
      for (const [k2, v] of Object.entries(a)) if (/jahr|year|date|stand/i.test(k2)) { const m = String(v).match(/\b(18[4-9]\d|19[0-6]\d)\b/); if (m) { yr = m[1]; break; } }
      if (!yr) for (const v of Object.values(a)) { const m = String(v).match(/^(18[4-9]\d|19[0-6]\d)$/); if (m) { yr = m[1]; break; } }
      let nm = '';
      for (const f of ['label', 'name', 'bezeichnung', 'title', 'titel']) if (typeof a[f] === 'string' && a[f].trim()) { nm = a[f].trim(); break; }
      if (!nm && typeof r.label === 'string') nm = r.label.trim();
      return (nm ? `Blatt ${nm}` : 'Blatt') + (yr ? `, Stand ${yr}` : '');
    } catch (e) { sheetCache.delete(k); return ''; } finally { clearTimeout(t); }
  })();
  sheetCache.set(k, p);
  return p;
}
let sheetSeq = 0;
async function updateSheet(){
  const n = ++sheetSeq, c = map.getCenter(), cmp = !$('pCmp').hidden;
  if (!cmp) {
    if ($('tSrc').value !== 'sieg') return;
    const y = +$('tYear').value, txt = await sheetAt(c.lng, c.lat, y);
    if (n !== sheetSeq || cmp !== !$('pCmp').hidden || $('tSrc').value !== 'sieg' || +$('tYear').value !== y) return;
    $('yLbl').textContent = SRC.sieg.name + (txt ? ' · ' + txt : '');
  } else {
    for (const sd of ['l', 'r']) {
      if ($(sd + 'Src').value !== 'sieg') continue;
      const y = +$(sd + 'Year').value, txt = await sheetAt(c.lng, c.lat, y);
      if (n !== sheetSeq || $('pCmp').hidden || $(sd + 'Src').value !== 'sieg' || +$(sd + 'Year').value !== y) return;
      label(sd);
      if (txt) $(sd === 'l' ? 'tagL' : 'tagR').textContent += ' · ' + txt;
      clip();
    }
  }
}
const updateSheetD = debounce(updateSheet, 400);
map.on('moveend', updateSheetD);

/* ---------- Im 3D-Flug ansehen: Blick von Süden auf den Kartenmittelpunkt, Häuser werden dort gebaut ---------- */
function toLV95(lon, lat){
  const p = (lat * 3600 - 169028.66) / 10000, l = (lon * 3600 - 26782.5) / 10000;
  return [2600072.37 + 211455.93*l - 10938.51*l*p - 0.36*l*p*p - 44.54*l*l*l,
          1200147.07 + 308807.95*p + 3745.25*l*l + 76.63*p*p - 194.56*l*l*p + 119.79*p*p*p];
}
/* Lage eines Punkts in LV95 (Rechtsklick, Alt-Klick oder langes Drücken), mit Kopieren – für GIS und Berichte */
let pinLL = null, pinPop = null;   /* markierter Punkt: kommt in den Link, solange sein Fenster offen ist */
function showLV(ll){
  const [E, N] = toLV95(ll.lng, ll.lat).map(Math.round), t = `${E}, ${N}`;
  const box = document.createElement('div'); box.className = 'story';
  const b = document.createElement('b'); b.textContent = 'Lage (LV95)';
  const p = document.createElement('p'); p.textContent = `E ${E} · N ${N}`;
  const q = document.createElement('small'); q.textContent = `WGS84: ${ll.lat.toFixed(5)} N, ${ll.lng.toFixed(5)} O · Umrechnung mit der Näherungsformel von swisstopo, Abweichung im Meterbereich · Höhe: Höhendienst swisstopo (swissALTI3D)`;
  const c = document.createElement('button'); c.type = 'button'; c.textContent = SHARE ? 'Koordinaten teilen' : 'Koordinaten kopieren';
  c.addEventListener('click', async () => {
    /* Handy: System-Teilen (Nachricht, Mail, Notizen), sonst Zwischenablage */
    if (SHARE) { try { await navigator.share({title: 'Zeitreise Schweiz – Lage LV95', text: `Lage LV95: E ${E}, N ${N} (Näherungsformel swisstopo, gerundet auf 1 m)`}); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(t); c.textContent = 'Kopiert: ' + t; }
    catch (e) { window.prompt('Koordinaten LV95 (E, N):', t); }
  });
  const lk = document.createElement('button'); lk.type = 'button'; lk.textContent = 'Link zu diesem Punkt';
  lk.addEventListener('click', async () => {
    pinLL = ll; pinPop = pop;
    const url = permalink();
    if (SHARE) { try { await navigator.share({title: `Zeitreise Schweiz – Punkt LV95 ${t}`, url}); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(url); lk.textContent = 'Link kopiert'; }
    catch (e) { window.prompt('Link zu diesem Punkt:', url); }
  });
  const g3 = document.createElement('button'); g3.type = 'button'; g3.textContent = 'Diesen Punkt im 3D-Flug ansehen';
  g3.addEventListener('click', () => go3d(ll, g3, true));
  box.append(b, p, q, c, document.createElement('br'), lk, document.createElement('br'), g3);
  const pop = L.popup({maxWidth: 300}).setLatLng(ll).setContent(box).openOn(map);
  /* Geländehöhe über Meer (Höhendienst geo.admin.ch, swissALTI3D), kommt nach, wenn verfügbar */
  (async () => {
    const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 4000);
    try {
      const j = await (await fetch(`https://api3.geo.admin.ch/rest/services/height?easting=${E}&northing=${N}&sr=2056`, {signal: ac.signal})).json();
      const h = Number(j && j.height);
      if (Number.isFinite(h) && h > 150 && h < 4700) p.textContent += ` · Gelände ${Math.round(h)} m ü. M.`;
    } catch (e) {} finally { clearTimeout(tm); }
  })();
  return pop;
}
map.on('popupclose', e => { if (e.popup === pinPop) { pinLL = null; pinPop = null; } });
map.on('contextmenu', e => showLV(e.latlng));
/* Lage der Kartenmitte: für Tastatur und Bildschirmleser ohne Rechtsklick; auf dem Handy wird die Karte frei */
$('lvMid').addEventListener('click', () => {
  if (matchMedia(SMALL).matches && !$('panel').classList.contains('min')) $('pTog').click();
  const pop = showLV(map.getCenter()), el = pop.getElement && pop.getElement(), b = el && el.querySelector('button');
  if (b) b.focus();
});
map.on('click', e => { if (e.originalEvent && e.originalEvent.altKey) showLV(e.latlng); else if (meas.on) measureAt(e.latlng); });

/* ---------- Messen: zwei Punkte anklicken, waagrechte Distanz und Lage in LV95 (auch ohne 3D, für Schulen) ---------- */
const meas = {on: false, pts: [], layer: L.layerGroup().addTo(map)};
const fmtM = v => v >= 1000 ? (v / 1000).toFixed(2).replace('.', ',') + ' km' : Math.round(v) + ' m';
function setMeasure(on){
  meas.on = on; meas.pts = []; meas.layer.clearLayers();
  $('measBtn').setAttribute('aria-pressed', on);
  $('measBtn').textContent = on ? 'Messen beenden' : 'Messen (zwei Punkte anklicken)';
  $('map').style.cursor = on ? 'crosshair' : '';
  $('linkMsg').textContent = on ? 'Messen: ersten Punkt in der Karte anklicken.' : '';
  /* Handy: Seitenleiste einklappen, damit die Karte zum Messen frei ist */
  if (on && matchMedia(SMALL).matches && !$('panel').classList.contains('min')) $('pTog').click();
  else if ($('panel').classList.contains('min')) $('pTog').textContent = ptogText(true);
}
function measureAt(ll){
  if (meas.pts.length >= 2) { meas.pts = []; meas.layer.clearLayers(); }
  meas.pts.push(ll);
  L.circleMarker(ll, {radius: 6, color: '#fff', weight: 2, fillColor: '#c8803f', fillOpacity: 1, interactive: false}).addTo(meas.layer);
  if (meas.pts.length < 2) { $('linkMsg').textContent = 'Erster Punkt gesetzt – jetzt den zweiten anklicken.'; return; }
  const [a, b] = meas.pts, d = map.distance(a, b);
  L.polyline([a, b], {color: '#c8803f', weight: 3, interactive: false}).addTo(meas.layer);
  const lv = [a, b].map(x => toLV95(x.lng, x.lat).map(Math.round));
  const lvTxt = `Punkt 1: E ${lv[0][0]}, N ${lv[0][1]} · Punkt 2: E ${lv[1][0]}, N ${lv[1][1]} (LV95)`;
  const cmp = !$('pCmp').hidden, shown = cmp ? $('tagL').textContent + ' / ' + $('tagR').textContent : $('yLbl').textContent + ' ' + $('yBig').textContent;
  const txt = [`Messung Zeitreise Schweiz (2D-Karte) – ${shown}`, `Distanz waagrecht ${fmtM(d)}`, lvTxt,
    `Quelle: Karten © swisstopo, gemessen am ${new Date().toISOString().slice(0, 10)}; Richtwert, keine amtliche Vermessung`].join('\n');
  const box = document.createElement('div'); box.className = 'story';
  const t = document.createElement('b'); t.textContent = fmtM(d) + ' waagrecht';
  const p = document.createElement('p'); p.textContent = lvTxt;
  const q = document.createElement('small'); q.textContent = 'Gemessen auf der Karte (ohne Höhenunterschied). Richtwert, keine amtliche Vermessung. Nächster Klick: neue Messung.';
  const c = document.createElement('button'); c.type = 'button'; c.textContent = SHARE ? 'Messung teilen' : 'Messung kopieren';
  c.addEventListener('click', async () => {
    /* Handy: System-Teilen (Nachricht, Mail, Notizen), sonst Zwischenablage */
    if (SHARE) { try { await navigator.share({title: `Zeitreise Schweiz – Messung ${fmtM(d)}`, text: txt}); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(txt); c.textContent = 'Messung kopiert'; }
    catch (e) { window.prompt('Messung:', txt.replace(/\n/g, ' · ')); }
  });
  const lk = document.createElement('button'); lk.type = 'button'; lk.textContent = 'Link zu dieser Messung';
  lk.addEventListener('click', async () => {
    const url = permalink();
    if (SHARE) { try { await navigator.share({title: `Zeitreise Schweiz – Messung ${fmtM(d)}`, url}); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(url); lk.textContent = 'Link kopiert'; }
    catch (e) { window.prompt('Link zu dieser Messung:', url); }
  });
  box.append(t, p, q, c, document.createElement('br'), lk);
  L.popup({maxWidth: 300, autoClose: false, closeOnClick: false}).setLatLng(b).setContent(box).addTo(meas.layer);
  $('linkMsg').textContent = `Distanz waagrecht ${fmtM(d)}.`;
}
$('measBtn').addEventListener('click', () => setMeasure(!meas.on));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && meas.on && $('qrDlg').hidden) setMeasure(false); });
/* Blick von Süden auf einen Punkt (Kartenmitte oder Punkt aus dem Lage-Fenster) im 3D-Flug */
async function go3d(c, btn, pin){
  const [E, N] = toLV95(c.lng, c.lat);
  let ground = 450;   /* Ersatzwert, falls die Höhenabfrage scheitert */
  btn.disabled = true;
  try {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 3000);
    const j = await (await fetch(`https://api3.geo.admin.ch/rest/services/height?easting=${E.toFixed(1)}&northing=${N.toFixed(1)}&sr=2056`, {signal: ac.signal})).json();
    clearTimeout(t);
    if (Number.isFinite(+j.height)) ground = +j.height;
  } catch (e) {}
  const cmp = !$('pCmp').hidden, key = cmp ? $('lSrc').value : $('tSrc').value, y = +(cmp ? $('lYear').value : $('tYear').value);
  const q = new URLSearchParams({lon: c.lng.toFixed(6), lat: (c.lat - 0.0055).toFixed(6), h: Math.round(ground + 600), hdg: 0, pitch: -38,
    c: c.lng.toFixed(5) + ',' + c.lat.toFixed(5), mode: 'fly'});
  if ((key === 'sieg' || key === 'zeit') && y >= 1870 && y <= 1949) q.set('year', y);
  if (STORY_NAME) q.set('stories', STORY_NAME);
  if (pin) q.set('pin', c.lat.toFixed(6) + ',' + c.lng.toFixed(6));
  location.href = 'flug-3d.html?' + q.toString();
}
$('to3d').addEventListener('click', () => go3d(map.getCenter(), $('to3d')));
window.addEventListener('pageshow', () => { $('to3d').disabled = false; document.querySelectorAll('.leaflet-popup button').forEach(b => { b.disabled = false; }); });   /* nach «Zurück» wieder bereit */
$('toTimelapse').addEventListener('click', () => {
  const c = map.getCenter(), z = Math.max(13, Math.min(17, map.getZoom()));
  const cmp = !$('pCmp').hidden, src = cmp ? $('lSrc').value : $('tSrc').value;
  const q = new URLSearchParams({lat: c.lat.toFixed(5), lon: c.lng.toFixed(5), z: String(z), mode: cmp ? 'cmp' : (src === 'luft' ? 'luft' : 'karte')});
  const nm = $('q').value.trim(); if (nm) q.set('name', nm);
  /* gezeigtes Jahr mitnehmen (bei Vergleich das linke Bild); Dufourkarte → frühester, heutige Karte/Luftbild → letzter Stand */
  const yr = +(cmp ? $('lYear').value : $('tYear').value);
  q.set('e', src === 'dufour' ? '1800' : (SRC[src] && SRC[src].fixed ? '2100' : String(yr)));
  if (STORY_NAME) q.set('stories', STORY_NAME);
  location.href = 'zeitraffer.html?' + q.toString();
});

/* ---------- Permalink: ?lat=&lon=&z=&mode=(time|cmp)&t=&y=&op=&l=&ly=&r=&ry= ---------- */
function permalink(){
  const c = map.getCenter(), cmp = !$('pCmp').hidden;
  const q = new URLSearchParams({lat: c.lat.toFixed(5), lon: c.lng.toFixed(5), z: map.getZoom(), mode: cmp ? 'cmp' : 'time'});
  if (cmp) { q.set('l', $('lSrc').value); q.set('ly', $('lYear').value); q.set('r', $('rSrc').value); q.set('ry', $('rYear').value); }
  else { q.set('t', $('tSrc').value); q.set('y', $('tYear').value); q.set('op', $('tOp').value); }
  if (STORY_NAME) q.set('stories', STORY_NAME);
  if (pinLL) q.set('pin', pinLL.lat.toFixed(6) + ',' + pinLL.lng.toFixed(6));
  /* fertige Messung: beide Punkte in den Link (mess=<lat>,<lon>;<lat>,<lon>) */
  if (meas.on && meas.pts.length === 2) q.set('mess', meas.pts.map(x => x.lat.toFixed(6) + ',' + x.lng.toFixed(6)).join(';'));
  return location.origin + location.pathname + '?' + q.toString();
}
/* auf Touch-Geräten mit Teilen-Funktion: System-Teilen (Nachricht, Mail), sonst kopieren */
const SHARE = matchMedia('(pointer:coarse)').matches && !!navigator.share;
if (SHARE) $('linkBtn').textContent = 'Link zu dieser Ansicht teilen';
$('linkBtn').addEventListener('click', async () => {
  const url = permalink();
  const title = $('pCmp').hidden ? ('Zeitreise Schweiz – ' + $('yBig').textContent)
    : ('Zeitreise Schweiz – ' + $('tagL').textContent + ' / ' + $('tagR').textContent);
  if (SHARE) {
    try { await navigator.share({title, url}); $('linkMsg').textContent = ''; return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); $('linkMsg').textContent = 'Link kopiert.'; }
  catch (e) { window.prompt('Link zu dieser Ansicht:', url); }
});
/* Zitiervorschlag dieser Ansicht (wie in methodik.html#zitieren): Karte, Jahr bzw. Blatt, Ort, Mitte LV95, Link, Abrufdatum */
function citeText(){
  const cmp = !$('pCmp').hidden, c = map.getCenter(), [E, N] = toLV95(c.lng, c.lat).map(Math.round);
  const what = cmp ? 'Vergleich ' + $('tagL').textContent + ' / ' + $('tagR').textContent : $('yLbl').textContent + ', ' + $('yBig').textContent;
  const nm = $('q').value.trim(), day = new Date().toISOString().slice(0, 10);
  return `Zeitreise Schweiz: 2D-Karte ${nm ? nm + ', ' : ''}${what} (Mitte LV95 E ${E}, N ${N}).\n${permalink()} (abgerufen am ${day}).\n` +
    'Karten und Luftbilder: © swisstopo (Bundesamt für Landestopografie), über wmts.geo.admin.ch.';
}
/* Beschriftung des Kartenbereichs für Bildschirmleser: Kartenwerk und Jahr (im Vergleich beide) und Ort */
function mapLabel(){
  const cmp = !$('pCmp').hidden, nm = $('q').value.trim();
  const what = cmp ? 'Vergleich ' + $('tagL').textContent + ' / ' + $('tagR').textContent : $('yLbl').textContent + ', ' + $('yBig').textContent;
  const t = 'Karte: ' + what + (nm ? ', ' + nm : '') + ' (Pfeiltasten verschieben, + und − zoomen)';
  if ($('map').getAttribute('aria-label') !== t) $('map').setAttribute('aria-label', t);
}
{
  const mo = new MutationObserver(mapLabel);
  ['yLbl', 'yBig', 'tagL', 'tagR'].forEach(id => mo.observe($(id), {childList: true, characterData: true, subtree: true}));
  mo.observe($('pCmp'), {attributes: true, attributeFilter: ['hidden']});
  map.on('moveend', mapLabel);
  mapLabel();
}
if (SHARE) $('citeBtn').textContent = 'Zitiervorschlag teilen';
window.addEventListener('beforeprint', () => { $('printCap').textContent = citeText() + '\nGedruckt am ' + new Date().toLocaleDateString('de-CH') + '.'; });
$('citeBtn').addEventListener('click', async () => {
  const t = citeText();
  if (SHARE) {
    try { await navigator.share({title: 'Zeitreise Schweiz – Zitiervorschlag', text: t}); $('linkMsg').textContent = ''; return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(t); $('linkMsg').textContent = 'Zitiervorschlag kopiert.'; }
  catch (e) { window.prompt('Zitiervorschlag:', t.replace(/\n/g, ' ')); }
});
/* BibTeX dieser Ansicht: gleiche Angaben wie der Zitiervorschlag; Sonderzeichen für LaTeX maskiert */
/* Gemeinsame Angaben für BibTeX und RIS */
function refData(){
  const cmp = !$('pCmp').hidden, c = map.getCenter(), [E, N] = toLV95(c.lng, c.lat).map(Math.round);
  const what = cmp ? 'Vergleich ' + $('tagL').textContent + ' / ' + $('tagR').textContent : $('yLbl').textContent + ', ' + $('yBig').textContent;
  const nm = $('q').value.trim(), day = new Date().toISOString().slice(0, 10), url = permalink();
  const key = 'zeitreise_2d_' + (nm.normalize('NFD').replace(/[^A-Za-z0-9]/g, '').toLowerCase().slice(0, 30) || 'karte') + '_' + (cmp ? 'vergleich' : $('yBig').textContent.replace(/\W/g, ''));
  const note = `Mitte LV95 E ${E}, N ${N}. Karten und Luftbilder: swisstopo (Bundesamt für Landestopografie), über wmts.geo.admin.ch`;
  return {nm, what, day, url, key, note};
}
$('bibBtn').addEventListener('click', async () => {
  const tex = t => String(t).replace(/[{}\\]/g, '').replace(/([&%#_$])/g, '\\$1');
  const {nm, what, day, url, key, note} = refData();
  const bib = `@misc{${key},\n  title = {Zeitreise Schweiz: 2D-Karte ${tex(nm ? nm + ', ' : '')}${tex(what)}},\n` +
    `  howpublished = {\\url{${url}}},\n  url = {${url}},\n  urldate = {${day}},\n` +
    `  note = {${note}},\n  language = {german}\n}\n`;
  try { await navigator.clipboard.writeText(bib); $('linkMsg').textContent = 'BibTeX kopiert.'; }
  catch (e) { window.prompt('BibTeX:', bib.replace(/\n/g, ' ')); }
});
/* RIS dieser Ansicht als Datei (Citavi, EndNote, Zotero importieren sie direkt) */
$('risBtn').addEventListener('click', () => {
  const {nm, what, day, url, key, note} = refData();
  const one = t => String(t).replace(/[\r\n]+/g, ' ');
  const ris = ['TY  - ELEC', 'TI  - ' + one('Zeitreise Schweiz: 2D-Karte ' + (nm ? nm + ', ' : '') + what),
    'UR  - ' + url, 'Y2  - ' + day.replace(/-/g, '/'), 'N1  - ' + one(note), 'LA  - de', 'ER  - ', ''].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ris], {type: 'application/x-research-info-systems;charset=utf-8'}));
  a.download = key.replace(/_/g, '-') + '.ris';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  $('linkMsg').textContent = 'RIS-Datei gespeichert.';
});
/* «Mein Standort»: nur auf Knopfdruck, nur innerhalb der Schweiz; nichts wird gespeichert oder übermittelt */
let meDot = null;
if (navigator.geolocation && window.isSecureContext) {
  $('geoMe').hidden = false;
  $('geoMe').addEventListener('click', () => {
    const b = $('geoMe'); b.disabled = true; b.textContent = 'Standort wird abgefragt …';
    const done = () => { b.disabled = false; b.textContent = 'Mein Standort'; };
    navigator.geolocation.getCurrentPosition(pos => {
      done();
      const lon = pos.coords.longitude, lat = pos.coords.latitude;
      if (!(lon > 5.95 && lon < 10.5 && lat > 45.8 && lat < 47.82)) { $('linkMsg').textContent = ('Ihr Standort liegt ausserhalb der Schweiz.'); return; }
      $('linkMsg').textContent = ('Ihr Standort' + (pos.coords.accuracy > 200 ? ` (ungenau, ± ${Math.round(pos.coords.accuracy)} m)` : '') + '.');
      map.setView([lat, lon], 17);
      if (meDot) map.removeLayer(meDot);
      meDot = L.circleMarker([lat, lon], {radius: 8, color: '#fff', weight: 3, fillColor: '#2b6cb0', fillOpacity: 1, interactive: false}).addTo(map);
    }, err => {
      done();
      $('linkMsg').textContent = (err.code === 1 ? 'Standort nicht freigegeben – bitte im Browser erlauben.' : 'Standort nicht verfügbar.');
    }, {enableHighAccuracy: true, timeout: 15000, maximumAge: 60000});
  });
}
/* ---------- QR-Code zur Ansicht (Bibliothek qrcode-generator, erst beim ersten Gebrauch geladen), wie im 3D-Flug ---------- */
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
  const n = q.getModuleCount(), cell = Math.max(6, Math.floor(480 / (n + 8))), pad = 4 * cell, side = n * cell + 2 * pad, band = 96;
  cv.width = side; cv.height = side + band;
  const g = cv.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, cv.width, cv.height);
  g.fillStyle = '#151515';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(pad + c * cell, pad + r * cell, cell, cell);
  g.textAlign = 'center';
  g.fillStyle = '#8a5a2b'; g.font = '800 24px Archivo, system-ui, sans-serif';
  g.fillText(title, side / 2, side + 30, side - 24);
  g.fillStyle = '#151515'; g.font = '600 15px Archivo, system-ui, sans-serif';
  g.fillText('Mit der Handykamera scannen: Karte öffnen', side / 2, side + 56, side - 24);
  g.fillStyle = '#5b5b5b'; g.font = '400 12px Archivo, system-ui, sans-serif';
  g.fillText('Karten: © swisstopo · Zeitreise Schweiz', side / 2, side + 80, side - 24);
}
$('qrBtn').addEventListener('click', async () => {
  const cmp = !$('pCmp').hidden;
  const title = cmp ? $('tagL').textContent.split(' · ').slice(0, 2).join(' ') + ' / ' + $('tagR').textContent.split(' · ').slice(0, 2).join(' ')
    : SRC[$('tSrc').value].name + ' ' + $('yBig').textContent;
  try { await loadQrLib(); drawQr($('qrCv'), permalink(), title); }
  catch (e) { $('linkMsg').textContent = 'QR-Code konnte nicht erstellt werden – Internet prüfen.'; return; }
  qrFile = 'qr-karte-' + (cmp ? 'vergleich' : $('tSrc').value + '-' + $('yBig').textContent) + '.png';
  $('qrTxt').textContent = 'Öffnet die 2D-Karte mit diesem Ausschnitt: ' + title + '. Zum Ausdrucken für Ausstellung, Schulzimmer oder Arbeitsblatt.';
  $('qrDlg').hidden = false; $('qrSave').focus();
});
$('qrSave').addEventListener('click', () => {
  $('qrCv').toBlob(b => {
    if (!b) return;
    const name = qrFile || 'qr-karte.png';
    const save = () => {
      const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      $('linkMsg').textContent = 'QR-Code gespeichert.';
    };
    /* Handy: über das System-Teilen, wenn der Browser Dateien teilen kann; sonst speichern */
    let f = null;
    try { if (SHARE && navigator.canShare && window.File) { f = new File([b], name, {type: 'image/png'}); if (!navigator.canShare({files: [f]})) f = null; } } catch (e) { f = null; }
    if (!f) { save(); return; }
    navigator.share({files: [f], title: 'Zeitreise Schweiz – QR-Code'})
      .then(() => { $('linkMsg').textContent = 'QR-Code geteilt.'; })
      .catch(e => { if (!(e && e.name === 'AbortError')) save(); });
  }, 'image/png');
});
$('qrClose').addEventListener('click', () => { $('qrDlg').hidden = true; $('qrBtn').focus(); });
$('qrDlg').addEventListener('click', e => { if (e.target === $('qrDlg')) $('qrDlg').hidden = true; });
$('qrDlg').addEventListener('keydown', e => { if (e.key === 'Escape') $('qrDlg').hidden = true; });
/* Zurück-Taste (Handy, Browser): schliesst zuerst das offene QR-Fenster, statt die Seite zu verlassen */
new MutationObserver(() => {
  const mine = history.state && history.state.zrDlg === 'qrDlg';
  if (!$('qrDlg').hidden && !mine) { try { history.pushState({zrDlg: 'qrDlg'}, ''); } catch (e) {} }
  else if ($('qrDlg').hidden && mine) history.back();
}).observe($('qrDlg'), {attributes: true, attributeFilter: ['hidden']});
addEventListener('popstate', () => { if (!$('qrDlg').hidden) $('qrDlg').hidden = true; });
/* ---------- Bild speichern: sichtbare Kacheln auf ein Canvas, darunter Karte, Jahr, Lage (LV95), Quelle und Abrufdatum ---------- */
function mapPng(){
  const box = map.getContainer().getBoundingClientRect(), w = Math.round(box.width), h = Math.round(box.height);
  const k = Math.min(2, window.devicePixelRatio || 1), extra = (meas.on && meas.pts.length === 2) || pinLL ? 19 : 0, band = 74 + extra;
  const cv = document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round((h + band) * k);
  const g = cv.getContext('2d'); g.scale(k, k);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h + band);
  const cmp = !$('pCmp').hidden, cut = w * frac;
  for (const pn of ['tilePane', 'left', 'right']) {
    const pane = map.getPane(pn); if (!pane) continue;
    g.save();
    if (cmp && pn !== 'tilePane') { g.beginPath(); pn === 'left' ? g.rect(0, 0, cut, h) : g.rect(cut, 0, w - cut, h); g.clip(); }
    for (const lay of pane.querySelectorAll(':scope > .leaflet-layer')) {
      const lo = parseFloat(getComputedStyle(lay).opacity); if (!(lo > 0)) continue;
      const lv = [...lay.querySelectorAll(':scope > .leaflet-tile-container')].sort((a, b) => (+a.style.zIndex || 0) - (+b.style.zIndex || 0));
      for (const tc of lv) for (const im of tc.querySelectorAll('img.leaflet-tile-loaded')) {
        const r = im.getBoundingClientRect();
        if (r.right < box.left || r.left > box.right || r.bottom < box.top || r.top > box.bottom) continue;
        g.globalAlpha = lo * (parseFloat(getComputedStyle(im).opacity) || 0);
        g.drawImage(im, r.left - box.left, r.top - box.top, r.width, r.height);
      }
    }
    g.restore();
  }
  g.globalAlpha = 1;
  if (cmp) { g.fillStyle = '#ffffff'; g.fillRect(cut - 2, 0, 4, h); }
  /* fertige Messung (Linie, Punkte, Distanz) und markierter Punkt, wie in der Karte */
  const dot = (pt, col) => { g.beginPath(); g.arc(pt.x, pt.y, 7, 0, 2 * Math.PI); g.fillStyle = col; g.fill(); g.lineWidth = 2; g.strokeStyle = '#ffffff'; g.stroke(); };
  let measTxt = '';
  if (meas.on && meas.pts.length === 2) {
    const [p1, p2] = meas.pts.map(x => map.latLngToContainerPoint(x));
    g.beginPath(); g.moveTo(p1.x, p1.y); g.lineTo(p2.x, p2.y); g.lineWidth = 3; g.strokeStyle = '#c8803f'; g.stroke();
    dot(p1, '#c8803f'); dot(p2, '#c8803f');
    measTxt = `Messung: ${fmtM(map.distance(meas.pts[0], meas.pts[1]))} waagrecht`;
    const lbl = measTxt.replace('Messung: ', ''); g.font = '800 14px Archivo, system-ui, sans-serif';
    const tw = g.measureText(lbl).width, mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
    g.fillStyle = 'rgba(255,255,255,.92)'; g.fillRect(mx - tw / 2 - 6, my - 24, tw + 12, 20);
    g.fillStyle = '#151515'; g.textAlign = 'center'; g.fillText(lbl, mx, my - 9); g.textAlign = 'left';
  }
  let pinTxt = '';
  if (pinLL) { dot(map.latLngToContainerPoint(pinLL), '#2b6cb0'); const [pe, pn] = toLV95(pinLL.lng, pinLL.lat).map(Math.round); pinTxt = `Punkt (blau): E ${pe}, N ${pn}`; }
  /* Massstabsbalken unten rechts im Kartenbild: runde Länge, gemessen auf Höhe des Balkens */
  {
    const y0 = h - 18, mpp = map.distance(map.containerPointToLatLng([w / 2, y0]), map.containerPointToLatLng([w / 2 + 100, y0])) / 100;
    const len = [10, 20, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000].reverse().find(m => m / mpp <= Math.min(150, w / 3)) || 10;
    const px = len / mpp, x1 = w - 14, x0 = x1 - px, lbl = len >= 1000 ? (len / 1000) + ' km' : len + ' m';
    g.fillStyle = 'rgba(255,255,255,.88)'; g.fillRect(x0 - 8, y0 - 24, px + 16, 34);
    g.fillStyle = '#151515'; g.fillRect(x0, y0, px, 4); g.fillRect(x0, y0 - 6, 2, 10); g.fillRect(x1 - 2, y0 - 6, 2, 10);
    g.fillStyle = '#ffffff'; g.fillRect(x0 + px / 2, y0 + 1, px / 2 - 2, 2);
    g.fillStyle = '#151515'; g.font = '700 12px Archivo, system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText(lbl, x0 + px / 2, y0 - 9); g.textAlign = 'left';
  }
  /* Randlegende wie auf dem Kartenblatt: was, wo, woher, wann abgerufen (nur Text) */
  const c = map.getCenter(), [E, N] = toLV95(c.lng, c.lat).map(Math.round);
  const wide = Math.round(map.distance(map.containerPointToLatLng([0, h / 2]), map.containerPointToLatLng([w, h / 2])));
  const what = cmp ? $('tagL').textContent + '  |  ' + $('tagR').textContent : $('yLbl').textContent + ' · ' + $('yBig').textContent;
  const nm = $('q').value.trim(), day = new Date().toISOString().slice(0, 10);
  g.fillStyle = '#ffffff'; g.fillRect(0, h, w, band);
  g.fillStyle = '#dcdcd6'; g.fillRect(0, h, w, 1);
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  g.fillStyle = '#8a5a2b'; g.font = '800 17px Archivo, system-ui, sans-serif';
  g.fillText(what, 12, h + 24, w - 24);
  g.fillStyle = '#151515'; g.font = '600 13px Archivo, system-ui, sans-serif';
  g.fillText((nm ? nm + ' · ' : '') + `Mitte LV95: E ${E}, N ${N} · Ausschnitt rund ${fmtM(wide)} breit`, 12, h + 44, w - 24);
  if (extra) g.fillText([measTxt, pinTxt].filter(Boolean).join(' · '), 12, h + 63, w - 24);
  g.fillStyle = '#5b5b5b'; g.font = '400 12px Archivo, system-ui, sans-serif';
  g.fillText(`Karten und Luftbilder: © swisstopo (wmts.geo.admin.ch) · abgerufen am ${day} · Zeitreise Schweiz, 2D-Karte`, 12, h + 63 + extra, w - 24);
  return cv;
}
$('pngBtn').addEventListener('click', () => {
  let cv;
  try { cv = mapPng(); } catch (e) { $('linkMsg').textContent = 'Bild konnte nicht erstellt werden.'; return; }
  const cmp = !$('pCmp').hidden;
  const file = 'zeitreise-karte-' + (cmp ? 'vergleich' : $('tSrc').value + '-' + $('yBig').textContent) + '.png';
  try {
    cv.toBlob(b => {
      if (!b) { $('linkMsg').textContent = 'Bild konnte nicht erstellt werden.'; return; }
      const save = () => {
        const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = file;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        $('linkMsg').textContent = 'Bild gespeichert (mit Quelle und Abrufdatum).';
      };
      /* Handy: über das System-Teilen, wenn der Browser Dateien teilen kann; sonst speichern */
      let f = null;
      try { if (SHARE && navigator.canShare && window.File) { f = new File([b], file, {type: 'image/png'}); if (!navigator.canShare({files: [f]})) f = null; } } catch (e) { f = null; }
      if (!f) { save(); return; }
      navigator.share({files: [f], title: 'Zeitreise Schweiz – Kartenbild'})
        .then(() => { $('linkMsg').textContent = 'Bild geteilt (mit Quelle und Abrufdatum).'; })
        .catch(e => { if (!(e && e.name === 'AbortError')) save(); });
    }, 'image/png');
  } catch (e) { $('linkMsg').textContent = 'Bild konnte nicht erstellt werden – der Kartendienst hat das Zeichnen nicht erlaubt.'; }
});
let measPending = null;
const Q = new URLSearchParams(location.search), qn = k => (Q.get(k) !== null && Q.get(k) !== '' ? Number(Q.get(k)) : NaN);
{
  const lat = qn('lat'), lon = qn('lon'), z = qn('z');
  if (lat > 45.5 && lat < 48 && lon > 5.5 && lon < 11) map.setView([lat, lon], Number.isFinite(z) ? Math.min(19, Math.max(12, Math.round(z))) : 15);
  /* markierter Punkt aus dem Link (pin=<lat>,<lon>): Fenster mit der Lage öffnen */
  const pm = /^(4[5-8]\.\d{1,8}),(\d{1,2}\.\d{1,8})$/.exec(Q.get('pin') || '');
  if (pm && +pm[2] > 5.5 && +pm[2] < 11) {
    const ll = L.latLng(+pm[1], +pm[2]);
    if (!(lat > 45.5 && lat < 48)) map.setView(ll, 17);
    pinLL = ll; pinPop = showLV(ll);
  }
  /* Messung aus dem Link: beide Punkte wieder setzen, Distanz anzeigen */
  const mm = /^(4[5-8]\.\d{1,8}),(\d{1,2}\.\d{1,8});(4[5-8]\.\d{1,8}),(\d{1,2}\.\d{1,8})$/.exec(Q.get('mess') || '');
  if (mm && [mm[2], mm[4]].every(v => +v > 5.5 && +v < 11)) {
    const a = L.latLng(+mm[1], +mm[2]), b = L.latLng(+mm[3], +mm[4]);
    if (!(lat > 45.5 && lat < 48)) map.fitBounds(L.latLngBounds(a, b), {padding: [60, 60], maxZoom: 18});
    measPending = [a, b];
  }
  if (tKeys.includes(Q.get('t'))) { $('tSrc').value = Q.get('t'); setRange($('tYear'), Q.get('t'), qn('y')); }
  else if (Number.isFinite(qn('y'))) setRange($('tYear'), $('tSrc').value, qn('y'));
  /* year= wie im 3D-Flug (z. B. vom Feld «Ihr Ort» der Produktseite): Siegfriedkarte in diesem Jahr */
  else if (qn('year') >= 1870 && qn('year') <= 1949) { $('tSrc').value = 'sieg'; setRange($('tYear'), 'sieg', Math.round(qn('year'))); }
  if (qn('op') >= 0 && qn('op') <= 100) { $('tOp').value = Math.round(qn('op')); $('opV').textContent = $('tOp').value + ' %'; }
  for (const sd of ['l', 'r']) {
    if (cKeys.includes(Q.get(sd))) $(sd + 'Src').value = Q.get(sd);
    setRange($(sd + 'Year'), $(sd + 'Src').value, Number.isFinite(qn(sd + 'y')) ? qn(sd + 'y') : $(sd + 'Year').value);
  }
}
if (Q.get('mode') === 'cmp') mode(true); else showTime();
/* Ort per Name aus dem Link (?suche=Uster): nur ohne Koordinaten, Punkt, Messung und eigene Geschichten; erster Treffer der Ortssuche (Gemeinde zuerst), Name nur als Text */
{
  const t = (Q.get('suche') || '').trim().slice(0, 80);
  if (t && !Q.has('lat') && !Q.has('lon') && !Q.get('pin') && !Q.get('mess') && !STORY_NAME) {
    $('q').value = t;
    fetch(`https://api3.geo.admin.ch/rest/services/api/SearchServer?searchText=${encodeURIComponent(t)}&type=locations&sr=4326&limit=5`)
      .then(r => r.json()).then(j => {
        const rs = (j.results || []).filter(r => r.attrs && Number.isFinite(+r.attrs.lon) && Number.isFinite(+r.attrs.lat));
        const r = rs.find(r => r.attrs.origin === 'gg25') || rs[0];
        if (!r) { $('linkMsg').textContent = `«${t}» nicht gefunden – bitte oben suchen.`; return; }
        $('q').value = String(r.attrs.label || '').replace(/<[^>]+>/g, '').trim();
        map.setView([+r.attrs.lat, +r.attrs.lon], r.attrs.origin === 'address' ? 18 : r.attrs.origin === 'kantone' ? 12 : 15);
      }).catch(() => { $('linkMsg').textContent = 'Ortssuche nicht erreichbar – bitte oben suchen.'; });
  }
}
if (measPending) { setMeasure(true); measureAt(measPending[0]); measureAt(measPending[1]); }
/* Kiosk im Leerlauf: nach 30 Sekunden ohne Berührung spielt der Zeitregler in Schleife; jede Berührung hält an.
   Verlangt das Gerät «Bewegung reduzieren», bleibt das Bild stehen (wie im Zeitraffer). */
if (KIOSK && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  let t30 = 0;
  const arm = () => {
    clearTimeout(t30);
    if (kioskLoop) { kioskLoop = false; stop(); }
    t30 = setTimeout(() => { if (!$('pTime').hidden && !playing && !meas.on) { kioskLoop = true; $('play').click(); } }, 30000);
  };
  ['pointerdown', 'keydown', 'wheel'].forEach(ev => addEventListener(ev, arm, {passive: true}));
  arm();
}
/* ohne Internet (z. B. auf der Exkursion): Hinweis unter den Knöpfen, und Meldung, sobald das Netz zurück ist */
addEventListener('offline', () => { $('linkMsg').textContent = 'Keine Internetverbindung – neue Karten laden erst wieder mit Netz; bereits Geladenes bleibt sichtbar.'; });
addEventListener('online', () => { $('linkMsg').textContent = 'Wieder verbunden – Karten laden weiter.'; });
if (navigator.onLine === false) $('linkMsg').textContent = 'Keine Internetverbindung – neue Karten laden erst wieder mit Netz; bereits Geladenes bleibt sichtbar.';
/* Vollbild (wo der Browser es kann, z. B. nicht auf dem iPhone): auch im Kiosk für das Ausstellungs-Tablet */
if (document.fullscreenEnabled && !(EMBED && !KIOSK)) {
  const fb = $('fullBtn'); fb.hidden = false;
  fb.addEventListener('click', () => {
    try { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}); } catch (e) {}
  });
  document.addEventListener('fullscreenchange', () => {
    const on = !!document.fullscreenElement;
    fb.textContent = on ? 'Vollbild beenden' : 'Vollbild'; fb.setAttribute('aria-pressed', String(on));
  });
}
/* Einbetten: iframe-Code mit genau dieser Ansicht (Werte aus permalink(), als Attribut maskiert) */
/* Kiosk-Link: gezeigter Ausschnitt und Jahr mit ?kiosk=1, ohne Messung und markierten Punkt */
$('kioskBtn').addEventListener('click', async () => {
  const u = new URL(permalink()); u.searchParams.delete('mess'); u.searchParams.delete('pin'); u.searchParams.set('kiosk', '1');
  const url = u.toString();
  try { await navigator.clipboard.writeText(url); $('linkMsg').textContent = 'Kiosk-Link kopiert – im Vollbild auf dem Ausstellungsgerät öffnen.'; }
  catch (e) { window.prompt('Kiosk-Link:', url); }
});
$('embedBtn').addEventListener('click', async () => {
  const esc = t => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const src = permalink().replace('?', '?embed=1&');
  const title = 'Zeitreise Schweiz – 2D-Karte' + ($('pCmp').hidden ? ' ' + $('yBig').textContent : '');
  const code = `<iframe src="${esc(src)}" title="${esc(title)}" width="100%" height="520" style="border:0;max-width:100%" loading="lazy" allow="fullscreen"></iframe>`;
  try { await navigator.clipboard.writeText(code); $('linkMsg').textContent = 'Code kopiert – auf der Website als HTML einfügen. Karten © swisstopo bleiben sichtbar.'; }
  catch (e) { window.prompt('Code für die Website:', code); }
});
/* eingebettet: Steuerung eingeklappt, Mausrad erst nach Klick in die Karte (die fremde Seite soll scrollen), Link zur vollen Ansicht */
if (EMBED && !KIOSK) {
  $('pTog').click();
  map.scrollWheelZoom.disable();
  map.on('click focus', () => map.scrollWheelZoom.enable());
  map.on('mouseout', () => map.scrollWheelZoom.disable());
  const fl = $('fullLink'); fl.hidden = false;
  const upd = () => { fl.href = permalink(); };
  map.on('moveend', upd); fl.addEventListener('pointerdown', upd); fl.addEventListener('focus', upd); upd();
}
}
