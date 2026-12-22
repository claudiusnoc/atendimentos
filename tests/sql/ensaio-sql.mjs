// Ensaio de supabase/claro-readonly.sql num Postgres DESCARTÁVEL em memória (PGlite).
// Não acessa o Supabase. O estado "antes" é uma reconstrução (schema.sql + coluna region +
// regra BH/METRO + o claro-readonly.sql do commit base), não uma cópia do banco real.
//
//   instalar numa pasta vazia fora do projeto: npm i --ignore-scripts @electric-sql/pglite
//   PGLITE_DIR=<essa pasta> node tests/sql/ensaio-sql.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { compare, parseBackup, restoreSql } from '../../scripts/publicacao/comparar-copias.mjs';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
if (!process.env.PGLITE_DIR) throw new Error('Defina PGLITE_DIR.');
const { PGlite } = await import(pathToFileURL(join(process.env.PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')));
const file = path => readFileSync(join(root, path), 'utf8');
const sql = file('supabase/claro-readonly.sql');
const oldSql = execFileSync('git', ['-C', root, 'show', '5043e20:supabase/claro-readonly.sql'], { encoding: 'utf8' });
const back = file('scripts/publicacao/9-voltar-regionais.sql');
const backupQuery = file('scripts/publicacao/1-conferir-e-copiar.sql').split('-- C)')[1].replace(/^[\s\S]*?\nselect /, 'select ');

let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'ok ' : 'X  '} ${name}${ok ? '' : ` :: ${JSON.stringify(detail)}`}`); };

async function database() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $f$ select null::uuid $f$;
    grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
    create publication supabase_realtime;
  `);
  await db.exec(file('supabase/schema.sql'));
  await db.exec(`
    alter table public.atendimentos add column region text not null default 'METRO';
    alter table public.atendimentos add constraint atendimentos_region_valid check (region in ('BH', 'METRO'));
    insert into public.tipologia_sites (site, dados) values ('SIMM01', '{}'), ('SIMB01', '{}');
  `);
  await db.exec(oldSql);
  await db.exec(`
    insert into public.atendimentos (region, ordem, site, status, failure, notes, updated_at) values
      ('METRO', 1, 'SIMM01', 'STATUS FORA DA LISTA', repeat('F', 60), E'linha um\\r\\nlinha ''dois''', '2026-12-21 09:00:00.123456+00'),
      ('BH', 1, 'SIMB01', 'NO SITE', '', '', '2026-12-21 09:00:01.654321+00');
    insert into public.regional_turnos (region, supervisor) values ('METRO', 'SUPERVISOR SIM') on conflict do nothing;
  `);
  return db;
}
const rows = async db => (await db.query('select to_jsonb(a) as r from public.atendimentos a order by id')).rows.map(x => JSON.stringify(x.r));
const shifts = async db => (await db.query('select region, supervisor from public.regional_turnos order by region')).rows;
const rules = async db => (await db.query("select pg_get_constraintdef(oid) as d from pg_constraint where conname in ('atendimentos_region_valid','regional_turnos_region_check') order by conname")).rows.map(x => x.d);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
async function fails(db, text) {
  try { await db.exec(text); return null; } catch (error) { await db.exec('rollback'); return error.message; }
}

console.log('\n1. SQL novo sobre dados preenchidos');
let db = await database();
const before = await rows(db);
await db.exec(sql);
check('nenhuma linha de atendimento apagada ou alterada (inclusive updated_at)', same(before, await rows(db)));
check('supervisor já salvo foi mantido', (await shifts(db)).some(s => s.region === 'METRO' && s.supervisor === 'SUPERVISOR SIM'));
check('entraram as 4 regionais novas', (await shifts(db)).length === 5, await shifts(db));
check('regras agora listam ZONA DA MATA', (await rules(db)).every(d => d.includes('ZONA DA MATA')), await rules(db));
await db.exec("update public.regional_turnos set supervisor = 'TROCADO' where region = 'OESTE'");
await db.exec(sql);
check('rodar de novo não muda nada (idempotente)', same(before, await rows(db)) && (await shifts(db)).some(s => s.supervisor === 'TROCADO'));

console.log('\n2. Travas durante a transação');
const locks = await (async () => {
  const fresh = await database();
  await fresh.exec(sql.replace(/^commit;\s*$/m, ''));
  const found = (await fresh.query("select c.relname, l.mode from pg_locks l join pg_class c on c.oid = l.relation where c.relname in ('atendimentos','regional_turnos') and l.granted order by 1, 2")).rows;
  await fresh.exec('commit');
  return found;
})();
check('atendimentos fica com trava exclusiva até o commit', locks.some(l => l.relname === 'atendimentos' && l.mode === 'AccessExclusiveLock'), locks);
const big = await database();
await big.exec("insert into public.atendimentos (region, ordem, site) select 'METRO', g, 'SIMM01' from generate_series(1, 5000) g");
const start = performance.now();
await big.exec(sql);
console.log(`    referência: ${Math.round(performance.now() - start)} ms com 5.002 linhas neste Postgres em memória (não é o tempo do Supabase)`);

console.log('\n3. Versão antiga ainda aberta, depois do SQL');
await db.exec('set role authenticated');
await db.exec("insert into public.atendimentos (region, ordem, site, status) values ('METRO', 2, 'SIMM01', 'ACIONADO')");
await db.exec("update public.atendimentos set status = 'NORMALIZADO' where region = 'BH'");
await db.exec("delete from public.atendimentos where ordem = 2");
await db.exec("insert into public.regional_turnos (region, supervisor) values ('BH', 'X') on conflict (region) do update set supervisor = excluded.supervisor");
check('logado continua incluindo, editando, apagando e trocando supervisor', true);
await db.exec('reset role; set role anon');
check('anônimo lê', (await db.query('select count(*)::int as n from public.atendimentos')).rows[0].n === 2);
check('anônimo não grava', /permission denied/.test(await fails(db, "begin; update public.atendimentos set status = 'x'; commit;")));
await db.exec('reset role');

console.log('\n4. Linha com regional fora da lista');
db = await database();
await db.exec("alter table public.atendimentos drop constraint atendimentos_region_valid; insert into public.atendimentos (region, ordem, site) values ('TRIANGULO', 9, 'SIMM01')");
const state = [await rows(db), await shifts(db)];
const error = await fails(db, sql);
check('o SQL falha na regra de regional', /atendimentos_region_valid/.test(error), error);
check('e desfaz tudo: nada muda', same(state, [await rows(db), await shifts(db)]) && !(await rules(db)).some(d => d.includes('ZONA')), await rules(db));

console.log('\n5. SQL de volta');
db = await database();
const start5 = await rows(db);
await db.exec(sql);
await db.exec(back);
check('volta para BH/METRO sem tocar atendimentos', same(start5, await rows(db)) && !(await rules(db)).some(d => d.includes('ZONA')) && (await shifts(db)).length === 1, await rules(db));
await db.exec(sql);
await db.exec("insert into public.atendimentos (region, ordem, site) values ('OESTE', 1, 'SIMM01')");
const kept = await rows(db);
check('com linha em regional nova, aborta sem mudar nada', /fora de BH\/METRO/.test(await fails(db, back)) && same(kept, await rows(db)) && (await shifts(db)).length === 5);

console.log('\n6. Cópia, comparação e restauração');
await db.exec(file('scripts/publicacao/1-conferir-e-copiar.sql'));
check('as três consultas de conferência rodam', true);
const copy = async () => parseBackup(JSON.stringify((await db.query(backupQuery)).rows));
const first = await copy();
check('comparação sem mudança: nada sumiu', (r => !r.missing.length && !r.suspicious.length && !r.edited.length)(compare(first, await copy())));
await db.exec("delete from public.atendimentos where region = 'METRO'; update public.atendimentos set status = 'EDITADO' where region = 'BH'");
const diff = compare(first, await copy());
check('acusa a linha que sumiu e separa a edição normal', diff.missing.length === 1 && diff.edited.length === 1 && !diff.suspicious.length, diff);
await db.exec(restoreSql(diff.missing));
const restored = compare(first, await copy());
check('restaura a linha com id, ordem, texto e updated_at originais, sem tocar na editada', !restored.missing.length && !restored.suspicious.length && restored.edited.length === 1, restored);
const csv = `backup\n"${JSON.stringify(first).replace(/"/g, '""')}"\n`;
check('lê também o CSV exportado pelo editor', parseBackup(csv).atendimentos.length === first.atendimentos.length);

console.log(failed ? `\n${failed} FALHA(S)` : '\nTudo passou.');
process.exit(failed ? 1 : 0);
