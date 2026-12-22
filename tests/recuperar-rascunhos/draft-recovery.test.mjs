// node --test tests/recuperar-rascunhos/draft-recovery.test.mjs
// Usa o cloud-sync.js real do projeto para provar que nada no banco é sobrescrito.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const recovery = require('./draft-recovery.js');
const ReportSync = require('../../cloud-sync.js');

const PREFIX = 'atendimentos.cloud.grid.v2.METRO.user-1.';
const KEY = tab => `${PREFIX}${tab}.pending.v2`;
const row = extra => ({ id: 'r1', region: 'METRO', site: 'SIMM01', priority: '', quantity: '', technician: '', base: '', failure: '', status: 'ACIONADO', notes: '', ordem: 1, updated_at: 't1', ...extra });

function storage(entries = {}) {
  const map = new Map(Object.entries(entries).map(([key, value]) => [key, JSON.stringify(value)]));
  return {
    get length() { return map.size; },
    key: index => [...map.keys()][index],
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key),
  };
}
const locks = (...alive) => ({ query: async () => ({ held: alive.map(key => ({ name: `tempest-draft:${key}` })), pending: [] }) });

function client(rows) {
  const db = new Map(rows.map(item => [item.id, { ...item }]));
  return {
    db,
    from() {
      let op = 'select'; let values; const filters = [];
      const run = () => {
        const found = [...db.values()].filter(item => filters.every(([column, value]) => item[column] === value));
        if (op === 'insert') { db.set(values.id, { ...values, updated_at: 't2' }); return { data: db.get(values.id), error: null }; }
        if (op === 'update') { found.forEach(item => Object.assign(item, values, { updated_at: 't3' })); }
        return { data: found[0] ? { ...found[0] } : null, error: null };
      };
      const builder = {
        select: () => builder, eq: (column, value) => { filters.push([column, value]); return builder; },
        insert: next => { op = 'insert'; values = next; return builder; }, update: next => { op = 'update'; values = next; return builder; },
        single: async () => run(), maybeSingle: async () => run(),
      };
      return builder;
    },
  };
}

async function recover(store, remoteRows, pending = new Map(), alive = []) {
  const keys = await recovery.findOrphans({ storage: store, locks: locks(...alive), prefix: PREFIX, ownKey: KEY('T2') });
  const plan = recovery.plan({ storage: store, keys, remoteRows, pending });
  const persist = () => store.setItem(KEY('T2'), JSON.stringify([...pending]));
  const adopted = recovery.adopt({ storage: store, plan, pending, persist, ownKey: KEY('T2') });
  return { keys, plan, pending, adopted };
}
const draft = (patch, base = row(), extra = {}) => [[base?.id || 'r1', { id: base?.id || 'r1', base, patch, valid: true, ...extra }]];

test('rascunho de aba fechada é recuperado e enviado uma vez', async () => {
  const store = storage({ [KEY('T1')]: draft({ notes: 'do rascunho' }) });
  const { pending } = await recover(store, [row()]);
  assert.equal(store.getItem(KEY('T1')), null);
  const db = client([row()]);
  await ReportSync.commit(db, pending.get('r1'));
  assert.equal(db.db.get('r1').notes, 'do rascunho');
  assert.equal(db.db.get('r1').status, 'ACIONADO');
});

test('campo que mudou no banco não é reaplicado e continua guardado', async () => {
  const store = storage({ [KEY('T1')]: draft({ status: 'NO SITE', notes: 'do rascunho' }) });
  const { pending, plan } = await recover(store, [row({ status: 'NORMALIZADO', updated_at: 't2' })]);
  assert.deepEqual(pending.get('r1').patch, { notes: 'do rascunho' });
  assert.equal(plan.blocked.length, 1);
  assert.deepEqual(JSON.parse(store.getItem(KEY('T1')))[0][1].patch, { status: 'NO SITE' });
});

test('banco muda entre o aviso e o envio: o commit acusa conflito em vez de sobrescrever', async () => {
  const store = storage({ [KEY('T1')]: draft({ status: 'NO SITE' }) });
  const { pending } = await recover(store, [row()]);
  const db = client([row({ status: 'NORMALIZADO', updated_at: 't9' })]);
  await assert.rejects(ReportSync.commit(db, pending.get('r1')), { name: 'SyncConflict' });
  assert.equal(db.db.get('r1').status, 'NORMALIZADO');
});

test('aba ainda aberta não é tratada como abandonada', async () => {
  const store = storage({ [KEY('T1')]: draft({ notes: 'aba viva' }) });
  const { keys, pending } = await recover(store, [row()], new Map(), [KEY('T1')]);
  assert.deepEqual(keys, []);
  assert.equal(pending.size, 0);
});

test('linha com edição na aba atual não é tocada', async () => {
  const store = storage({ [KEY('T1')]: draft({ notes: 'antigo' }) });
  const own = new Map(draft({ notes: 'atual' }));
  const { pending } = await recover(store, [row()], own);
  assert.equal(pending.get('r1').patch.notes, 'atual');
  assert.equal(JSON.parse(store.getItem(KEY('T1')))[0][1].patch.notes, 'antigo');
});

test('linha removida no banco e exclusão pendente nunca são reaplicadas', async () => {
  const gone = storage({ [KEY('T1')]: draft({ notes: 'x' }) });
  assert.equal((await recover(gone, [])).pending.size, 0);
  assert.notEqual(gone.getItem(KEY('T1')), null);
  const deletion = storage({ [KEY('T1')]: draft({}, row(), { deleted: true }) });
  assert.equal((await recover(deletion, [row()])).pending.size, 0);
  assert.notEqual(deletion.getItem(KEY('T1')), null);
});

test('linha nova: recupera se não chegou, limpa se já chegou igual', async () => {
  const fresh = { ...ReportSync.payload(row(), 1) };
  const entry = [['n1', { id: 'n1', base: null, patch: fresh, valid: true }]];
  assert.equal((await recover(storage({ [KEY('T1')]: entry }), [])).pending.size, 1);
  const store = storage({ [KEY('T1')]: entry });
  const { pending } = await recover(store, [{ id: 'n1', ...fresh }]);
  assert.equal(pending.size, 0);
  assert.equal(store.getItem(KEY('T1')), null);
});

test('se o navegador não conseguir gravar o rascunho novo, o antigo fica', async () => {
  const store = storage({ [KEY('T1')]: draft({ notes: 'não perder' }) });
  const keys = [KEY('T1')];
  const pending = new Map();
  const plan = recovery.plan({ storage: store, keys, remoteRows: [row()], pending });
  assert.equal(recovery.adopt({ storage: store, plan, pending, persist: () => {}, ownKey: KEY('T2') }), false);
  assert.notEqual(store.getItem(KEY('T1')), null);
});
