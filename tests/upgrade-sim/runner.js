/* Cenários da atualização: versão no ar (old) -> pasta de trabalho (new), banco só em memória. */
(() => {
  const REGIONS = ['BH', 'METRO', 'OESTE', 'NORTE/LESTE', 'SUL', 'ZONA DA MATA'];
  const COLUMNS = ['id', 'region', 'site', 'priority', 'quantity', 'technician', 'base', 'failure', 'status', 'notes', 'ordem', 'updated_at'];
  const sleep = ms => new Promise(done => setTimeout(done, ms));
  const uuid = n => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const LONG_FAILURE = 'FALHA DIGITADA À MÃO COM MAIS DE QUARENTA LETRAS PARA O TESTE';

  /* ---------- banco simulado ---------- */
  const sim = {
    db: null, log: [], offline: new Set(), writeFail: new Set(), loseResponse: new Set(), muted: new Set(), channels: [], clock: 0,
    now() { this.clock += 1000; return new Date(Date.parse('2026-12-22T12:00:00Z') + this.clock).toISOString(); },
    reset() {
      const row = (n, region, ordem, extra) => ({ id: uuid(n), region, ordem, site: '', priority: '', quantity: '', technician: '', base: '', failure: '', status: '', notes: '',
        created_at: `2026-12-20T08:00:0${n}.000000+00:00`, updated_at: `2026-12-21T09:00:0${n}.123456+00:00`, ...extra });
      const tip = (site, cluster) => ({ site, priority: 'Nível 1', quantity: '2', source_current: true, dados: { 'Cluster EQS': cluster, 'Base Técnica': 'BASE SIM', 'Técnico Energia I': 'TECNICO ALFA' } });
      this.db = {
        atendimentos: [
          row(1, 'METRO', 1, { site: 'SIMM01', priority: 'NÍVEL 1', quantity: '3', technician: 'TECNICO ALFA', base: 'BASE SIM', failure: 'FALTA DE ENERGIA', status: 'ACIONADO', notes: 'linha um\nlinha dois' }),
          row(2, 'METRO', 2, { site: 'SIMM02', technician: 'APOIO OS', failure: LONG_FAILURE, status: 'STATUS FORA DA LISTA', notes: 'com CRLF\r\nsegunda linha' }),
          row(3, 'METRO', 5, { site: 'SIMM03', failure: 'falha em minúsculas', notes: '  espaços nas bordas  ' }),
          row(4, 'BH', 1, { site: 'SIMB01', status: 'NORMALIZADO', notes: 'bh um' }),
          row(5, 'BH', 2, { site: 'SIMB02', status: 'NO SITE', notes: 'bh dois' }),
        ],
        regional_turnos: [{ region: 'METRO', supervisor: 'SUPERVISOR SIM' }],
        tipologia_sites: ['SIMM01', 'SIMM02', 'SIMM03', 'SIMM04', 'SIMM05', 'SIMM06'].map(site => tip(site, 'METROPOLITANO'))
          .concat(['SIMB01', 'SIMB02'].map(site => tip(site, 'BH')), tip('SIMO01', 'OESTE')),
      };
      this.log = []; this.offline.clear(); this.writeFail.clear(); this.loseResponse.clear(); this.muted.clear(); this.channels = [];
    },
    subscribe(client, channel) { this.channels.push({ client, channel }); },
    unsubscribe(client, channel) { this.channels = this.channels.filter(item => item.channel !== channel); },
    notify(table, row, eventType) {
      for (const { client, channel } of this.channels) {
        if (this.offline.has(client) || this.muted.has(client)) continue;
        for (const { filter, callback } of channel.handlers) {
          if (filter.table === table && filter.filter === `region=eq.${row.region}`) setTimeout(() => { try { callback({ eventType, new: { ...row } }); } catch { /* aba fechada */ } }, 20);
        }
      }
    },
    exec(client, json) {
      const q = JSON.parse(json);
      const reply = value => JSON.stringify(value);
      const failure = (message, code) => reply({ data: null, error: { message, code } });
      if (this.offline.has(client)) return failure('TypeError: Failed to fetch');
      const table = this.db[q.table];
      if (!table) return failure(`tabela ${q.table} inexistente`);
      if (q.op !== 'select' && this.writeFail.has(client)) return failure('TypeError: Failed to fetch');
      const value = (row, column) => column.includes('->>') ? row[column.split('->>')[0]]?.[column.split('->>')[1]] : row[column];
      const like = pattern => new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]]/g, '\\$&').replace(/%/g, '.*')}$`, 'i');
      const matches = row => q.filters.every(([kind, column, arg]) => kind === 'eq' ? value(row, column) === arg : kind === 'in' ? arg.includes(value(row, column)) : like(arg).test(value(row, column)));
      const project = row => q.table === 'atendimentos' ? Object.fromEntries(COLUMNS.map(key => [key, row[key]])) : { ...row };
      const shape = rows => q.single ? reply({ data: rows[0] ? project(rows[0]) : null, error: null }) : reply({ data: rows.map(project), error: null });
      if (q.op === 'select') {
        let rows = table.filter(matches);
        rows.sort((a, b) => { for (const column of q.order) { if (a[column] < b[column]) return -1; if (a[column] > b[column]) return 1; } return 0; });
        if (q.range) rows = rows.slice(q.range[0], q.range[1] + 1);
        if (q.limit) rows = rows.slice(0, q.limit);
        return shape(rows);
      }
      const entry = { client, op: q.op, table: q.table, values: q.values, ids: [] };
      let touched = [];
      if (q.op === 'insert') {
        const row = { ...q.values, created_at: this.now(), updated_at: this.now() };
        if (table.some(item => item.id === row.id)) return failure('duplicate key', '23505');
        if (!REGIONS.includes(row.region)) return failure('violates check constraint', '23514');
        table.push(row); touched = [row];
      } else if (q.op === 'update') {
        touched = table.filter(matches);
        for (const row of touched) Object.assign(row, q.values, { updated_at: this.now() });
      } else if (q.op === 'delete') {
        touched = table.filter(matches);
        this.db[q.table] = table.filter(row => !touched.includes(row));
      } else if (q.op === 'upsert') {
        const found = table.find(item => item.region === q.values.region);
        if (found) Object.assign(found, q.values); else table.push({ ...q.values });
        touched = [q.values];
      }
      entry.ids = touched.map(row => row.id || row.region);
      if (touched.length) this.log.push(entry);
      touched.forEach(row => this.notify(q.table, row, q.op.toUpperCase()));
      if (this.loseResponse.delete(client)) return failure('TypeError: Failed to fetch (resposta perdida)');
      return shape(touched);
    },
    external(id, patch) { const row = this.row(id); Object.assign(row, patch, { updated_at: this.now() }); this.notify('atendimentos', row, 'UPDATE'); },
    row(id) { return this.db.atendimentos.find(row => row.id === id); },
    bytes() { return JSON.stringify([...this.db.atendimentos].sort((a, b) => a.id.localeCompare(b.id))); },
  };
  window.__sim = sim;

  /* ---------- "abas" (iframes) ---------- */
  let sequence = 0;
  async function until(test, label, timeout = 9000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) { try { if (test()) return; } catch { /* ainda carregando */ } await sleep(60); }
    throw new Error(`tempo esgotado: ${label}`);
  }
  async function open(version, { tab = 'T1', region = 'METRO', offline = false, writeFail = false, width = 1400, claro = false, picker = false } = {}) {
    const name = `${tab}-${version}-${++sequence}`;
    sessionStorage.setItem('atendimentos.tab', tab);
    sessionStorage.setItem('atendimentos.view.v1.user-1', 'report');
    localStorage.setItem('atendimentos.region.user.v1.user-1', region);
    localStorage.setItem('atendimentos.region.v1', region);
    if (offline) sim.offline.add(name);
    if (writeFail) sim.writeFail.add(name);
    const frame = document.createElement('iframe');
    frame.name = name; frame.style.width = `${width}px`; frame.style.height = '800px';
    frame.src = `/__v/${version}/${claro ? '?modo=claro' : ''}`;
    document.querySelector('#stage').append(frame); // nunca mover um iframe já aberto: mover recarrega a "aba"
    frame.addEventListener('load', () => { frame.loads = (frame.loads || 0) + 1; });
    const w = () => frame.contentWindow;
    if (claro) {
      await until(() => w().document.querySelector('#region-setup-dialog[open]') && w().eval('typeof loadReport'), 'portal claro');
      await sleep(300);
      w().document.querySelector(`input[name="account-region"][value="${region}"]`).checked = true;
      w().document.querySelector('#confirm-account-region').click();
    }
    if (picker) await until(() => w().document.querySelector('#region-setup-dialog[open]'), `tela de regionais ${version}`);
    else await until(() => w().document.body.dataset.auth === 'ready' && w().eval('cloudLoaded'), `abrir ${version}`);
    await sleep(900);
    const tabHandle = {
      name, frame,
      get w() { return frame.contentWindow; },
      json: code => JSON.parse(frame.contentWindow.eval(`JSON.stringify(${code})`)),
      screen() { return this.json("[...document.querySelectorAll('#records tr')].map(r => ({ order: r.dataset.order, ...read(r) })).filter(r => r.site)"); },
      pending() { return this.json('[...pendingChanges.keys()]').length; },
      conflict() { return this.w.eval('Boolean(syncConflict)'); },
      status() { return this.w.document.querySelector('#source-note').textContent; },
      row(id) { return this.w.document.querySelector(`#records tr[data-record-id="${id}"]`); },
      async settle() { await sleep(150); await until(() => this.w.eval('!cloudSaveTimer && !cloudSaveRunning'), 'salvar'); await sleep(700); },
      async type(id, field, text) {
        const input = this.row(id).querySelector(`.${field}-input`);
        input.focus(); input.value = text;
        input.dispatchEvent(new this.w.Event('input', { bubbles: true }));
        input.dispatchEvent(new this.w.Event('change', { bubbles: true }));
        input.blur();
        await this.settle();
      },
      async add(site) {
        this.w.document.querySelector('#add-row-button').click();
        const row = this.w.document.querySelector('#records tr:last-child');
        const id = row.dataset.recordId;
        const input = row.querySelector('.site-input');
        input.value = site;
        input.dispatchEvent(new this.w.Event('input', { bubbles: true }));
        input.dispatchEvent(new this.w.Event('change', { bubbles: true }));
        input.blur();
        await sleep(300);
        await this.settle();
        return id;
      },
      async reconnect() { sim.offline.delete(name); sim.writeFail.delete(name); this.w.dispatchEvent(new this.w.Event('online')); await this.settle(); },
      async region(next) {
        const picker = this.w.document.querySelector('#region-select');
        picker.value = next; picker.dispatchEvent(new this.w.Event('change', { bubbles: true }));
        await sleep(1200);
      },
      reloaded() { return frame.loads !== 1; },
      close() { sim.channels = sim.channels.filter(item => item.client !== name); frame.remove(); },
    };
    return tabHandle;
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const drafts = () => Object.keys(localStorage).filter(key => key.endsWith('.pending.v2') && JSON.parse(localStorage.getItem(key)).length);

  /* ---------- cenários ---------- */
  const scenarios = [];
  const scenario = (title, run) => scenarios.push({ title, run });

  scenario('C1 preenchido no ar, aberto na nova: idêntico e abrir não grava nada', async t => {
    const old = await open('old');
    const added = await old.add('SIMM04');
    await old.type(added, 'status', 'ACIONADO');
    await old.type(added, 'notes', 'preenchido na versão no ar\nsegunda linha');
    await old.type(uuid(1), 'status', 'EM DESLOCAMENTO');
    t.check('a versão no ar gravou a linha nova', Boolean(sim.row(added)?.status === 'ACIONADO'), sim.row(added));
    t.check('nada ficou pendente na versão no ar', old.pending() === 0);
    const screenOld = old.screen();
    const bytes = sim.bytes(); const writes = sim.log.length;
    old.close();
    const next = await open('new');
    const screenNew = next.screen();
    t.check('tela nova mostra as mesmas linhas, na mesma ordem e com os mesmos valores', same(screenOld, screenNew), { screenOld, screenNew });
    for (const row of next.w.document.querySelectorAll('#records tr')) {
      for (const field of ['failure', 'status', 'notes', 'site', 'technician']) {
        const input = row.querySelector(`.${field}-input`); input.focus(); await sleep(15); input.blur();
      }
    }
    next.w.dispatchEvent(new next.w.Event('online'));
    await sleep(16500); // cobre o ciclo automático de 15 s
    await next.region('BH');
    t.check('regional BH aparece inteira na nova', next.screen().length === 2, next.screen());
    await next.region('METRO');
    next.close();
    const reload = await open('new'); reload.close();
    const claro = await open('new', { tab: 'T8', claro: true }); claro.close();
    const mobile = await open('new', { tab: 'T9', width: 390 });
    mobile.row(uuid(2)).querySelector('.site-cell').click(); await sleep(700);
    const dialog = [...mobile.w.document.querySelectorAll('dialog[open]')];
    t.check('editor de celular abriu', dialog.length === 1, dialog.map(item => item.id || item.className));
    dialog.forEach(item => item.close('close')); await sleep(900);
    mobile.close();
    t.check('banco byte a byte igual (ids, ordem, observações, updated_at)', sim.bytes() === bytes, { antes: bytes, depois: sim.bytes() });
    t.check('zero gravações depois de abrir a versão nova', sim.log.length === writes, sim.log.slice(writes));
  });

  scenario('C2a rascunho pendente: recarregar a mesma aba (sem rede) já na versão nova', async t => {
    const old = await open('old');
    sim.offline.add(old.name);
    await old.type(uuid(1), 'status', 'NO SITE');
    await old.type(uuid(1), 'notes', 'escrito sem rede');
    const bytes = sim.bytes();
    t.check('rascunho guardado no navegador', drafts().length === 1, drafts());
    old.close();
    const next = await open('new', { offline: true });
    const shown = next.screen().find(row => row.id === uuid(1));
    t.check('tela nova (ainda sem rede) mostra a edição pendente', shown?.status === 'NO SITE' && shown?.notes === 'escrito sem rede', shown);
    t.check('banco intocado enquanto sem rede', sim.bytes() === bytes);
    await next.reconnect();
    const row = sim.row(uuid(1));
    t.check('com a rede, a edição chegou ao banco', row.status === 'NO SITE' && row.notes === 'escrito sem rede', row);
    t.check('só a linha editada mudou', sim.db.atendimentos.filter(item => item.updated_at.endsWith('.123456+00:00')).length === 4);
    t.check('rascunho zerado', next.pending() === 0 && drafts().length === 0, drafts());
  });

  scenario('C2b linha nova que falhou ao enviar: recarregar na versão nova envia uma única vez', async t => {
    const old = await open('old');
    sim.writeFail.add(old.name);
    const added = await old.add('SIMM05');
    t.check('linha nova ficou pendente, fora do banco', !sim.row(added) && old.pending() === 1, old.status());
    old.close();
    const next = await open('new');
    await next.settle();
    t.check('linha nova inserida uma única vez, com o mesmo id', sim.db.atendimentos.filter(item => item.site === 'SIMM05').length === 1 && Boolean(sim.row(added)), sim.db.atendimentos.map(item => item.site));
  });

  scenario('C2c rascunho antigo x banco alterado no mesmo campo: não sobrescreve', async t => {
    const old = await open('old');
    sim.offline.add(old.name);
    await old.type(uuid(1), 'status', 'NO SITE');
    old.close();
    sim.external(uuid(1), { status: 'NORMALIZADO' });
    const next = await open('new');
    await next.settle();
    t.check('banco mantém o valor mais novo', sim.row(uuid(1)).status === 'NORMALIZADO', sim.row(uuid(1)));
    t.check('tela avisa conflito e preserva o rascunho', next.conflict() && next.pending() === 1, next.status());
  });

  scenario('C2d rascunho antigo x banco alterado em outro campo: junta os dois', async t => {
    const old = await open('old');
    sim.offline.add(old.name);
    await old.type(uuid(1), 'status', 'NO SITE');
    old.close();
    sim.external(uuid(1), { notes: 'outra pessoa' });
    const next = await open('new');
    await next.settle();
    const row = sim.row(uuid(1));
    t.check('os dois campos preservados', row.status === 'NO SITE' && row.notes === 'outra pessoa', row);
  });

  scenario('C3 aba fechada com rascunho (risco 1)', async t => {
    const old = await open('old', { tab: 'T1' });
    sim.offline.add(old.name);
    await old.type(uuid(1), 'notes', 'só neste rascunho');
    const bytes = sim.bytes();
    old.close();
    const other = await open('new', { tab: 'T2' });
    await other.settle();
    const shown = other.screen().find(row => row.id === uuid(1));
    t.check('CONFIRMADO: aba nova não mostra nem envia o rascunho', shown.notes !== 'só neste rascunho' && sim.bytes() === bytes, shown);
    t.check('o rascunho continua guardado no navegador (recuperável)', drafts().length === 1, drafts());
    other.close();
    const restored = await open('new', { tab: 'T1' });
    await restored.settle();
    t.check('reabrindo a mesma aba (Ctrl+Shift+T) o rascunho é enviado', sim.row(uuid(1)).notes === 'só neste rascunho', sim.row(uuid(1)));
  });

  scenario('C4a antiga e nova abertas juntas, mesma linha, campos diferentes', async t => {
    const old = await open('old', { tab: 'T1' });
    const next = await open('new', { tab: 'T2' });
    sim.muted.add(old.name); sim.muted.add(next.name); // as duas telas ficam desatualizadas de propósito
    t.check('as duas abas continuam abertas, sem recarregar', !old.reloaded() && !next.reloaded());
    await Promise.all([old.type(uuid(1), 'status', 'NO SITE'), next.type(uuid(1), 'notes', 'da versão nova')]);
    const row = sim.row(uuid(1));
    t.check('os dois campos preservados', row.status === 'NO SITE' && row.notes === 'da versão nova', row);
    t.check('outros campos da linha intactos', row.failure === 'FALTA DE ENERGIA' && row.technician === 'TECNICO ALFA' && row.ordem === 1, row);
  });

  scenario('C4b antiga e nova abertas juntas, mesma linha, mesmo campo', async t => {
    const old = await open('old', { tab: 'T1' });
    const next = await open('new', { tab: 'T2' });
    sim.muted.add(old.name); sim.muted.add(next.name);
    // as duas digitam no mesmo instante; com intervalo, a segunda tela se atualiza sozinha (a cada 15 s) e aí editar é intencional
    const seen = next.screen().find(row => row.id === uuid(1)).status;
    await Promise.all([old.type(uuid(1), 'status', 'NORMALIZADO'), next.type(uuid(1), 'status', 'MONITORANDO')]);
    t.check('a segunda tela ainda não tinha visto a primeira edição', seen !== 'NORMALIZADO', seen);
    t.check('vale a primeira gravação; a segunda não sobrescreve calada', sim.row(uuid(1)).status === 'NORMALIZADO', sim.row(uuid(1)));
    t.check('quem chegou depois vê o conflito e mantém o rascunho', next.conflict() && next.pending() === 1, next.status());
  });

  scenario('C4c antiga e nova abertas juntas, linhas diferentes e linha nova', async t => {
    const old = await open('old', { tab: 'T1' });
    const next = await open('new', { tab: 'T2' });
    sim.muted.add(old.name);
    const added = await next.add('SIMM06');
    await next.type(uuid(3), 'status', 'novo status da versão nova');
    await old.type(uuid(2), 'notes', 'da versão no ar');
    t.check('tela antiga desatualizada não apaga a linha nova nem desfaz o status novo', Boolean(sim.row(added)) && sim.row(uuid(3)).status === 'NOVO STATUS DA VERSÃO NOVA', sim.db.atendimentos);
    t.check('status fora da lista e falha longa da linha 2 intactos', sim.row(uuid(2)).status === 'STATUS FORA DA LISTA' && sim.row(uuid(2)).failure === LONG_FAILURE, sim.row(uuid(2)));
    sim.muted.delete(old.name);
    await sleep(1500); // o app ignora atualizações por 1,2 s depois de uma digitação
    old.w.dispatchEvent(new old.w.Event('online')); await old.settle();
    t.check('tela antiga passa a mostrar o status novo', old.screen().find(row => row.id === uuid(3)).status === 'NOVO STATUS DA VERSÃO NOVA', old.screen());
    await old.type(uuid(3), 'notes', 'observação pela antiga');
    t.check('editar na antiga preserva o status criado na nova', sim.row(uuid(3)).status === 'NOVO STATUS DA VERSÃO NOVA' && sim.row(uuid(3)).notes === 'observação pela antiga', sim.row(uuid(3)));
  });

  scenario('C5a queda de rede na versão nova: nada se perde e envia uma vez', async t => {
    const next = await open('new');
    sim.offline.add(next.name);
    await next.type(uuid(1), 'notes', 'durante a queda');
    const bytes = sim.bytes();
    next.close();
    const again = await open('new', { offline: true });
    t.check('recarregado sem rede: cópia local com a edição', again.screen().find(row => row.id === uuid(1)).notes === 'durante a queda' && again.screen().length === 3, again.screen());
    t.check('banco intocado sem rede', sim.bytes() === bytes);
    await again.reconnect();
    t.check('enviado ao voltar a rede', sim.row(uuid(1)).notes === 'durante a queda' && again.pending() === 0, again.status());
    t.check('uma única gravação', sim.log.length === 1, sim.log);
  });

  scenario('C5b resposta perdida no INSERT: não duplica', async t => {
    const next = await open('new');
    sim.loseResponse.add(next.name);
    const added = await next.add('SIMM05');
    next.w.dispatchEvent(new next.w.Event('online')); await next.settle();
    t.check('uma única linha no banco', sim.db.atendimentos.filter(item => item.site === 'SIMM05').length === 1, sim.db.atendimentos.map(item => item.site));
    t.check('pendência resolvida', next.pending() === 0 && Boolean(sim.row(added)), next.status());
  });

  for (const version of ['old', 'new']) {
    scenario(`C5c linha NOVA digitada totalmente sem rede (${version === 'old' ? 'no ar' : 'nova'})`, async t => {
      const tab = await open(version);
      sim.offline.add(tab.name);
      const added = await tab.add('SIMM05');
      await tab.reconnect();
      t.check('a linha não se perde (tela ou banco)', Boolean(sim.row(added)) || tab.pending() === 1, tab.status());
      t.note(sim.row(added) ? 'enviada sozinha ao voltar a rede' : 'NÃO é enviada sozinha ao voltar a rede (estação sem confirmação); fica pendente nesta aba');
      if (!sim.row(added)) {
        const input = tab.row(added).querySelector('.site-input');
        input.dispatchEvent(new tab.w.Event('change', { bubbles: true })); await sleep(300); await tab.settle();
        t.check('confirmando a sigla de novo, envia', Boolean(sim.row(added)), tab.status());
      }
    });
  }

  scenario('C6 valores fora do padrão: preservados até alguém editar o próprio campo', async t => {
    const next = await open('new');
    const before = { ...sim.row(uuid(2)) };
    await next.type(uuid(2), 'base', 'OUTRA BASE');
    let row = sim.row(uuid(2));
    t.check('editar outro campo mantém falha de 60+ letras, status fora da lista, CRLF e técnico "APOIO OS"',
      ['failure', 'status', 'notes', 'technician', 'ordem'].every(key => row[key] === before[key]) && row.base === 'OUTRA BASE', row);
    await next.type(uuid(1), 'status', 'texto livre em minúsculas com mais de quarenta letras no total');
    row = sim.row(uuid(1));
    t.check('status novo digitado vai em maiúsculas, até 40 letras', row.status.length <= 40 && row.status === row.status.toUpperCase(), row.status);
    await next.type(uuid(1), 'notes', 'primeira\nsegunda\nterceira');
    t.check('quebra de linha na observação preservada', sim.row(uuid(1)).notes === 'primeira\nsegunda\nterceira', sim.row(uuid(1)).notes);
    await next.type(uuid(2), 'failure', `${LONG_FAILURE} X`);
    t.note(`editar a própria falha longa na nova grava ${sim.row(uuid(2)).failure.length} letras (limite novo de 40)`);
    t.check('o corte só acontece ao editar o campo', sim.row(uuid(2)).failure.length <= 40, sim.row(uuid(2)).failure);
  });

  scenario('C7 voltar para a versão no ar depois de usar a nova', async t => {
    const next = await open('new');
    await next.type(uuid(1), 'status', 'status livre');
    await next.region('OESTE');
    const added = await next.add('SIMO01');
    next.close();
    const bytes = sim.bytes(); const writes = sim.log.length;
    const old = await open('old', { region: 'METRO' });
    t.check('a antiga mostra o status livre', old.screen().find(row => row.id === uuid(1)).status === 'STATUS LIVRE', old.screen());
    await sleep(1000);
    t.check('abrir a antiga não grava; linha da OESTE continua no banco', sim.bytes() === bytes && sim.log.length === writes && sim.row(added)?.region === 'OESTE', sim.log.slice(writes));
    old.close();
    const oeste = await open('old', { region: 'OESTE', picker: true });
    await sleep(1000);
    t.note('a antiga, com preferência OESTE salva, volta para a tela de escolha de regional (só BH e METRO)');
    t.check('mesmo com preferência de regional nova, a antiga não grava nada', sim.bytes() === bytes && sim.log.length === writes, sim.log.slice(writes));
  });

  /* ---------- só com SIM_PROPOSTA=1 ---------- */
  const banner = tab => tab.w.document.querySelector('#draft-recovery');
  const proposed = (title, run) => scenarios.push({ title, run, proposal: true });

  async function abandon(change) {
    const tab = await open('new', { tab: 'T1' });
    sim.offline.add(tab.name);
    await change(tab);
    tab.close();
  }

  proposed('P1 aba fechada: outra aba avisa, só envia depois do clique', async t => {
    await abandon(tab => tab.type(uuid(1), 'notes', 'só neste rascunho'));
    const bytes = sim.bytes();
    const next = await open('new', { tab: 'T2' });
    t.check('mostra o aviso', Boolean(banner(next)), next.status());
    t.check('nada gravado antes do clique', sim.bytes() === bytes && sim.log.length === 0, sim.log);
    banner(next).querySelector('button').click();
    await sleep(300); await next.settle();
    t.check('enviado depois do clique', sim.row(uuid(1)).notes === 'só neste rascunho', sim.row(uuid(1)));
    t.check('uma única gravação, só nessa linha', sim.log.length === 1 && sim.log[0].ids[0] === uuid(1), sim.log);
    t.check('rascunho antigo e novo zerados', drafts().length === 0, drafts());
  });

  proposed('P2 aba fechada e banco alterado no mesmo campo: não sobrescreve', async t => {
    await abandon(async tab => { await tab.type(uuid(1), 'status', 'NO SITE'); await tab.type(uuid(1), 'notes', 'do rascunho'); });
    sim.external(uuid(1), { status: 'NORMALIZADO' });
    const next = await open('new', { tab: 'T2' });
    banner(next)?.querySelector('button').click();
    await sleep(300); await next.settle();
    t.check('status mais novo do banco mantido, observação recuperada', sim.row(uuid(1)).status === 'NORMALIZADO' && sim.row(uuid(1)).notes === 'do rascunho', sim.row(uuid(1)));
    t.check('o status antigo continua guardado', drafts().length === 1, drafts());
    t.check('sem tela de conflito travando o salvamento', !next.conflict() && next.pending() === 0, next.status());
  });

  proposed('P3 outra aba ainda aberta: não mexe no rascunho dela', async t => {
    const first = await open('new', { tab: 'T1' });
    sim.offline.add(first.name);
    await first.type(uuid(1), 'notes', 'aba viva');
    const next = await open('new', { tab: 'T2' });
    t.check('sem aviso enquanto a outra aba existe', !banner(next), banner(next)?.textContent);
    t.check('rascunho dela intacto', drafts().length === 1 && sim.log.length === 0, drafts());
  });

  async function main() {
    const out = document.querySelector('#out');
    const manifest = await (await fetch('/__test/manifest.json')).json();
    const only = new URLSearchParams(location.search).get('only');
    const results = [];
    const print = () => {
      out.textContent = `base ${manifest.base}  app.js ${manifest.files['app.js'].old} -> ${manifest.files['app.js'].new}\n\n` + results.map(item =>
        `${item.ok ? 'PASSOU' : 'FALHOU'}  ${item.title}\n${item.checks.map(check => `   ${check.ok ? 'ok ' : 'X  '} ${check.name}${check.ok ? '' : ` :: ${JSON.stringify(check.detail)}`}`).join('\n')}${item.notes.map(note => `\n   nota: ${note}`).join('')}`).join('\n\n');
    };
    for (const { title, run, proposal } of scenarios) {
      if (proposal && !manifest.proposal) continue;
      if (only && !title.startsWith(only)) continue;
      document.querySelector('#stage').replaceChildren();
      localStorage.clear(); sessionStorage.clear(); sim.reset();
      const item = { title, ok: true, checks: [], notes: [] };
      results.push(item);
      const t = {
        check(name, ok, detail) { item.checks.push({ name, ok: Boolean(ok), detail }); if (!ok) item.ok = false; },
        note(text) { item.notes.push(text); },
      };
      document.title = `rodando ${title.slice(0, 3)}`;
      try { await run(t); } catch (error) { t.check(`erro: ${error.message}`, false, error.stack?.slice(0, 600)); }
      print();
    }
    document.querySelector('#stage').replaceChildren();
    localStorage.clear(); sessionStorage.clear();
    window.__results = { manifest, results };
    document.title = `FIM ${results.filter(item => item.ok).length}/${results.length}`;
  }
  main();
})();
