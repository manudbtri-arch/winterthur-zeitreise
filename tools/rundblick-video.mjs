// Rundblick-Video für einen Ort erzeugen: öffnet den 3D-Flug mit echtem Cesium (Software-Grafik), lässt den Rundblick
// 1880 bis heute Bild für Bild rendern und setzt die Bilder mit ffmpeg zu einem MP4 zusammen.
// Aufruf: node tools/rundblick-video.mjs <ort-id> <quer|hoch|360> [ausgabeordner]
// 360: Rundumbild 3840×1920 (Kamera steht über dem Ort); mit SPATIAL_MEDIA=<Pfad zu google/spatial-media> werden die
// 360°-Angaben eingefügt, damit YouTube das Video als 360° erkennt.
import { chromium } from 'playwright';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [id, fmt = 'quer', outDir = 'video-out'] = process.argv.slice(2);
const ORTE = JSON.parse(fs.readFileSync(new URL('./video-orte.json', import.meta.url)));
const ort = ORTE.find(o => o.id === id);
if (!ort || !['quer', 'hoch', '360'].includes(fmt)) { console.error('Aufruf: node tools/rundblick-video.mjs <' + ORTE.map(o => o.id).join('|') + '> <quer|hoch|360>'); process.exit(2); }
const SITE = process.env.SITE || 'https://manudbtri-arch.github.io/winterthur-zeitreise/';
/* wait: wie oft je Bild auf fehlende Kacheln gewartet wird (je 150 ms + neues Rendern); mehr = schärfer, aber langsamer */
const OPT = fmt === '360' ? { fps: 4, scale: 2, face: 1024, width360: 3840, height360: 120, wait: 1 } : { fps: 24, scale: 1, wait: 2 };
OPT.site = SITE;
const VIEW = fmt === '360' ? { width: 1024, height: 1024 } : fmt === 'hoch' ? { width: 720, height: 1280 } : { width: 1280, height: 720 };
const base = `${ort.id}-rundblick-${fmt === '360' ? '360-vr' : fmt === 'hoch' ? '9x16' : '16x9'}`;
const frameDir = path.join(outDir, base + '-bilder');
fs.rmSync(frameDir, { recursive: true, force: true });
fs.mkdirSync(frameDir, { recursive: true });

const srv = spawn('python3', ['-m', 'http.server', '8080'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: VIEW, deviceScaleFactor: 1 });
page.on('pageerror', e => console.log('Seitenfehler:', String(e.message).slice(0, 300)));
let n = 0;
const t0 = Date.now();
await page.exposeFunction('__zrFrame', (data, i) => {
  fs.writeFileSync(path.join(frameDir, String(i).padStart(5, '0') + '.jpg'), Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'));
  if (++n % 25 === 0) console.log(`${n} Bilder, ${Math.round((Date.now() - t0) / 60000)} min`);
});
await page.addInitScript(() => { try { localStorage.setItem('zr-hint-walk', '1'); localStorage.setItem('zr-hint-fly', '1'); } catch (e) {} });
await page.goto(`http://localhost:8080/flug-3d.html?${ort.q}&ort=${encodeURIComponent(ort.name)}`, { waitUntil: 'load', timeout: 180000 });
/* warten, bis Gelände und erste Häuser geladen sind */
for (let i = 0; i < 240; i++) {
  await page.waitForTimeout(1000);
  const ready = await page.evaluate(() => typeof window.__zrReady === 'function' && window.__zrReady()).catch(() => false);
  const hud = await page.textContent('#hud').catch(() => '');
  if (i > 30 && ready && !/lädt|Lädt/.test(hud)) break;
}
await page.waitForTimeout(5000);
console.log(`Start: ${ort.name}, ${fmt}`);
const res = await page.evaluate(([f, o]) => window.__zrRender(f, o), [fmt, OPT]);
await browser.close();
srv.kill();
if (!res || !res.ok || !n) { console.error('Rendern fehlgeschlagen', res); process.exit(1); }
console.log(`${n} Bilder in ${Math.round((Date.now() - t0) / 60000)} min`);

/* Bilder → MP4 (H.264); niedrige Bildrate des 360°-Videos auf 30 Bilder/s auffüllen */
const mp4 = path.join(outDir, base + '.mp4'), raw = fmt === '360' ? path.join(outDir, base + '-ohne-360-angaben.mp4') : mp4;
const ff = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(res.fps), '-i', path.join(frameDir, '%05d.jpg'),
  '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-movflags', '+faststart', raw], { stdio: 'inherit' });
if (ff.status !== 0) process.exit(1);
if (fmt === '360') {
  const sm = process.env.SPATIAL_MEDIA;
  const r = sm ? spawnSync('python3', [path.join(sm, 'spatialmedia'), '-i', raw, mp4], { stdio: 'inherit' }) : { status: 1 };
  if (r.status !== 0 || !fs.existsSync(mp4)) { console.log('Hinweis: 360°-Angaben nicht eingefügt; Datei bleibt ohne Angaben.'); fs.renameSync(raw, mp4); }
  else fs.rmSync(raw);
}
/* Vorschau: 8 Bilder gleichmässig über das Video verteilt, als ein Bild (4 × 2) */
const all = fs.readdirSync(frameDir).filter(f => f.endsWith('.jpg')).sort();
const pick = Array.from({ length: 8 }, (_, k) => path.join(frameDir, all[Math.min(all.length - 1, Math.round(k * (all.length - 1) / 7))]));
const tw = fmt === 'hoch' ? 270 : fmt === '360' ? 640 : 480;
spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...pick.flatMap(f => ['-i', f]),
  '-filter_complex', pick.map((_, k) => `[${k}:v]scale=${tw}:-2[v${k}]`).join(';') + ';' + pick.map((_, k) => `[v${k}]`).join('') + 'xstack=inputs=8:layout=0_0|w0_0|w0+w1_0|w0+w1+w2_0|0_h0|w0_h0|w0+w1_h0|w0+w1+w2_h0',
  '-q:v', '3', path.join(outDir, base + '-vorschau.jpg')], { stdio: 'inherit' });
fs.rmSync(frameDir, { recursive: true, force: true });

/* Titel und Beschreibung für YouTube (mit Quellen) */
const link = String(res.link).replace(/^http:\/\/localhost:8080\//, SITE);
const today = new Date().toISOString().slice(0, 10);
const art = fmt === '360' ? '360°-Rundblick (VR)' : 'Rundblick';
const meta = {
  datei: path.basename(mp4), ort: ort.name, format: fmt,
  title: `${ort.name} 1880 bis heute – ${art} | Zeitreise Schweiz`.slice(0, 100),
  description: [
    `${ort.name} von 1880 bis ${res.bis}: ${fmt === '360' ? 'Rundumblick über dem Ort – schau dich mit Maus, Finger oder VR-Brille um.' : 'Die Kamera kreist einmal um den Ort.'} Die Häuser erscheinen im Jahr ihres Baujahrs.`,
    '',
    '• Bis 1949: Siegfriedkarte der jeweiligen Ausgabe; abgerissene Häuser aus der Karte rekonstruiert, Höhe geschätzt.',
    '• Ab 1950: nur Gebäude, die heute noch stehen, im Jahr ihres Baujahrs auf dem heutigen Luftbild; seither abgerissene Gebäude fehlen.',
    '• Zum Schluss: der heutige Stand mit allen 3D-Gebäuden.',
    '',
    `Selbst erkunden: ${link}`,
    `Methodik und Grenzen: ${SITE}methodik.html`,
    '',
    `Daten: © swisstopo (Siegfriedkarte, SWISSIMAGE, swissBUILDINGS3D, Geländemodell); Bundesamt für Statistik, Eidg. Gebäude- und Wohnungsregister (GWR). Abgerufen am ${today}.`,
    'Automatisch erstellt mit Zeitreise Schweiz.',
    fmt === 'hoch' ? '\n#Shorts #Zeitreise #Schweiz' : '#Zeitreise #Schweiz #Ortsgeschichte'
  ].join('\n'),
  tags: ['Zeitreise Schweiz', ort.name, 'Siegfriedkarte', 'Ortsgeschichte', 'swisstopo', '3D', fmt === '360' ? '360°' : 'Rundblick'],
  link, erstellt: today
};
fs.writeFileSync(path.join(outDir, base + '.json'), JSON.stringify(meta, null, 1));
console.log(JSON.stringify(meta, null, 1));
