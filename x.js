
{
const $ = id => document.getElementById(id);
const KEY = 'zeitreise-werkstatt-v1';
let doc = {ort: '', geschichten: []}, edit = -1, pos = null, marker = null;
const markers = [];

/* Entwurf im Browser merken (nur dieser Browser; die Datei selbst ist das Ergebnis) */
function saveDraft(){ try { localStorage.setItem(KEY, JSON.stringify({doc, fname: $('fname').value})); } catch (e) {} }
function loadDraft(){
  try { const d = JSON.parse(localStorage.getItem(KEY) || 'null'); if (d && d.doc && Array.isArray(d.doc.geschichten)) { doc = d.doc; $('fname').value = d.fname || ''; } } catch (e) {}
  $('ort').value = doc.ort || '';
}

const slug = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const yearOrNull = v => { const t = String(v).trim(); if (!t) return null; const n = Number(t); return Number.isInteger(n) ? n : NaN; };

/* gleiche Regeln wie beim Laden im 3D-Flug, dazu die Quellenregeln der Anleitung */
function problems(st){
  const p = [];
  if (!st.titel) p.push('Titel fehlt');
  if (!st.text) p.push('Text fehlt');
  if (!st.quelle) p.push('Quelle fehlt');
  if (!(Number.isFinite(st.lon) && Number.isFinite(st.lat)) && !st.adresse) p.push('Lage fehlt (Adresse oder Punkt in der Karte)');
  if (Number.isFinite(st.lon) && !(st.lon > 5.9 && st.lon < 10.6 && st.lat > 45.8 && st.lat < 47.9)) p.push('Lage liegt nicht in der Schweiz');
  if (Number.isNaN(st.von) || Number.isNaN(st.bis)) p.push('Jahr muss eine ganze Zahl sein');
  if (st.von != null && st.bis != null && st.bis < st.von) p.push('«bis» liegt vor «ab»');
  if (st.url && !/^https:\/\/[^\s]+$/.test(st.url)) p.push('Link muss mit https:// beginnen');
  if (/<[a-z\/][^>]*>/i.test(st.text || '')) p.push('Text enthält HTML – bitte nur reinen Text');
  return p;
}
/* Hinweis (kein Fehler): Zeitraum ausserhalb des Zeitreglers (1870–1949) oder ohne Kartenausgabe – dann fehlt die Geschichte im Kiosk-Rundgang */
const EDITIONS = [1880, 1900, 1920, 1940];
function timeNote(st){
  if (!Number.isInteger(st.von ?? 0) || !Number.isInteger(st.bis ?? 0)) return '';
  const fits = y => (st.von == null || st.von <= y) && (st.bis == null || st.bis >= y);
  if (EDITIONS.some(fits)) return '';
  if ((st.von == null || st.von <= 1949) && (st.bis == null || st.bis >= 1870)) return 'Zeitraum ohne Kartenausgabe (1880, 1900, 1920, 1940): im Zeitregler sichtbar, im Kiosk-Rundgang übersprungen';
  if (st.bis == null) return 'Zeitraum nach 1949: nur in der Heute-Ansicht sichtbar, nicht im Kiosk-Rundgang';
  return 'Zeitraum ausserhalb des Zeitreglers (1870–1949): in keiner Ansicht sichtbar';
}
function readForm(){
  const st = {
    id: '', titel: $('titel').value.trim(), text: $('text').value.trim(),
    von: yearOrNull($('von').value), bis: yearOrNull($('bis').value),
    quelle: $('quelle').value.trim()
  };
  const adr = $('adresse').value.trim(); if (adr) st.adresse = adr;
  if (pos) { st.lon = +pos[0].toFixed(6); st.lat = +pos[1].toFixed(6); }
  const u = $('url').value.trim(); if (u) st.url = u;
  return st;
}
function fillForm(st){
  $('titel').value = st ? st.titel || '' : ''; $('text').value = st ? st.text || '' : '';
  $('von').value = st && st.von != null ? st.von : ''; $('bis').value = st && st.bis != null ? st.bis : '';
  $('adresse').value = st ? st.adresse || '' : ''; $('quelle').value = st ? st.quelle || '' : ''; $('url').value = st ? st.url || '' : '';
  setPos(st && Number.isFinite(st.lon) && Number.isFinite(st.lat) ? [st.lon, st.lat] : null, !!st);
  $('textCount').textContent = $('text').value.length;
  $('formErr').textContent = ''; $('formOk').textContent = '';
  $('timeNote').textContent = st ? timeNote(st) : '';
  $('editLbl').textContent = edit >= 0 ? `– bearbeiten (${edit + 1})` : '– neu';
  preview();
}
/* Umrechnung WGS84 ↔ LV95 (Näherungsformeln von swisstopo, Abweichung im Meterbereich) */
function toLV95(lon, lat){
  const p = (lat * 3600 - 169028.66) / 10000, l = (lon * 3600 - 26782.5) / 10000;
  return [2600072.37 + 211455.93*l - 10938.51*l*p - 0.36*l*p*p - 44.54*l*l*l,
          1200147.07 + 308807.95*p + 3745.25*l*l + 76.63*p*p - 194.56*l*l*p + 119.79*p*p*p];
}
function fromLV95(E, N){
  const y = (E - 2600000) / 1e6, x = (N - 1200000) / 1e6;
  const l = 2.6779094 + 4.728982*y + 0.791484*y*x + 0.1306*y*x*x - 0.0436*y*y*y;
  const p = 16.9023892 + 3.238272*x - 0.270978*y*y - 0.002528*x*x - 0.0447*y*y*x - 0.0140*x*x*x;
  return [l * 100 / 36, p * 100 / 36];
}
/* «2697123, 1261845», «2'697'123 / 1'261'845» oder LV03 (697123, 261845) → [E, N] in LV95, sonst null */
function parseLV(t){
  const n = String(t || '').replace(/['’\u00a0]/g, '').match(/\d+(?:\.\d+)?/g);
  if (!n || n.length !== 2) return null;
  let [E, N] = n.map(Number);
  if (E < 1e6 && N < 1e6) { E += 2e6; N += 1e6; }            /* LV03 → LV95 */
  return E > 2480000 && E < 2840000 && N > 1070000 && N < 1300000 ? [E, N] : null;
}
function setPos(ll, pan){
  pos = ll;
  const lv = ll ? toLV95(ll[0], ll[1]).map(Math.round) : null;
  $('coordLbl').textContent = ll ? `Lage: ${ll[1].toFixed(5)} N, ${ll[0].toFixed(5)} O (WGS84) · LV95: ${lv[0]}, ${lv[1]}` : 'Noch keine Lage gesetzt.';
  $('view3d').disabled = !ll;
  if (!map) return;
  if (marker) { map.removeLayer(marker); marker = null; }
  if (ll) { marker = L.circleMarker([ll[1], ll[0]], {radius: 9, color: '#fff', weight: 2, fillColor: '#c8803f', fillOpacity: 1}).addTo(map); if (pan) map.setView([ll[1], ll[0]], Math.max(map.getZoom(), 16)); }
}

/* JSON im Format von stories/README.md */
function output(){
  const used = new Set();
  const g = doc.geschichten.map(st => {
    let id = slug(st.id || st.titel) || 'geschichte', k = id, i = 2;
    while (used.has(k)) k = `${id}-${i++}`;
    used.add(k);
    const o = {id: k, titel: st.titel, text: st.text, von: st.von ?? null, bis: st.bis ?? null};
    if (st.adresse) o.adresse = st.adresse;
    if (Number.isFinite(st.lon) && Number.isFinite(st.lat)) { o.lon = st.lon; o.lat = st.lat; }
    o.quelle = st.quelle;
    if (st.url) o.url = st.url;
    return o;
  });
  return {ort: doc.ort || '', geschichten: g};
}
function render(){
  const list = $('list'); list.textContent = '';
  for (const m of markers) map && map.removeLayer(m); markers.length = 0;
  let nBad = 0;
  /* Hinweis (kein Fehler): zwei Geschichten fast am selben Punkt (unter 10 m) – ihre Marker verdecken sich in Karte und 3D-Flug */
  const lvs = doc.geschichten.map(st => Number.isFinite(st.lon) && Number.isFinite(st.lat) ? toLV95(st.lon, st.lat) : null);
  const nearNote = i => {
    if (!lvs[i]) return '';
    for (let j = 0; j < lvs.length; j++) {
      if (j === i || !lvs[j]) continue;
      const d = Math.hypot(lvs[i][0] - lvs[j][0], lvs[i][1] - lvs[j][1]);
      if (d < 10) return `liegt ${Math.round(d)} m neben «${doc.geschichten[j].titel || 'ohne Titel'}» – Marker verdecken sich, Lage etwas verschieben`;
    }
    return '';
  };
  doc.geschichten.forEach((st, i) => {
    const li = document.createElement('li'), d = document.createElement('div'), b = document.createElement('b'), sm = document.createElement('small');
    const pr = problems(st); if (pr.length) { li.classList.add('bad'); nBad++; }
    b.textContent = st.titel || '(ohne Titel)';
    sm.textContent = pr.length ? 'Fehlt: ' + pr.join(', ') : [st.von != null ? `ab ${st.von}` : '', st.adresse || (Number.isFinite(st.lon) ? 'Punkt in der Karte' : ''), st.quelle, timeNote(st), nearNote(i)].filter(Boolean).join(' · ');
    d.append(b, sm);
    const eb = document.createElement('button'); eb.className = 'btn'; eb.type = 'button'; eb.textContent = 'Bearbeiten';
    eb.addEventListener('click', () => { edit = i; fillForm(st); $('titel').focus(); });
    const db = document.createElement('button'); db.className = 'btn'; db.type = 'button'; db.textContent = 'Löschen';
    db.setAttribute('aria-label', `«${st.titel || 'ohne Titel'}» löschen`);
    db.addEventListener('click', () => { if (!confirm(`«${st.titel || 'ohne Titel'}» löschen?`)) return; doc.geschichten.splice(i, 1); if (edit === i) { edit = -1; fillForm(null); } else if (edit > i) edit--; render(); });
    li.append(d, eb, db); list.appendChild(li);
    if (map && Number.isFinite(st.lon) && Number.isFinite(st.lat)) {
      const m = L.circleMarker([st.lat, st.lon], {radius: 7, color: '#fff', weight: 2, fillColor: '#1f5fa8', fillOpacity: .9}).addTo(map);
      m.bindTooltip(document.createTextNode(st.titel || ''));   /* Titel als Text, nicht als HTML */
      m.on('click', () => { edit = i; fillForm(st); });
      markers.push(m);
    }
  });
  const n = doc.geschichten.length;
  $('nStories').textContent = n; $('emptyHint').hidden = n > 0;
  $('dlBtn').disabled = $('copyBtn').disabled = $('qrBtn').disabled = $('csvBtn').disabled = !n;
  $('preview').textContent = JSON.stringify(output(), null, 2);
  const fn = $('fname').value.trim();
  $('testHint').textContent = (nBad ? `${nBad} Geschichte(n) noch unvollständig – sie würden beim Laden übersprungen. ` : '') +
    (fn && /^[a-z0-9-]{1,40}$/.test(fn) ? `Nach der Freischaltung testen mit: flug-3d.html?stories=${fn} (3D-Flug) · karte-2d.html?stories=${fn} (2D-Karte) · flug-3d.html?kiosk=1&stories=${fn} (Kiosk-Rundgang) · zeitraffer.html?stories=${fn} (Zeitraffer von oben)` : 'Dateiname eintragen, um die Testlinks zu sehen.');
  saveDraft();
}

/* Vorschau der Infokarte wie im 3D-Flug (Zeitraum, Titel, Text, Quelle), nur als Text */
function preview(){
  const v = yearOrNull($('von').value), b = yearOrNull($('bis').value);
  const ok = x => Number.isInteger(x);
  const rg = ok(v) && ok(b) ? `${v}–${b}` : ok(v) ? `ab ${v}` : ok(b) ? `bis ${b}` : '';
  $('pvBadge').textContent = 'Geschichte' + (rg ? ' · ' + rg : '');
  $('pvTitle').textContent = $('titel').value.trim() || '(Titel)';
  $('pvText').textContent = $('text').value.trim() || '(Text)';
  $('pvSrc').textContent = 'Quelle: ' + ($('quelle').value.trim() || '(Quelle)') + ($('url').value.trim() ? ' · mit Link «Quelle öffnen»' : '');
}
for (const id of ['titel', 'text', 'von', 'bis', 'quelle', 'url']) $(id).addEventListener('input', preview);
$('text').addEventListener('input', () => { $('textCount').textContent = $('text').value.length; });
const showTimeNote = () => { $('timeNote').textContent = timeNote({von: yearOrNull($('von').value), bis: yearOrNull($('bis').value)}); };
$('von').addEventListener('input', showTimeNote); $('bis').addEventListener('input', showTimeNote);
$('ort').addEventListener('input', () => { doc.ort = $('ort').value.trim(); if (!$('fname').dataset.touched) $('fname').value = slug(doc.ort); render(); });
$('fname').addEventListener('input', () => { $('fname').dataset.touched = '1'; render(); });
$('saveBtn').addEventListener('click', () => {
  const st = readForm(), pr = problems(st);
  if (edit >= 0 && doc.geschichten[edit]) st.id = doc.geschichten[edit].id || '';
  if (pr.length) { $('formErr').textContent = pr.join('\n'); $('formOk').textContent = ''; return; }
  if (edit >= 0) doc.geschichten[edit] = st; else doc.geschichten.push(st);
  edit = -1; fillForm(null); render();
  const tn = timeNote(st);
  $('formOk').textContent = 'Übernommen. Nächste Geschichte erfassen oder die Datei herunterladen.' + (tn ? ` Hinweis: ${tn}.` : '');
});
$('newBtn').addEventListener('click', () => { edit = -1; fillForm(null); $('titel').focus(); });
$('clearAll').addEventListener('click', () => {
  if (doc.geschichten.length && !confirm('Alle erfassten Geschichten löschen?')) return;
  doc = {ort: '', geschichten: []}; edit = -1; $('ort').value = ''; $('fname').value = ''; delete $('fname').dataset.touched; fillForm(null); render();
});
$('importFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; $('fileErr').textContent = '';
  if (!f) return;
  try {
    const raw = await f.text();
    if (/\.(csv|txt)$/i.test(f.name) || !/^\s*[\[{]/.test(raw)) { importCsv(raw); return; }
    openDoc(JSON.parse(raw), f.name);
  } catch (err) { $('fileErr').textContent = 'Datei konnte nicht gelesen werden: ' + (err && err.message ? err.message : 'kein gültiges JSON'); }
});
/* JSON-Datei (eigene oder Beispiel) in die Werkstatt übernehmen; Inhalte nur als Text */
function openDoc(d, fileName){
    if (!d || !Array.isArray(d.geschichten)) throw new Error('kein Feld «geschichten»');
    const num = v => typeof v === 'number' && Number.isFinite(v) ? v : undefined, str = v => typeof v === 'string' ? v : '';
    doc = {ort: str(d.ort), geschichten: d.geschichten.filter(x => x && typeof x === 'object').map(x => ({
      id: str(x.id), titel: str(x.titel), text: str(x.text), von: Number.isInteger(x.von) ? x.von : null, bis: Number.isInteger(x.bis) ? x.bis : null,
      ...(str(x.adresse) ? {adresse: str(x.adresse)} : {}), ...(num(x.lon) !== undefined && num(x.lat) !== undefined ? {lon: x.lon, lat: x.lat} : {}),
      quelle: str(x.quelle), ...(str(x.url) ? {url: str(x.url)} : {})}))};
    $('ort').value = doc.ort; $('fname').value = fileName.replace(/\.json$/i, '').toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 40); $('fname').dataset.touched = '1';
    edit = -1; fillForm(null); render();
    const pts = doc.geschichten.filter(s => Number.isFinite(s.lon)).map(s => [s.lat, s.lon]);
    if (map && pts.length) map.fitBounds(pts, {padding: [30, 30], maxZoom: 16});
}
/* Beispiel-Dateien des Projekts als Vorlage: Aufbau und Quellenangaben ansehen, dann anpassen */
$('exBtn').addEventListener('click', async () => {
  const name = $('exSel').value; $('fileErr').textContent = ''; $('formOk').textContent = '';
  if (!/^[a-z0-9-]{1,40}$/.test(name)) return;
  if (doc.geschichten.length && !confirm('Die erfassten Geschichten durch das Beispiel ersetzen?')) return;
  try {
    const r = await fetch(name + '.json'); if (!r.ok) throw new Error('HTTP ' + r.status);
    openDoc(await r.json(), name + '.json');
    $('formOk').textContent = `Beispiel ${name}.json geöffnet (${doc.geschichten.length} Geschichten). Für den eigenen Ort Ort und Dateiname ändern und die Geschichten ersetzen.`;
  } catch (err) { $('fileErr').textContent = 'Beispiel konnte nicht geladen werden: ' + (err && err.message ? err.message : 'Fehler'); }
});
/* Tabelle (CSV) einlesen: Trennzeichen ; , oder Tab, Felder in Anführungszeichen erlaubt; Zeilen werden angehängt */
function parseCsv(t){
  t = t.replace(/^\ufeff/, '');
  const first = t.split(/\r?\n/)[0], delim = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(v => v.trim()));
}
function importCsv(raw){
  const rows = parseCsv(raw);
  if (rows.length < 2) throw new Error('Tabelle ohne Datenzeilen');
  const head = rows[0].map(h => h.trim().toLowerCase().replace(/^"|"$/g, ''));
  const col = k => head.indexOf(k);
  if (col('titel') < 0 || col('text') < 0) throw new Error('Spalten «titel» und «text» fehlen in der ersten Zeile');
  const get = (r, k) => col(k) >= 0 ? String(r[col(k)] ?? '').trim() : '';
  const yr = v => { if (!v) return null; const n = Number(v); return Number.isInteger(n) ? n : NaN; };
  const dec = v => { const n = Number(String(v).replace(',', '.')); return v && Number.isFinite(n) ? n : undefined; };
  let n = 0;
  for (const r of rows.slice(1)) {
    const st = {id: get(r, 'id'), titel: get(r, 'titel'), text: get(r, 'text'), von: yr(get(r, 'von')), bis: yr(get(r, 'bis')), quelle: get(r, 'quelle')};
    if (get(r, 'adresse')) st.adresse = get(r, 'adresse');
    const lon = dec(get(r, 'lon')), lat = dec(get(r, 'lat'));
    if (lon !== undefined && lat !== undefined) { st.lon = lon; st.lat = lat; }
    else if (get(r, 'e_lv95') && get(r, 'n_lv95')) {        /* Landeskoordinaten, z. B. aus dem GIS oder der Gebäudeliste des 3D-Flugs */
      const en = parseLV(get(r, 'e_lv95') + ' ' + get(r, 'n_lv95'));
      if (en) { const ll = fromLV95(en[0], en[1]); st.lon = +ll[0].toFixed(6); st.lat = +ll[1].toFixed(6); }
    }
    if (get(r, 'url')) st.url = get(r, 'url');
    doc.geschichten.push(st); n++;
  }
  edit = -1; fillForm(null); render();
  const bad = doc.geschichten.slice(-n).filter(st => problems(st).length).length;
  $('formOk').textContent = `${n} Zeilen aus der Tabelle angehängt` + (bad ? `, ${bad} davon unvollständig (rot markiert, zum Ergänzen auf «Bearbeiten»).` : '.');
  const pts = doc.geschichten.filter(s => Number.isFinite(s.lon)).map(s => [s.lat, s.lon]);
  if (map && pts.length) map.fitBounds(pts, {padding: [30, 30], maxZoom: 16});
}
/* Handy: Datei über das System-Teilen (z. B. per Mail an die Verwaltung), wenn der Browser diese Dateiart teilen kann; sonst speichern */
async function shareOrSave(name, blob, title){
  if (matchMedia('(pointer:coarse)').matches && navigator.share && navigator.canShare && window.File) {
    try {
      const f = new File([blob], name, {type: blob.type});
      if (navigator.canShare({files: [f]})) { await navigator.share({files: [f], title}); return 'shared'; }
    } catch (e) { if (e && e.name === 'AbortError') return 'abort'; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return 'saved';
}
$('dlBtn').addEventListener('click', () => {
  const name = (/^[a-z0-9-]{1,40}$/.test($('fname').value.trim()) ? $('fname').value.trim() : slug(doc.ort) || 'geschichten') + '.json';
  shareOrSave(name, new Blob([JSON.stringify(output(), null, 2) + '\n'], {type: 'application/json'}), 'Story-Datei ' + name);
});
/* Tabelle (CSV, Semikolon, UTF-8 mit BOM für Excel) mit den Spalten der Anleitung und zusätzlich e_lv95/n_lv95; lässt sich wieder öffnen */
$('csvBtn').addEventListener('click', () => {
  const cols = ['id', 'titel', 'text', 'von', 'bis', 'adresse', 'lon', 'lat', 'e_lv95', 'n_lv95', 'quelle', 'url'];
  const esc = v => { const t = v == null ? '' : String(v); return /[;"\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const rows = output().geschichten.map(o => {
    const lv = Number.isFinite(o.lon) && Number.isFinite(o.lat) ? toLV95(o.lon, o.lat).map(Math.round) : ['', ''];
    return cols.map(k => esc(k === 'e_lv95' ? lv[0] : k === 'n_lv95' ? lv[1] : o[k])).join(';');
  });
  const name = (/^[a-z0-9-]{1,40}$/.test($('fname').value.trim()) ? $('fname').value.trim() : slug(doc.ort) || 'geschichten') + '.csv';
  shareOrSave(name, new Blob(['\ufeff' + [cols.join(';'), ...rows].join('\r\n') + '\r\n'], {type: 'text/csv'}), 'Story-Tabelle ' + name).then(r => {
    if (r !== 'abort') $('testHint').textContent = `Tabelle ${name} ${r === 'shared' ? 'geteilt' : 'gespeichert'}. Zum erneuten Einlesen nach dem Bearbeiten zuerst «Alles leeren», sonst werden die Zeilen angehängt.`;
  });
});
$('copyBtn').addEventListener('click', async () => {
  const t = JSON.stringify(output(), null, 2);
  try { await navigator.clipboard.writeText(t); $('testHint').textContent = 'JSON kopiert.'; }
  catch (e) { $('preview').parentElement.open = true; getSelection().selectAllChildren($('preview')); }
});

/* QR-Codes drucken: ein Blatt mit einem QR-Code je vollständiger Geschichte (Direktlink flug-3d.html?story=<id>&stories=<datei>).
   Bibliothek qrcode-generator, erst beim ersten Gebrauch geladen. Gilt erst, wenn die Datei freigeschaltet ist. */
let qrLib = null;
const loadQrLib = () => qrLib || (qrLib = new Promise((res, rej) => {
  const sc = document.createElement('script');
  sc.src = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
  sc.onload = () => typeof window.qrcode === 'function' ? res() : rej(new Error('qrcode fehlt'));
  sc.onerror = () => { qrLib = null; rej(new Error('nicht geladen')); };
  document.head.appendChild(sc);
}));
function qrDataUrl(url){
  const q = window.qrcode(0, 'M'); q.addData(url); q.make();
  const n = q.getModuleCount(), cell = 8, pad = 4 * cell, cv = document.createElement('canvas');
  cv.width = cv.height = n * cell + 2 * pad;
  const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#151515';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(pad + c * cell, pad + r * cell, cell, cell);
  return cv.toDataURL('image/png');
}
$('qrBtn').addEventListener('click', async () => {
  const fn = $('fname').value.trim();
  if (!/^[a-z0-9-]{1,40}$/.test(fn)) { $('testHint').textContent = 'Für die QR-Codes zuerst einen Dateinamen eintragen (Kleinbuchstaben, Ziffern, Bindestrich).'; $('fname').focus(); return; }
  try { await loadQrLib(); } catch (e) { $('testHint').textContent = 'QR-Codes konnten nicht geladen werden – Internetverbindung prüfen.'; return; }
  const out = output().geschichten, grid = $('qrGrid'); grid.textContent = '';
  let n = 0;
  doc.geschichten.forEach((st, i) => {
    if (problems(st).length) return;
    const url = new URL('../flug-3d.html?' + new URLSearchParams({story: out[i].id, stories: fn}).toString(), location.href).href;
    const fig = document.createElement('figure'), img = document.createElement('img'), b = document.createElement('b'), sm = document.createElement('small'), sm2 = document.createElement('small');
    img.src = qrDataUrl(url); img.alt = 'QR-Code: ' + st.titel;
    b.textContent = st.titel; sm2.textContent = 'Scannen: Geschichte im 3D-Flug ansehen'; sm.textContent = url; sm.className = 'u';
    fig.append(img, b, sm2, sm); grid.appendChild(fig); n++;
  });
  if (!n) { $('testHint').textContent = 'Keine vollständige Geschichte für QR-Codes vorhanden.'; return; }
  $('qrSheetH').textContent = (doc.ort ? doc.ort + ': ' : '') + 'Geschichten an Orten';
  $('qrSheetSub').textContent = `Zeitreise Schweiz · Datei ${fn}.json · Karten und Daten © swisstopo, BFS Gebäuderegister · Die Codes funktionieren, sobald die Datei freigeschaltet ist.`;
  document.body.classList.add('qrprint');
  setTimeout(() => window.print(), 100);
});
window.addEventListener('afterprint', () => document.body.classList.remove('qrprint'));

/* Lage im 3D-Flug prüfen: Blick von Süden auf den Punkt, Höhe aus der Höhenabfrage von geo.admin.ch */
function toLV95(lon, lat){
  const p = (lat * 3600 - 169028.66) / 10000, l = (lon * 3600 - 26782.5) / 10000;
  return [2600072.37 + 211455.93*l - 10938.51*l*p - 0.36*l*p*p - 44.54*l*l*l,
          1200147.07 + 308807.95*p + 3745.25*l*l + 76.63*p*p - 194.56*l*l*p + 119.79*p*p*p];
}
$('view3d').addEventListener('click', async () => {
  if (!pos) return;
  const [lon, lat] = pos, w = window.open('', '_blank');   /* sofort öffnen, sonst blockiert der Browser das Fenster */
  let ground = 450;   /* Ersatzwert, falls die Höhenabfrage scheitert */
  try {
    const [E, N] = toLV95(lon, lat), ac = new AbortController(), t = setTimeout(() => ac.abort(), 3000);
    const j = await (await fetch(`https://api3.geo.admin.ch/rest/services/height?easting=${E.toFixed(1)}&northing=${N.toFixed(1)}&sr=2056`, {signal: ac.signal})).json();
    clearTimeout(t);
    if (Number.isFinite(+j.height)) ground = +j.height;
  } catch (e) {}
  const q = new URLSearchParams({lon: lon.toFixed(6), lat: (lat - 0.0035).toFixed(6), h: Math.round(ground + 380), hdg: 0, pitch: -44,
    c: lon.toFixed(5) + ',' + lat.toFixed(5), mode: 'fly'});
  const y = yearOrNull($('von').value);
  if (Number.isInteger(y) && y >= 1870 && y <= 1949) q.set('year', y);
  const url = new URL('../flug-3d.html?' + q.toString(), location.href).href;
  if (w) { w.opener = null; w.location.href = url; } else location.href = url;
});

/* Suche über geo.admin.ch: Ergebnisse als Text einfügen */
const plain = t => String(t || '').replace(/<[^>]+>/g, '').trim();
function attachSearch(inp, ul, origins, onPick){
  let timer, items = [], sel = -1;
  const draw = () => {
    ul.textContent = '';
    items.forEach((it, i) => {
      const li = document.createElement('li'); li.setAttribute('role', 'option'); li.setAttribute('aria-selected', i === sel);
      li.textContent = it.name; const sm = document.createElement('small'); sm.textContent = it.kind; li.appendChild(sm);
      li.addEventListener('mousedown', e => { e.preventDefault(); pick(i); });
      ul.appendChild(li);
    });
    ul.hidden = !items.length;
  };
  const pick = i => { const it = items[i]; if (!it) return; ul.hidden = true; onPick(it); };
  inp.addEventListener('input', () => {
    clearTimeout(timer); const q = inp.value.trim();
    if (q.length < 3) { items = []; draw(); return; }
    timer = setTimeout(async () => {
      try {
        const u = `https://api3.geo.admin.ch/rest/services/api/SearchServer?searchText=${encodeURIComponent(q)}&type=locations&sr=4326&limit=6${origins ? '&origins=' + origins : ''}`;
        const j = await (await fetch(u)).json();
        const KIND = {gg25: 'Gemeinde', address: 'Adresse', zipcode: 'Postleitzahl', sn25: 'Ort/Flurname', gazetteer: 'Ort'};
        items = (j.results || []).map(r => ({name: plain(r.attrs.label), kind: KIND[r.attrs.origin] || 'Ort', lon: +r.attrs.lon, lat: +r.attrs.lat})).filter(it => Number.isFinite(it.lon) && Number.isFinite(it.lat));
        sel = -1; draw();
      } catch (e) { items = []; draw(); }
    }, 250);
  });
  inp.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); draw(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    if (e.key === 'Enter' && items.length) { pick(sel < 0 ? 0 : sel); e.preventDefault(); }
    if (e.key === 'Escape') ul.hidden = true;
  });
  inp.addEventListener('blur', () => setTimeout(() => { ul.hidden = true; }, 150));
}
attachSearch($('adresse'), $('adrRes'), 'address', it => { $('adresse').value = it.name; setPos([it.lon, it.lat], true); });
attachSearch($('mapQ'), $('mapRes'), '', it => { $('mapQ').value = it.name; if (map) map.setView([it.lat, it.lon], it.kind === 'Adresse' ? 17 : 15); });

/* Karte: Landeskarte von swisstopo, Klick setzt die Lage */
let map = null;
if (window.L) {
  map = L.map('map', {minZoom: 8, maxZoom: 19}).setView([47.4997, 8.7290], 15);
  L.tileLayer('https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-farbe/default/current/3857/{z}/{x}/{y}.jpeg', {maxNativeZoom: 18, maxZoom: 19, attribution: '© swisstopo'}).addTo(map);
  map.on('click', e => setPos([e.latlng.lng, e.latlng.lat], false));
} else {
  $('map').textContent = 'Die Karte konnte nicht geladen werden. Die Lage lässt sich über die Adresse setzen.';
}
/* Lage aus LV95-Koordinaten setzen */
/* Lage aus einem Link der 2D-Karte oder des 3D-Flugs: markierter Punkt (pin), sonst Mitte (c), sonst lat/lon */
function llFromLink(t){
  let q;
  try { q = new URL(String(t || '').trim()).searchParams; } catch (e) { return null; }
  const ok = (lon, lat) => lon > 5.5 && lon < 11 && lat > 45.5 && lat < 48;
  const pin = String(q.get('pin') || '').split(',').map(Number);
  if (pin.length === 2 && ok(pin[1], pin[0])) return [pin[1], pin[0]];
  const c = String(q.get('c') || '').split(',').map(Number);
  if (c.length === 2 && ok(c[0], c[1])) return c;
  const lon = Number(q.get('lon')), lat = Number(q.get('lat'));
  return q.get('lon') && q.get('lat') && ok(lon, lat) ? [lon, lat] : null;
}
function setFromLV(){
  if (/^\s*https?:\/\//i.test($('lvIn').value)) {
    const ll = llFromLink($('lvIn').value);
    if (ll) setPos([+ll[0].toFixed(6), +ll[1].toFixed(6)], true);
    else $('coordLbl').textContent = 'Im Link keine Lage gefunden. Am genausten ist «Link zu diesem Punkt» aus dem Lage-Fenster der 2D-Karte (Rechtsklick bzw. langes Drücken).';
    return;
  }
  const en = parseLV($('lvIn').value);
  if (!en) { $('coordLbl').textContent = 'Koordinaten nicht erkannt: zwei Zahlen E, N in LV95 (z. B. 2697123, 1261845) innerhalb der Schweiz.'; return; }
  setPos(fromLV95(en[0], en[1]), true);
}
$('lvSet').addEventListener('click', setFromLV);
$('lvIn').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); setFromLV(); } });
/* «Lage = mein Standort»: vor Ort mit dem Handy erfassen; nur auf Knopfdruck, nur in der Schweiz */
if (navigator.geolocation && window.isSecureContext) {
  $('geoMe').hidden = false;
  $('geoMe').addEventListener('click', () => {
    const b = $('geoMe'); b.disabled = true; b.textContent = 'Standort wird abgefragt …';
    const done = () => { b.disabled = false; b.textContent = 'Lage = mein Standort'; };
    navigator.geolocation.getCurrentPosition(p => {
      done();
      const lon = p.coords.longitude, lat = p.coords.latitude, acc = Math.round(p.coords.accuracy || 0);
      if (!(lon > 5.95 && lon < 10.5 && lat > 45.8 && lat < 47.82)) { $('coordLbl').textContent = 'Ihr Standort liegt ausserhalb der Schweiz – Lage nicht gesetzt.'; return; }
      setPos([lon, lat], true);
      if (acc > 30) $('coordLbl').textContent += ` · ungenau (± ${acc} m), bitte in der Karte prüfen`;
    }, err => {
      done();
      $('coordLbl').textContent = err.code === 1 ? 'Standort nicht freigegeben – bitte im Browser erlauben oder Punkt in der Karte setzen.' : 'Standort nicht verfügbar – bitte Punkt in der Karte setzen.';
    }, {enableHighAccuracy: true, timeout: 20000, maximumAge: 0});
  });
}
loadDraft(); fillForm(null); render();
const pts0 = doc.geschichten.filter(s => Number.isFinite(s.lon)).map(s => [s.lat, s.lon]);
if (map && pts0.length) map.fitBounds(pts0, {padding: [30, 30], maxZoom: 16});
}
