import { createServer } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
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
  'tmp',
  'work',
  '__pycache__',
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
  'readme.md',
]);

const ROOT_REAL = await realpath(ROOT_DIR);

// O Windows aceita várias grafias para o mesmo arquivo (maiúsculas, nome curto 8.3,
// barra invertida, "::$DATA"). Por isso o bloqueio vale para o caminho real no disco.
function isPublicFile(realFilePath) {
  const relative = path.relative(ROOT_REAL, realFilePath);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return false;
  const segments = relative.toLowerCase().split(path.sep);
  if (segments.some((segment) => segment.startsWith('.'))) return false;
  if (BLOCKED_TOP_SEGMENTS.has(segments[0])) return false;
  if (segments.some((segment) => segment.startsWith('dev-data'))) return false;
  return !(segments.length === 1 && BLOCKED_FILES.has(segments[0]));
}

const VALID_REGIONS = ['BH', 'METRO', 'OESTE', 'NORTE/LESTE', 'SUL', 'ZONA DA MATA'];

const REGION_DEFAULT_CLUSTER = {
  BH: 'BH',
  METRO: 'METROPOLITANO',
  OESTE: 'OESTE',
  'NORTE/LESTE': 'NORTE',
  SUL: 'SUL',
  'ZONA DA MATA': 'ZONA DA MATA',
};

const DEMO_SITE_CLUSTERS = {
  MGGVD01: 'LESTE',
  MGMNH05: 'LESTE',
  MGALM01: 'LESTE',
  MGCAP01: 'LESTE',
  MGCFB03: 'LESTE',
  CTJODY: 'LESTE',
  MGMCL08: 'NORTE',
  MGJNB02: 'NORTE',
  MGMCL11: 'NORTE',
  MGPTH80: 'NORTE',
  MGBOC01: 'NORTE',
};

const DEMO_TIMESTAMP = '2026-12-22T12:00:00.000Z';

// Massa realista de demonstração cobrindo as 6 regionais, prioridades e todos os 11 status operacionais.
const DEMO_REPORTS = {
  METRO: [
    {
      id: '10000000-0000-4000-8000-000000000101',
      ordem: 1,
      region: 'METRO',
      site: 'MGABT01',
      priority: 'NÍVEL 0',
      quantity: '14',
      technician: 'SIDNEY VIGLIONE',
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
      quantity: '22 + GPON',
      technician: 'FERNANDO DE PAULA',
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
      technician: 'LAERCIO DE MOURA',
      base: 'PNV',
      failure: 'FALHA NO GMG',
      status: 'NO SITE',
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
      technician: 'CRISTOVAM GOMES',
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
      technician: 'JULIANO LEITE',
      base: 'SLG',
      failure: 'ALTA TEMPERATURA',
      status: 'AGUARD. CONCESS.',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '10000000-0000-4000-8000-000000000106',
      ordem: 6,
      region: 'METRO',
      site: 'MGARC01',
      priority: 'NÍVEL 5',
      quantity: '4',
      technician: 'ANDERSON DOS REIS',
      base: 'LGP',
      failure: 'BAIXO NÍVEL COMBUSTÍVEL',
      status: 'AGUARD. ACESSO',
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
      technician: 'WASHINGTON RODRIGO',
      base: 'JML',
      failure: 'FALHA INVERSOR',
      status: 'INDISP. TÉCNICA',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '10000000-0000-4000-8000-000000000108',
      ordem: 8,
      region: 'METRO',
      site: 'MGCLF02',
      priority: 'NÍVEL 2',
      quantity: '5',
      technician: 'ROBERTO CESAR',
      base: 'CLF',
      failure: 'RET NÃO URGENTE',
      status: 'AGUARD. APOIO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '10000000-0000-4000-8000-000000000109',
      ordem: 9,
      region: 'METRO',
      site: 'MGCMD01',
      priority: 'NÍVEL 1',
      quantity: '7',
      technician: 'TAUÃ JESUS',
      base: 'SER',
      failure: 'GMG OPERANDO',
      status: 'NORMALIZADO',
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
      quantity: '1 + GPON',
      technician: 'DAVIDSON MAGALHAES',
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
      technician: 'LUIZ FERNANDO',
      base: 'GBH',
      failure: 'BATERIA EM DESCARGA',
      status: 'NO SITE',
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
      technician: 'CARLOS ALBERTO',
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
      technician: 'ALEXSSON PEREIRA',
      base: 'GBH',
      failure: 'FALHA DE DISJUNTOR',
      status: 'AGUARD. CONCESS.',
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
      technician: 'EDUARDO PAULINO',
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
      technician: 'THIAGO JUNIOR',
      base: 'GBH',
      failure: 'RET URGENTE',
      status: 'SEM ACESSO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
  ],
  OESTE: [
    {
      id: '30000000-0000-4000-8000-000000000301',
      ordem: 1,
      region: 'OESTE',
      site: 'MGARG01',
      priority: 'NÍVEL 0',
      quantity: '1 + GPON - ANEL 100G',
      technician: 'JOÃO PEDRO',
      base: 'ULA',
      failure: 'FALHA DE AC',
      status: 'GMG ACOPLADO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '30000000-0000-4000-8000-000000000302',
      ordem: 2,
      region: 'OESTE',
      site: 'MGARX02',
      priority: 'NÍVEL 1',
      quantity: '1 + GPON - ANEL 10 / 100G',
      technician: 'MAYKON EDUARDO',
      base: 'ARX',
      failure: 'BATERIA EM DESCARGA',
      status: 'NO SITE',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '30000000-0000-4000-8000-000000000303',
      ordem: 3,
      region: 'OESTE',
      site: 'MGUNA02',
      priority: 'NÍVEL 2',
      quantity: '15 - 4 Municípios',
      technician: 'KAINA DE PAULA',
      base: 'UNA',
      failure: 'FALHA NO GMG',
      status: 'AGUARD. CONCESS.',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '30000000-0000-4000-8000-000000000304',
      ordem: 4,
      region: 'OESTE',
      site: 'MGURA05',
      priority: 'NÍVEL 3',
      quantity: '1 + GPON + ANEL 10G',
      technician: 'PATRICK MOREIRA',
      base: 'URA',
      failure: 'ALTA TEMPERATURA',
      status: 'AGUARD. APOIO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
  ],
  'NORTE/LESTE': [
    {
      id: '40000000-0000-4000-8000-000000000401',
      ordem: 1,
      region: 'NORTE/LESTE',
      site: 'MGMCL08',
      priority: 'NÍVEL 0',
      quantity: 'GPON',
      technician: 'MOISES LOPES',
      base: 'MCL',
      failure: 'FALHA DE AC',
      status: 'NO SITE',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '40000000-0000-4000-8000-000000000402',
      ordem: 2,
      region: 'NORTE/LESTE',
      site: 'MGGVD01',
      priority: 'NÍVEL 1',
      quantity: '1 + GPON',
      technician: 'KEVIN RODRIGUES',
      base: 'GVD',
      failure: 'FALHA DE DISJUNTOR',
      status: 'EM DESLOCAMENTO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '40000000-0000-4000-8000-000000000403',
      ordem: 3,
      region: 'NORTE/LESTE',
      site: 'MGMNH05',
      priority: 'NÍVEL 2',
      quantity: '1 + GPON',
      technician: 'AYRTON DE FREITAS',
      base: 'MNH',
      failure: 'BAIXO NÍVEL COMBUSTÍVEL',
      status: 'AGUARD. ACESSO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '40000000-0000-4000-8000-000000000404',
      ordem: 4,
      region: 'NORTE/LESTE',
      site: 'MGJNB02',
      priority: 'NÍVEL 3',
      quantity: '15',
      technician: 'REINALDO BATISTA',
      base: 'JNB',
      failure: 'GMG OPERANDO',
      status: 'NORMALIZADO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
  ],
  SUL: [
    {
      id: '50000000-0000-4000-8000-000000000501',
      ordem: 1,
      region: 'SUL',
      site: 'BTVGADTC',
      priority: 'NÍVEL 0',
      quantity: 'HEADEND + GPON',
      technician: 'LUIZ EDUARDO',
      base: 'VAR',
      failure: 'FALHA DE AC',
      status: 'GMG ACOPLADO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '50000000-0000-4000-8000-000000000502',
      ordem: 2,
      region: 'SUL',
      site: 'MGLAV01',
      priority: 'NÍVEL 1',
      quantity: '6 + GPON + LOCALIDADE',
      technician: 'ADENIR NEVES',
      base: 'LAV',
      failure: 'BATERIA EM DESCARGA',
      status: 'AGUARD. CONCESS.',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '50000000-0000-4000-8000-000000000503',
      ordem: 3,
      region: 'SUL',
      site: 'MGPOA02',
      priority: 'NÍVEL 2',
      quantity: '41 + ROTA TX GPON',
      technician: 'ELTON FARIA',
      base: 'POA',
      failure: 'FALHA INVERSOR',
      status: 'AGUARD. APOIO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '50000000-0000-4000-8000-000000000504',
      ordem: 4,
      region: 'SUL',
      site: 'MGADD03',
      priority: 'NÍVEL 5',
      quantity: '1',
      technician: 'RONALDO DA SILVA',
      base: 'PCD',
      failure: 'RET URGENTE',
      status: 'SEM ACESSO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
  ],
  'ZONA DA MATA': [
    {
      id: '60000000-0000-4000-8000-000000000601',
      ordem: 1,
      region: 'ZONA DA MATA',
      site: 'MGBBC02',
      priority: 'NÍVEL 0',
      quantity: 'ESTAÇÃO DIAMANTE + ANEL 10 GIGA',
      technician: 'JUNIO ARAUJO',
      base: 'BBC',
      failure: 'FALHA DE AC',
      status: 'NO SITE',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '60000000-0000-4000-8000-000000000602',
      ordem: 2,
      region: 'ZONA DA MATA',
      site: 'JFAPJK',
      priority: 'NÍVEL 1',
      quantity: '1 + GPON',
      technician: 'LUCAS TAVARES',
      base: 'JZF',
      failure: 'ALTA TEMPERATURA',
      status: 'MONITORANDO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '60000000-0000-4000-8000-000000000603',
      ordem: 3,
      region: 'ZONA DA MATA',
      site: 'MGCRG04',
      priority: 'NÍVEL 2',
      quantity: '1 + GPON',
      technician: 'JOSUE DOS SANTOS',
      base: 'MUR',
      failure: 'FALHA NO GMG',
      status: 'AGUARD. ACESSO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
    {
      id: '60000000-0000-4000-8000-000000000604',
      ordem: 4,
      region: 'ZONA DA MATA',
      site: 'MGUBA04',
      priority: 'NÍVEL 3',
      quantity: '22 + ANEL 10 G + GPON',
      technician: 'DANILO LOPES',
      base: 'UBA',
      failure: 'GMG OPERANDO',
      status: 'NORMALIZADO',
      notes: '',
      updated_at: DEMO_TIMESTAMP,
    },
  ],
};

const EXTRA_DEMO_SITES = [
  // METRO
  { site: 'MGBDP01', priority: 'NÍVEL 2', quantity: '8/Localidade', base: 'DIV', region: 'METRO', cluster: 'METROPOLITANO' },
  { site: 'MGACA02', priority: 'NÍVEL 5', quantity: '1', base: 'PNV', region: 'METRO', cluster: 'METROPOLITANO' },
  { site: 'MGCAE02', priority: 'NÍVEL 4', quantity: '4/Localidade', base: 'ITB', region: 'METRO', cluster: 'METROPOLITANO' },
  { site: 'MGBLD02', priority: 'NÍVEL 5', quantity: '1', base: 'SLG', region: 'METRO', cluster: 'METROPOLITANO' },
  { site: 'MGARC02', priority: 'NÍVEL 5', quantity: '1', base: 'LGP', region: 'METRO', cluster: 'METROPOLITANO' },
  // BH
  { site: 'MGBEL02', priority: 'NÍVEL 5', quantity: '1', base: 'GBH', region: 'BH', cluster: 'BH' },
  { site: 'MGBET02', priority: 'NÍVEL 5', quantity: '1', base: 'GBH', region: 'BH', cluster: 'BH' },
  { site: 'MGCEN02', priority: 'NÍVEL 5', quantity: '1', base: 'GBH', region: 'BH', cluster: 'BH' },
  { site: 'MGBRM01', priority: 'NÍVEL 0', quantity: '7 ANEL 10G + LOCALIDADE', base: 'GBH', region: 'BH', cluster: 'BH' },
  // OESTE
  { site: 'MGIUA02', priority: 'NÍVEL 0', quantity: '1 + GPON 100G', base: 'IUA', region: 'OESTE', cluster: 'OESTE' },
  { site: 'MGJPN02', priority: 'NÍVEL 0', quantity: '2 + Fotônico', base: 'JPI', region: 'OESTE', cluster: 'OESTE' },
  { site: 'MGPMS01', priority: 'NÍVEL 0', quantity: '3 + GPON ANEL 100G', base: 'PMS', region: 'OESTE', cluster: 'OESTE' },
  { site: 'MGCKD81', priority: 'NÍVEL 2', quantity: '16 - 5 Municípios', base: 'FRU', region: 'OESTE', cluster: 'OESTE' },
  { site: 'MGULAF7', priority: 'EM IMPLANTAÇÃO', quantity: 'N/A', base: 'ULA', region: 'OESTE', cluster: 'OESTE' },
  // NORTE/LESTE (clusters NORTE e LESTE)
  { site: 'MGMCL11', priority: 'NÍVEL 1', quantity: '35', base: 'MCL', region: 'NORTE/LESTE', cluster: 'NORTE' },
  { site: 'MGPTH80', priority: 'NÍVEL 1', quantity: '18', base: 'JNB', region: 'NORTE/LESTE', cluster: 'NORTE' },
  { site: 'MGBOC01', priority: 'NÍVEL 4', quantity: '3', base: 'MCL', region: 'NORTE/LESTE', cluster: 'NORTE' },
  { site: 'MGALM01', priority: 'NÍVEL 2', quantity: '12', base: 'ALM', region: 'NORTE/LESTE', cluster: 'LESTE' },
  { site: 'MGCAP01', priority: 'NÍVEL 0', quantity: '3 + BACKBONE', base: 'TEO', region: 'NORTE/LESTE', cluster: 'LESTE' },
  { site: 'MGCFB03', priority: 'NÍVEL 0', quantity: '3 + GPON', base: 'IPG', region: 'NORTE/LESTE', cluster: 'LESTE' },
  { site: 'CTJODY', priority: 'NÍVEL 0', quantity: 'GPON', base: 'TEO', region: 'NORTE/LESTE', cluster: 'LESTE' },
  // SUL
  { site: 'MGPAS01', priority: 'NÍVEL 0', quantity: '34 + LOCALIDADE + GPON', base: 'PSS', region: 'SUL', cluster: 'SUL' },
  { site: 'MGITJ04', priority: 'NÍVEL 0', quantity: '1 + GPON', base: 'SLR', region: 'SUL', cluster: 'SUL' },
  { site: 'MGALF99', priority: 'NÍVEL 0', quantity: 'ANEL 10G + GPON', base: 'PCD', region: 'SUL', cluster: 'SUL' },
  { site: 'MGPOA31', priority: 'EM IMPLANTAÇÃO', quantity: 'N/A', base: 'POA', region: 'SUL', cluster: 'SUL' },
  { site: 'MGTCO01', priority: 'NÍVEL 0', quantity: '28 + LOCALIDADE + GPON', base: 'VAR', region: 'SUL', cluster: 'SUL' },
  // ZONA DA MATA
  { site: 'BCAFSA', priority: 'NÍVEL 0', quantity: 'GPON', base: 'BBC', region: 'ZONA DA MATA', cluster: 'ZONA DA MATA' },
  { site: 'JFASMS', priority: 'NÍVEL 0', quantity: '1 + GPON', base: 'JZF', region: 'ZONA DA MATA', cluster: 'ZONA DA MATA' },
  { site: 'MGLPD01', priority: 'NÍVEL 1', quantity: '15 + ANEL 10 G', base: 'LPD', region: 'ZONA DA MATA', cluster: 'ZONA DA MATA' },
  { site: 'MGEFZ80', priority: 'NÍVEL 1', quantity: '18 + Localidade', base: 'MUR', region: 'ZONA DA MATA', cluster: 'ZONA DA MATA' },
  { site: 'MGACT01', priority: 'NÍVEL 4', quantity: '2 + Localidade', base: 'BBC', region: 'ZONA DA MATA', cluster: 'ZONA DA MATA' },
];

function normalizeRegion(value) {
  const candidate = String(value || '').trim().toUpperCase();
  return VALID_REGIONS.includes(candidate) ? candidate : 'METRO';
}

function buildDemoSiteCatalog() {
  const catalog = new Map();
  const addSite = ({ site, priority, quantity, base, region, cluster }) => {
    const code = normalizeSite(site);
    if (!code || catalog.has(code)) return;
    const normalizedRegion = normalizeRegion(region);
    const resolvedCluster =
      cluster || DEMO_SITE_CLUSTERS[code] || REGION_DEFAULT_CLUSTER[normalizedRegion] || 'METROPOLITANO';
    catalog.set(code, {
      site: code,
      priority,
      quantity,
      base,
      dados: {
        'Base Técnica': base,
        'Cluster EQS': resolvedCluster,
      },
    });
  };
  const allReportRows = VALID_REGIONS.flatMap((region) => DEMO_REPORTS[region] || []);
  for (const row of [...allReportRows, ...EXTRA_DEMO_SITES]) {
    addSite(row);
  }
  return catalog;
}

const DEV_DATA_FILE = path.join(ROOT_DIR, 'dev-data.json');

// Catálogo completo da planta (gerado por scripts/build-dev-catalog.py). Sem o
// arquivo, a busca continua apenas com as estações de demonstração.
async function loadSiteCatalog() {
  const demo = buildDemoSiteCatalog();
  try {
    const { sites } = JSON.parse(await readFile(DEV_DATA_FILE, 'utf8'));
    if (!Array.isArray(sites)) throw new Error('lista "sites" ausente.');
    const catalog = new Map(demo);
    for (const { site, priority, quantity, base, cluster } of sites) {
      const code = normalizeSite(site);
      if (!code) continue;
      catalog.set(code, {
        site: code,
        priority,
        quantity,
        base,
        dados: { 'Base Técnica': base, 'Cluster EQS': cluster },
      });
    }
    return catalog;
  } catch (error) {
    if (error.code !== 'ENOENT') {
      process.stderr.write(`[dev-server] dev-data.json ignorado: ${error.message}\n`);
    }
    return demo;
  }
}

function normalizeSite(value) {
  return String(value || '').toUpperCase().replace(/\s+/g, '');
}

const SITE_CATALOG = await loadSiteCatalog();
const SITE_CODES = [...SITE_CATALOG.keys()].sort();

// Códigos que começam pela busca vêm primeiro; depois os que apenas a contêm.
function searchSites(query) {
  if (!query) return [];
  const prefixed = [];
  const containing = [];
  for (const code of SITE_CODES) {
    if (code.startsWith(query)) prefixed.push(code);
    else if (code.includes(query)) containing.push(code);
  }
  return [...prefixed, ...containing].slice(0, 16);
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
    const realFilePath = await realpath(filePath);
    if (!isPublicFile(realFilePath)) return false;
    const info = await stat(realFilePath);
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
    const region = normalizeRegion(url.searchParams.get('region'));
    sendJson(res, 200, { region, rows: DEMO_REPORTS[region] || [] }, method);
    return;
  }

  if (pathname === '/api/sites') {
    const query = normalizeSite(url.searchParams.get('q'));
    const items = searchSites(query);
    const details = items.map((code) => {
      const { base, dados } = SITE_CATALOG.get(code);
      return { site: code, base, cluster: dados['Cluster EQS'] };
    });
    sendJson(res, 200, { items, details }, method);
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
    const site = SITE_CATALOG.get(normalizeSite(rawCode));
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
  process.stdout.write(`  Estações:   ${SITE_CODES.length}\n`);
});

const shutdown = () => {
  server.close(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
