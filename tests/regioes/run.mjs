// Testa a marcação de várias regiões no /claro, na página real com banco simulado e um Edge/Chrome sem janela.
//   node tests/regioes/run.mjs [pasta de saída] [menu|dados|avisos|supervisor|telas-1366|telas-1920|telas-390|telas-360]   (sem a parte: tudo)
import { check, finish, openPage, part, sleep } from '../exportar/pagina.mjs';

const ALL = ['BH', 'METRO', 'OESTE', 'NORTE/LESTE', 'SUL', 'ZONA DA MATA'];
const SIZES = { BH: 12, METRO: 14, OESTE: 9, 'NORTE/LESTE': 11, SUL: 8, 'ZONA DA MATA': 6 };
const LEVELS = ['NÍVEL 0', 'NÍVEL 1', 'NÍVEL 2', 'NÍVEL 3', 'NÍVEL 4', 'NÍVEL 5', 'EM IMPLANTAÇÃO', ''];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const total = regions => regions.reduce((sum, region) => sum + SIZES[region], 0);

// Clima inventado: uma temperatura diferente por cidade, sem sair da máquina.
const weather = page => page.eval(`(() => {
  const real = window.fetch; window.__weather = [];
  window.fetch = (url, options) => {
    if (!/open-meteo/.test(String(url))) return real(url, options);
    const count = new URL(url).searchParams.get('latitude').split(',').length; window.__weather.push(count);
    const list = Array.from({ length: count }, (_, n) => ({ current: { time: Math.floor(Date.now() / 1000), interval: 900, temperature_2m: 20 + n / 2, weather_code: [0, 2, 3, 61][n % 4], precipitation: n % 4 === 3 ? 1.2 : 0 },
      current_units: { time: 'unixtime', precipitation: 'mm', temperature_2m: '°C' } }));
    return Promise.resolve(new Response(JSON.stringify(count === 1 ? list[0] : list), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  };
})()`);
const menuOpen = `document.querySelector('#region-trigger').getAttribute('aria-expanded') === 'true'`;
const options = page => page.eval(`[...document.querySelectorAll('[role=listbox][aria-multiselectable=true] [role=option]')].map(n => [n.textContent.trim(), n.getAttribute('aria-selected')])`);
const marked = async page => (await options(page)).filter(([, on]) => on === 'true').map(([name]) => name);
async function open(page) {
  if (await page.eval(menuOpen)) return;
  await page.eval(`document.querySelector('#region-trigger').click()`);
  await page.until(`document.querySelector('[role=listbox][aria-multiselectable=true] [role=option]')`, 'menu de regiões');
  await sleep(200);
}
const press = (page, name) => page.eval(`[...document.querySelectorAll('[role=listbox][aria-multiselectable=true] [role=option]')].find(n => n.textContent.trim() === ${JSON.stringify(name)}).click()`);
const loaded = page => page.until(`!document.body.dataset.regionsLoading && cloudLoaded`, 'regiões carregadas');
// Deixa marcadas exatamente estas regiões, pelo próprio menu.
async function mark(page, wanted, keep = false) {
  await open(page);
  for (const name of wanted) if (!(await marked(page)).includes(name)) { await press(page, name); await sleep(60); }
  for (const name of (await marked(page)).filter(item => item !== 'GERAL' && !wanted.includes(item))) { await press(page, name); await sleep(60); }
  await loaded(page);
  if (!keep) { await page.key('Escape'); await page.until(`!(${menuOpen})`, 'menu fechado'); }
  await sleep(350);
}
const view = page => page.eval(`(() => {
  const text = selector => document.querySelector(selector)?.textContent.trim();
  const rows = [...document.querySelectorAll('#records tr')];
  return { title: text('#brand-region'), tab: text('#sheet-region'), count: text('#sheet-count'), supervisor: text('#supervisor-name'), rows: rows.length,
    label: document.querySelector('#region-trigger').getAttribute('aria-label'),
    regions: [...new Set(rows.map(row => row.dataset.region))], shown: rows.filter(row => !row.hidden).length,
    marks: rows.filter(row => [...row.querySelectorAll('.region-mark')].some(n => n.getClientRects().length)).length };
})()`);

// Medidas da tela: nada cortado, sobreposto ou para fora.
const measure = page => page.eval(`(() => {
  const seen = n => n && n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden';
  const box = n => n.getBoundingClientRect();
  const words = n => { const range = document.createRange(); range.selectNodeContents(n); return range.getBoundingClientRect(); };
  const cross = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > .5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > .5;
  const header = ['#brand-region', '#supervisor-name', '#sheet-region', '#sheet-count'].map(s => document.querySelector(s)).filter(seen);
  const over = [], cut = header.filter(n => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).display !== 'inline').map(n => n.id + ':' + n.textContent);
  for (const row of document.querySelectorAll('#records tr')) {
    const mark = [...row.querySelectorAll('.region-mark')].find(seen); if (!mark) continue;
    const cell = mark.closest('td'), field = ${Boolean(page.mobile)} ? cell.querySelector('.mobile-field-value') : cell.querySelector('.site-input');
    const a = words(mark.querySelector('[aria-hidden]') || mark), c = box(cell);
    if (a.left < c.left - .5 || a.right > c.right + .5) cut.push('marca ' + mark.textContent);
    if (field && seen(field)) { const canvas = document.createElement('canvas').getContext('2d'), style = getComputedStyle(field); canvas.font = style.font;
      const b = field.matches('span') ? words(field) : box(field), end = b.left + parseFloat(style.paddingLeft) + canvas.measureText(field.value ?? field.textContent).width;
      if (cross(a, { left: b.left, right: Math.min(end, b.right), top: b.top, bottom: b.bottom })) over.push(field.value + ' ' + Math.round(end - a.left)); }
  }
  return { page: document.documentElement.scrollWidth - innerWidth, cut, over: over.slice(0, 5), overCount: over.length };
})()`);

const VIEWS = [['1', ['METRO']], ['2', ['BH', 'METRO']], ['2-longas', ['NORTE/LESTE', 'ZONA DA MATA']], ['3', ['BH', 'NORTE/LESTE', 'ZONA DA MATA']], ['6', ALL]];
async function screens(size) {
  const mobile = size < 700 && size;
  for (const theme of ['light', 'dark']) {
    const page = await openPage({ path: '/claro', region: 'METRO', scenario: 'grande', theme, mobile, width: size, height: size === 1920 ? 1080 : 768 });
    await weather(page);
    await page.eval(`RegionalWeather.setRegion('BH'); RegionalWeather.setRegion('METRO')`);
    for (const [name, regions] of VIEWS) {
      await mark(page, regions);
      const label = `${size}-${theme === 'dark' ? 'escuro' : 'claro'}-${name}`;
      const [now, look] = [await view(page), await measure(page)];
      await page.shot(`tela-${label}`);
      check(`${label}: ${now.title}, ${now.count}`, now.rows === total(regions) && look.page <= 0 && !look.cut.length && !look.overCount && now.marks === (regions.length > 1 ? now.rows : 0), { ...now, ...look });
    }
    await mark(page, ['BH', 'METRO', 'SUL'], true);
    await page.shot(`menu-${size}-${theme === 'dark' ? 'escuro' : 'claro'}`);
    const box = await page.eval(`(() => { const r = document.querySelector('[role=listbox][aria-multiselectable=true]').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom, innerWidth, innerHeight]; })()`);
    check(`${size} ${theme}: menu inteiro dentro da tela`, box[0] >= 0 && box[1] >= 0 && box[2] <= box[4] && box[3] <= box[5], box);
    check(`${size} ${theme}: sem erro na página`, !page.errors().length, page.errors());
    await page.close();
  }
}

// Menu: marcar, teclado, leitor de tela, título, filtros de baixo e Exportar.
async function menu() {
  for (const mobile of [false, true]) {
    const who = mobile ? 'celular' : 'computador';
    const page = await openPage({ path: '/claro', region: 'METRO', scenario: 'grande', mobile });
    const visible = selector => page.eval(`Boolean(document.querySelector('${selector}')?.getClientRects().length)`);
    const one = await view(page);
    check(`${who}: abre só com a região da pasta`, one.title === 'METRO' && same(one.regions, ['METRO']) && one.shown === 14 && !one.marks, one);
    check(`${who}: os três filtros de baixo não aparecem`, !await visible('.report-filters') && !await visible('#filter-base') && !await visible('#filter-priority') && !await visible('#filter-status'));
    await open(page);
    const state = await page.eval(`(() => { const list = document.querySelector('[role=listbox][aria-multiselectable=true]'); return { label: list.getAttribute('aria-label'), popup: document.querySelector('#region-trigger').getAttribute('aria-haspopup'), focus: document.activeElement.id, separators: list.querySelectorAll('.has-separator').length }; })()`);
    check(`${who}: lista de multisseleção com nome, foco no botão e uma linha separando o topo`, state.label === 'Regiões' && state.popup === 'listbox' && state.focus === 'region-trigger' && state.separators === 1, state);
    check(`${who}: GERAL no topo e as seis regiões na ordem`, same((await options(page)).map(([name]) => name), ['GERAL', ...ALL]) && same(await marked(page), ['METRO']), await options(page));
    await press(page, 'METRO'); await sleep(250);
    check(`${who}: a última região não desmarca`, same(await marked(page), ['METRO']) && await page.eval(menuOpen));
    await press(page, 'SUL'); await loaded(page); await sleep(250);
    check(`${who}: o menu fica aberto e a lista já muda`, await page.eval(menuOpen) && same(await marked(page), ['METRO', 'SUL']) && (await view(page)).rows === 22, await view(page));
    await press(page, 'GERAL'); await loaded(page); await sleep(250);
    const all = await view(page);
    check(`${who}: GERAL marca as seis`, (await marked(page)).length === 7 && all.title === 'GERAL' && all.rows === 60, all);
    await press(page, 'GERAL'); await loaded(page); await sleep(250);
    const back = await view(page);
    check(`${who}: desmarcar GERAL volta para a região da pasta`, same(await marked(page), ['METRO']) && back.title === 'METRO' && back.rows === 14 && !back.marks, back);
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: mobile ? 200 : 700, y: mobile ? 700 : 500, button: 'left', clickCount: 1 });
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: mobile ? 200 : 700, y: mobile ? 700 : 500, button: 'left', clickCount: 1 });
    await sleep(300);
    check(`${who}: clicar fora fecha`, !await page.eval(menuOpen));
    if (!mobile) {
      await page.eval(`document.querySelector('#region-trigger').focus()`);
      await page.key('ArrowDown', 0, 'ArrowDown', 40); await sleep(250);
      const active = () => page.eval(`document.getElementById(document.querySelector('#region-trigger').getAttribute('aria-activedescendant'))?.textContent.trim()`);
      check('teclado: a seta abre na região marcada', await active() === 'METRO', await active());
      await page.key('ArrowDown', 0, 'ArrowDown', 40); await sleep(80);
      await page.key(' ', 0, 'Space'); await loaded(page); await sleep(250);
      check('teclado: espaço marca, mantém aberto e na mesma opção', same(await marked(page), ['METRO', 'OESTE']) && await active() === 'OESTE' && await page.eval(menuOpen), [await marked(page), await active()]);
      await page.key('Home', 0, 'Home', 36); await sleep(80);
      check('teclado: Home leva a GERAL', await active() === 'GERAL', await active());
      await page.key('Escape'); await sleep(250);
      check('teclado: Esc fecha e o foco fica no botão', !await page.eval(menuOpen) && await page.eval(`document.activeElement.id`) === 'region-trigger');
    }
    await mark(page, ['BH', 'SUL']);
    const label = (await view(page)).label;
    check(`${who}: o botão diz os nomes ao leitor de tela`, /BH, SUL/.test(label), label);
    const spoken = await page.eval(`[...document.querySelectorAll('#records tr')].every(row => row.innerHTML.includes('Região ' + row.dataset.region))`);
    check(`${who}: a marca diz o nome inteiro ao leitor de tela`, spoken);
    await page.panel();
    const chosen = await page.eval(`[...document.querySelectorAll('#export-regions .export-list input:checked')].map(n => n.value)`);
    check(`${who}: Exportar abre com as regiões marcadas`, same(chosen, ['BH', 'SUL']), chosen);
    check(`${who}: sem erro nem gravação`, !page.errors().length && !await page.eval('__sim.writes.length'), page.errors());
    await page.close();
  }
}

// Lista única: ordem, soma dos cartões, busca, classificação, larguras, ao vivo e troca rápida.
async function data() {
  const page = await openPage({ path: '/claro', region: 'BH', scenario: 'grande' });
  await weather(page);
  const cards = () => page.eval(`[...document.querySelectorAll('.summary-card .summary-number')].map(n => parseInt(n.textContent))`);
  const list = () => page.eval(`[...document.querySelectorAll('#records tr')].filter(row => !row.hidden).map(row => [row.dataset.region, row.querySelector('.site-input').value, row.querySelector('.priority-input').value.toUpperCase()])`);
  const three = ['BH', 'METRO', 'SUL'], sums = [0, 0, 0], own = {};
  for (const region of three) { await mark(page, [region]); (await cards()).forEach((value, n) => { sums[n] += value; }); own[region] = (await list()).map(([, site]) => site); }
  const saved = () => page.eval(`JSON.stringify(Object.entries(localStorage).filter(([key]) => /column-widths/.test(key)).sort())`);
  const widthsBefore = await saved();
  await mark(page, three);
  const rows = await list();
  const expected = three.flatMap((region, area) => own[region].map((site, n) => [region, site, area, n]))
    .map(([region, site, area, n]) => ({ region, site, area, n, level: LEVELS.indexOf(rows.find(row => row[1] === site)?.[2]) }))
    .sort((a, b) => a.level - b.level || a.area - b.area || a.n - b.n).map(item => item.site);
  check('ordem: prioridade, depois região, depois a ordem de cada uma', same(rows.map(row => row[1]), expected), [rows.map(row => row[1]).join(), expected.join()]);
  check('cartões: soma das regiões marcadas', same(await cards(), sums), [await cards(), sums]);
  await page.eval(`(() => { const s = document.querySelector('#search'); s.value = 'TSTE'; s.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(300);
  check('busca: vale para o conjunto', (await list()).length === 8 && (await list()).every(row => row[0] === 'SUL'), await list());
  await page.eval(`(() => { const s = document.querySelector('#search'); s.value = ''; s.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(300);
  await page.eval(`document.querySelector('#critical-card').click()`); await sleep(300);
  check('cartão de sites críticos filtra o conjunto', (await list()).length === (await cards())[0] && new Set((await list()).map(row => row[0])).size === 3, (await list()).length);
  await page.eval(`document.querySelector('#critical-card').click()`); await sleep(200);
  await page.eval(`document.querySelector('th[data-sort-key=site] .sort-button').click()`); await sleep(300);
  const sorted = (await list()).map(row => row[1]);
  check('classificar por Estação mistura as regiões', same(sorted, [...sorted].sort()) && sorted.length === 34, sorted);
  await page.eval(`(() => { const th = document.querySelector('th[data-sort-key=site]'); for (let n = 0; n < 3 && th.getAttribute('aria-sort') && th.getAttribute('aria-sort') !== 'none'; n += 1) th.querySelector('.sort-button').click(); })()`);
  // Larguras: com várias regiões, arrastar vale só na tela.
  const siteWidth = () => page.eval(`Math.round(document.querySelector('th[data-sort-key=site]').getBoundingClientRect().width)`);
  const narrow = await siteWidth();
  const grip = await page.eval(`(() => { const r = document.querySelector('th[data-sort-key=site] .column-resizer').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  for (const [type, x] of [['mouseMoved', 0], ['mousePressed', 0], ['mouseMoved', 20], ['mouseMoved', 40], ['mouseReleased', 40]]) await page.send('Input.dispatchMouseEvent', { type, x: grip[0] + x, y: grip[1], button: type === 'mouseMoved' && !x ? 'none' : 'left', buttons: 1, clickCount: 1 });
  await sleep(300);
  check('larguras: arrastar vale na tela, mas nada é gravado com várias regiões', await siteWidth() > narrow + 20 && await saved() === widthsBefore, [narrow, await siteWidth(), await saved()]);
  // Clima e supervisores.
  const climate = await page.eval(`({ cities: window.TempestWeather?.locationsFor?.('BH+METRO+SUL')?.length, asked: window.__weather.at(-1), roles: document.querySelector('#supervisor-trigger').innerText })`);
  const alone = await page.eval(`window.__weather.slice(0, 3)`);
  check('clima: pede as cidades das três regiões de uma vez', climate.asked > Math.max(...alone), [climate, alone]);
  await page.eval(`document.querySelector('.wx-open').click()`); await sleep(300);
  const forecast = await page.eval(`(() => { const p = document.querySelector('.wx-pop').getBoundingClientRect(), b = document.querySelector('.wx-open').getBoundingClientRect(); return [p.top >= b.bottom, p.bottom <= innerHeight, document.querySelectorAll('.wx-cities button').length]; })()`);
  await page.shot('clima-lista'); await page.eval(`document.querySelector('.wx-pop').hidePopover()`);
  check('clima: a lista de cidades abre abaixo do clima e cabe na tela', forecast[0] && forecast[1] && forecast[2] === climate.asked, forecast);
  check('supervisores: três informados', (await view(page)).supervisor === '3 supervisores' && /Supervisores operacionais/i.test(climate.roles), climate.roles);
  await mark(page, ['SUL', 'ZONA DA MATA']);
  check('supervisores: só os informados contam', (await view(page)).supervisor === 'Supervisor 9', (await view(page)).supervisor);
  // Ao vivo: um canal só, com todas as regiões marcadas.
  await page.eval(`(() => { __sim.live = []; __sim.subscribe = (client, channel) => __sim.live.push(channel); __sim.unsubscribe = (client, channel) => { __sim.live = __sim.live.filter(item => item !== channel); }; })()`);
  await mark(page, three);
  const live = await page.eval(`__sim.live.map(channel => [...new Set(channel.handlers.filter(h => h.filter.table === 'atendimentos').map(h => h.filter.filter))])`);
  check('ao vivo: escuta as três regiões e solta o canal antigo', live.length === 1 && same(live[0], three.map(region => `region=eq.${region}`)), live);
  await page.eval(`(() => { const row = __sim.db.atendimentos.find(item => item.region === 'SUL'); row.technician = 'TÉCNICO NOVO'; row.updated_at = '2026-12-23T10:00:00+00:00'; __sim.live[0].handlers.find(h => h.filter.table === 'atendimentos' && /SUL/.test(h.filter.filter)).callback({}); })()`);
  await page.until(`[...document.querySelectorAll('#records tr .technician-input')].some(n => /T[ée]cnico novo/i.test(n.value))`, 'mudança ao vivo');
  check('ao vivo: mudança em SUL chega com três marcadas', (await view(page)).rows === 34);
  // Resposta atrasada: a leitura antiga de OESTE termina depois da troca.
  await page.eval(`(() => { const real = readRegionRows; window.__late = 0; window.readRegionRows = async (region, ...rest) => { const slow = region === 'OESTE' && !window.__late; if (slow) window.__late = 1; const rows = await real(region, ...rest); if (slow) { await new Promise(done => setTimeout(done, 900)); window.__late = 2; } return rows; }; window.__restore = () => { window.readRegionRows = real; }; })()`);
  await open(page);
  await press(page, 'OESTE'); await sleep(120); await press(page, 'OESTE'); await sleep(60); await press(page, 'METRO');
  await page.until(`window.__late === 2`, 'resposta atrasada'); await sleep(300);
  const late = await view(page);
  check('troca rápida: a resposta atrasada não entra', same([...late.regions].sort(), ['BH', 'SUL']) && late.rows === 20 && late.title === 'BH + SUL', late);
  await page.eval('__restore()'); await page.key('Escape');
  // Cada cópia local guarda só a própria região.
  const caches = await page.eval(`Object.entries(localStorage).filter(([key, value]) => /"site"/.test(value)).map(([key, value]) => [key, [...new Set([...value.matchAll(/"region":"([^"]+)"/g)].map(m => m[1]))]])`);
  check('cópia local: nenhuma mistura regiões', caches.length >= 3 && caches.every(([key, regions]) => regions.length <= 1 && !key.includes('+')), caches);
  check('dados: sem erro nem gravação', !page.errors().length && !await page.eval('__sim.writes.length'), page.errors());
  await page.close();
}

// Falha de uma região: avisa qual e nunca parece completa.
async function warnings() {
  for (const mobile of [false, 360]) {
    const who = mobile ? 'celular' : 'computador';
    const page = await openPage({ path: '/claro', region: 'BH', scenario: 'grande', mobile });
    await page.eval(`__sim.fail.add('SUL')`);
    await mark(page, ['BH', 'SUL']);
    const notice = () => page.eval(`(() => { const all = [...document.querySelectorAll('body *')].filter(n => !n.children.length && /Lista incompleta|sem atualização/.test(n.textContent) && n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden' && !n.closest('.sr-only')); return { shown: all.map(n => n.textContent), cut: all.some(n => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).display !== 'inline'), page: document.documentElement.scrollWidth <= innerWidth }; })()`);
    let now = await notice();
    await page.shot(`aviso-incompleta-${who}`);
    check(`${who}: avisa que SUL não carregou`, now.shown.some(text => /Lista incompleta: SUL não carregou/.test(text)) && !now.cut && now.page && (await view(page)).rows === 12, [now, await view(page)]);
    await page.eval(`__sim.fail.clear()`);
    await mark(page, ['BH', 'METRO']); await mark(page, ['BH', 'SUL']);
    check(`${who}: quando volta, o aviso some`, !(await notice()).shown.length && (await view(page)).rows === 20, [await notice(), (await view(page)).rows]);
    await page.eval(`__sim.fail.add('SUL')`);
    await mark(page, ['BH', 'METRO', 'SUL']);
    now = await notice();
    await page.shot(`aviso-antiga-${who}`);
    check(`${who}: com cópia antiga, mostra as linhas e avisa`, now.shown.some(text => /SUL sem atualização/.test(text)) && (await view(page)).rows === 34, [now, (await view(page)).rows]);
    check(`${who}: sem erro na página`, !page.errors().length, page.errors());
    await page.close();
  }
}

// Link dos supervisores: uma região por vez, com os três filtros e sem nada da mudança.
async function supervisor() {
  for (const mobile of [false, true]) {
    const who = mobile ? 'celular' : 'computador';
    const page = await openPage({ path: '/', region: 'METRO', scenario: 'grande', mobile });
    const now = await page.eval(`(() => { const seen = s => Boolean(document.querySelector(s)?.getClientRects().length); return { filters: ['#filter-base', '#filter-priority', '#filter-status'].map(s => Boolean(document.querySelector(s)) && !document.querySelector('.report-filters').hidden), shown: seen('.report-filters'), restore: Boolean(document.querySelector('.report-filters #restore-columns')), marks: document.querySelectorAll('.region-mark').length, regions: document.body.dataset.regions || '' }; })()`);
    check(`supervisor ${who}: filtros no lugar e sem marca de região`, now.filters.every(Boolean) && (mobile || now.shown) && now.restore && !now.marks && !now.regions, now);
    await page.eval(`document.querySelector('#region-trigger').click()`); await sleep(400);
    const list = await page.eval(`({ multi: document.querySelectorAll('[aria-multiselectable=true]').length, box: document.querySelectorAll('.dropdown-box').length, names: [...document.querySelectorAll('[role=option]')].filter(n => n.getClientRects().length).map(n => n.textContent.trim()) })`);
    check(`supervisor ${who}: o botão de região continua de escolha única`, !list.multi && !list.box && !list.names.includes('GERAL'), list);
    await page.shot(`supervisor-${who}`);
    check(`supervisor ${who}: sem erro`, !page.errors().length, page.errors());
    await page.close();
  }
}

await finish(async () => {
  if (!part || part === 'menu') await menu();
  if (!part || part === 'dados') await data();
  if (!part || part === 'avisos') await warnings();
  if (!part || part === 'supervisor') await supervisor();
  const size = /^telas(?:-(\d+))?$/.exec(part || '');
  if (!part || size) for (const width of size?.[1] ? [Number(size[1])] : [1366, 1920, 390, 360]) await screens(width);
});
