// Testa a exportação na página real com banco simulado e um Edge/Chrome sem janela.
//   node tests/exportar/run.mjs [pasta de saída] [tela|papel|dados|cores]   (sem a parte: tudo)
import { readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { base, cdp, check, finish, openPage, out, part, sleep } from './pagina.mjs';

const { REGIONS, rows } = createRequire(import.meta.url)('./sim.js');
const { csvText } = createRequire(import.meta.url)('../../export-report.js');

async function screens(paths = ['/', '/claro'], sizes = [false, true, 360]) {
  for (const path of paths) for (const mobile of sizes) for (const theme of ['light', 'dark']) {
    const label = `${path === '/' ? 'supervisor' : 'claro'} ${mobile === 360 ? '360' : mobile ? '390' : '1366'} ${theme === 'dark' ? 'escuro' : 'claro'}`;
    const page = await openPage({ path, mobile, theme });
    const before = await page.state();
    await page.panel();
    await sleep(300); // a chegada do painel termina antes da captura
    await page.shot(`painel-${label.replaceAll(' ', '-')}`);
    if (mobile) { await page.eval(`document.querySelector('.export-body').scrollTop = 9999`); await sleep(100); await page.shot(`painel-${label.replaceAll(' ', '-')}-fim`); }
    const look = await page.eval(`(() => {
      const dialog = document.querySelector('#export-dialog'), box = dialog.getBoundingClientRect(), all = [...dialog.querySelectorAll('*')].filter(n => n.getClientRects().length && !n.closest('svg') && !n.matches('.export-tab')); /* a curva da aba passa da caixa de propósito */
      return { page: document.documentElement.scrollWidth <= innerWidth, inside: box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight + 1, box: [box.left, box.top, box.right, box.bottom],
        cut: all.filter(n => n.scrollWidth > n.clientWidth + 1 && n.clientWidth && getComputedStyle(n).display !== 'inline').map(n => n.className || n.tagName),
        broken: all.flatMap(n => [...n.childNodes]).filter(n => n.nodeType === 3).flatMap(n => [...n.data.matchAll(/\\S+/g)].filter(m => { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); return new Set([...r.getClientRects()].map(b => Math.round(b.top))).size > 1; }).map(m => m[0])),
        small: ${!!mobile} ? all.filter(n => n.matches('button, .export-option')).filter(n => n.getBoundingClientRect().height < 44 || n.getBoundingClientRect().width < 44).map(n => n.textContent) : [],
        checked: [...dialog.querySelectorAll('#export-regions .export-list input:checked')].map(n => n.value), counts: [...dialog.querySelectorAll('#export-regions .export-count')].map(n => n.textContent), focus: document.activeElement.value, run: document.querySelector('#export-run').textContent, theme: getComputedStyle(dialog.querySelector('.export-sheet')).backgroundColor };
    })()`);
    check(`${label}: sem rolagem lateral, corte ou painel para fora`, look.page && look.inside && !look.cut.length && !look.broken.length, look);
    if (mobile) check(`${label}: toques com 44px`, !look.small.length, look.small);
    check(`${label}: regional aberta marcada, contagens e botão`, look.checked.join() === 'METRO' && look.counts.join() === '14,0,3,0,0,11,0' && look.run === 'Gerar PDF com 3 atendimentos', look);
    // Teclado: dá a volta pelo painel, marca com espaço e fecha com Esc.
    const seen = new Set();
    for (let n = 0; n < 34; n += 1) { await page.key('Tab'); seen.add(await page.eval(`(() => { const n = document.activeElement; return !document.querySelector('#export-dialog').contains(n) ? 'fora:' + n.tagName : n.type === 'radio' ? 'formato' : n.id || n.className || n.closest('fieldset')?.id + n.value; })()`)); }
    check(`${label}: Tab passa por tudo e não sai para a página`, ['export-run', 'export-close', 'formato', 'export-notes', 'export-regionsSUL'].every(item => seen.has(item)) && ![...seen].some(item => /^fora:(?!BODY|HTML)/.test(item)), [...seen]);
    await page.eval(`document.querySelector('#export-regions input[value="SUL"]').focus()`);
    await page.key(' ', 0, 'Space');
    check(`${label}: espaço marca e o botão acompanha`, await page.run() === 'Gerar PDF com 14 atendimentos', await page.run());
    await page.key('Escape');
    await sleep(100);
    check(`${label}: Esc fecha e o foco volta para Exportar`, await page.eval(`!document.querySelector('#export-dialog').open && document.activeElement.matches('${mobile ? '#open-export-mobile' : '#open-export'}')`));
    check(`${label}: nada mudou na tela, no aparelho nem no banco`, before === await page.state());
    check(`${label}: sem erros no console`, !page.errors().length, page.errors());
    await page.close();
  }
}

// Contraste medido na imagem: cada célula é fotografada com e sem o texto. O que muda é o texto;
// o que fica é o fundo real, com degradê, seleção e filtros. Pega texto da cor do fundo, coberto ou cortado.
const HIDE = '#attendance-table tbody td *, #attendance-table tbody td::after { -webkit-text-fill-color: transparent !important; text-decoration-color: transparent !important; }';
async function colors(paths = ['/', '/claro']) {
  await Promise.all(paths.flatMap(path => ['light', 'dark'].map(async theme => {
    const label = `cores ${path === '/' ? 'supervisor' : 'claro'} ${theme === 'dark' ? 'escuro' : 'claro'}`;
    const page = await openPage({ path, theme, scenario: 'cores' });
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 1100, deviceScaleFactor: 2, mobile: false });
    await page.eval(`(() => {
      const still = document.createElement('style'); still.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; }'; document.head.append(still);
      const hide = document.createElement('style'); hide.textContent = ${JSON.stringify(HIDE)}; hide.media = 'not all'; document.head.append(hide);
      window.__hide = on => { hide.media = on ? 'all' : 'not all'; return new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))); };
      window.__field = (row, kind) => document.querySelectorAll('#records tr')[row].querySelector('.' + kind + '-input');
      const read = async data => { const image = new Image(); image.src = 'data:image/png;base64,' + data; await image.decode(); const canvas = new OffscreenCanvas(image.width, image.height); canvas.getContext('2d').drawImage(image, 0, 0); return canvas.getContext('2d', { willReadFrequently: true }); };
      const light = (d, i) => [0, 1, 2].reduce((sum, n) => { const v = d[i + n] / 255; return sum + [.2126, .7152, .0722][n] * (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); }, 0);
      const ratio = (x, y) => (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
      window.__measure = async (a, b, boxes) => {
        const shots = [await read(a), await read(b)];
        return boxes.map(box => {
          const [text, bare] = shots.map(shot => shot.getImageData(...box.map(side => Math.round(side * 2))).data), changed = [];
          for (let i = 0; i < text.length; i += 4) { const gap = Math.abs(text[i] - bare[i]) + Math.abs(text[i + 1] - bare[i + 1]) + Math.abs(text[i + 2] - bare[i + 2]); if (gap > 6) changed.push([gap, i]); }
          if (changed.length < 60) return { ratio: 1, pixels: changed.length }; // nada aparece
          const ink = light(text, changed.reduce((top, item) => (item[0] > top[0] ? item : top))[1]); // miolo da letra
          const all = changed.map(([, i]) => ratio(ink, light(bare, i))).sort((x, y) => x - y);
          return { ratio: Math.round(all[Math.floor(all.length * .1)] * 100) / 100, pixels: changed.length };
        });
      };
    })()`);
    const total = await page.eval(`document.querySelectorAll('#records tr').length`);
    const report = [];
    const measure = async (state, targets) => {
      const found = await page.eval(`(${JSON.stringify(targets)}).map(([row, kind]) => {
        const field = __field(row, kind), cell = field.closest('td'), box = (cell.classList.contains('is-editing') ? field : cell).getBoundingClientRect(), label = getComputedStyle(cell, '::after');
        const shown = label.content !== 'none' && label.content !== 'normal', style = shown ? label : getComputedStyle(field), ruler = document.createElement('span');
        ruler.textContent = shown ? JSON.parse(label.content) : field.value; ruler.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap'; for (const name of ['fontFamily', 'fontSize', 'fontWeight', 'fontVariantNumeric', 'letterSpacing', 'textTransform']) ruler.style[name] = style[name]; document.body.append(ruler);
        const width = ruler.getBoundingClientRect().width; ruler.remove();
        const room = shown ? parseFloat(label.width) : field.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        return { box: [box.x, box.y, box.width, box.height], value: field.value, width: Math.round(width), room: Math.round(room), cut: (field.tagName === 'INPUT' || shown) && width > room + 1 ? Math.round(width) + ' em ' + Math.round(room) : field.tagName === 'TEXTAREA' && !shown && field.scrollHeight > field.clientHeight + 1 ? 'altura' : '' };
      })`);
      const one = found.length === 1 && found[0].box; // uma célula: fotografa só ela
      const shot = async () => (await page.send('Page.captureScreenshot', { format: 'png', ...(one ? { clip: { x: one[0], y: one[1], width: one[2], height: one[3], scale: 1 } } : {}) })).data;
      const text = await shot();
      await page.eval('__hide(true)'); const bare = await shot();
      await page.eval('__hide(false)');
      const measured = await page.eval(`__measure('${text}', '${bare}', ${JSON.stringify(one ? [[0, 0, one[2], one[3]]] : found.map(item => item.box))})`);
      targets.forEach(([, kind], n) => report.push({ state, kind, value: found[n].value, width: found[n].width, room: found[n].room, cut: found[n].cut, ...measured[n] }));
    };
    const cells = [...Array(total).keys()].flatMap(row => ['failure', 'status', 'priority'].filter(kind => row === total - 1 ? kind !== 'priority' : row < { failure: 13, status: 11, priority: 7 }[kind]).map(kind => [row, kind]));
    for (const kind of ['site', 'quantity', 'technician', 'base', 'notes']) cells.push([1, kind]);
    await measure('repouso', cells);
    await page.shot(`cores-${path === '/' ? 'supervisor' : 'claro'}-${theme === 'dark' ? 'escuro' : 'claro'}`);
    // Mouse sobre todas as linhas, células e campos de uma vez.
    await Promise.all([page.send('DOM.enable'), page.send('CSS.enable')]);
    const { root } = await page.send('DOM.getDocument', { depth: 0 });
    const { nodeIds } = await page.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '#records tr, #records td, #records .cell-input' });
    const hover = on => Promise.all(nodeIds.map(nodeId => page.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: on ? ['hover'] : [] })));
    const rest = await page.eval(`getComputedStyle(__field(0, 'site').closest('td')).backgroundColor`);
    await hover(true);
    check(`${label}: a linha muda de fundo com o mouse`, rest !== await page.eval(`getComputedStyle(__field(0, 'site').closest('td')).backgroundColor`), rest);
    await measure('mouse', cells);
    await hover(false);
    const spot = await page.eval(`(() => { const box = __field(0, 'failure').getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2]; })()`);
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: spot[0], y: spot[1] });
    await measure('mouse de verdade', [[0, 'failure']]);
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 });
    if (path === '/') for (const [row, kind] of cells) {
      await page.eval(`(() => { const field = __field(${row}, '${kind}'); field.focus(); field.setSelectionRange(field.value.length, field.value.length); })()`);
      await measure('edição', [[row, kind]]);
      await page.eval('document.activeElement.blur()');
    }
    writeFileSync(join(out, `${label.replaceAll(' ', '-')}.json`), JSON.stringify(report, null, 1));
    const list = items => items.map(item => `${item.kind} ${item.value} ${item.ratio}:1 ${item.cut}`.trim()).join(' | ');
    for (const state of new Set(report.map(item => item.state))) {
      const items = report.filter(item => item.state === state);
      check(`${label}, ${state}: ${items.length} textos visíveis (3:1 ou mais) e inteiros`, items.length === (state === 'mouse de verdade' ? 1 : cells.length) && items.every(item => item.ratio >= 3 && !item.cut), list(items.filter(item => item.ratio < 3 || item.cut)));
      const weak = items.filter(item => item.ratio >= 3 && item.ratio < 4.5);
      if (weak.length) console.log(`nota  ${label}, ${state}, abaixo de 4,5:1: ${list(weak)}`);
    }
    check(`${label}: nada gravado`, await page.eval('__sim.writes.length') === 0);
    await page.close();
  })));
}

async function paper(only = '') {
  const cases = [
    ['1-uma-macroarea-3-linhas', { path: '/claro' }, ['METRO']],
    ['2-duas-macroareas-3-e-11', { path: '/claro' }, ['METRO', 'SUL']],
    ['3-todas-60-linhas', { scenario: 'grande' }, REGIONS],
    ['4-com-macroarea-vazia', {}, ['METRO', 'OESTE']],
    ['5-tema-escuro-na-tela', { theme: 'dark', region: 'SUL' }, ['SUL']],
    ['6-do-celular', { mobile: true, region: 'SUL', path: '/claro' }, ['METRO', 'SUL']],
  ];
  for (const [name, options, wanted] of cases.filter(([name]) => !only || only.includes(name[0]))) {
    const page = await openPage(options);
    const before = await page.state();
    const screenTitle = await page.eval('document.title');
    await page.panel();
    await page.pick(wanted);
    await page.print(name);
    const title = page.title;
    if (options.mobile) { // no celular a limpeza espera o próximo toque
      check(`${name}: documento continua até o próximo toque`, page.after.doc);
      await page.eval(`document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
      page.after = await page.eval(`({ doc: Boolean(document.querySelector('#export-document')), title: document.title, printing: 'printing' in document.documentElement.dataset })`);
    }
    check(`${name}: margens da folha sempre claras`, page.scheme === 'light', page.scheme);
    check(`${name}: nome sugerido`, /^Relatório de atendimentos .+ \d\d-\d\d-\d{4} \d\dh\d\d$/.test(title), title);
    check(`${name}: tela restaurada, painel mantido`, !page.after.doc && !page.after.printing && page.after.title === screenTitle && await page.eval(`document.querySelector('#export-dialog').open`), page.after);
    await page.key('Escape');
    check(`${name}: nada gravado nem alterado`, before === await page.state());
    check(`${name}: sem erros no console`, !page.errors().length, page.errors());
    writeFileSync(join(out, `${name}.json`), JSON.stringify({ title, sections: wanted.map(region => ({ region, rows: rows(options.scenario || 'pequeno').filter(row => row.region === region) })) }));
    await page.close();
  }
}

async function data() {
  const page = await openPage({ scenario: 'grande' });
  const source = rows('grande');
  const downloads = mkdtempSync(join(tmpdir(), 'tempest-exportar-csv-'));
  const { browserContextId } = (await cdp('Target.getTargets')).targetInfos.find(item => item.url.startsWith(base));
  const before = await page.state();
  let count = 0;
  // Uma pasta por download: no Windows um arquivo apagado ainda pode aparecer na lista por um instante.
  const download = async () => {
    const folder = join(downloads, String(count += 1));
    mkdirSync(folder);
    await cdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: folder, browserContextId });
    await page.eval(`document.querySelector('#export-run').click()`);
    const names = () => readdirSync(folder);
    for (let n = 0; n < 200 && !(names().length === 1 && names()[0].endsWith('.csv')); n += 1) await sleep(50);
    await sleep(100);
    const found = names();
    if (found.length !== 1) throw new Error(`Esperado um arquivo, vieram: ${found.join(', ') || 'nenhum'}`);
    const text = readFileSync(join(folder, found[0]), 'utf8');
    writeFileSync(join(out, found[0]), text);
    return { name: found[0], text };
  };
  await page.panel();
  await page.eval(`document.querySelector('input[value="csv"]').click()`);
  let file = await download();
  check('CSV de uma macroárea igual à origem', file.text === csvText([{ region: 'METRO', rows: source.filter(row => row.region === 'METRO') }], true), file.text.slice(0, 200));
  check('CSV: nome do arquivo', /^Relatório de atendimentos METRO .+\.csv$/.test(file.name), file.name);
  await page.eval(`document.querySelector('#export-regions input[value=""]').click(); document.querySelector('#export-notes').click()`);
  check('CSV de todas: botão com 60', await page.run() === 'Baixar planilha com 60 atendimentos', await page.run());
  file = await download();
  check('CSV de todas igual à origem, com macroárea e sem observação', file.text === csvText(REGIONS.map(region => ({ region, rows: source.filter(row => row.region === region) })), false), [file.name, file.text.length]);
  // Filtro por status
  await page.eval(`document.querySelector('#export-statuses input').click()`);
  check('Nenhum status: botão bloqueado com motivo', await page.eval(`document.querySelector('#export-run').disabled && document.querySelector('#export-status').textContent`) === 'Escolha pelo menos um status.');
  await page.eval(`document.querySelector('#export-statuses input[value="acionado"]').click()`);
  const active = source.filter(row => row.status === 'ACIONADO').length;
  check('Filtro por status conta como a origem', (await page.run()) === `Baixar planilha com ${active} atendimentos`, await page.run());
  await page.shot('painel-filtro-status');
  await page.pick([]);
  check('Nenhuma macroárea: botão bloqueado com motivo', await page.eval(`document.querySelector('#export-run').disabled && document.querySelector('#export-status').textContent`) === 'Escolha pelo menos uma macroárea.');
  await page.key('Escape');
  check('CSV: nada gravado nem alterado', before === await page.state());

  // Falha de carregamento e nova tentativa
  await page.eval(`__sim.fail.add('SUL')`);
  await page.panel();
  check('Falha fora da escolha avisa e não bloqueia', await page.eval(`!document.querySelector('#export-failure').hidden && !document.querySelector('#export-run').disabled`));
  await page.eval(`document.querySelector('#export-regions input[value="SUL"]').click()`);
  check('Falha na escolha bloqueia com motivo', await page.eval(`document.querySelector('#export-run').disabled && document.querySelector('#export-status').textContent`) === 'Falta carregar SUL.');
  await page.shot('painel-falha');
  await page.eval(`__sim.fail.clear(); document.querySelector('#export-retry').click()`);
  await page.until(`document.querySelector('#export-dialog').getAttribute('aria-busy') === 'false'`);
  check('Tentar de novo libera', await page.run() === 'Gerar PDF com 22 atendimentos', await page.run());
  await page.key('Escape');

  // Edição ainda não enviada (o banco simulado recusa gravações) e atalhos sob o painel
  await page.eval(`(() => { const input = document.querySelector('#records .notes-input'); input.focus(); input.value = 'Edição só na tela'; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(1500);
  const drafts = await page.eval(`JSON.stringify([...pendingChanges])`);
  await page.panel();
  check('Aviso de alteração não enviada', /METRO sai como está na sua tela, com 1 alteração ainda não enviada\./.test(await page.eval(`document.querySelector('#export-warning').textContent`)), await page.eval(`document.querySelector('#export-warning').textContent`));
  await page.shot('painel-alteracao-pendente');
  await page.eval(`document.querySelector('input[value="csv"]').click()`);
  file = await download();
  check('A planilha leva o que está na tela', file.text.includes('"Edição só na tela"') && file.text.split('\n"TST').length === 15);
  await page.key('z', 2, 'KeyZ');
  check('Rascunho intacto', drafts === await page.eval(`JSON.stringify([...pendingChanges])`) && drafts !== '[]', drafts);
  await page.close();
  try { rmSync(downloads, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* o Windows ainda segura a pasta temporária */ }
}

await finish(async () => {
  if (!part || part === 'tela') await screens();
  // tela-supervisor, tela-claro, e cada um com -computador ou -celular, para rodar em paralelo
  const [, who, size] = /^tela-(supervisor|claro)(?:-(computador|celular))?$/.exec(part || '') || [];
  if (who) await screens([who === 'claro' ? '/claro' : '/'], size === 'computador' ? [false] : size === 'celular' ? [true, 360] : undefined);
  if (!part || /^papel(-[1-6]+)?$/.test(part)) await paper(part?.split('-')[1]); // papel-135 roda só os casos 1, 3 e 5
  // cores-supervisor e cores-claro rodam em paralelo
  const [colorPart, colorWho] = /^cores(?:-(supervisor|claro))?$/.exec(part || '') || [];
  if (!part || colorPart) await colors(colorWho ? [colorWho === 'claro' ? '/claro' : '/'] : undefined);
  if (!part || part === 'dados') await data();
  if (part === 'celular') for (const path of ['/', '/claro']) { const page = await openPage({ path, mobile: true }); await page.shot(`tela-${path === '/' ? 'supervisor' : 'claro'}`); await page.close(); }
});
