import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT) || 4173;
const USE_SUPABASE = process.argv.includes('--supabase');

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cache-Control': 'no-store',
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const BLOCKED_TOP_SEGMENTS = new Set([
  '.git',
  '.github',
  '.vercel',
  'node_modules',
  'scripts',
  'src',
  'supabase',
  'dist',
  'components',
  'lib',
]);

const BLOCKED_FILES = new Set([
  '.env',
  '.env.local',
  '.gitignore',
  '.vercelignore',
  'dev-server.mjs',
  'dev-data.json',
  'server.py',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'vercel.json',
  'components.json',
  'README.md',
]);

const DEMO_TIMESTAMP = '2026-12-17T12:00:00.000Z';

// Massa realista de demonstração cobrindo todas as prioridades e todos os status.
const DEMO_REPORTS = {
  METRO: [
    {
      id: '10000000-0000-4000-8000-000000000101',
      ordem: 1,
      region: 'METRO',
      site: 'MGABT01',
      priority: 'NÍVEL 0',
      quantity: '14',
      technician: 'SIDNEY',
      base: 'DIV',
      failure: 'FALHA DE AC',
      status: 'GMG ACOPLADO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '10000000-0000-4000-8000-000000000102',
      ordem: 2,
      region: 'METRO',
      site: 'MGCLF01',
      priority: 'NÍVEL 1',
      quantity: '9',
      technician: 'ROBERTO',
      base: 'CLF',
      failure: 'BATERIA EM DESCARGA',
      status: 'EM DESLOCAMENTO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '10000000-0000-4000-8000-000000000103',
      ordem: 3,
      region: 'METRO',
      site: 'MGACA01',
      priority: 'NÍVEL 2',
      quantity: '6',
      technician: 'LAERCIO',
      base: 'PNV',
      failure: 'FALHA NO GMG',
      status: 'ACIONADO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '10000000-0000-4000-8000-000000000104',
      ordem: 4,
      region: 'METRO',
      site: 'MGCAE01',
      priority: 'NÍVEL 3',
      quantity: '4',
      technician: 'CRISTOVAM',
      base: 'ITB',
      failure: 'FALHA DE DISJUNTOR',
      status: 'MONITORANDO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '10000000-0000-4000-8000-000000000105',
      ordem: 5,
      region: 'METRO',
      site: 'MGBLD01',
      priority: 'NÍVEL 4',
      quantity: '2',
      technician: 'JULIANO',
      base: 'SLG',
      failure: 'ALTA TEMPERATURA',
      status: 'INDISP. TÉCNICA',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '10000000-0000-4000-8000-000000000106',
      ordem: 6,
      region: 'METRO',
      site: 'MGARC01',
      priority: 'NÍVEL 5',
      quantity: '1',
      technician: 'CLEYTON',
      base: 'LGP',
      failure: 'BAIXO NÍVEL COMBUSTÍVEL',
      status: 'SEM ACESSO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '10000000-0000-4000-8000-000000000107',
      ordem: 7,
      region: 'METRO',
      site: 'MGBRC01',
      priority: 'EM IMPLANTAÇÃO',
      quantity: '0',
      technician: 'WASHINGTON',
      base: 'JML',
      failure: 'FALHA INVERSOR',
      status: 'MONITORANDO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '10000000-0000-4000-8000-000000000108',
      ordem: 8,
      region: 'METRO',
      site: 'MGCMD01',
      priority: 'NÍVEL 1',
      quantity: '7',
      technician: 'TAUÃ',
      base: 'SER',
      failure: 'GMG OPERANDO',
      status: 'GMG ACOPLADO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
  ],
  BH: [
    {
      id: '20000000-0000-4000-8000-000000000201',
      ordem: 1,
      region: 'BH',
      site: 'MGBEL01',
      priority: 'NÍVEL 0',
      quantity: '18',
      technician: 'DAVIDSON',
      base: 'GBH',
      failure: 'FALHA DE AC',
      status: 'GMG ACOPLADO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '20000000-0000-4000-8000-000000000202',
      ordem: 2,
      region: 'BH',
      site: 'MGBET01',
      priority: 'NÍVEL 1',
      quantity: '11',
      technician: 'LUIZ',
      base: 'GBH',
      failure: 'BATERIA EM DESCARGA',
      status: 'EM DESLOCAMENTO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '20000000-0000-4000-8000-000000000203',
      ordem: 3,
      region: 'BH',
      site: 'MGCEN01',
      priority: 'NÍVEL 2',
      quantity: '7',
      technician: 'CARLOS',
      base: 'GBH',
      failure: 'ALTA TEMPERATURA',
      status: 'ACIONADO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '20000000-0000-4000-8000-000000000204',
      ordem: 4,
      region: 'BH',
      site: 'MGBRT01',
      priority: 'NÍVEL 3',
      quantity: '5',
      technician: 'ALEXSSON',
      base: 'GBH',
      failure: 'FALHA DE DISJUNTOR',
      status: 'MONITORANDO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '20000000-0000-4000-8000-000000000205',
      ordem: 5,
      region: 'BH',
      site: 'MGCJA02',
      priority: 'NÍVEL 4',
      quantity: '3',
      technician: 'EDUARDO',
      base: 'GBH',
      failure: 'INOPERANTE',
      status: 'INDISP. TÉCNICA',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '20000000-0000-4000-8000-000000000206',
      ordem: 6,
      region: 'BH',
      site: 'MGBAR01',
      priority: 'NÍVEL 5',
      quantity: '1',
      technician: 'THIAGO',
      base: 'GBH',
      failure: 'RET URGENTE',
      status: 'SEM ACESSO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
  ],
};

const EXTRA_DEMO_SITES = [
  { site: 'MGBDP01', priority: 'NÍVEL 2', quantity: '5', base: 'DIV', region: 'METRO' },
  { site: 'MGCLF02', priority: 'NÍVEL 3', quantity: '3', base: 'CLF', region: 'METRO' },
  { site: 'MGACA02', priority: 'NÍVEL 4', quantity: '2', base: 'PNV', region: 'METRO' },
  { site: 'MGCAE02', priority: 'NÍVEL 1', quantity: '8', base: 'ITB', region: 'METRO' },
  { site: 'MGBLD02', priority: 'NÍVEL 5', quantity: '1', base: 'SLG', region: 'METRO' },
  { site: 'MGARC02', priority: 'EM IMPLANTAÇÃO', quantity: '0', base: 'LGP', region: 'METRO' },
  { site: 'MGBEL02', priority: 'NÍVEL 1', quantity: '10', base: 'GBH', region: 'BH' },
  { site: 'MGBET02', priority: 'NÍVEL 2', quantity: '6', base: 'GBH', region: 'BH' },
  { site: 'MGCEN02', priority: 'NÍVEL 3', quantity: '4', base: 'GBH', region: 'BH' },
  { site: 'MGBRM01', priority: 'EM IMPLANTAÇÃO', quantity: '0', base: 'GBH', region: 'BH' },
];

function buildDemoSiteCatalog() {
  const catalog = new Map();
  const addSite = ({ site, priority, quantity, base, region }) => {
    const code = normalizeSite(site);
    if (!code || catalog.has(code)) return;
    const cluster = region === 'BH' ? 'BH' : 'METROPOLITANO';
    catalog.set(code, {
      site: code,
      priority,
      quantity,
      base,
      dados: {
        'Base Técnica': base,
        'Cluster EQS': cluster,
      },
    });
  };
  for (const row of [...DEMO_REPORTS.METRO, ...DEMO_REPORTS.BH, ...EXTRA_DEMO_SITES]) {
    addSite(row);
  }
  return catalog;
}

const DEMO_SITES = buildDemoSiteCatalog();

function normalizeSite(value) {
  return String(value || '').toUpperCase().replace(/\s+/g, '');
}

async function readSupabaseOptionsBlock() {
  const configPath = path.join(ROOT_DIR, 'supabase-config.js');
  const source = await readFile(configPath, 'utf8');
  const markerIndex = source.indexOf('window.ATENDIMENTOS_OPTIONS');
  if (markerIndex < 0) {
    throw new Error('Bloco window.ATENDIMENTOS_OPTIONS não encontrado em supabase-config.js.');
  }
  const optionsCode = source.slice(markerIndex).trim();
  const sandbox = { window: {} };
  vm.runInNewContext(optionsCode, sandbox, { timeout: 500 });
  const options = sandbox.window.ATENDIMENTOS_OPTIONS;
  if (!options || typeof options !== 'object') {
    throw new Error('Não foi possível interpretar window.ATENDIMENTOS_OPTIONS.');
  }
  return { optionsCode, options };
}

function sendResponse(res, statusCode, headers, body, method) {
  const buffer = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8');
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    ...headers,
    'Content-Length': String(buffer.length),
  });
  if (method === 'HEAD') {
    res.end();
    return;
  }
  res.end(buffer);
}

function sendJson(res, statusCode, payload, method) {
  sendResponse(
    res,
    statusCode,
    { 'Content-Type': 'application/json; charset=utf-8' },
    JSON.stringify(payload),
    method,
  );
}

function resolveSafeStaticPath(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const cleanPath = decoded.replace(/^\/+/, '');
  if (!cleanPath) return path.join(ROOT_DIR, 'index.html');
  const segments = cleanPath.split('/').filter(Boolean);
  if (!segments.length) return path.join(ROOT_DIR, 'index.html');
  if (segments.some((segment) => segment === '.' || segment === '..' || segment.startsWith('.env'))) {
    return null;
  }
  if (BLOCKED_TOP_SEGMENTS.has(segments[0])) return null;
  if (segments.length === 1 && BLOCKED_FILES.has(segments[0])) return null;

  const candidate = path.resolve(ROOT_DIR, cleanPath);
  if (candidate !== ROOT_DIR && !candidate.startsWith(`${ROOT_DIR}${path.sep}`)) {
    return null;
  }
  return candidate;
}

async function tryServeFile(res, filePath, method) {
  try {
    const info = await stat(filePath);
    if (!info.isFile()) return false;
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const content = await readFile(filePath);
    sendResponse(res, 200, { 'Content-Type': contentType }, content, method);
    return true;
  } catch {
    return false;
  }
}

async function handleRequest(req, res) {
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    sendJson(res, 405, { error: 'Método não permitido no servidor local de demonstração.' }, method);
    return;
  }

  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const pathname = url.pathname;

  // Intercepta /supabase-config.js (e /claro/supabase-config.js) no modo demo padrão
  // para garantir ZERO chamadas ao Supabase de produção.
  if (!USE_SUPABASE && (pathname === '/supabase-config.js' || pathname === '/claro/supabase-config.js')) {
    const { optionsCode } = await readSupabaseOptionsBlock();
    const script = [
      '// Modo de demonstração local: chamadas ao Supabase de produção estão desativadas.',
      'window.ATENDIMENTOS_SUPABASE = null;',
      'window.ATENDIMENTOS_LOCAL_DEMO = true;',
      '',
      optionsCode,
      '',
    ].join('\n');
    sendResponse(res, 200, { 'Content-Type': 'application/javascript; charset=utf-8' }, script, method);
    return;
  }

  // Endpoints de API locais consumidos por app.js
  if (pathname === '/api/health') {
    sendJson(
      res,
      200,
      {
        source: USE_SUPABASE ? 'Supabase (local)' : 'Demo Local',
        reportSourceAvailable: true,
        mode: USE_SUPABASE ? 'supabase' : 'demo',
      },
      method,
    );
    return;
  }

  if (pathname === '/api/options') {
    const { options } = await readSupabaseOptionsBlock();
    sendJson(res, 200, options, method);
    return;
  }

  if (pathname === '/api/report') {
    const region = url.searchParams.get('region')?.toUpperCase() === 'BH' ? 'BH' : 'METRO';
    sendJson(res, 200, { region, rows: DEMO_REPORTS[region] }, method);
    return;
  }

  if (pathname === '/api/sites') {
    const query = normalizeSite(url.searchParams.get('q'));
    const items = query
      ? [...DEMO_SITES.keys()].filter((code) => code.includes(query)).sort().slice(0, 16)
      : [];
    sendJson(res, 200, { items }, method);
    return;
  }

  if (pathname.startsWith('/api/sites/')) {
    let rawCode = '';
    try {
      rawCode = decodeURIComponent(pathname.slice('/api/sites/'.length));
    } catch {
      sendJson(res, 400, { message: 'Código de estação inválido.' }, method);
      return;
    }
    const site = DEMO_SITES.get(normalizeSite(rawCode));
    if (!site) {
      sendJson(res, 404, { message: 'Estação não localizada na Tipologia.' }, method);
      return;
    }
    sendJson(res, 200, site, method);
    return;
  }

  // Rotas de página: / (Supervisor) e /claro ou /claro/* (Cliente Claro somente leitura)
  if (pathname === '/' || pathname === '/index.html' || pathname === '/claro' || pathname === '/claro/') {
    const served = await tryServeFile(res, path.join(ROOT_DIR, 'index.html'), method);
    if (!served) sendJson(res, 404, { error: 'index.html não encontrado.' }, method);
    return;
  }

  if (pathname.startsWith('/claro/')) {
    const subPath = pathname.slice('/claro'.length);
    const assetPath = resolveSafeStaticPath(subPath);
    if (assetPath && (await tryServeFile(res, assetPath, method))) {
      return;
    }
    const served = await tryServeFile(res, path.join(ROOT_DIR, 'index.html'), method);
    if (!served) sendJson(res, 404, { error: 'index.html não encontrado.' }, method);
    return;
  }

  const staticPath = resolveSafeStaticPath(pathname);
  if (staticPath && (await tryServeFile(res, staticPath, method))) {
    return;
  }

  sendJson(res, 404, { error: 'Recurso não encontrado.' }, method);
}

const server = createServer((req, res) => {
  handleRequest(req, res).catch((error) => {
    process.stderr.write(`[dev-server] erro interno: ${error?.message || error}\n`);
    if (!res.headersSent) {
      sendJson(res, 500, { error: 'Erro interno no servidor local.' }, (req.method || 'GET').toUpperCase());
    }
  });
});

server.listen(PORT, HOST, () => {
  const modeLabel = USE_SUPABASE ? 'SUPABASE (--supabase)' : 'DEMO LOCAL (sem chamadas ao Supabase de produção)';
  process.stdout.write(`Tempest Vision dev-server ativo em http://${HOST}:${PORT}\n`);
  process.stdout.write(`  Supervisor: http://${HOST}:${PORT}/\n`);
  process.stdout.write(`  Claro (RO): http://${HOST}:${PORT}/claro\n`);
  process.stdout.write(`  Modo:       ${modeLabel}\n`);
});

const shutdown = () => {
  server.close(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
