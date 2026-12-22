// Página real do projeto com banco simulado (sim.js), só para os testes de exportação.
//   node tests/exportar/server.mjs   (EXPORT_PORT, padrão 4322)
// Nada sai da máquina: supabase-js é um dublê, a chave é falsa e a CSP só aceita 'self'.
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '..', '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff': 'font/woff', '.woff2': 'font/woff2' };
const csp = "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self'";

export function start(port) {
  const server = createServer((request, response) => {
    const send = (status, type, body) => { response.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', 'Content-Security-Policy': csp }); response.end(body); };
    const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
    if (path === '/__sim.js') return send(200, 'text/javascript', readFileSync(join(here, 'sim.js')));
    if (path === '/public/supabase.js') return send(200, 'text/javascript', readFileSync(join(here, '..', 'upgrade-sim', 'fake-supabase.js')));
    const name = ['/', '/claro', '/claro/'].includes(path) ? 'index.html' : path.slice(1);
    const file = normalize(join(root, name));
    if (path === '/sw.js' || !file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) return send(404, 'text/plain', 'não encontrado');
    let body = readFileSync(file);
    if (name === 'index.html') body = body.toString('utf8').replace('<head>', '<head><script src="/__sim.js"></script>').replace('"serviceWorker" in navigator', 'false');
    if (name === 'supabase-config.js') body = body.toString('utf8').replace(/https:\/\/[a-z0-9]+\.supabase\.co/g, 'https://simulado.invalid').replace(/(sb_publishable_|eyJ)[A-Za-z0-9._-]+/g, 'chave-simulada');
    if (name === 'app.js') { let n = 0; body = body.toString('utf8').replace(/\{ value: "[^"]+", label: "[^"]+"/g, () => `{ value: "SUPERVISOR ${++n}", label: "Supervisor ${n}"`); }
    send(200, types[extname(file)] || 'application/octet-stream', body);
  });
  return new Promise(done => server.listen(port, '127.0.0.1', () => done(server)));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.EXPORT_PORT || 4322);
  await start(port);
  console.log(`http://127.0.0.1:${port}/  e  /claro`);
}
