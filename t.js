
/* Druckfusszeile: Adresse und Druckdatum, damit eine beigelegte PDF nachvollziehbar bleibt */
(function () {
  const foot = document.getElementById('printFoot');
  function fill() {
    const d = new Date();
    const datum = String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + d.getFullYear();
    const url = location.href.split('#')[0];
    foot.textContent = 'Zeitreise Schweiz – Methodik und Grenzen. ' + url + ' (gedruckt am ' + datum + '). Daten: © swisstopo; Bundesamt für Statistik, Eidg. Gebäude- und Wohnungsregister (GWR).';
  }
  fill();
  window.addEventListener('beforeprint', fill);
})();
/* Literaturverwaltung: Eintrag als BibTeX (kopieren) bzw. RIS (Datei), mit heutigem Abrufdatum */
(function () {
  const msg = document.getElementById('refMsg');
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const iso = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  const url = new URL('./', location.href).href;
  const title = 'Zeitreise Schweiz: historische Karten und Luftbilder in 2D und 3D';
  const note = 'Daten: swisstopo (Siegfriedkarte, swissBUILDINGS3D, Geländemodell, SWISSIMAGE); Bundesamt für Statistik, Eidg. Gebäude- und Wohnungsregister (GWR)';
  document.getElementById('bibBtn').addEventListener('click', async () => {
    const bib = '@misc{zeitreise_schweiz,\n  title = {' + title + '},\n  howpublished = {\\url{' + url + '}},\n  url = {' + url + '},\n  urldate = {' + iso + '},\n  note = {' + note + '},\n  language = {german}\n}\n';
    try { await navigator.clipboard.writeText(bib); msg.textContent = 'BibTeX kopiert.'; }
    catch (e) { window.prompt('BibTeX:', bib); }
  });
  document.getElementById('risBtn').addEventListener('click', () => {
    const ris = ['TY  - ELEC', 'TI  - ' + title, 'UR  - ' + url, 'Y2  - ' + iso.replace(/-/g, '/'), 'N1  - ' + note, 'LA  - de', 'ER  - ', ''].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ris], {type: 'application/x-research-info-systems;charset=utf-8'}));
    a.download = 'zeitreise-schweiz.ris';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    msg.textContent = 'RIS-Datei gespeichert.';
  });
})();
