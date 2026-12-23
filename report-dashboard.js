/* Report presentation: derived summaries and local filters, never database writes. */
(() => {
  const $ = id => document.getElementById(id);
  const token = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
  const rank = value => Number(token(value).match(/\d+/)?.[0] ?? 99);
  const critical = row => rank(row.priority) <= 3;
  const desktop = matchMedia('screen and (min-width: 1024px), screen and (min-width: 768px) and (pointer: fine)');
  let criticalOnly = false;
  let currentRows = [];
  const filterFields = { 'filter-base': 'base', 'filter-priority': 'priority', 'filter-status': 'status' };
  const refresh = () => { window.applySearch?.(); updateCardStates(); };
  function updateCardStates() {
    $('critical-card').setAttribute('aria-pressed', String(criticalOnly));
    $('transit-card').setAttribute('aria-pressed', String($('filter-status').value === 'EM DESLOCAMENTO'));
    $('gmg-card').setAttribute('aria-pressed', String($('filter-status').value === 'GMG ACOPLADO'));
  }
  function options(id, rows, key) {
    const select = $(id), selected = select.value;
    // "Nível 5" from the catalogue and "NÍVEL 5" are one option.
    const values = [...new Set(rows.map(row => String(row[key] ?? '').trim().toLocaleUpperCase('pt-BR')).filter(Boolean))].sort((a,b) => key === 'priority' ? rank(a)-rank(b) : a.localeCompare(b,'pt-BR'));
    if (selected && !values.includes(selected)) values.push(selected);
    if (JSON.stringify([...select.options].slice(1).map(o=>o.value)) === JSON.stringify(values)) return;
    const placeholder = select.options[0].textContent;
    select.replaceChildren(new Option(placeholder, ''), ...values.map(value=>new Option(value,value)));
    select.value = selected;
  }
  // `columns` (cell positions) limits the work to the ones that changed width.
  function fitRows(columns) {
    let fields = [...document.querySelectorAll('#records textarea')];
    // Text that never wraps keeps its height at any width.
    if (Array.isArray(columns)) fields = fields.filter(input => columns.includes(input.closest('td').cellIndex) && getComputedStyle(input).whiteSpace !== 'nowrap');
    if (!fields.length) return;
    const sheet = document.querySelector('.table-wrap');
    // All the reads together, so the page is laid out once and not once per field.
    // The room below keeps a page scrolled to the end from jumping while the fields are short.
    sheet.style.paddingBottom = '100000px';
    fields.forEach(input => { input.style.height = '26px'; });
    const heights = fields.map(input => input.offsetWidth ? Math.max(26, input.scrollHeight + 2) : 26);
    fields.forEach((input, index) => { input.style.height = `${heights[index]}px`; });
    sheet.style.paddingBottom = '';
  }
  function update(rows) {
    currentRows = rows.filter(row=>row.site);
    const total = currentRows.length;
    if ($('sheet-count')) $('sheet-count').textContent = `${total} ${total === 1 ? 'atendimento' : 'atendimentos'}`;
    const criticalCount = new Set(currentRows.filter(critical).map(row=>token(row.site))).size;
    const transit = currentRows.filter(row=>token(row.status)==='EM DESLOCAMENTO').length;
    const gmg = currentRows.filter(row=>token(row.status)==='GMG ACOPLADO').length;
    $('critical-count').textContent = criticalCount;
    for (const [name,count] of [['transit',transit],['gmg',gmg]]) {
      const percent = total ? Math.round(count/total*100) : 0;
      $(name+'-count').textContent = count;
      $(name+'-percent').textContent = `${percent}%`;
      $(name+'-progress').value = percent;
    }
    for (const [id,key] of Object.entries(filterFields)) options(id,currentRows,key);
    updateCardStates(); fitRows();
  }
  function matches(row) {
    return (!criticalOnly || critical(row)) && Object.entries(filterFields).every(([id,key])=>!$(id).value || token(row[key])===token($(id).value));
  }
  // Lista vazia por falha de leitura não é o mesmo que não haver atendimento.
  const emptyReport = () => !document.body.dataset.regions ? 'Nenhum atendimento registrado nesta regional.'
    : document.querySelector('.toolbar').dataset.sync === 'error' ? 'Nenhum atendimento carregado.'
    : 'Nenhum atendimento registrado nestas regiões.';
  function visible(count) {
    const empty = $('empty-results');
    empty.hidden = count > 0;
    if (!empty.hidden && desktop.matches) {
      const term = $('search').value.trim();
      const filtered = criticalOnly || Object.keys(filterFields).some(id=>$(id).value);
      copy.textContent = !term && !filtered ? emptyReport()
        : !term ? 'Nenhum atendimento corresponde aos filtros.'
        : `Nada encontrado para “${term}”${filtered ? ' com estes filtros' : ''}.`;
      reset.textContent = !filtered ? 'Limpar busca' : term ? 'Limpar busca e filtros' : 'Limpar filtros';
      reset.hidden = !term && !filtered;
    }
    requestAnimationFrame(() => fitRows());
  }
  function confirmed(rows) {
    const timestamps = rows.map(row=>Date.parse(row.updated_at)).filter(Number.isFinite);
    const date = timestamps.length ? new Date(Math.max(...timestamps)) : null;
    const time = $('last-cloud-update');
    if (date) {
      time.dateTime = date.toISOString();
      time.textContent = new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'}).format(date);
    } else { time.removeAttribute('datetime'); time.textContent = rows.length ? 'Não disponível' : 'Sem atendimentos'; }
  }
  function sync(message,state) {
    document.querySelector('.updated-card').dataset.sync=state;
    document.querySelector('.toolbar').dataset.sync=state;
    $('retry-sync').setAttribute('aria-busy',String(state==='pending'));
  }
  $('critical-card').addEventListener('click',()=>{criticalOnly=!criticalOnly;refresh();});
  for (const [id,status] of [['transit-card','EM DESLOCAMENTO'],['gmg-card','GMG ACOPLADO']]) {
    $(id).addEventListener('click',()=>{
      const field=$('filter-status');
      if (![...field.options].some(option=>option.value===status)) field.add(new Option(status,status));
      field.value=field.value===status?'':status;
      window.cellOptions?.sync(field);
      field.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
  Object.keys(filterFields).forEach(id=>$(id).addEventListener('change',refresh));
  function clear() {
    criticalOnly=false;
    Object.keys(filterFields).forEach(id=>{
      const field=$(id);
      field.value='';
      window.cellOptions?.sync(field);
    });
    $('search').value='';
    refresh();
  }
  $('clear-filters').addEventListener('click',clear);
  const empty=document.createElement('div');empty.id='empty-results';empty.className='empty-results';empty.hidden=true;
  const copy=document.createElement('p');copy.textContent='Nenhum atendimento corresponde aos filtros.';
  const reset=document.createElement('button');reset.type='button';reset.className='report-button';reset.textContent='Limpar filtros';reset.addEventListener('click',clear);
  empty.append(copy,reset);document.querySelector('.table-wrap').after(empty);
  new ResizeObserver(() => fitRows()).observe(document.querySelector('.table-wrap'));
  window.reportDashboard={update,matches,visible,confirmed,sync,fitRows,clear};
})();
