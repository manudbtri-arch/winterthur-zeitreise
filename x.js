
/* Auswahl der Aufträge fürs Arbeitsblatt: ein Häkchen pro Auftrag, nicht angekreuzte werden beim Drucken weggelassen */
const tasks = [...document.querySelectorAll('.task')], wsList = document.getElementById('wsList'), wsMsg = document.getElementById('wsMsg');
for (const t of tasks) {
  const l = document.createElement('label'), c = document.createElement('input');
  c.type = 'checkbox'; c.checked = true; c.dataset.task = t.id;
  l.append(c, document.createTextNode(t.querySelector('h3').textContent));
  wsList.append(l);
}
const picked = () => [...wsList.querySelectorAll('input')].filter(c => c.checked).map(c => c.dataset.task);
const showCount = () => {
  const n = picked().length;
  wsMsg.textContent = n === tasks.length ? '' : n ? `${n} von ${tasks.length} Aufträgen werden gedruckt.` : 'Kein Auftrag angekreuzt.';
};
wsList.addEventListener('change', showCount);
const setAll = on => { for (const c of wsList.querySelectorAll('input')) c.checked = on; showCount(); };
document.getElementById('wsAll').addEventListener('click', () => setAll(true));
document.getElementById('wsNone').addEventListener('click', () => setAll(false));
/* Auswahl aus dem Link übernehmen: ?auftraege=1,3,5 (Nummern der Aufträge) */
const want = (new URLSearchParams(location.search).get('auftraege') || '').split(',').map(x => 'a' + x.trim()).filter(id => tasks.some(t => t.id === id));
if (want.length) { for (const c of wsList.querySelectorAll('input')) c.checked = want.includes(c.dataset.task); showCount(); }
const selUrl = sel => {
  const u = new URL(location.href); u.hash = '';
  if (sel.length === tasks.length) u.searchParams.delete('auftraege'); else u.searchParams.set('auftraege', sel.map(id => id.slice(1)).join(','));
  return u.toString().replace(/%2C/g, ',');
};
document.getElementById('wsLink').addEventListener('click', async () => {
  const sel = picked();
  if (!sel.length) { wsMsg.textContent = 'Bitte mindestens einen Auftrag ankreuzen.'; return; }
  const url = selUrl(sel);
  try { await navigator.clipboard.writeText(url); wsMsg.textContent = 'Link kopiert – er öffnet die Seite mit dieser Auswahl.'; }
  catch (e) { window.prompt('Link zu dieser Auswahl:', url); }
});
document.getElementById('printWs').addEventListener('click', () => {
  const sel = picked();
  if (!sel.length) { wsMsg.textContent = 'Bitte mindestens einen Auftrag ankreuzen.'; return; }
  for (const t of tasks) t.classList.toggle('nows', !sel.includes(t.id));
  /* Fusszeile des Arbeitsblatts: Quelle, Link zu dieser Auswahl, Datenquellen, Druckdatum */
  document.getElementById('wsFoot').textContent = `Aus: Zeitreise Schweiz – Unterrichtsvorschlag, ${selUrl(sel)} (gedruckt am ${new Date().toLocaleDateString('de-CH')}). Daten: © swisstopo, BFS Gebäuderegister (GWR).`;
  document.body.classList.add('ws');
  window.print();
});
window.addEventListener('afterprint', () => document.body.classList.remove('ws'));
