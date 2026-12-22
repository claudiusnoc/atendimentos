// Teste de atualização do Tempest Vision com banco SIMULADO em memória.
//
//   node tests/upgrade-sim/server.mjs            (porta 4311)
//   abrir http://127.0.0.1:4311/__test/ no navegador; o resultado aparece na página.
//
// "old" = o que está no ar (git archive do commit base, sem trocar de branch).
// "new" = cópia da pasta de trabalho no momento em que o servidor sobe.
// Nada sai da máquina: o supabase-js é trocado por um dublê, a URL/chave são falsas
// e a CSP (connect-src 'self') bloqueia qualquer chamada externa.
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '..', '..');
const base = process.env.SIM_BASE || '5043e20';
const port = Number(process.env.SIM_PORT || 4311);

const work = mkdtempSync(join(tmpdir(), 'tempest-upgrade-'));
const builds = { old: join(work, 'old'), new: join(work, 'new') };
mkdirSync(builds.old);
mkdirSync(builds.new);
execFileSync('git', ['-C', root, 'archive', '--format=tar', '-o', join(work, 'old.tar'), base]);
execFileSync('tar', ['-xf', 'old.tar', '-C', 'old'], { cwd: work });
const wanted = name => /\.(html|js|css)$/.test(name) || name === 'public';
for (const name of (await import('node:fs')).readdirSync(root)) {
  if (wanted(name)) cpSync(join(root, name), join(builds.new, name), { recursive: true });
}
// SIM_PROPOSTA=1: aplica a proposta de recuperar rascunhos SÓ na cópia temporária (ver ../recuperar-rascunhos).
const proposal = process.env.SIM_PROPOSTA === '1';
if (proposal) {
  cpSync(join(here, '..', 'recuperar-rascunhos', 'draft-recovery.js'), join(builds.new, 'draft-recovery.js'));
  const patch = (name, anchor, replacement) => {
    const file = join(builds.new, name);
    const text = readFileSync(file, 'utf8');
    if (text.split(anchor).length !== 2) throw new Error(`Ponto de encaixe não encontrado em ${name}: ${anchor}`);
    writeFileSync(file, text.replace(anchor, replacement));
  };
  patch('index.html', '<script src="/app.js', '<script src="/draft-recovery.js"></script>\n    <script src="/app.js');
  const readLine = "try { pendingChanges = new Map(JSON.parse(localStorage.getItem(draftKey()) || '[]')); } catch { pendingChanges = new Map(); }";
  patch('app.js', readLine, `${readLine}\n      window.draftRecovery?.hold(draftKey(), navigator.locks);`);
  patch('app.js', 'if (pendingChanges.size) saveCloudRows();', `if (pendingChanges.size) saveCloudRows();
        window.draftRecovery?.offer({
          storage: localStorage, locks: navigator.locks, doc: document,
          prefix: () => \`\${reportCacheKey()}.\${cloudUser?.id}.\`, ownKey: draftKey,
          remote: () => [...cloudBaseline.values()], pending: () => pendingChanges, persist: persistDraft,
          done: () => { acceptCloudRows([...cloudBaseline.values()]); saveCloudRows(); },
        });`);
}
process.on('SIGINT', () => { rmSync(work, { recursive: true, force: true }); process.exit(0); });

const hash = file => existsSync(file) ? createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 12) : null;
const manifest = {
  base,
  proposal,
  files: Object.fromEntries(['app.js', 'cloud-sync.js', 'mobile-report.js', 'cell-options.js', 'index.html']
    .map(name => [name, { old: hash(join(builds.old, name)), new: hash(join(builds.new, name)) }])),
};

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const csp = "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-src 'self'";

function send(response, status, type, body) {
  response.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', 'Content-Security-Policy': csp });
  response.end(body);
}
function inside(directory, relative) {
  const file = normalize(join(directory, relative));
  return file.startsWith(directory + sep) && existsSync(file) && statSync(file).isFile() ? file : null;
}

createServer((request, response) => {
  let path;
  try { path = decodeURIComponent(new URL(request.url, 'http://x').pathname); } catch { return send(response, 400, 'text/plain', 'bad'); }
  if (path === '/__test/manifest.json') return send(response, 200, 'application/json', JSON.stringify(manifest));
  if (path.startsWith('/__test/')) {
    const file = inside(resolve(here), path.slice('/__test/'.length) || 'runner.html');
    return file ? send(response, 200, types[extname(file)] || 'text/plain', readFileSync(file)) : send(response, 404, 'text/plain', 'not found');
  }
  if (path === '/sw.js' || path.startsWith('/api/')) return send(response, 404, 'text/plain', 'off in simulation');
  const match = path.match(/^\/__v\/(old|new)(\/.*)?$/);
  const version = match ? match[1] : 'new';
  let relative = (match ? match[2] || '/' : path).replace(/^\//, '') || 'index.html';
  if (relative === 'public/supabase.js') return send(response, 200, 'text/javascript', readFileSync(join(here, 'fake-supabase.js')));
  const file = inside(builds[version], relative);
  if (!file) return send(response, 404, 'text/plain', 'not found');
  let body = readFileSync(file);
  if (relative === 'index.html') {
    body = body.toString('utf8')
      .replace(/(src|href)="\//g, `$1="/__v/${version}/`)
      .replace('"serviceWorker" in navigator', 'false');
  } else if (relative === 'supabase-config.js') {
    body = body.toString('utf8')
      .replace(/https:\/\/[a-z0-9]+\.supabase\.co/g, 'https://simulado.invalid')
      .replace(/(sb_publishable_|eyJ)[A-Za-z0-9._-]+/g, 'chave-simulada');
  }
  send(response, 200, types[extname(file)] || 'application/octet-stream', body);
}).listen(port, '127.0.0.1', () => console.log(`Simulação em http://127.0.0.1:${port}/__test/  (base ${base}; cópia em ${work})`));
