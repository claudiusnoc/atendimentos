/* Mobile chrome only: original table fields, sorting and cloud-save handlers stay intact. */
(() => {
  const records = document.getElementById('records');
  const wrapper = document.querySelector('.table-wrap');
  const mobile = matchMedia('(max-width: 767px), (max-width: 1023px) and (pointer: coarse)');
  if (!records || !wrapper) return;
  const tools = document.querySelector('.topbar-tools');
  const actions = document.querySelector('.report-heading-actions');
  const toggle = document.createElement('button');
  toggle.type = 'button'; toggle.className = 'mobile-only mobile-tools-toggle';
  toggle.setAttribute('aria-label','Ações do relatório'); toggle.setAttribute('aria-expanded','false');
  actions.id = 'mobile-report-actions'; toggle.setAttribute('aria-controls',actions.id);
  toggle.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M3 6h18M3 12h18M3 18h18"/><circle cx="8" cy="6" r="2" fill="white"/><circle cx="16" cy="12" r="2" fill="white"/><circle cx="9" cy="18" r="2" fill="white"/></svg>';
  toggle.addEventListener('click',() => {
    const open = tools.classList.toggle('mobile-tools-open');
    toggle.setAttribute('aria-expanded',String(open));
    if (!open) document.querySelector('.export-menu').open = false;
  });
  tools.append(toggle);
  const exit = document.createElement('button');
  exit.type = 'button'; exit.className = 'mobile-only report-button mobile-signout'; exit.textContent = 'Sair';
  exit.addEventListener('click',() => document.getElementById('signout-button').click()); actions.append(exit);
  const editRows = document.getElementById('edit-report-rows');
  const undo = document.getElementById('undo-mobile-removal');
  const table = records.closest('table');
  function editing(enabled) {
    table.classList.toggle('editing-rows', enabled);
    editRows.setAttribute('aria-pressed', String(enabled));
    editRows.textContent = enabled ? 'Concluir' : 'Editar linhas';
    records.querySelectorAll('.row-drag-handle').forEach(handle => { handle.draggable = !enabled; });
    window.cellOptions?.close();
  }
  editRows.addEventListener('click', () => editing(!table.classList.contains('editing-rows')));
  mobile.addEventListener('change', () => editing(false));
  document.getElementById('region-select').addEventListener('change', () => editing(false));
  undo.addEventListener('click', () => { undoRowRemoval(); schedule(); });

  let gesture = null;
  records.addEventListener('pointerdown', event => {
    const handle = event.target.closest('.row-drag-handle');
    if (!handle || !table.classList.contains('editing-rows') || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    if (!canReorderRows()) {
      setSyncStatus('Limpe a busca e os filtros para mover linhas.', 'neutral');
      return;
    }
    gesture = { id:event.pointerId, row:handle.closest('tr'), target:null };
    handle.setPointerCapture(event.pointerId);
    gesture.row.classList.add('is-dragging');
  });
  records.addEventListener('pointermove', event => {
    if (gesture?.id !== event.pointerId) return;
    if (gesture.target) delete gesture.target.dataset.dropPosition;
    const target = document.elementFromPoint(event.clientX,event.clientY)?.closest('#records tr');
    gesture.target = target && target !== gesture.row ? target : null;
    if (!gesture.target) return;
    const bounds = target.getBoundingClientRect();
    target.dataset.dropPosition = event.clientY > bounds.top + bounds.height / 2 ? 'after' : 'before';
  });
  function finishGesture(event) {
    if (gesture?.id !== event.pointerId) return;
    const {row,target} = gesture;
    gesture = null;
    row.classList.remove('is-dragging');
    if (!target) return;
    const after = target.dataset.dropPosition === 'after';
    delete target.dataset.dropPosition;
    if (event.type === 'pointerup') moveRowTo(row,target,after);
  }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) records.addEventListener(type,finishGesture);
  let frame = 0;
  function render() {
    frame = 0;
    const claro = document.body.dataset.viewerMode === 'claro';
    undo.hidden = claro || !removedRowsUndo.length;
    editRows.hidden = claro;
    exit.hidden = claro || document.getElementById('signout-button').hidden;
    const addRow = document.getElementById('add-row-button');
    if (addRow) addRow.hidden = claro;
    if (table.classList.contains("editing-rows")) records.querySelectorAll(".row-drag-handle[draggable=true]").forEach(handle => { handle.draggable = false; });
    for (const row of records.rows) {
      for (const cell of row.cells) {
        const field = cell.querySelector('.cell-input');
        if (!field || cell.dataset.label === 'Observação') continue;
        let preview = cell.querySelector('.mobile-field-value');
        if (!preview) {
          preview = document.createElement('span');
          preview.className = 'mobile-field-value';
          preview.setAttribute('aria-hidden', 'true');
          cell.append(preview);
        }
        const value = field.tagName === 'SELECT' ? field.selectedOptions[0]?.textContent || '' : field.value;
        if (preview.textContent !== (value || '—')) preview.textContent = value || '—';
        if (field.matches('.status-input, .priority-input')) {
          const paint = getComputedStyle(field);
          preview.dataset.priority = field.dataset.priority || '';
          preview.dataset.status = field.dataset.status || '';
          if (!preview.dataset.priority) delete preview.dataset.priority;
          if (!preview.dataset.status) delete preview.dataset.status;
          preview.style.backgroundColor = paint.backgroundColor;
          preview.style.backgroundImage = paint.backgroundImage;
          preview.style.color = paint.color;
          preview.style.border = paint.border;
          preview.style.borderRadius = paint.borderRadius;
          preview.style.boxShadow = paint.boxShadow;
          preview.style.textShadow = paint.textShadow;
        }
        if (field.matches('.status-input, .priority-input, .technician-input, .site-input')) {
          preview.style.fontSize = '';
          if (mobile.matches && preview.clientWidth) {
            let size = parseFloat(getComputedStyle(preview).fontSize);
            const floor = field.matches('.priority-input, .status-input') ? 5 : 5.8;
            const targetWidth = field.matches('.priority-input, .status-input') ? Math.max(0, preview.clientWidth - 2) : preview.clientWidth;
            while (preview.scrollWidth > targetWidth && size > floor) {
              size = Number((size - 0.2).toFixed(2));
              preview.style.fontSize = `${size}px`;
            }
          }
        }
      }
    }
    if (!mobile.matches) { wrapper.removeAttribute('tabindex'); wrapper.removeAttribute('aria-label'); return; }
    wrapper.tabIndex = 0; wrapper.setAttribute('aria-label','Atendimentos por estação');
    document.querySelectorAll('.report-filter .menu-select-trigger').forEach(trigger => {
      const select = trigger.previousElementSibling;
      trigger.dataset.mobileCaption = select.value || ({'filter-base':'Bases','filter-priority':'Níveis','filter-status':'Status'}[select.id] || 'Filtrar');
    });
    exit.hidden = claro || document.getElementById('signout-button').hidden;
  }
  function schedule() { if (!frame) frame = requestAnimationFrame(render); }
  records.addEventListener('input',schedule);
  records.addEventListener('change',schedule);
  window.addEventListener('beforeprint',render);
  document.querySelector('.report-filters').addEventListener('change',schedule);
  document.getElementById('shift-supervisor').addEventListener('change',schedule);
  new MutationObserver(schedule).observe(records,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
  new MutationObserver(schedule).observe(document.getElementById('signout-button'),{attributes:true,attributeFilter:['hidden']});
  mobile.addEventListener('change',() => { window.cellOptions?.close(); schedule(); });
  window.addEventListener('resize',schedule);
  new MutationObserver(schedule).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  schedule();
})();
