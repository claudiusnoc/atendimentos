// Testa a largura das colunas arrastando as divisas com o mouse, na página real com banco simulado.
//   node tests/colunas/run.mjs [pasta de saída] [parte]
// Partes, para rodar em paralelo (no máximo 3 por vez):
//   arraste-1024, arraste-1366, arraste-1920   cada divisa para os dois lados, em / e /claro, nos dois temas
//   guarda      o que mantém a largura escolhida: recarregar, ordem, filtro, edição, janela; e um ajuste por regional
//   gestos      cancelar, soltar fora, dois cliques, teclado, edição aberta, fluidez com 60 linhas
//   imagens     capturas durante o arrasto e de METRO e BH com ajustes diferentes
//   medida      só mostra números de um arrasto de 60 px por coluna; não reprova nada
import { check, finish, openPage, part, sleep } from '../exportar/pagina.mjs';

const NAMES = ['Estação', 'Prioridade', 'Estações que carrega', 'Técnico', 'Base', 'Falha', 'Status', 'Observação'];
// Menor largura de cada coluna ao arrastar, de propósito repetida aqui e não lida da página.
const MIN = [88, 120, 108, 98, 82, 110, 134, 106];
const KEY = 'atendimentos.column-widths.v4.'; // + regional
const SINGLE = 'atendimentos.column-widths.v3'; // ajuste único da versão anterior
const OLD = 'atendimentos.column-widths.v2';
const sum = values => values.reduce((total, value) => total + value, 0);
const same = (a, b, slack = 0) => a.every((value, index) => Math.abs(value - b[index]) <= slack);
const wanted = name => !part || part === name;

// Larguras, divisas e sobra lateral do que está na tela.
const READ = `(() => {
  const heads = [...document.querySelectorAll('#attendance-table thead th')].slice(1).map(th => th.getBoundingClientRect());
  const sheet = document.querySelector('.table-wrap').getBoundingClientRect(), root = document.documentElement;
  return { widths: heads.map(r => Math.round(r.width * 100) / 100), edges: heads.map(r => r.right), y: heads[0].top + heads[0].height / 2,
    side: Math.max(root.scrollWidth - root.clientWidth, document.querySelector('.table-wrap').scrollWidth - document.querySelector('.table-wrap').clientWidth),
    end: Math.abs(heads[7].right - sheet.right) };
})()`;
const tools = (page, path = '/') => {
  const mouse = (type, x, y, extra = {}) => page.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !extra.buttons ? 'none' : 'left', buttons: type === 'mouseReleased' ? 0 : type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1, ...extra });
  const read = () => page.eval(READ);
  const self = {
    mouse, read,
    async grab(index, inset = 0) {
      const start = await read();
      const x = Math.round(start.edges[index]) - inset;
      await mouse('mouseMoved', x, start.y);
      await mouse('mousePressed', x, start.y);
      return { ...start, x };
    },
    async drag(index, distance, { steps = 8, each, release = true, inset } = {}) {
      const start = await self.grab(index, inset);
      for (let n = 1; n <= steps; n += 1) {
        const moved = Math.round(distance * n / steps);
        await mouse('mouseMoved', start.x + moved, start.y, { buttons: 1 });
        if (each) each(moved, await read(), start);
      }
      if (release) await mouse('mouseReleased', start.x + distance, start.y);
      return start;
    },
    async click(selector) {
      const at = await page.eval(`(() => { const node = document.querySelector('${selector}'); node.scrollIntoView({ block: 'nearest' }); const r = node.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      await mouse('mouseMoved', at.x, at.y); await mouse('mousePressed', at.x, at.y); await mouse('mouseReleased', at.x, at.y);
    },
    // "null" é o que fica depois de Restaurar.
    saved: (region = 'METRO') => page.eval(`(value => value === 'null' ? null : value)(localStorage.getItem('${KEY}${region}'))`),
    button: () => page.eval(`document.querySelector('#restore-columns').getClientRects().length === 1`),
    pick: region => page.eval(`(() => { const s = document.querySelector('#region-select'); s.value = '${region}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`),
    async region(name, count) {
      await self.pick(name);
      await page.until(`document.body.dataset.region === '${name}' && document.querySelectorAll('#records tr').length === ${count}`, `regional ${name}`);
      await sleep(700); await page.settled();
    },
    async reload(region = 'METRO') {
      await page.eval('location.reload()'); await sleep(300);
      if (path !== '/') { await page.until(`document.querySelector('#region-setup-dialog[open]') && typeof loadReport === 'function'`, 'portal'); await sleep(300); await page.eval(`document.querySelector('input[name="account-region"][value="${region}"]').click(); document.querySelector('#confirm-account-region').click()`); }
      await page.until(`document.body.dataset.auth === 'ready' && document.body.dataset.region === '${region}' && cloudLoaded && document.querySelectorAll('#records tr').length && !document.querySelector('#region-setup-dialog[open]')`, 'recarregar'); await sleep(900); await page.settled();
    },
    async restore() { await page.eval(`document.querySelector('#restore-columns').hidden || document.querySelector('#restore-columns').click()`); },
    async resize(width) { await page.send('Emulation.setDeviceMetricsOverride', { width, height: 768, deviceScaleFactor: 1, mobile: false }); await sleep(250); },
  };
  return self;
};

// Confere um passo do arrasto contra as regras; devolve o que estiver errado.
function wrong(index, moved, now, start) {
  const faults = [];
  const shift = now.edges[index] - start.edges[index];
  const change = now.widths.map((width, other) => width - start.widths[other]);
  const giving = moved > 0 ? [...Array(7 - index).keys()].map(n => index + 1 + n) : [...Array(index + 1).keys()].map(n => index - n);
  const receiver = moved > 0 ? index : index + 1;
  const slack = other => start.widths[other] - Math.min(MIN[other], start.widths[other]);
  const reach = Math.min(Math.abs(moved), sum(giving.map(slack)));
  if (Math.abs(shift - Math.sign(moved) * reach) > 1) faults.push(`divisa andou ${shift}, mouse ${moved}, alcance ${reach}`);
  let left = reach;
  for (const other of giving) { const cut = Math.min(left, slack(other)); if (Math.abs(change[other] + cut) > .1) faults.push(`${NAMES[other]} mudou ${change[other]}, esperado ${-cut}`); left -= cut; }
  NAMES.forEach((name, other) => { if (other !== receiver && !giving.includes(other) && Math.abs(change[other]) > .01) faults.push(`${name} não devia mudar: ${change[other]}`); });
  if (now.side > 0) faults.push(`rolagem lateral ${now.side}`);
  if (now.end >= 1) faults.push(`tabela fora da folha por ${now.end}`);
  return faults;
}

async function drags(width) {
  for (const path of ['/', '/claro']) for (const theme of ['light', 'dark']) {
    const label = `${width} ${path} ${theme === 'dark' ? 'escuro' : 'claro'}`;
    const page = await openPage({ path, width, theme, scenario: 'grande' });
    const t = tools(page);
    const first = await t.read();
    for (let index = 0; index < 7; index += 1) {
      const faults = [];
      for (const distance of [12, -12, 60, -60, 2000, -2000]) {
        await t.restore();
        const each = (moved, now, start) => faults.push(...wrong(index, moved, now, start).map(text => `${distance}: ${text}`));
        const edge = (await t.read()).edges[index];
        // além do limite: até a beira da janela
        const real = distance === 2000 ? Math.floor(width - 2 - edge) : distance === -2000 ? -Math.floor(edge - 2) : distance;
        await t.drag(index, real, { steps: Math.abs(distance) === 2000 ? 6 : 4, each, release: false });
        const before = await t.read();
        await t.mouse('mouseReleased', Math.round(edge) + real, before.y);
        await sleep(30);
        if (!same(before.widths, (await t.read()).widths)) faults.push(`${distance}: pulou ao soltar`);
      }
      check(`${label}: divisa de ${NAMES[index]}`, !faults.length, faults.slice(0, 4));
    }
    // Dois arrastos seguidos em colunas diferentes, o segundo a partir do que o primeiro deixou; ida e volta no mesmo gesto.
    await t.restore();
    const faults = [];
    const each = index => (moved, now, start) => faults.push(...wrong(index, moved, now, start));
    await t.drag(3, 40, { each: each(3) });
    await t.drag(0, -20, { each: each(0) });
    const middle = await t.read();
    await t.drag(5, -2000 + 1500, { each: each(5), release: false });
    await t.mouse('mouseMoved', Math.round(middle.edges[5]), middle.y, { buttons: 1 });
    await t.mouse('mouseReleased', Math.round(middle.edges[5]), middle.y);
    check(`${label}: dois arrastos seguidos e ida e volta`, !faults.length && same(middle.widths, (await t.read()).widths), faults.slice(0, 4));
    await t.restore();
    check(`${label}: restaurar volta ao começo`, same(first.widths, (await t.read()).widths) && await t.saved() === null, [first.widths, (await t.read()).widths]);
    check(`${label}: sem erros na página`, !page.errors().length, page.errors());
    await page.close();
  }
}

async function keeps() {
  for (const path of ['/', '/claro']) {
    const page = await openPage({ path, width: 1366, scenario: 'muitas' });
    const t = tools(page, path);
    const others = `JSON.stringify(Object.entries(localStorage).filter(([key]) => key !== '${KEY}METRO').sort())`;
    await page.eval(`localStorage.setItem('${OLD}', '{"site":700,"base":600}')`);
    const automatic = await t.read();
    await t.reload();
    check(`${path}: a chave antiga é ignorada`, same(automatic.widths, (await t.read()).widths));
    const before = await page.eval(others), writes = await page.eval('__sim.writes.length');
    await t.drag(3, 60); await t.drag(4, 30); await t.drag(6, -25);
    const chosen = await t.read();
    check(`${path}: arrastar só grava a chave nova`, before === await page.eval(others) && writes === await page.eval('__sim.writes.length') && await t.saved() !== null);
    const still = async name => { const now = await t.read(); check(`${path}: a largura fica ao ${name}`, same(chosen.widths, now.widths) && !now.side, [chosen.widths, now.widths, now.side]); };
    await t.reload();
    await still('recarregar');
    check(`${path}: a chave antiga continua intacta`, await page.eval(`localStorage.getItem('${OLD}')`) === '{"site":700,"base":600}');
    await t.region('SUL', 11);
    check(`${path}: a outra regional fica no padrão`, !same(chosen.widths, (await t.read()).widths, 5) && await t.saved('SUL') === null && !await t.button(), (await t.read()).widths);
    await t.region('METRO', 60); await still('voltar à regional');
    await t.click('th[data-sort-key="status"] .column-label > span'); await sleep(100); await still('ordenar');
    check(`${path}: clicar no título ordena`, await page.eval(`document.querySelector('th[data-sort-key="status"]').ariaSort`) === 'ascending', await page.eval(`[...document.querySelectorAll('thead th')].map(th => th.ariaSort).join()`));
    // Sobram poucas linhas: some a barra de rolagem da página e só o fim da tabela acompanha.
    const search = async text => { await page.eval(`(() => { const s = document.querySelector('#search'); s.value = '${text}'; s.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(400); };
    await search('TSTB07');
    const few = await t.read();
    check(`${path}: filtrar não mexe nas colunas (a última acompanha a barra de rolagem)`, same(chosen.widths.slice(0, 7), few.widths.slice(0, 7)) && few.end < 1 && !few.side, [chosen.widths, few.widths]);
    await search(''); await still('limpar o filtro');
    if (path === '/') {
      await page.eval(`document.querySelector('#records .notes-input').focus()`);
      await page.send('Input.insertText', { text: ' Texto comprido para ver se a coluna muda de largura durante a edição.' });
      await page.eval('document.activeElement.blur()'); await sleep(200); await still('editar');
      await page.eval(`document.querySelector('#add-row-button').click()`); await sleep(300); await still('adicionar linha');
    } else {
      await page.eval(`__sim.db.atendimentos.push({ ...__sim.db.atendimentos.find(row => row.region === 'METRO'), id: 'dddddddd-0000-4000-8000-000000000001', ordem: 61, site: 'TSTZ01', technician: 'TÉCNICO COM NOME MUITO COMPRIDO', base: 'BASE COMPRIDA' }); refreshCloudRows()`);
      await page.until(`document.querySelectorAll('#records tr').length === 61`, 'dados novos'); await sleep(200); await still('receber dados novos');
    }
    // Janela: mesma proporção, respeitando os mínimos, e volta exata.
    for (const width of [1920, 1100, 1024]) {
      await t.resize(width);
      const now = await t.read(), ratio = sum(now.widths) / sum(chosen.widths);
      const held = now.widths.map((value, index) => value <= MIN[index]);
      const free = now.widths.map((value, index) => held[index] ? null : value / chosen.widths[index]).slice(0, 7).filter(Boolean);
      check(`${path}: janela de ${width} mantém a proporção`, !now.side && now.end < 1 && now.widths.every((value, index) => value >= Math.min(MIN[index], chosen.widths[index]) - .01) && Math.max(...free) - Math.min(...free) < .03, { ratio, chosen: chosen.widths, now: now.widths });
    }
    await t.resize(1366); await still('voltar a janela');
    check(`${path}: Restaurar colunas aparece`, await page.eval(`document.querySelector('#restore-columns').getClientRects().length`) === 1);
    await t.click('#restore-columns');
    check(`${path}: Restaurar colunas volta ao automático e some`, await t.saved() === null && await page.eval(`document.querySelector('#restore-columns').getClientRects().length`) === 0 && !same(chosen.widths, (await t.read()).widths, 5) , await t.saved());
    check(`${path}: sem erros na página`, !page.errors().filter(text => !/Failed to fetch/.test(text)).length, page.errors());
    await page.close();
  }
}

// Cada regional com o seu ajuste; o ajuste único da versão anterior vale só para METRO.
async function perRegion() {
  const ROWS = { METRO: 14, BH: 12, SUL: 8 };
  for (const path of ['/', '/claro']) {
    const page = await openPage({ path, width: 1366, scenario: 'grande' });
    const t = tools(page, path);
    const go = name => t.region(name, ROWS[name]);
    const is = async (name, widths, button) => { const now = await t.read(), shown = await t.button(); check(`${path}: ${name}`, same(widths, now.widths) && shown === button && !now.side && now.end < 1, [widths, now.widths, shown]); };
    const standard = { METRO: (await t.read()).widths };
    for (const name of ['BH', 'SUL']) { await go(name); standard[name] = (await t.read()).widths; }
    await go('METRO');
    await t.drag(3, 60); await t.drag(0, 30);
    const metro = (await t.read()).widths, metroSaved = await t.saved();
    await go('BH'); await is('ajustar METRO não muda BH', standard.BH, false);
    await go('SUL'); await is('ajustar METRO não muda SUL', standard.SUL, false);
    await go('BH');
    await t.drag(5, -50); await t.drag(1, 25);
    const bh = (await t.read()).widths, bhSaved = await t.saved('BH');
    check(`${path}: os dois ajustes são diferentes`, !same(metro, bh, 5) && metroSaved === await t.saved() && await t.saved('SUL') === null);
    await go('METRO'); await is('METRO mantém o seu', metro, true);
    await go('BH'); await is('BH mantém o seu', bh, true);
    await t.reload('BH'); await is('BH depois de recarregar', bh, true);
    await go('METRO'); await is('METRO depois de recarregar', metro, true);

    // Em cada quadro da troca, as linhas de uma regional só aparecem com as larguras dela.
    await page.eval(`window.__seen = []; window.__watch = true; (function look() { const row = document.querySelector('#records tr'); __seen.push([row?.dataset.region || '', document.body.dataset.region, document.querySelectorAll('#attendance-table thead th')[4].offsetWidth]); if (__watch) requestAnimationFrame(look); })()`);
    await go('BH');
    const seen = await page.eval('(__watch = false, __seen)');
    const off = seen.filter(([rows, region, width]) => (rows && rows !== region) || Math.abs(width - (region === 'METRO' ? metro : bh)[3]) > 1);
    check(`${path}: a tabela não muda de largura antes da hora (${seen.length} quadros)`, seen.length > 10 && !off.length, off.slice(0, 4));

    // Trocar com o botão do mouse apertado.
    await go('METRO');
    const held = await t.drag(3, -40, { release: false });
    await go('BH');
    await t.mouse('mouseMoved', held.x + 90, held.y, { buttons: 1 });
    await t.mouse('mouseReleased', held.x + 90, held.y);
    await is('trocar no meio de um arrasto não mexe em BH', bh, true);
    check(`${path}: e não grava em nenhuma das duas`, await t.saved('BH') === bhSaved && await t.saved() === metroSaved && !await page.eval(`document.querySelector('.is-resizing') || document.body.classList.contains('resizing-columns')`));
    await page.eval('notifyActiveRegion(activeRegion)'); await is('aviso sem mudança de regional não faz nada', bh, true);

    await t.click('#restore-columns'); await is('Restaurar em BH volta ao padrão', standard.BH, false);
    check(`${path}: Restaurar em BH não toca em METRO`, await t.saved('BH') === null && await t.saved() === metroSaved);
    await go('METRO'); await is('METRO continua com o seu', metro, true);
    await go('BH'); await is('BH continua no padrão', standard.BH, false);

    // Quem vem da versão anterior.
    await go('METRO');
    await page.eval(`localStorage.setItem('${SINGLE}', localStorage.getItem('${KEY}METRO')); Object.keys(localStorage).filter(key => key.startsWith('${KEY}')).forEach(key => localStorage.removeItem(key))`);
    await t.reload(); await is('o ajuste antigo vale para METRO', metro, true);
    await go('BH'); await is('o ajuste antigo não vale para BH', standard.BH, false);
    await go('METRO'); await t.click('#restore-columns'); await is('Restaurar desfaz o ajuste antigo', standard.METRO, false);
    await t.reload(); await is('o ajuste antigo não reaparece ao recarregar', standard.METRO, false);
    check(`${path}: a chave da versão anterior continua intacta`, await page.eval(`localStorage.getItem('${SINGLE}')`) === metroSaved);
    check(`${path}: sem erros na página (regionais)`, !page.errors().filter(text => !/Failed to fetch/.test(text)).length, page.errors());
    await page.close();
  }
}

async function gestures() {
  const page = await openPage({ width: 1366, scenario: 'muitas' });
  const t = tools(page);
  const start = await t.read();
  const order = `[...document.querySelectorAll('#records tr')].map(row => row.dataset.order).join()`;
  const firstOrder = await page.eval(order);
  check('Observação não tem divisa', await page.eval(`document.querySelectorAll('.column-resizer').length === 7 && !document.querySelector('th:last-child .column-resizer')`));
  const area = await page.eval(`[...document.querySelectorAll('.column-resizer')].map(handle => { const r = handle.getBoundingClientRect(); let n = 0; for (let x = r.left + .5; x < r.right; x += 1) if (document.elementFromPoint(x, r.top + 18) === handle) n += 1; return n; })`);
  check('Área de clique de 16 px em todas', area.every(n => n >= 16), area);
  const visible = `[...document.querySelectorAll('.column-resizer')].map(handle => getComputedStyle(handle, '::after').opacity)`;
  await t.mouse('mouseMoved', 600, 500);
  const away = await page.eval(visible);
  await t.mouse('mouseMoved', start.edges[3] - 60, start.y);
  check('As linhas aparecem com o mouse no cabeçalho', away.every(o => o === '0') && (await page.eval(visible)).every(o => o === '1'), away);

  await t.drag(3, 70, { release: false });
  const state = await page.eval(`({ body: document.body.className, selection: String(getSelection()), guide: getComputedStyle(document.querySelector('.is-resizing'), '::before').height })`);
  check('Durante o arrasto: linha até o fim da lista, nada selecionado', /resizing-columns/.test(state.body) && !state.selection && parseFloat(state.guide) > 500, state);
  await page.key('Escape');
  check('Esc devolve as larguras', same(start.widths, (await t.read()).widths) && await t.saved() === null, (await t.read()).widths);
  await t.mouse('mouseMoved', start.edges[3] + 120, start.y, { buttons: 1 });
  check('Depois do Esc o mouse não arrasta mais', same(start.widths, (await t.read()).widths));
  await t.mouse('mouseReleased', start.edges[3] + 120, start.y);

  await t.drag(3, 70, { release: false });
  await page.eval(`(() => { const handle = document.querySelector('.is-resizing'); for (let id = 0; id < 50; id += 1) handle.dispatchEvent(new PointerEvent('pointercancel', { pointerId: id })); })()`);
  check('Gesto interrompido pelo sistema devolve as larguras', same(start.widths, (await t.read()).widths) && await t.saved() === null && !await page.eval(`document.querySelector('.is-resizing')`));
  await t.mouse('mouseReleased', start.edges[3] + 70, start.y);

  // Solta fora da janela, acima e à direita.
  await t.grab(1);
  await t.mouse('mouseMoved', start.edges[1] + 40, start.y, { buttons: 1 });
  await t.mouse('mouseMoved', 1400, -40, { buttons: 1 });
  const out = await t.read();
  await t.mouse('mouseReleased', 1400, -40);
  await t.mouse('mouseMoved', 700, 400);
  check('Soltar fora da janela encerra e guarda', same(out.widths, (await t.read()).widths) && !await page.eval(`document.querySelector('.is-resizing')`) && await t.saved() !== null && !out.side);
  await t.restore();
  // O navegador não avisou que o botão foi solto: o próximo movimento sem botão encerra.
  await t.drag(1, 40, { release: false });
  const lost = await t.read();
  await t.mouse('mouseMoved', start.edges[1] + 90, start.y);
  check('Movimento sem botão apertado encerra o arrasto', same(lost.widths, (await t.read()).widths) && !await page.eval(`document.querySelector('.is-resizing')`));
  await t.mouse('mouseReleased', start.edges[1] + 90, start.y);
  await t.restore();

  await t.drag(2, 24); await t.drag(2, 0, { steps: 1 });
  check('Arrastar ou clicar na divisa não ordena', firstOrder === await page.eval(order) && await page.eval(`[...document.querySelectorAll('thead th')].every(th => !th.ariaSort || th.ariaSort === 'none')`));
  await t.restore();
  await t.drag(2, 0, { steps: 1 });
  check('Só clicar na divisa não guarda nada', await t.saved() === null);

  // Linha em edição: o texto digitado e o foco continuam.
  await page.eval(`(() => { const field = document.querySelectorAll('#records .notes-input')[2]; field.focus(); field.setSelectionRange(field.value.length, field.value.length); scrollTo(0, 0); })()`);
  await page.send('Input.insertText', { text: ' rascunho em andamento' });
  await page.eval('scrollTo(0, 0)'); await sleep(50);
  await t.drag(5, -80);
  const editing = await page.eval(`({ on: document.activeElement === document.querySelectorAll('#records .notes-input')[2], text: document.activeElement.value })`);
  check('Linha em edição mantém foco e texto', editing.on && editing.text.endsWith(' rascunho em andamento'), editing);
  await page.eval('document.activeElement.blur()');
  await t.restore();
  await page.eval(`document.querySelector('#records .failure-input').focus()`);
  await sleep(100);
  await t.drag(5, 30);
  check('Com a lista de falhas aberta, arrastar fecha a lista e segue', !await page.eval(`[...document.querySelectorAll('[role="listbox"]')].some(list => list.getClientRects().length)`));
  await page.eval('document.activeElement.blur()');
  await t.restore();

  // Dois cliques e teclado.
  const twice = async index => { const now = await t.read(), x = Math.round(now.edges[index]); await t.mouse('mouseMoved', x, now.y); for (const clickCount of [1, 2]) { await t.mouse('mousePressed', x, now.y, { clickCount }); await t.mouse('mouseReleased', x, now.y, { clickCount }); } };
  await t.drag(5, -400);
  await twice(5);
  let now = await t.read();
  const cut = index => page.eval(`[...document.querySelectorAll('#records tr')].filter(row => { const cell = row.cells[${index + 1}], field = cell.querySelector('.cell-input'), label = getComputedStyle(cell, '::after'); if (field.offsetWidth && field.tagName === 'INPUT') return field.scrollWidth > field.clientWidth; const probe = document.createElement('span'); probe.style.cssText = 'position:fixed;white-space:pre;font:' + label.font; probe.textContent = /^"(.*)"$/.exec(label.content)?.[1] || ''; document.body.append(probe); const over = probe.textContent && probe.offsetWidth > parseFloat(label.width) + 1; probe.remove(); return over; }).length`);
  check('Dois cliques: Falha fica do tamanho do conteúdo', await cut(5) === 0 && now.widths[5] > MIN[5] && !now.side, [await cut(5), now.widths]);
  await t.drag(4, 80); await twice(4); now = await t.read();
  check('Dois cliques: Base encolhe até o conteúdo', await cut(4) === 0 && now.widths[4] < 110, now.widths);
  await t.restore();
  await page.eval(`document.querySelectorAll('.column-resizer')[3].focus()`);
  const aria = () => page.eval(`(() => { const h = document.activeElement; return ['valuemin', 'valuenow', 'valuemax'].map(name => Number(h.getAttribute('aria-' + name))); })()`);
  const press = (key, modifiers = 0) => page.key(key, modifiers, key, { ArrowLeft: 37, ArrowRight: 39, Home: 36 }[key]);
  await press('ArrowRight'); now = await t.read();
  check('Seta para a direita: +8, só a vizinha cede', same(now.widths.map((w, n) => w - start.widths[n]), [0, 0, 0, 8, start.widths[4] - 8 >= MIN[4] ? -8 : MIN[4] - start.widths[4], start.widths[4] - 8 >= MIN[4] ? 0 : start.widths[4] - 8 - MIN[4], 0, 0]), now.widths);
  await press('ArrowLeft', 8); now = await t.read();
  check('Shift e seta para a esquerda: -24', now.widths[3] === start.widths[3] - 16, now.widths);
  let [low, value, high] = await aria();
  check('aria-valuenow, min e max', low === MIN[3] && value === now.widths[3] && high === now.widths[3] + sum(now.widths.slice(4).map((w, n) => Math.max(0, w - MIN[n + 4]))), [low, value, high]);
  for (let n = 0; n < 60; n += 1) await press('ArrowRight', 8);
  now = await t.read(); [low, value, high] = await aria();
  check('No limite, valuenow é igual a valuemax', value === high && now.widths[3] === high && !now.side, [low, value, high, now.widths]);
  const saved = await t.saved();
  await press('Home'); now = await t.read();
  check('Home ajusta ao conteúdo e guarda', now.widths[3] < high && await t.saved() !== saved, now.widths);
  await t.restore();

  // Fluidez com 60 linhas: tempo de cada movimento e quadros perdidos.
  await page.eval(`window.__frames = []; window.__on = true; (function tick(last) { requestAnimationFrame(now => { if (last) __frames.push(now - last); if (__on) tick(now); }); })()`);
  const grabbed = await t.grab(5);
  for (let n = 1; n <= 90; n += 1) await t.mouse('mouseMoved', Math.round(grabbed.x - 150 * Math.sin(n / 90 * Math.PI)), grabbed.y, { buttons: 1 });
  await t.mouse('mouseReleased', grabbed.x, grabbed.y);
  const frames = (await page.eval(`(__on = false, __frames)`)).sort((a, b) => a - b);
  const slow = frames[Math.floor(frames.length * .95)];
  check(`Fluidez com 60 linhas (mediana ${frames[frames.length >> 1].toFixed(1)} ms, 95% até ${slow.toFixed(1)} ms por quadro)`, frames[frames.length >> 1] < 34 && slow < 51, frames.slice(-5));
  // Lista rolada até o fim: a página não pula durante o arrasto.
  await page.eval(`scrollTo(0, 1e6)`); await sleep(100);
  const scrolled = await page.eval('scrollY');
  await t.drag(0, 10);
  check('Com a página rolada até o fim, o arrasto não faz a página pular', Math.abs(scrolled - await page.eval('scrollY')) <= 1 && scrolled > 500, [scrolled, await page.eval('scrollY')]);
  check('sem erros na página', !page.errors().filter(text => !/Failed to fetch/.test(text)).length, page.errors());
  await page.close();

  // Alinhamento, texto cortado e bases de 6 letras ou mais.
  for (const path of ['/', '/claro']) {
    const page = await openPage({ path, width: 1366, scenario: 'cores' });
    const t = tools(page);
    const gaps = await page.eval(`(() => { const left = node => { const range = document.createRange(); range.selectNodeContents(node); return range.getBoundingClientRect().left; };
      return [1, 3, 4, 5, 6, 8].map(n => { const cell = document.querySelector('#records tr').cells[n], field = cell.querySelector('.cell-input'), style = getComputedStyle(field), after = getComputedStyle(cell, '::after');
        const text = after.content.startsWith('"') ? cell.getBoundingClientRect().left + parseFloat(after.left) : field.getBoundingClientRect().left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
        return Math.round((left(document.querySelectorAll('#attendance-table thead th')[n].querySelector('.column-label > span')) - text) * 10) / 10; }); })()`);
    check(`${path}: títulos alinhados ao texto da coluna`, gaps.every(gap => Math.abs(gap) <= .5), gaps);
    await page.eval(`(() => { const rows = document.querySelectorAll('#records tr'); ['BASE 12', 'BASEABCDE', 'WWWWWW'].forEach((text, n) => { rows[n].querySelector('.base-input').value = text; }); rows[13].after(rows[13]); })()`);
    await sleep(100);
    check(`${path}: Base não corta valores compridos em 1366`, await page.eval(`[...document.querySelectorAll('#records .base-input')].every(field => field.scrollWidth <= field.clientWidth)`), (await t.read()).widths);
    await t.drag(5, -500);
    const box = await page.eval(`(() => { const row = [...document.querySelectorAll('#records tr')].find(item => item.querySelector('[data-failure="baterry-current-out-of-range"]')); const r = row.cells[6].getBoundingClientRect(); return { x: r.left + 40, y: r.top + 20 }; })()`);
    await t.mouse('mouseMoved', box.x, box.y); await sleep(150);
    const title = await page.eval(`document.elementFromPoint(${box.x}, ${box.y})?.closest('td')?.title`);
    check(`${path}: falha cortada mostra o texto inteiro ao passar o mouse`, title === 'Baterry current out of range', [title, box, (await t.read()).widths, await page.eval(`document.elementFromPoint(${box.x}, ${box.y})?.outerHTML.slice(0, 160)`)]);
    const height = await page.eval(`document.querySelector('#attendance-table thead').offsetHeight`);
    check(`${path}: cabeçalho mantém 36 px com o título em duas linhas`, height === 36, height);
    await page.close();
  }
}

async function pictures() {
  for (const [path, theme, index, distance] of [['/', 'light', 3, 90], ['/', 'dark', 5, -140], ['/claro', 'light', 5, 60], ['/claro', 'dark', 3, 90]]) {
    const page = await openPage({ path, theme, width: 1366, scenario: 'grande' });
    const t = tools(page), name = `colunas-${path === '/' ? 'supervisor' : 'portal'}-${theme === 'dark' ? 'escuro' : 'claro'}`;
    await page.shot(`${name}-1-padrao`);
    await t.drag(index, distance, { release: false });
    await page.shot(`${name}-2-arrastando`);
    const now = await t.read();
    await t.mouse('mouseReleased', Math.round(now.edges[index]), now.y);
    await t.mouse('mouseMoved', 500, 600);
    await page.shot(`${name}-3-depois`);
    await page.close();
  }
}

async function regionPictures() {
  for (const path of ['/', '/claro']) for (const width of [1366, 1920]) for (const theme of ['light', 'dark']) {
    const page = await openPage({ path, theme, width, scenario: 'grande' });
    const t = tools(page, path), name = `regional-${path === '/' ? 'supervisor' : 'portal'}-${width}-${theme === 'dark' ? 'escuro' : 'claro'}`;
    await t.drag(3, 90); await t.drag(0, 40);
    await t.region('BH', 12);
    await t.drag(5, -60); await t.drag(2, -40);
    await t.mouse('mouseMoved', 500, 600); await sleep(200);
    await page.shot(`${name}-BH`);
    await t.region('METRO', 14); await sleep(200);
    await page.shot(`${name}-METRO`);
    await page.close();
  }
}

async function measureAll() {
  for (const width of [1366, 1920]) {
    const page = await openPage({ width, scenario: 'grande' });
    const t = tools(page);
    for (let index = 0; index < 8; index += 1) for (const distance of [60, -60]) {
      await page.eval(`localStorage.removeItem('${OLD}'); localStorage.removeItem('${KEY}METRO'); location.reload()`); await sleep(300);
      await page.until(`document.body.dataset.auth === 'ready' && cloudLoaded && document.querySelectorAll('#records tr').length && !document.querySelector('#region-setup-dialog[open]')`); await sleep(500);
      let worst = 0;
      const start = await t.drag(index, distance, { inset: 3, each: (moved, now, from) => { worst = Math.max(worst, Math.abs(now.edges[index] - from.edges[index] - moved)); } });
      const now = await t.read();
      const change = now.widths.map((value, other) => Math.round(value - start.widths[other]));
      const strange = change.filter((value, other) => distance > 0 ? other < index : other > index + 1).filter(Boolean).length;
      console.log(`${width}\t${NAMES[index]}\t${distance}\tcoluna ${change[index]}\tdivisa ${Math.round(now.edges[index] - start.edges[index])}\tmaior desvio ${Math.round(worst)}\talheias mexidas ${strange}\t[${change}]`);
    }
    await page.close();
  }
}

await finish(async () => {
  for (const width of [1024, 1366, 1920]) if (wanted(`arraste-${width}`)) await drags(width);
  if (wanted('guarda')) { await keeps(); await perRegion(); }
  if (wanted('gestos')) await gestures();
  if (wanted('imagens')) { await pictures(); await regionPictures(); }
  if (part === 'medida') await measureAll();
});
