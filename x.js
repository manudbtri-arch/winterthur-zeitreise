
{
  /* Kontaktadresse hier eintragen, dann wird der Knopf zum E-Mail-Link */
  const CONTACT = '';
  const btn = document.getElementById('contactBtn');
  if (CONTACT) btn.href = 'mailto:' + CONTACT + '?subject=' + encodeURIComponent('Pilotprojekt Zeitreise Schweiz');
  else btn.addEventListener('click', e => { e.preventDefault(); document.getElementById('contactNote').hidden = false; });

  /* Infoblatt: Druckansicht nennt oben die Adresse der Seite (als Text) */
  const pu = document.getElementById('printUrl');
  pu.textContent = 'Online ausprobieren: ' + location.origin + location.pathname.replace(/index\.html$/, '');
  document.getElementById('printBtn').addEventListener('click', () => window.print());

  /* Spiel erst auf Klick laden: die Seite bleibt schnell */
  const poster = document.getElementById('poster');
  poster.addEventListener('click', () => {
    const f = document.createElement('iframe');
    f.src = 'flug-3d.html?embed=1&lon=7.5930&lat=47.5545&h=600&hdg=330&pitch=-30&year=1900&stories=basel&ort=Basel&t=' + Date.now();   /* passende Ansicht zum Vorschaubild */
    f.title = 'Zeitreise Schweiz – 3D-Flug';
    f.allow = 'fullscreen; geolocation';
    f.setAttribute('allowfullscreen', '');
    poster.replaceWith(f);
    f.focus();
  });
}
