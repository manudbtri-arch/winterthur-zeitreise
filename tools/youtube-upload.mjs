// Video auf YouTube hochladen (YouTube Data API v3, fortsetzbarer Upload).
// Aufruf: node tools/youtube-upload.mjs <video.mp4> <video.json> <private|unlisted|public>
// Zugang über Umgebungsvariablen (in GitHub als Secrets): YT_CLIENT_ID, YT_CLIENT_SECRET, YT_REFRESH_TOKEN.
// Einrichtung: YOUTUBE.md. Fehlt der Zugang, wird nichts hochgeladen (kein Fehler).
import fs from 'node:fs';

const [file, metaFile, privacy = 'private'] = process.argv.slice(2);
const { YT_CLIENT_ID: id, YT_CLIENT_SECRET: secret, YT_REFRESH_TOKEN: refresh } = process.env;
if (!id || !secret || !refresh) { console.log('::warning::YouTube-Zugang fehlt (Secrets YT_CLIENT_ID, YT_CLIENT_SECRET, YT_REFRESH_TOKEN) – nichts hochgeladen. Siehe YOUTUBE.md.'); process.exit(0); }
if (!['private', 'unlisted', 'public'].includes(privacy)) { console.error('Sichtbarkeit: private, unlisted oder public'); process.exit(2); }
const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
const data = fs.readFileSync(file);

const tok = await fetch('https://oauth2.googleapis.com/token', {
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ client_id: id, client_secret: secret, refresh_token: refresh, grant_type: 'refresh_token' })
}).then(r => r.json());
if (!tok.access_token) { console.error('Anmeldung bei Google fehlgeschlagen:', tok.error, tok.error_description || ''); process.exit(1); }

const body = {
  snippet: { title: meta.title, description: meta.description, tags: meta.tags, categoryId: '27', defaultLanguage: 'de', defaultAudioLanguage: 'zxx' },
  status: { privacyStatus: privacy, selfDeclaredMadeForKids: false, embeddable: true }
};
const init = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + tok.access_token, 'Content-Type': 'application/json; charset=UTF-8',
    'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': String(data.length) },
  body: JSON.stringify(body)
});
const loc = init.headers.get('location');
if (!init.ok || !loc) { console.error('Upload nicht gestartet:', init.status, await init.text()); process.exit(1); }
const up = await fetch(loc, { method: 'PUT', headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(data.length) }, body: data });
const res = await up.json().catch(() => ({}));
if (!up.ok || !res.id) { console.error('Upload fehlgeschlagen:', up.status, JSON.stringify(res).slice(0, 500)); process.exit(1); }
const st = res.status && res.status.privacyStatus;
console.log(`Hochgeladen: https://youtu.be/${res.id} (Sichtbarkeit: ${st})`);
if (st !== privacy) console.log(`::warning::YouTube hat die Sichtbarkeit auf «${st}» gesetzt statt «${privacy}». Bei ungeprüften API-Projekten bleiben Uploads privat, bis Google das Projekt geprüft hat (siehe YOUTUBE.md).`);
fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY || '/dev/null', `- ${meta.title}: https://youtu.be/${res.id} (${st})\n`);
