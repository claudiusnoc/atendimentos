/* Exportação: painel de opções, documento para impressão ou PDF e planilha CSV.
   Só leitura: usa window.exportSource (app.js) e não grava nada, nem no banco nem no aparelho. */
(() => {
  'use strict';

  const COLUMNS = [
    { key: 'site', title: 'Estação', csv: 'ESTAÇÃO', width: 9 },
    { key: 'priority', title: 'Prioridade', csv: 'PRIORIDADE', width: 8 },
    { key: 'quantity', title: 'Estações que carrega', csv: 'ESTAÇÕES QUE CARREGA', width: 9 },
    { key: 'technician', title: 'Técnico', csv: 'TÉCNICO', width: 11 },
    { key: 'base', title: 'Base técnica', csv: 'BASE TÉCNICA', width: 9 },
    { key: 'failure', title: 'Falha', csv: 'FALHA', width: 14 },
    { key: 'status', title: 'Status', csv: 'STATUS', width: 13 },
    { key: 'notes', title: 'Observação', csv: 'OBSERVAÇÃO', width: 27 },
  ];
  const STATUS_COLORS = {
    'acionado': '#6c9d54', 'em-deslocamento': '#1c5ebe', 'no-site': '#0e8590', 'gmg-acoplado': '#227a30',
    'monitorando': '#c37725', 'aguard-concess': '#7736ac', 'aguard-apoio': '#4f6499', 'aguard-acesso': '#546273',
    'indisp-tecnica': '#b28a19', 'sem-acesso': '#c51620', 'normalizado': '#17996e',
  };
  const PRIORITY_COLORS = {
    'nivel-0': '#15171b', 'nivel-1': '#c51620', 'nivel-2': '#7736ac', 'nivel-3': '#a94b12',
    'nivel-4': '#d9a900', 'nivel-5': '#aebbc9', 'em-implantacao': '#3f8227',
  };

  const token = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  const plural = (count, one, many) => `${count.toLocaleString('pt-BR')} ${count === 1 ? one : many}`;
  const records = count => plural(count, 'atendimento', 'atendimentos');
  const list = names => new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(names);
  const COMMON = new Set([
    ...Object.keys(STATUS_COLORS), ...Object.keys(PRIORITY_COLORS),
    'falha-de-disjuntor', 'gmg-operando', 'falha-no-gmg', 'alta-temperatura', 'trocar-de-calor', 'inoperante',
    'baixo-nivel-combustivel', 'baterry-current-out-of-range', 'falha-inversor', 'falha-de-ac', 'bateria-em-descarga',
    'ret-urgente', 'ret-nao-urgente',
  ]);
  // As opções do sistema aparecem como na tela; o que foi digitado fica como está.
  function display(value) {
    const text = String(value ?? '').trim();
    if (!COMMON.has(token(text))) return text;
    return text.toLocaleLowerCase('pt-BR').replace(/^\p{L}/u, letter => letter.toLocaleUpperCase('pt-BR'))
      .replace(/\b(gmg|ac|ret)\b/gi, word => word.toUpperCase());
  }

  /** Status que existem nos dados: a ordem do sistema primeiro, depois os digitados e, no fim, os vazios. */
  function statusesOf(rows, known = []) {
    const found = new Map();
    for (const row of rows) {
      const key = token(row.status);
      if (!found.has(key)) found.set(key, key ? display(row.status) : 'Sem status');
    }
    const order = known.map(token);
    const rank = key => (key ? (order.includes(key) ? order.indexOf(key) : order.length) : order.length + 1);
    return [...found].map(([key, label]) => ({ key, label }))
      .sort((left, right) => rank(left.key) - rank(right.key) || left.label.localeCompare(right.label, 'pt-BR'));
  }
  const keepStatuses = (rows, excluded) => (excluded.size ? rows.filter(row => !excluded.has(token(row.status))) : rows);
  const countBy = (rows, key) => rows.reduce((total, row) => total + (token(row.status) === key), 0);

  /** sections: [{ region, rows }]. A macroárea vira coluna quando a planilha junta mais de uma. */
  function csvText(sections, notes) {
    const columns = COLUMNS.filter(column => notes || column.key !== 'notes');
    const withRegion = sections.length > 1;
    // Texto iniciado por = + - @ vira fórmula no Excel; o apóstrofo mantém como texto.
    const asText = value => (/^[=+\-@\t\r]/.test(value) && !/^(-+|[+-]?\d+([.,]\d+)?)$/.test(value) ? `'${value}` : value);
    const quote = value => `"${asText(String(value ?? '')).replaceAll('"', '""')}"`;
    const lines = [[...(withRegion ? ['MACROÁREA'] : []), ...columns.map(column => column.csv)]];
    for (const { region, rows } of sections) {
      for (const row of rows) lines.push([...(withRegion ? [region] : []), ...columns.map(column => row[column.key])]);
    }
    return `\ufeff${lines.map(line => line.map(quote).join(';')).join('\n')}`;
  }

  function stamp(date) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(date).map(part => [part.type, part.value]));
    return {
      text: `${parts.day}/${parts.month}/${parts.year} às ${parts.hour}:${parts.minute}`,
      file: `${parts.day}-${parts.month}-${parts.year} ${parts.hour}h${parts.minute}`,
    };
  }
  function fileTitle(regions, total, date) {
    const names = regions.length === total ? 'todas as macroáreas' : list(regions);
    return `Relatório de atendimentos ${names} ${stamp(date).file}`.replace(/[\\/:*?"<>|]/g, '-');
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { token, display, statusesOf, keepStatuses, csvText, fileTitle, stamp };
    return;
  }

  const source = window.exportSource;
  const dialog = document.querySelector('#export-dialog');
  const openers = document.querySelectorAll('#open-export, #open-export-mobile'); // o do topo não existe no celular
  if (!source || !dialog || !openers.length) return;
  const $ = selector => dialog.querySelector(selector);
  const form = $('form');
  const regionGroup = $('#export-regions');
  const statusGroup = $('#export-statuses');
  const notesInput = $('#export-notes');
  const statusLine = $('#export-status');
  const runButton = $('#export-run');
  const warning = $('#export-warning');
  const failure = $('#export-failure');
  const retry = $('#export-retry');

  function make(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children.filter(child => child !== null && child !== undefined).map(child => (child instanceof Node ? child : String(child))));
    return node;
  }

  /* ---------- Painel ---------- */

  let loads = new Map(); // região → { state: 'loading' | 'ready' | 'failed', rows, unsent, withoutSite }
  let supervisors = {};
  let readAt = null;
  let opening = 0; // respostas de uma abertura anterior são ignoradas
  let regions = new Set();
  let excluded = new Set(); // guarda o que sai: um status que chega depois entra marcado
  let working = false;
  let notice = '';

  function option(value, label, color) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = value;
    const count = make('span', 'export-count');
    const name = make('span', 'export-name', label);
    if (color !== undefined) {
      name.classList.add('has-mark');
      name.style.setProperty('--mark', color || 'var(--campo)');
    }
    return { input, count, label: make('label', 'export-option', input, name, count) };
  }
  const allRegions = option('', 'Todas');
  const regionOptions = new Map(source.regions.map(region => [region, option(region, region)]));
  const regionList = make('div', 'export-list', ...[...regionOptions.values()].map(item => item.label));
  allRegions.label.classList.add('export-all');
  regionGroup.append(allRegions.label, regionList);
  const allStatuses = option('', 'Todos');
  allStatuses.label.classList.add('export-all');
  const statusList = make('div', 'export-list');
  statusGroup.append(allStatuses.label, statusList);
  let statusOptions = new Map();

  const load = region => loads.get(region) || { state: 'loading', rows: [] };
  const chosen = () => source.regions.filter(region => regions.has(region));
  const chosenRows = () => chosen().flatMap(region => load(region).rows);
  const sections = () => chosen().map(region => ({ region, rows: keepStatuses(load(region).rows, excluded) }));
  const format = () => form.elements['export-format'].value;

  function renderStatuses() {
    const wanted = statusesOf([...loads.values()].flatMap(item => item.rows), source.statuses());
    if (wanted.map(item => item.key).join('|') === [...statusOptions.keys()].join('|')) return;
    const focused = document.activeElement?.closest?.('#export-statuses') ? document.activeElement.value : null;
    statusOptions = new Map(wanted.map(({ key, label }) => [key, option(key, label, STATUS_COLORS[key] || '')]));
    statusList.replaceChildren(...[...statusOptions.values()].map(item => item.label));
    if (focused !== null) statusOptions.get(focused)?.input.focus();
  }

  function setMaster(master, states) {
    const marked = states.filter(Boolean).length;
    master.input.checked = states.length > 0 && marked === states.length;
    master.input.indeterminate = marked > 0 && marked < states.length;
  }

  function render() {
    renderStatuses();
    const loading = [...loads.values()].some(item => item.state === 'loading');
    const failed = source.regions.filter(region => load(region).state === 'failed');
    for (const [region, item] of regionOptions) {
      const { state, rows } = load(region);
      item.input.checked = regions.has(region);
      item.count.textContent = state === 'ready' ? rows.length.toLocaleString('pt-BR') : state === 'failed' ? 'não carregou' : '…';
      item.label.classList.toggle('has-failed', state === 'failed');
    }
    setMaster(allRegions, source.regions.map(region => regions.has(region)));
    allRegions.count.textContent = loading ? '…' : failed.length ? '' : [...loads.values()].reduce((total, item) => total + item.rows.length, 0).toLocaleString('pt-BR');

    const base = chosenRows();
    const pending = chosen().some(region => load(region).state === 'loading');
    for (const [key, item] of statusOptions) {
      item.input.checked = !excluded.has(key);
      item.count.textContent = pending ? '…' : countBy(base, key).toLocaleString('pt-BR');
    }
    setMaster(allStatuses, [...statusOptions.keys()].map(key => !excluded.has(key)));
    allStatuses.input.disabled = !statusOptions.size;
    allStatuses.count.textContent = pending ? '…' : base.length.toLocaleString('pt-BR');
    dialog.setAttribute('aria-busy', String(loading || working));

    const unsent = chosen().filter(region => load(region).unsent);
    warning.hidden = !unsent.length;
    warning.textContent = unsent.map(region => {
      const { unsent: changes, withoutSite } = load(region);
      const left = withoutSite ? ` ${withoutSite === 1 ? 'Uma linha sem estação fica' : `${withoutSite} linhas sem estação ficam`} de fora.` : '';
      return `${region} sai como está na sua tela, com ${plural(changes, 'alteração ainda não enviada', 'alterações ainda não enviadas')}.${left}`;
    }).join(' ');

    const blocking = failed.filter(region => regions.has(region));
    failure.hidden = !failed.length;
    const problem = failed.length
      ? `Não foi possível carregar ${list(failed)}. ${blocking.length ? 'Tente de novo ou desmarque para exportar o restante.' : 'O relatório sai sem os dados dessa parte.'}` : '';
    const problemText = failure.querySelector('p');
    if (problemText.textContent !== problem) problemText.textContent = problem;

    const total = sections().reduce((sum, section) => sum + section.rows.length, 0);
    let reason = '';
    if (!regions.size) reason = 'Escolha pelo menos uma macroárea.';
    else if (blocking.length) reason = `Falta carregar ${list(blocking)}.`;
    else if (pending) reason = 'Buscando os atendimentos.';
    else if (!base.length) reason = regions.size === 1 ? `${chosen()[0]} não tem atendimentos para exportar.` : 'As macroáreas escolhidas não têm atendimentos.';
    else if (statusOptions.size && excluded.size >= statusOptions.size) reason = 'Escolha pelo menos um status.';
    else if (!total) reason = 'Nenhum atendimento tem os status escolhidos.';
    const pdf = format() === 'pdf';
    runButton.disabled = Boolean(reason) || working;
    runButton.textContent = working ? 'Preparando…' : pending && !blocking.length ? 'Carregando…'
      : reason ? (pdf ? 'Gerar PDF' : 'Baixar planilha')
        : `${pdf ? 'Gerar PDF' : 'Baixar planilha'} com ${records(total)}`;
    const hint = reason || notice || (pdf ? 'Na janela que abrir, escolha a impressora ou “Salvar como PDF”.' : 'O arquivo abre no Excel e no Google Planilhas.');
    if (statusLine.textContent !== hint) statusLine.textContent = hint;
  }

  function fetchRegions(names) {
    const current = opening;
    for (const region of names) loads.set(region, { state: 'loading', rows: [] });
    readAt = new Date();
    render();
    for (const region of names) {
      Promise.resolve().then(() => source.rows(region)).then(
        result => ({ state: 'ready', ...result }),
        () => ({ state: 'failed', rows: [] }),
      ).then(result => {
        if (current !== opening) return;
        loads.set(region, result);
        render();
      });
    }
  }

  function openPanel() {
    if (!source.ready || dialog.open) return;
    opening += 1;
    const current = opening;
    loads = new Map();
    regions = new Set(source.selected);
    excluded = new Set();
    supervisors = {};
    notice = '';
    form.reset();
    dialog.showModal();
    regionOptions.get(source.selected[0])?.input.focus({ preventScroll: true });
    $('.export-body').scrollTop = 0;
    fetchRegions(source.regions);
    supervisorsReady = source.supervisors().then(names => { if (current === opening) supervisors = names; }, () => {});
    loadLogos();
  }
  openers.forEach(opener => opener.addEventListener('click', openPanel));
  let supervisorsReady = Promise.resolve();

  regionGroup.addEventListener('change', event => {
    if (event.target === allRegions.input) regions = new Set(event.target.checked ? source.regions : []);
    else if (event.target.checked) regions.add(event.target.value);
    else regions.delete(event.target.value);
  });
  statusGroup.addEventListener('change', event => {
    if (event.target === allStatuses.input) excluded = new Set(event.target.checked ? [] : statusOptions.keys());
    else if (event.target.checked) excluded.delete(event.target.value);
    else excluded.add(event.target.value);
  });
  form.addEventListener('change', () => { notice = ''; render(); });
  retry.addEventListener('click', () => {
    const failed = source.regions.filter(region => load(region).state === 'failed');
    regionOptions.get(failed[0])?.input.focus({ preventScroll: true });
    fetchRegions(failed);
  });
  $('.export-close').addEventListener('click', () => dialog.close());
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
    });
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (working || runButton.disabled) return;
    const picked = sections();
    const total = picked.reduce((sum, section) => sum + section.rows.length, 0);
    const title = fileTitle(picked.map(section => section.region), source.regions.length, readAt);
    if (format() === 'csv') {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([csvText(picked, notesInput.checked)], { type: 'text/csv;charset=utf-8' }));
      link.download = `${title}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      notice = `Planilha com ${records(total)} enviada para os downloads.`;
      return render();
    }
    if (typeof window.print !== 'function') {
      notice = 'Este navegador não imprime. Abra o site no Chrome, Edge ou Safari, ou baixe a planilha.';
      return render();
    }
    working = true;
    render();
    const current = opening;
    try {
      // O nome do supervisor é opcional: espera um pouco, mas não prende o relatório.
      await Promise.race([Promise.all([supervisorsReady, loadLogos()]), new Promise(done => setTimeout(done, 4000))]);
      if (current !== opening || !dialog.open) return;
      printDocument(picked, title);
    } catch (error) {
      console.error(error);
      cleanPrint();
      notice = 'Não foi possível montar o relatório. Tente de novo.';
    } finally {
      working = false;
      render();
    }
  });

  /* ---------- Documento para impressão ---------- */

  const LOGOS = [
    { src: '/eqs_engenharia_logo.jpg', alt: 'EQS Engenharia', className: 'eqs' },
    { src: '/public/claro-logo.png', alt: 'Claro', className: 'claro' },
  ];
  let logos = null;
  function loadLogos() {
    logos ||= Promise.all(LOGOS.map(async ({ src, alt, className }) => {
      const image = new Image();
      image.src = src;
      image.alt = alt;
      image.className = className;
      try { await image.decode(); return image; } catch { return null; }
    })).then(images => {
      if (images.includes(null)) logos = null; // tenta de novo na próxima vez
      logoImages = images.filter(Boolean);
    });
    return logos;
  }
  let logoImages = [];

  // Estilo próprio do papel: sempre claro e sem herdar nada da tela.
  const PAPER = `
    :host { all: initial; display: block; color: #17222c; font: 400 9pt/1.35 "Atkinson Next", "Segoe UI", system-ui, sans-serif; font-variant-numeric: tabular-nums; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    * { box-sizing: border-box; }
    h1, h2, p { margin: 0; font-weight: inherit; font-size: inherit; }
    header { display: grid; grid-template-columns: 1fr auto; align-items: center; column-gap: 8mm; }
    h1 { font-size: 21pt; font-weight: 700; line-height: 1.1; letter-spacing: -.01em; }
    .areas { margin-top: 1.5mm; font-size: 11pt; font-weight: 600; }
    .about { margin-top: .75mm; color: #4a5966; }
    .logos { display: flex; align-items: center; gap: 5mm; }
    .eqs { display: block; width: 26mm; height: 11mm; object-fit: cover; }
    .claro { display: block; width: auto; height: 12mm; }
    table { width: 100%; border-collapse: separate; border-spacing: 0; table-layout: fixed; }
    th, td { text-align: left; vertical-align: top; overflow-wrap: anywhere; }
    .summary { margin: 5mm 0 8mm; border-top: .5mm solid #17222c; table-layout: auto; break-inside: avoid; }
    .summary :is(th, td) { padding: 1.4mm 2mm 1.4mm 0; border-bottom: .2mm solid #c9d2d9; }
    .summary thead th { color: #4a5966; font-size: 8pt; font-weight: 600; line-height: 1.2; vertical-align: top; overflow-wrap: break-word; }
    .summary tbody th { font-weight: 600; }
    .summary .total { font-weight: 700; }
    .summary td.none { color: #6b7884; }
    .summary tfoot :is(th, td) { border-bottom: 0; font-weight: 700; }
    .summary.even { table-layout: fixed; }
    .summary.single tbody td { padding: 1mm 2mm 1.5mm 0; border-bottom: 0; font-size: 15pt; font-weight: 600; line-height: 1.1; }
    .summary.single tbody td.total { font-weight: 700; }
    .mark { display: block; width: 6mm; height: 0; margin-bottom: 1mm; border-top: 1.1mm solid var(--mark, transparent); }
    .area { margin-bottom: 8mm; }
    .area:last-child { margin-bottom: 0; }
    thead { display: table-header-group; break-after: avoid; }
    tr { break-inside: avoid; }
    .area tbody tr:nth-child(-n + 2) { break-before: avoid; }
    .area .name { padding: 0 0 1.75mm; font-weight: 400; }
    .heading { display: flex; align-items: baseline; gap: 3mm; }
    h2 { font-size: 14pt; font-weight: 700; line-height: 1.15; }
    .shift { margin-left: auto; color: #4a5966; }
    .shift strong { color: #17222c; font-weight: 600; }
    .titles th { padding: 1.4mm 2mm; border-top: .5mm solid #17222c; border-bottom: .3mm solid #7b8995; font-size: 8pt; font-weight: 600; line-height: 1.2; vertical-align: bottom; overflow-wrap: break-word; }
    .area tbody td { padding: 1.5mm 2mm; border-bottom: .2mm solid #c9d2d9; white-space: pre-line; }
    .area tbody td:first-child { padding-left: 2mm; border-left: 1.2mm solid var(--band, transparent); font-weight: 700; }
    .titles th:first-child { padding-left: 3.2mm; }
    .urgent { font-weight: 700; }
    .state { display: flex; gap: 1.5mm; }
    .state::before { content: ""; flex: none; width: 0; height: 0; margin-top: 1mm; border: 1.1mm solid var(--mark); }
    .area tbody td.empty { padding: 2.5mm 0; border-left: 0; color: #4a5966; font-weight: 400; }
  `;

  function summaryTable(picked, statuses) {
    const all = picked.flatMap(section => section.rows);
    const table = make('table', picked.length === 1 ? 'summary single even' : statuses.length < 7 ? 'summary even' : 'summary');
    const number = (value, className = '') => make('td', `${className}${value ? '' : ' none'}`.trim(), value.toLocaleString('pt-BR'));
    const statusTitle = status => {
      const mark = make('span', 'mark');
      mark.style.setProperty('--mark', STATUS_COLORS[status.key] || '#7b8995');
      return make('th', '', mark, status.label);
    };
    const plain = text => make('th', '', make('span', 'mark'), text); // marca invisível: alinha com os status
    const total = () => plain('Total');
    if (statuses.length > 12) { // muitos status digitados: eles descem pelas linhas para caber na folha
      const many = picked.length > 1 ? picked : [];
      table.className = 'summary';
      table.append(
        make('thead', '', make('tr', '', plain('Status'), total(), ...many.map(section => plain(section.region)))),
        make('tbody', '', ...statuses.map(status => make('tr', '', make('th', '', status.label), number(countBy(all, status.key), 'total'),
          ...many.map(section => number(countBy(section.rows, status.key)))))),
        make('tfoot', '', make('tr', '', make('th', '', 'Total'), number(all.length), ...many.map(section => number(section.rows.length)))),
      );
      return table;
    }
    if (picked.length === 1) {
      table.append(
        make('thead', '', make('tr', '', total(), ...statuses.map(statusTitle))),
        make('tbody', '', make('tr', '', number(all.length, 'total'), ...statuses.map(status => number(countBy(all, status.key))))),
      );
      return table;
    }
    const area = plain('Macroárea');
    area.style.width = '32mm';
    table.append(
      make('thead', '', make('tr', '', area, total(), ...statuses.map(statusTitle))),
      make('tbody', '', ...picked.map(section => make('tr', '', make('th', '', section.region), number(section.rows.length, 'total'),
        ...statuses.map(status => number(countBy(section.rows, status.key)))))),
      make('tfoot', '', make('tr', '', make('th', '', 'Total'), number(all.length), ...statuses.map(status => number(countBy(all, status.key))))),
    );
    return table;
  }

  function areaTable({ region, rows }, columns) {
    const shift = make('p', 'shift', 'Supervisor do turno: ', make('strong', '', supervisors[region] || 'não informado'));
    const name = make('th', 'name', make('div', 'heading', make('h2', '', region), make('p', '', records(rows.length)), shift));
    name.colSpan = columns.length;
    const widths = columns.reduce((sum, column) => sum + column.width, 0);
    const table = make('table', 'area', make('colgroup', '', ...columns.map(column => {
      const col = document.createElement('col');
      col.style.width = `${(column.width / widths) * 100}%`;
      return col;
    })), make('thead', '', make('tr', '', name)));
    if (rows.length) table.tHead.append(make('tr', 'titles', ...columns.map(column => make('th', '', column.title))));
    const body = make('tbody');
    for (const row of rows) {
      const line = make('tr');
      const priority = token(row.priority);
      line.style.setProperty('--band', PRIORITY_COLORS[priority] || 'transparent');
      for (const { key } of columns) {
        const text = ['priority', 'failure', 'status'].includes(key) ? display(row[key]) : String(row[key] ?? '').trim();
        const cell = make('td', key === 'priority' && /^nivel-[01]$/.test(priority) ? 'urgent' : '');
        if (key === 'status' && text) {
          const state = make('span', 'state', make('span', '', text));
          state.style.setProperty('--mark', STATUS_COLORS[token(text)] || '#7b8995');
          cell.append(state);
        } else cell.textContent = text;
        line.append(cell);
      }
      body.append(line);
    }
    if (!rows.length) {
      const cell = make('td', 'empty', load(region).rows.length ? 'Nenhum atendimento com os status escolhidos.' : 'Nenhum atendimento registrado.');
      cell.colSpan = columns.length;
      body.append(make('tr', '', cell));
    }
    table.append(body);
    return table;
  }

  function buildDocument(picked) {
    const all = picked.flatMap(section => section.rows);
    const statuses = statusesOf(all, source.statuses());
    const columns = COLUMNS.filter(column => notesInput.checked || column.key !== 'notes');
    const names = picked.map(section => section.region);
    const filtered = [...statusOptions].filter(([key]) => !excluded.has(key)).map(([, item]) => item.label.querySelector('.export-name').textContent);
    const only = [...statusOptions.keys()].some(key => excluded.has(key)) ? `Somente com status ${list(filtered)}.` : null;
    return [
      make('header', '',
        make('div', '', make('h1', '', 'Relatório de atendimentos'),
          make('p', 'areas', names.length === source.regions.length ? `Todas as macroáreas: ${list(names)}` : list(names)),
          make('p', 'about', `Dados de ${stamp(readAt).text}`),
          only && make('p', 'about', only)),
        make('div', 'logos', ...logoImages)),
      summaryTable(picked, statuses),
      ...picked.map(section => areaTable(section, columns)),
    ];
  }

  let screenTitle = null;
  let pageStyle = null;
  function printDocument(picked, title) {
    cleanPrint();
    const paper = make('div');
    paper.id = 'export-document';
    paper.lang = 'pt-BR';
    const shadow = paper.attachShadow({ mode: 'open' });
    shadow.append(make('style', '', PAPER), ...buildDocument(picked));
    document.body.append(paper);
    pageStyle = make('style', '', `
      @page { size: A4 landscape; margin: 11mm 12mm 14mm;
        @bottom-left { content: "Relatório de atendimentos, ${stamp(readAt).text}"; color: #4a5966; font: 400 8pt "Atkinson Next", sans-serif; }
        @bottom-right { content: "Página " counter(page) " de " counter(pages); color: #4a5966; font: 400 8pt "Atkinson Next", sans-serif; } }`);
    document.head.append(pageStyle);
    screenTitle = document.title;
    document.title = title; // o navegador sugere este nome para o arquivo
    document.documentElement.dataset.printing = '';
    window.print();
  }
  function cleanPrint() {
    document.querySelector('#export-document')?.remove();
    pageStyle?.remove();
    pageStyle = null;
    delete document.documentElement.dataset.printing;
    if (screenTitle !== null) document.title = screenTitle;
    screenTitle = null;
  }
  // No celular a impressão continua depois do aviso do navegador; ali a limpeza espera o próximo toque.
  window.addEventListener('afterprint', () => { if (!matchMedia('(pointer: coarse)').matches) cleanPrint(); });
  document.addEventListener('pointerdown', () => { if (screenTitle !== null) cleanPrint(); }, true);
})();
