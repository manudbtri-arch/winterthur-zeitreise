// Einmalig auf dem eigenen Computer ausführen, um den Refresh-Token für den YouTube-Upload zu erhalten.
// Aufruf: node tools/youtube-token.mjs <CLIENT_ID> <CLIENT_SECRET>
// Öffnet eine Anmeldeseite von Google; nach der Freigabe erscheint hier der Refresh-Token. Er gehört als Secret
// YT_REFRESH_TOKEN in GitHub (Settings → Secrets and variables → Actions) und darf sonst nirgends abgelegt werden.
import http from 'node:http';

const [id, secret] = process.argv.slice(2);
if (!id || !secret) { console.error('Aufruf: node tools/youtube-token.mjs <CLIENT_ID> <CLIENT_SECRET>'); process.exit(2); }
const PORT = 8765, redirect = `http://127.0.0.1:${PORT}`;
const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
  client_id: id, redirect_uri: redirect, response_type: 'code', access_type: 'offline', prompt: 'consent',
  scope: 'https://www.googleapis.com/auth/youtube.upload'
});
console.log('Diese Adresse im Browser öffnen und mit dem Google-Konto des YouTube-Kanals anmelden:\n\n' + url + '\n');
const srv = http.createServer(async (req, res) => {
  const code = new URL(req.url, redirect).searchParams.get('code');
  if (!code) { res.end('Kein Code erhalten.'); return; }
  const tok = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: id, client_secret: secret, redirect_uri: redirect, grant_type: 'authorization_code' })
  }).then(r => r.json());
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  if (tok.refresh_token) {
    res.end('Fertig. Das Fenster kann geschlossen werden; der Token steht im Terminal.');
    console.log('Refresh-Token (als Secret YT_REFRESH_TOKEN in GitHub eintragen):\n\n' + tok.refresh_token + '\n');
  } else { res.end('Kein Refresh-Token erhalten – siehe Terminal.'); console.error(tok); }
  srv.close();
});
srv.listen(PORT, '127.0.0.1');
