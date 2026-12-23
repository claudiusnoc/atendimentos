/* Mobile chrome + native compact edit drawer for supervisors. Original table fields, sorting, Tipologia lookup and cloud-save handlers stay intact. */
(() => {
  const records = document.getElementById('records');
  const wrapper = document.querySelector('.table-wrap');
  const mobile = matchMedia('(max-width: 767px), (max-width: 1023px) and (pointer: coarse)');
  if (!records || !wrapper) return;

  const tools = document.querySelector('.topbar-tools');
  const actions = document.querySelector('.report-heading-actions');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'mobile-only mobile-tools-toggle';
  toggle.setAttribute('aria-label', 'Ações do relatório');
  toggle.setAttribute('aria-expanded', 'false');
  if (actions) {
    actions.id = 'mobile-report-actions';
    toggle.setAttribute('aria-controls', actions.id);
  }
  toggle.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M3 6h18M3 12h18M3 18h18"/><circle cx="8" cy="6" r="2" fill="white"/><circle cx="16" cy="12" r="2" fill="white"/><circle cx="9" cy="18" r="2" fill="white"/></svg>';
  toggle.addEventListener('click', () => {
    const open = tools.classList.toggle('mobile-tools-open');
    toggle.setAttribute('aria-expanded', String(open));
  });
  tools?.append(toggle);

  const exit = document.createElement('button');
  exit.type = 'button';
  exit.className = 'mobile-only report-button mobile-signout';
  exit.textContent = 'Sair';
  exit.addEventListener('click', () => document.getElementById('signout-button')?.click());
  actions?.append(exit);

  const editRows = document.getElementById('edit-report-rows');
  const undo = document.getElementById('undo-mobile-removal');
  const addRowButton = document.getElementById('add-row-button');
  const regionSelect = document.getElementById('region-select');
  const sourceNote = document.getElementById('source-note');
  const table = records.closest('table');

  const isClaro = () => document.body.dataset.viewerMode === 'claro';
  const currentRegionName = () => document.body.dataset.region || regionSelect?.value || 'METRO';
  const cleanText = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
  const normalizeCode = value => String(value ?? '').toUpperCase().replace(/\s/g, '');
  const toPriorityToken = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, '-');
  const toStatusToken = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  const toTechToken = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  function getRowFields(row) {
    return {
      site: row.querySelector('.site-input'),
      priority: row.querySelector('.priority-input'),
      quantity: row.querySelector('.quantity-input'),
      technician: row.querySelector('.technician-input'),
      base: row.querySelector('.base-input'),
      failure: row.querySelector('.failure-input'),
      status: row.querySelector('.status-input'),
      notes: row.querySelector('.notes-input'),
    };
  }

  function getTechnicianList() {
    if (typeof technicianChoices !== 'undefined' && Array.isArray(technicianChoices) && technicianChoices.length) {
      return technicianChoices;
    }
    const preset = window.ATENDIMENTOS_TECHNICIANS?.[currentRegionName()];
    if (Array.isArray(preset?.technicians) && preset.technicians.length) return preset.technicians;
    return window.ATENDIMENTOS_OPTIONS?.technicians || [];
  }

  function getTechnicianBasesMap() {
    if (typeof technicianBases !== 'undefined' && technicianBases && Object.keys(technicianBases).length) {
      return technicianBases;
    }
    return window.ATENDIMENTOS_TECHNICIANS?.[currentRegionName()]?.technicianBases || window.ATENDIMENTOS_OPTIONS?.technicianBases || {};
  }

  function getFailureList() {
    if (typeof failureChoices !== 'undefined' && Array.isArray(failureChoices) && failureChoices.length) {
      return failureChoices;
    }
    return window.ATENDIMENTOS_OPTIONS?.failures || [];
  }

  function getStatusList() {
    if (typeof statusChoices !== 'undefined' && Array.isArray(statusChoices) && statusChoices.length) {
      return statusChoices;
    }
    return window.ATENDIMENTOS_OPTIONS?.statuses || [];
  }

  /* ---- Native compact bottom-sheet editor (<dialog>) for mobile supervisor ---- */
  const editorDialog = document.createElement('dialog');
  editorDialog.id = 'mobile-row-editor';
  editorDialog.className = 'mobile-editor-dialog';
  editorDialog.tabIndex = -1;
  editorDialog.setAttribute('closedby', 'any');
  editorDialog.setAttribute('aria-labelledby', 'mobile-editor-title');
  editorDialog.innerHTML = `
    <div class="mobile-editor-back" aria-hidden="true"><canvas class="mobile-editor-art"></canvas></div>
    <div class="mobile-editor-paper" aria-hidden="true"><span id="mobile-editor-region"></span></div>
    <svg class="mobile-editor-cast" aria-hidden="true"><path data-folder-front></path></svg>
    <form id="mobile-editor-form" class="mobile-editor-form" method="dialog" novalidate>
      <svg class="mobile-editor-rim" aria-hidden="true"><path data-folder-front></path></svg>
      <header class="mobile-editor-header">
        <div class="mobile-editor-heading">
          <h1 id="mobile-editor-title" class="mobile-editor-title">Editar atendimento</h1>
          <p id="me-site-hint" class="mobile-editor-hint" aria-live="polite"></p>
        </div>
        <button type="button" id="mobile-editor-close" class="mobile-editor-close" aria-label="Fechar edição">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>
        </button>
      </header>
      <div class="mobile-editor-body">
        <div class="mobile-editor-group">
          <div class="mobile-editor-field" data-combo="site">
            <label for="me-site">Estação</label>
            <input id="me-site" name="site" type="text" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" enterkeyhint="next" placeholder="Ex.: MGBHE01" aria-describedby="me-site-hint" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="me-site-list" />
            <div id="me-site-list" class="mobile-editor-suggestions" role="listbox" aria-label="Sugestões de estação" hidden></div>
          </div>
          <div class="mobile-editor-field">
            <label for="me-priority">Prioridade</label>
            <input id="me-priority" name="priority" type="text" autocomplete="off" spellcheck="false" enterkeyhint="next" placeholder="Definir" />
          </div>
          <div class="mobile-editor-field">
            <label for="me-quantity">Estações que carrega</label>
            <input id="me-quantity" name="quantity" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="next" placeholder="0" />
          </div>
        </div>
        <div class="mobile-editor-group">
          <div class="mobile-editor-field" data-combo="technician">
            <label for="me-technician">Técnico</label>
            <input id="me-technician" name="technician" type="text" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="next" placeholder="Buscar ou digitar" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="me-technician-list" />
            <button type="button" class="mobile-editor-list-btn" aria-label="Lista de técnicos da regional" aria-expanded="false" aria-controls="me-technician-list">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m7 10 5 5 5-5"/></svg>
            </button>
            <div id="me-technician-list" class="mobile-editor-suggestions" role="listbox" aria-label="Técnicos da regional" hidden></div>
          </div>
          <div class="mobile-editor-field">
            <label for="me-base">Base</label>
            <input id="me-base" name="base" type="text" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" enterkeyhint="next" placeholder="Automática" />
          </div>
        </div>
        <div class="mobile-editor-group">
          <div class="mobile-editor-field" data-combo="failure">
            <div class="mobile-editor-label"><label for="me-failure">Falha</label><span id="me-failure-note" class="mobile-editor-note" hidden>não cadastrada</span></div>
            <textarea id="me-failure" name="failure" rows="1" maxlength="40" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" enterkeyhint="next" placeholder="Escolher ou digitar" aria-autocomplete="list" aria-controls="me-failure-list" aria-describedby="me-failure-note"></textarea>
            <button type="button" class="mobile-editor-list-btn" aria-label="Lista de falhas" aria-expanded="false" aria-controls="me-failure-list">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m7 10 5 5 5-5"/></svg>
            </button>
            <div id="me-failure-list" class="mobile-editor-suggestions" role="listbox" aria-label="Lista de falhas" hidden></div>
          </div>
          <div class="mobile-editor-field" data-combo="status">
            <div class="mobile-editor-label"><label for="me-status">Status</label><span id="me-status-note" class="mobile-editor-note" hidden>não cadastrado</span></div>
            <textarea id="me-status" name="status" rows="1" maxlength="40" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" enterkeyhint="next" placeholder="Escolher ou digitar" aria-autocomplete="list" aria-controls="me-status-list" aria-describedby="me-status-note"></textarea>
            <button type="button" class="mobile-editor-list-btn" aria-label="Lista de status" aria-expanded="false" aria-controls="me-status-list">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m7 10 5 5 5-5"/></svg>
            </button>
            <div id="me-status-list" class="mobile-editor-suggestions" role="listbox" aria-label="Lista de status" hidden></div>
          </div>
        </div>
        <div class="mobile-editor-group">
          <div class="mobile-editor-field mobile-editor-field--notes">
            <label for="me-notes">Observação</label>
            <textarea id="me-notes" name="notes" rows="2" enterkeyhint="done" placeholder="Detalhes operacionais, previsão ou apoio…"></textarea>
          </div>
        </div>
      </div>
      <footer class="mobile-editor-footer">
        <button type="button" id="mobile-editor-delete" class="mobile-editor-delete">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6.5h16M9 6.5V4.5h6v2m-8.5 0 .8 13h9.4l.8-13"/></svg>
          <span>Excluir</span>
        </button>
        <button type="submit" value="done" id="mobile-editor-done" class="mobile-editor-done">Concluir</button>
        <div class="mobile-editor-confirm" role="group" aria-labelledby="mobile-editor-question" hidden>
          <p id="mobile-editor-question"></p>
          <button type="button" class="mobile-editor-keep">Manter</button>
          <button type="button" class="mobile-editor-remove">Excluir</button>
        </div>
      </footer>
    </form>
  `;
  document.body.append(editorDialog);

  const editorTitle = editorDialog.querySelector('#mobile-editor-title');
  const editorRegion = editorDialog.querySelector('#mobile-editor-region');
  const editorClose = editorDialog.querySelector('#mobile-editor-close');
  const editorDelete = editorDialog.querySelector('#mobile-editor-delete');
  const editorDone = editorDialog.querySelector('#mobile-editor-done');
  const meSite = editorDialog.querySelector('#me-site');
  const meSiteHint = editorDialog.querySelector('#me-site-hint');
  const meSiteList = editorDialog.querySelector('#me-site-list');
  const mePriority = editorDialog.querySelector('#me-priority');
  const meQuantity = editorDialog.querySelector('#me-quantity');
  const meBase = editorDialog.querySelector('#me-base');
  const meTechnician = editorDialog.querySelector('#me-technician');
  const meFailure = editorDialog.querySelector('#me-failure');
  const meStatus = editorDialog.querySelector('#me-status');
  const meNotes = editorDialog.querySelector('#me-notes');
  const editorBody = editorDialog.querySelector('.mobile-editor-body');
  const editorConfirm = editorDialog.querySelector('.mobile-editor-confirm');
  const editorKeep = editorDialog.querySelector('.mobile-editor-keep');
  const editorRemove = editorDialog.querySelector('.mobile-editor-remove');

  /* ---- Folder silhouette: same curves and artwork as the regional folders on the home screen ---- */
  const FOLDER_PALETTES = {
    BH: ['#e9c2b8', '#c2433f', '#22395e', '#6f97c2'],
    METRO: ['#16252c', '#3d5f68', '#a3201a', '#ff8a5c'],
    OESTE: ['#3e2850', '#8f6c9c', '#b3502f', '#eab08a'],
    'NORTE/LESTE': ['#134e5e', '#287d8a', '#263159', '#e8a849'],
    SUL: ['#d9e2ea', '#9fb4c7', '#bccbd8', '#ffffff'],
    'ZONA DA MATA': ['#173024', '#4f7a5a', '#a7843a', '#e9cf87'],
  };
  const editorBack = editorDialog.querySelector('.mobile-editor-back');
  const editorArt = editorDialog.querySelector('.mobile-editor-art');
  const editorForm = editorDialog.querySelector('.mobile-editor-form');

  function shapeFolder() {
    const w = editorDialog.clientWidth;
    if (!w) return;
    const tab = Math.round(w * (editorDialog.hasAttribute('data-new') ? 224 : 172) / 340);
    const back = Math.round(w * 146 / 340);
    const front = `M0 22A22 22 0 0 1 22 0L${tab - 54} 0C${tab - 28} 0 ${tab - 26} 32 ${tab} 32L${w - 22} 32A22 22 0 0 1 ${w} 54L${w} 3000L0 3000Z`;
    editorForm.style.clipPath = `path("${front}")`;
    editorDialog.querySelectorAll('[data-folder-front]').forEach(path => path.setAttribute('d', front));
    editorBack.style.clipPath = `path("M0 44A22 22 0 0 1 22 22L${back} 22C${back + 24} 22 ${back + 26} 0 ${back + 52} 0L${w - 22} 0A22 22 0 0 1 ${w} 22L${w} 3000L0 3000Z")`;
  }

  /* Reuse the artwork already painted on the open regional folder; its palette covers a session that skipped the home screen. */
  function paintFolderArt() {
    const region = currentRegionName();
    const [a, b, c, d] = FOLDER_PALETTES[region] || FOLDER_PALETTES.METRO;
    editorBack.style.background = `radial-gradient(60% 90px at 88% 12px, ${d}, transparent), radial-gradient(70% 110px at 48% 40px, ${c}, transparent), linear-gradient(100deg, ${a}, ${b})`;
    const folder = [...document.querySelectorAll('.regional-folder')].find(el => el.querySelector('.gf-title')?.textContent.trim() === region);
    const source = folder?.querySelector('canvas.gf-art');
    const w = editorDialog.clientWidth;
    editorArt.hidden = !(source?.dataset.ready === 'true' && source.width && w);
    if (editorArt.hidden) return;
    const h = Math.round(w * source.height / source.width);
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    editorArt.width = Math.round(w * ratio);
    editorArt.height = Math.round(h * ratio);
    editorArt.style.height = `${h}px`;
    editorArt.getContext('2d')?.drawImage(source, 0, 0, editorArt.width, editorArt.height);
  }

  /* Scroll only the sheet, so the field and its open list stay together in the space that is left. */
  function revealField(field) {
    if (!field) return;
    const view = editorBody.getBoundingClientRect();
    const box = field.getBoundingClientRect();
    if (box.bottom > view.bottom) editorBody.scrollTop += Math.min(box.bottom - view.bottom, box.top - view.top);
    else if (box.top < view.top) editorBody.scrollTop -= view.top - box.top;
  }

  /* Phones overlay the keyboard on the page: lift the folder above it and keep the active field in view. */
  function fitKeyboard() {
    const view = window.visualViewport;
    if (!view || !editorDialog.open || view.scale > 1.01) return;
    const typing = window.innerHeight - view.height > 80;
    const covered = Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop));
    editorDialog.style.setProperty('--editor-keyboard', typing ? `${covered}px` : '0px');
    if (typing) editorDialog.style.setProperty('--editor-room', `${Math.round(view.height)}px`);
    else editorDialog.style.removeProperty('--editor-room');
    editorDialog.toggleAttribute('data-keyboard', typing);
    if (typing && editorDialog.contains(document.activeElement)) revealField(document.activeElement.closest('.mobile-editor-field'));
  }
  new ResizeObserver(shapeFolder).observe(editorDialog);
  window.visualViewport?.addEventListener('resize', fitKeyboard);
  window.visualViewport?.addEventListener('scroll', fitKeyboard);

  let activeRow = null;
  let activeRecordId = '';
  let creating = false;
  let siteDirty = false;
  let siteSearchTimer = 0;
  let siteSearchSeq = 0;
  let rowObserver = null;
  let noteObserver = null;

  function resolveActiveRow() {
    if (activeRow && activeRow.isConnected) return activeRow;
    if (activeRecordId) {
      const found = [...records.rows].find(row => row.dataset.recordId === activeRecordId) || null;
      activeRow = found;
      return found;
    }
    return null;
  }

  /* Browsers without field-sizing need the height measured by hand. */
  const growsAlone = CSS.supports('field-sizing', 'content');
  function fitHeight(area) {
    if (growsAlone || !area.offsetParent) return;
    area.style.height = 'auto';
    area.style.height = `${area.scrollHeight + area.offsetHeight - area.clientHeight}px`;
  }

  /* app.js decides what counts as unregistered; the drawer only shows it, and stays neutral while the text is being typed. */
  function paintChoice(input, custom, typing) {
    const marked = !typing && Boolean(custom);
    if (marked) input.dataset.custom = 'true';
    else delete input.dataset.custom;
    editorDialog.querySelector(`#${input.id}-note`).hidden = !marked;
    fitHeight(input);
  }

  function paintEditorControls() {
    const pToken = toPriorityToken(mePriority.value);
    if (pToken) mePriority.dataset.priority = pToken;
    else delete mePriority.dataset.priority;
    if (pToken) editorDialog.dataset.priority = pToken;
    else delete editorDialog.dataset.priority;

    paintChoice(meFailure, window.isCustomFailure?.(meFailure.value), choices.failure.dirty);
    paintChoice(meStatus, window.isCustomStatus?.(meStatus.value), choices.status.dirty);
    const sToken = toStatusToken(meStatus.value);
    if (sToken && !choices.status.dirty && !meStatus.dataset.custom) meStatus.dataset.status = sToken;
    else delete meStatus.dataset.status;
    /* A long list of stations gets the full row width instead of an ellipsis. */
    meQuantity.closest('.mobile-editor-field').toggleAttribute('data-long', meQuantity.value.length > 14);
  }

  function hideSiteSuggestions() {
    meSiteList.hidden = true;
    meSiteList.replaceChildren();
    meSite.setAttribute('aria-expanded', 'false');
  }

  /* ---- Technician, failure and status: one field that opens the registered list, filters it and accepts new text ---- */
  const looseText = value => cleanText(value).replace(/[^a-z0-9]+/g, ' ').trim();
  function createChoice(key, { items, decorate, canonical, live = false, enterPicksFirst = false, next }) {
    const field = editorDialog.querySelector(`[data-combo="${key}"]`);
    const input = field.querySelector('input, textarea');
    const list = field.querySelector('.mobile-editor-suggestions');
    const listButton = field.querySelector('.mobile-editor-list-btn');
    const expand = open => {
      list.hidden = !open;
      listButton.setAttribute('aria-expanded', String(open));
      if (input.getAttribute('role') === 'combobox') input.setAttribute('aria-expanded', String(open));
    };
    const resolve = text => {
      const loose = looseText(text);
      return (loose && items().find(item => looseText(item) === loose)) || canonical(text);
    };
    const choice = {
      field, input, list, dirty: false,
      close() {
        if (list.hidden) return;
        expand(false);
        list.replaceChildren();
      },
      commit() {
        if (!choice.dirty) return;
        choice.dirty = false;
        input.value = resolve(input.value);
        pushField(key, input.value, { commit: true });
        syncDrawerFromRow();
      },
      open(query = '') {
        const loose = looseText(query);
        const all = items();
        const current = looseText(input.value);
        const options = all.filter(item => looseText(item).includes(loose)).map(item => {
          const option = suggestion(item, () => pick(item));
          option.setAttribute('aria-selected', String(looseText(item) === current));
          decorate?.(option, item);
          return option;
        });
        if (query.trim() && !all.some(item => looseText(item) === loose)) {
          const text = resolve(query);
          const option = suggestion(`Usar "${text}"`, () => pick(text));
          option.classList.add('mobile-editor-suggestion--custom');
          options.push(option);
        }
        list.replaceChildren(...options);
        expand(options.length > 0);
        const selected = list.querySelector('[aria-selected="true"]');
        list.scrollTop = selected ? selected.offsetTop - list.offsetTop - 44 : 0;
        revealField(field);
      },
    };
    function pick(text) {
      input.value = text;
      choice.dirty = true;
      choice.commit();
      choice.close();
      editorDialog.focus({ preventScroll: true });
    }
    let fresh = false;
    input.addEventListener('focus', () => {
      settleOthers(key);
      fresh = true;
      input.select();
      if (list.hidden) choice.open();
    });
    /* The tap that focuses would drop the selection: select again, so typing replaces the old text. */
    input.addEventListener('click', () => {
      if (fresh) input.select();
      fresh = false;
      if (list.hidden) choice.open();
    });
    input.addEventListener('input', () => {
      fresh = false;
      choice.dirty = true;
      if (live) {
        pushField(key, input.value);
        syncDrawerFromRow();
      } else paintEditorControls();
      choice.open(input.value);
    });
    input.addEventListener('blur', () => choice.commit());
    input.addEventListener('keydown', event => {
      if (event.isComposing) return;
      if (event.key === 'ArrowDown' && !list.hidden) {
        event.preventDefault();
        list.querySelector('button')?.focus();
      }
      if (event.key !== 'Enter') return;
      event.preventDefault();
      const first = enterPicksFirst && choice.dirty && input.value.trim() && !list.hidden ? list.querySelector('button') : null;
      if (first) first.click();
      choice.commit();
      choice.close();
      next().focus({ preventScroll: true });
    });
    /* Keep the focus in the field while a list option is tapped, or half-typed text would be saved first. */
    list.addEventListener('mousedown', event => event.preventDefault());
    list.addEventListener('keydown', event => {
      const step = { ArrowDown: 'nextElementSibling', ArrowUp: 'previousElementSibling' }[event.key];
      if (!step) return;
      event.preventDefault();
      (document.activeElement[step] || input).focus();
    });
    listButton.addEventListener('mousedown', event => event.preventDefault());
    listButton.addEventListener('click', () => {
      settleOthers(key);
      if (list.hidden) choice.open();
      else choice.close();
    });
    return choice;
  }

  function suggestion(text, onPick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mobile-editor-suggestion';
    button.setAttribute('role', 'option');
    button.setAttribute('aria-selected', 'false');
    const label = document.createElement('span');
    label.className = 'mobile-editor-suggestion-name';
    label.textContent = text;
    button.append(label);
    button.addEventListener('click', onPick);
    return button;
  }
  function addMeta(option, text) {
    if (!text) return;
    const meta = document.createElement('span');
    meta.className = 'mobile-editor-suggestion-meta';
    meta.textContent = text;
    option.append(meta);
  }

  const upperText = value => String(value ?? '').replace(/\s+/g, ' ').trim().toLocaleUpperCase('pt-BR');
  const choices = {
    technician: createChoice('technician', {
      items: getTechnicianList,
      decorate: (option, name) => addMeta(option, getTechnicianBasesMap()[toTechToken(name)]),
      canonical: text => text.trim(),
      live: true,
      enterPicksFirst: true,
      next: () => meFailure,
    }),
    failure: createChoice('failure', {
      items: getFailureList,
      canonical: text => window.canonicalFailure?.(text) ?? upperText(text),
      next: () => meStatus,
    }),
    status: createChoice('status', {
      items: getStatusList,
      decorate: (option, name) => {
        const swatch = document.createElement('i');
        swatch.className = 'mobile-editor-swatch';
        swatch.dataset.status = toStatusToken(name);
        option.prepend(swatch);
      },
      canonical: text => window.canonicalStatus?.(text) ?? upperText(text),
      next: () => meNotes,
    }),
  };
  /* Leaving a field saves what was typed and folds its list. */
  function settleOthers(active) {
    if (active !== 'site') {
      commitSiteIfDirty();
      hideSiteSuggestions();
    }
    for (const [key, choice] of Object.entries(choices)) {
      if (key === active) continue;
      choice.commit();
      choice.close();
    }
  }

  function updateSiteHint(row) {
    if (!row) {
      meSiteHint.textContent = '';
      delete meSiteHint.dataset.state;
      return;
    }
    const siteVal = normalizeCode(meSite.value);
    if (!siteVal) {
      meSiteHint.textContent = '';
      delete meSiteHint.dataset.state;
      return;
    }
    if (row.dataset.validSite === 'true' && normalizeCode(getRowFields(row).site?.value) === siteVal) {
      meSiteHint.textContent = 'Tipologia confirmada';
      meSiteHint.dataset.state = 'ok';
      return;
    }
    const noteText = sourceNote?.textContent || '';
    if (!siteDirty && /não localizada na Tipologia/i.test(noteText)) {
      meSiteHint.textContent = 'Não localizada na Tipologia';
      meSiteHint.dataset.state = 'warn';
      return;
    }
    if (!siteDirty) {
      meSiteHint.textContent = '';
      delete meSiteHint.dataset.state;
    }
  }

  function syncDrawerFromRow({ forceAll = false } = {}) {
    const row = resolveActiveRow();
    if (!row) return;
    const f = getRowFields(row);
    if (forceAll || document.activeElement !== meSite) {
      meSite.value = f.site?.value || '';
    }
    if (forceAll || document.activeElement !== mePriority) {
      mePriority.value = f.priority?.value || '';
    }
    if (forceAll || document.activeElement !== meQuantity) {
      meQuantity.value = f.quantity?.value || '';
    }
    for (const [key, choice] of Object.entries(choices)) {
      if (forceAll || (!choice.dirty && document.activeElement !== choice.input)) choice.input.value = f[key]?.value || '';
    }
    if (forceAll || document.activeElement !== meBase) {
      meBase.value = f.base?.value || '';
    }
    if (forceAll || document.activeElement !== meNotes) {
      meNotes.value = f.notes?.value || '';
    }
    paintTitle();
    editorRegion.textContent = currentRegionName();
    paintEditorControls();
    updateSiteHint(row);
  }

  function paintTitle() {
    editorTitle.textContent = creating ? 'Novo atendimento' : normalizeCode(meSite.value) || 'Sem estação';
  }

  function pushField(key, value, { commit = false } = {}) {
    const row = resolveActiveRow();
    if (!row) return;
    const target = getRowFields(row)[key];
    if (!target) return;
    if (target.value !== value) target.value = value;
    target.dispatchEvent(new Event('input', { bubbles: true }));
    if (commit) target.dispatchEvent(new Event('change', { bubbles: true }));
    /* Prevent the desktop cell-options floating listbox from opening behind the mobile drawer. */
    window.cellOptions?.close({ animate: false });
  }

  function commitSiteIfDirty() {
    if (!siteDirty) return;
    siteDirty = false;
    window.clearTimeout(siteSearchTimer);
    siteSearchSeq++;
    const code = normalizeCode(meSite.value);
    meSite.value = code;
    paintTitle();
    if (code) {
      meSiteHint.textContent = 'Consultando Tipologia…';
      meSiteHint.dataset.state = 'loading';
    } else {
      meSiteHint.textContent = '';
      delete meSiteHint.dataset.state;
    }
    pushField('site', code, { commit: true });
    hideSiteSuggestions();
  }

  /* The whole plant, not only the open region: the server list first, the local reference when it fails. */
  const areaByBase = {};
  for (const [region, preset] of Object.entries(window.ATENDIMENTOS_TECHNICIANS || {})) {
    for (const base of Object.values(preset?.technicianBases || {})) areaByBase[base] ||= region;
  }
  const areaName = value => (value === 'BH' ? value : String(value || '').toLocaleLowerCase('pt-BR').replace(/(^|[\s/])(?!d[aeo]s?\s)\p{L}/gu, letter => letter.toLocaleUpperCase('pt-BR')));
  const plantBases = () => ({ ...window.ATENDIMENTOS_SITE_BASES, ...(typeof referenceSiteBases !== 'undefined' ? referenceSiteBases : {}) });
  function searchPlant(query) {
    const codes = Object.keys(plantBases()).filter(code => code.includes(query));
    return [...codes.filter(code => code.startsWith(query)), ...codes.filter(code => !code.startsWith(query))];
  }

  function renderSiteSuggestions(items, { details = [], emptyText = '' } = {}) {
    const bases = plantBases();
    const known = new Map((Array.isArray(details) ? details : []).map(detail => [detail?.site, detail]));
    const options = items.slice(0, 16).map(site => {
      const base = known.get(site)?.base || bases[site] || '';
      const option = suggestion(site, () => {
        window.clearTimeout(siteSearchTimer);
        siteSearchSeq++;
        siteDirty = false;
        meSite.value = site;
        paintTitle();
        meSiteHint.textContent = 'Consultando Tipologia…';
        meSiteHint.dataset.state = 'loading';
        hideSiteSuggestions();
        pushField('site', site, { commit: true });
        meTechnician.focus({ preventScroll: true });
      });
      option.setAttribute('aria-selected', String(normalizeCode(meSite.value) === site));
      addMeta(option, [base === 'N/A' ? '' : base, areaName(known.get(site)?.cluster || areaByBase[base])].filter(Boolean).join(' · '));
      return option;
    });
    if (!options.length && emptyText) {
      const empty = document.createElement('div');
      empty.className = 'mobile-editor-suggestion-empty';
      empty.textContent = emptyText;
      options.push(empty);
    }
    meSiteList.replaceChildren(...options);
    meSiteList.scrollTop = 0;
    meSiteList.hidden = !options.length;
    meSite.setAttribute('aria-expanded', String(options.length > 0));
    revealField(meSite.closest('.mobile-editor-field'));
  }

  function triggerSiteSearch() {
    window.clearTimeout(siteSearchTimer);
    const query = normalizeCode(meSite.value);
    const seq = ++siteSearchSeq;
    if (query.length < 2) {
      hideSiteSuggestions();
      return;
    }
    siteSearchTimer = window.setTimeout(async () => {
      let result = null;
      try {
        if (typeof request === 'function') result = await request(`/api/sites?q=${encodeURIComponent(query)}`);
      } catch { /* The local reference below still covers the whole plant. */ }
      if (seq !== siteSearchSeq || normalizeCode(meSite.value) !== query || !editorDialog.open) return;
      const items = Array.isArray(result?.items) ? result.items : searchPlant(query);
      renderSiteSuggestions(items, { details: result?.details, emptyText: result ? 'Nenhuma estação encontrada na Tipologia.' : 'Sem conexão para consultar a Tipologia.' });
    }, 180);
  }

  meSite.addEventListener('input', () => {
    const normalized = normalizeCode(meSite.value);
    if (meSite.value !== normalized) meSite.value = normalized;
    siteDirty = true;
    paintTitle();
    meSiteHint.textContent = '';
    delete meSiteHint.dataset.state;
    pushField('site', normalized, { commit: false });
    syncDrawerFromRow();
    triggerSiteSearch();
  });

  meSiteList.addEventListener('mousedown', event => event.preventDefault());
  meSite.addEventListener('focus', () => meSite.select());

  meSite.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      const firstOption = !meSiteList.hidden ? meSiteList.querySelector('.mobile-editor-suggestion') : null;
      if (firstOption) firstOption.click();
      else {
        commitSiteIfDirty();
        meTechnician.focus({ preventScroll: true });
      }
    }
  });

  mePriority.addEventListener('input', () => {
    paintEditorControls();
    pushField('priority', mePriority.value, { commit: false });
  });
  mePriority.addEventListener('change', () => {
    paintEditorControls();
    pushField('priority', mePriority.value, { commit: true });
  });

  meQuantity.addEventListener('input', () => pushField('quantity', meQuantity.value, { commit: false }));
  meQuantity.addEventListener('change', () => {
    pushField('quantity', meQuantity.value, { commit: true });
    paintEditorControls();
  });

  meBase.addEventListener('input', () => {
    const up = meBase.value.toUpperCase();
    if (meBase.value !== up) meBase.value = up;
    pushField('base', up, { commit: false });
  });
  meBase.addEventListener('change', () => pushField('base', meBase.value.toUpperCase(), { commit: true }));

  meNotes.addEventListener('input', () => pushField('notes', meNotes.value, { commit: false }));
  meNotes.addEventListener('change', () => pushField('notes', meNotes.value, { commit: true }));

  const comboOf = target => target.closest?.('[data-combo]')?.dataset.combo || '';
  editorDialog.addEventListener('focusin', event => {
    /* Folding an open list moves the header: wait for the click, or the close button slips from under the finger. */
    if (event.target !== editorClose && event.target !== editorDialog) settleOthers(comboOf(event.target));
  });
  editorDialog.addEventListener('click', event => {
    if (event.target.isConnected) settleOthers(comboOf(event.target));
  });

  /* Escape folds what is open first: a list, then the delete question, then the drawer. */
  editorDialog.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const listOpen = editorDialog.querySelector('.mobile-editor-suggestions:not([hidden])');
    if (!listOpen && editorConfirm.hidden) return;
    event.preventDefault();
    event.stopPropagation();
    if (listOpen) settleOthers('');
    else askRemoval(false);
  });

  editorClose.addEventListener('click', () => editorDialog.close('close'));

  const rowIsEmpty = row => Object.values(getRowFields(row)).every(field => !field?.value.trim());

  function askRemoval(asking) {
    if (asking) editorDialog.querySelector('#mobile-editor-question').textContent = `Excluir ${normalizeCode(meSite.value) || 'este atendimento'}?`;
    editorConfirm.hidden = !asking;
    editorDelete.hidden = asking;
    editorDone.hidden = asking;
    if (editorDialog.open) (asking ? editorKeep : editorDelete).focus({ preventScroll: true });
  }
  editorDelete.addEventListener('click', () => {
    const row = resolveActiveRow();
    if (!row || (creating && rowIsEmpty(row))) editorDialog.close('delete');
    else askRemoval(true);
  });
  editorKeep.addEventListener('click', () => askRemoval(false));
  editorRemove.addEventListener('click', () => {
    const row = resolveActiveRow();
    editorDialog.close('delete');
    if (!row) return;
    finishRow('delete');
    commitRowRemoval(row);
    schedule();
  });

  /* Saves what is pending and lets go of the row. A new row closed without any text leaves nothing behind. */
  function finishRow(outcome) {
    const row = resolveActiveRow();
    if (outcome === 'delete') {
      siteDirty = false;
      for (const choice of Object.values(choices)) choice.dirty = false;
    }
    settleOthers('');
    window.clearTimeout(siteSearchTimer);
    siteSearchSeq++;
    rowObserver?.disconnect();
    rowObserver = null;
    noteObserver?.disconnect();
    noteObserver = null;
    activeRow = null;
    activeRecordId = '';
    if (creating && row && rowIsEmpty(row)) removeHistoryRow({ row });
    creating = false;
    schedule();
  }

  editorDialog.addEventListener('close', () => {
    /* The close event arrives late: another row may already be open. */
    if (editorDialog.open) return;
    const outcome = editorDialog.returnValue;
    editorDialog.returnValue = '';
    finishRow(outcome);
  });

  /* Fallback for browsers without native <dialog closedby="any"> (e.g., Safari). */
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = event => {
      const rect = editorDialog.getBoundingClientRect();
      return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
    };
    let pressedOutside = false;
    editorDialog.addEventListener('pointerdown', event => {
      pressedOutside = outside(event);
    });
    editorDialog.addEventListener('pointerup', event => {
      if (pressedOutside && outside(event)) editorDialog.close('backdrop');
      pressedOutside = false;
    });
  }

  function openEditor(row, { isNew = false } = {}) {
    if (!row || !mobile.matches || isClaro() || table.classList.contains('editing-rows')) return;
    if (editorDialog.open) editorDialog.close('switch');
    if (activeRow) finishRow('switch');
    window.cellOptions?.close();

    activeRow = row;
    activeRecordId = row.dataset.recordId || '';
    creating = isNew;
    siteDirty = false;
    editorDialog.toggleAttribute('data-new', isNew);
    editorDelete.lastElementChild.textContent = isNew ? 'Descartar' : 'Excluir';
    editorDone.textContent = isNew ? 'Adicionar' : 'Concluir';
    askRemoval(false);
    syncDrawerFromRow({ forceAll: true });

    rowObserver?.disconnect();
    rowObserver = new MutationObserver(() => {
      if (editorDialog.open) syncDrawerFromRow();
    });
    rowObserver.observe(row, {
      attributes: true,
      subtree: true,
      attributeFilter: ['data-valid-site', 'data-resolved-site', 'data-priority', 'data-status', 'data-custom'],
    });

    noteObserver?.disconnect();
    if (sourceNote) {
      noteObserver = new MutationObserver(() => {
        if (editorDialog.open) syncDrawerFromRow();
      });
      noteObserver.observe(sourceNote, { childList: true, characterData: true, subtree: true });
    }

    editorDialog.showModal();
    shapeFolder();
    paintFolderArt();
    fitKeyboard();
    editorBody.scrollTop = 0;
    fitHeight(meFailure);
    fitHeight(meStatus);
    if (isNew || !meSite.value.trim()) {
      meSite.focus({ preventScroll: true });
    } else {
      editorDialog.focus({ preventScroll: true });
    }
  }

  /* Open editor on row tap/click or Enter/Space on mobile supervisor mode. */
  records.addEventListener('click', event => {
    if (!mobile.matches || isClaro() || table.classList.contains('editing-rows')) return;
    if (event.target.closest('.row-tools')) return;
    const row = event.target.closest('tr');
    if (!row || !records.contains(row)) return;
    openEditor(row);
  });

  records.addEventListener('keydown', event => {
    if (!mobile.matches || isClaro() || table.classList.contains('editing-rows')) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const row = event.target.closest('tr');
    if (!row || event.target !== row) return;
    event.preventDefault();
    openEditor(row);
  });

  /* When tapping '+' on mobile, open the compact drawer directly for the new row. */
  addRowButton?.addEventListener('click', () => {
    if (!mobile.matches || isClaro()) return;
    const newRow = records.lastElementChild;
    if (!newRow) return;
    if (table.classList.contains('editing-rows')) editing(false);
    window.cellOptions?.close();
    newRow.querySelector('.site-input')?.blur();
    openEditor(newRow, { isNew: true });
  });

  /* The add button reads as the last line of the list; row mode swaps it for a short instruction. */
  const addLabel = document.createElement('span');
  addLabel.className = 'mobile-add-label';
  addLabel.textContent = 'Adicionar linha';
  addRowButton?.append(addLabel);
  const orderHint = document.createElement('span');
  orderHint.className = 'mobile-order-hint';
  orderHint.textContent = 'Arraste para mudar a ordem';
  orderHint.hidden = true;
  addRowButton?.after(orderHint);

  /* ---- Row reorder / delete mode ---- */
  function editing(enabled) {
    if (enabled && editorDialog.open) editorDialog.close('editing-rows');
    table.classList.toggle('editing-rows', enabled);
    editRows?.setAttribute('aria-pressed', String(enabled));
    if (editRows) editRows.textContent = enabled ? 'Concluir' : 'Editar linhas';
    orderHint.hidden = !enabled;
    records.querySelectorAll('.row-drag-handle').forEach(handle => { handle.draggable = !enabled; });
    window.cellOptions?.close();
    schedule();
  }
  editRows?.addEventListener('click', () => editing(!table.classList.contains('editing-rows')));
  mobile.addEventListener('change', () => {
    editing(false);
    if (!mobile.matches && editorDialog.open) editorDialog.close('viewport');
  });
  regionSelect?.addEventListener('change', () => {
    editing(false);
    if (editorDialog.open) editorDialog.close('region');
  });
  undo?.addEventListener('click', () => { undoRowRemoval(); schedule(); });

  let gesture = null;
  records.addEventListener('pointerdown', event => {
    const handle = event.target.closest('.row-drag-handle');
    if (!handle || !table.classList.contains('editing-rows') || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    if (!canReorderRows()) {
      setSyncStatus('Limpe a busca e os filtros para mover linhas.', 'neutral');
      return;
    }
    gesture = { id: event.pointerId, row: handle.closest('tr'), target: null };
    handle.setPointerCapture(event.pointerId);
    gesture.row.classList.add('is-dragging');
  });
  records.addEventListener('pointermove', event => {
    if (gesture?.id !== event.pointerId) return;
    if (gesture.target) delete gesture.target.dataset.dropPosition;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('#records tr');
    gesture.target = target && target !== gesture.row ? target : null;
    if (!gesture.target) return;
    const bounds = target.getBoundingClientRect();
    target.dataset.dropPosition = event.clientY > bounds.top + bounds.height / 2 ? 'after' : 'before';
  });
  function finishGesture(event) {
    if (gesture?.id !== event.pointerId) return;
    const { row, target } = gesture;
    gesture = null;
    row.classList.remove('is-dragging');
    if (!target) return;
    const after = target.dataset.dropPosition === 'after';
    delete target.dataset.dropPosition;
    if (event.type === 'pointerup') moveRowTo(row, target, after);
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) records.addEventListener(type, finishGesture);

  /* ---- Compact mobile table rendering & auto-fit ---- */
  /* Quantity and base read as a second line under station and technician; their headers keep both sort actions. */
  const PAIRED_FIELDS = { site: ['quantity', 'Carrega', 'Estações que carrega'], technician: ['base', 'Base', 'Base técnica'] };
  for (const [host, [key, caption]] of Object.entries(PAIRED_FIELDS)) {
    const origin = table.querySelector(`thead button[data-sort-key="${key}"]`);
    const head = table.querySelector(`thead th[data-sort-key="${host}"]`);
    if (!origin || !head) continue;
    const proxy = document.createElement('button');
    proxy.type = 'button';
    proxy.className = 'mobile-sort-secondary';
    proxy.textContent = caption;
    proxy.addEventListener('click', () => origin.click());
    const mirror = () => {
      proxy.dataset.direction = origin.dataset.direction || '';
      proxy.setAttribute('aria-pressed', origin.getAttribute('aria-pressed') || 'false');
      proxy.setAttribute('aria-label', origin.title || origin.getAttribute('aria-label') || caption);
    };
    mirror();
    new MutationObserver(mirror).observe(origin, { attributes: true, attributeFilter: ['data-direction', 'aria-pressed', 'title'] });
    head.append(proxy);
  }

  function renderPairedField(row, host) {
    const [key, , label] = PAIRED_FIELDS[host];
    const fields = getRowFields(row);
    const cell = fields[host]?.closest('td');
    if (!cell) return;
    let line = cell.querySelector('.mobile-field-sub');
    if (!line) {
      line = document.createElement('span');
      line.className = 'mobile-field-sub';
      const name = document.createElement('span');
      name.className = 'sr-only';
      name.textContent = `${label}: `;
      line.append(name, document.createElement('span'));
      // Só aparece com mais de uma região marcada (mobile-report.css).
      if (host === 'site' && document.body.dataset.viewerMode === 'claro') line.append(window.regionMark(row.dataset.region));
      cell.append(line);
    }
    const text = fields[key]?.value.trim() || '—';
    const value = line.children[1];
    if (value.textContent !== text) value.textContent = text;
  }

  /* Shrink only text that is really wider than its cell: read every width first, then write. */
  function fitPreviews(previews) {
    const range = document.createRange();
    const updates = [];
    for (const preview of previews) {
      const style = getComputedStyle(preview);
      const room = preview.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      if (room <= 0) continue;
      range.selectNodeContents(preview);
      const width = range.getBoundingClientRect().width;
      const size = parseFloat(style.fontSize);
      if (width > room + .5) updates.push([preview, Math.max(8, Math.floor(size * room / width * 10) / 10)]);
    }
    for (const [preview, size] of updates) preview.style.fontSize = `${size}px`;
    /* Free text can hold one word wider than the column even at the smallest size: only then may it break. */
    for (const [preview] of updates) {
      if (preview.hasAttribute('data-custom') && preview.scrollWidth > preview.clientWidth) preview.style.cssText = 'overflow-wrap: anywhere';
    }
  }

  let frame = 0;
  function render() {
    frame = 0;
    const claro = isClaro();
    const rowEditable = mobile.matches && !claro && !table.classList.contains('editing-rows');
    if (undo) undo.hidden = claro || !removedRowsUndo.length;
    if (editRows) editRows.hidden = claro;
    const signoutBtn = document.getElementById('signout-button');
    exit.hidden = claro || Boolean(signoutBtn?.hidden);
    if (addRowButton) addRowButton.hidden = claro || (mobile.matches && table.classList.contains('editing-rows'));
    if (table.classList.contains('editing-rows')) {
      records.querySelectorAll('.row-drag-handle[draggable=true]').forEach(handle => { handle.draggable = false; });
    }

    const previews = [];
    for (const row of records.rows) {
      if (rowEditable) {
        if (row.getAttribute('tabindex') !== '0') row.setAttribute('tabindex', '0');
        const siteLabel = row.querySelector('.site-input')?.value?.trim();
        row.setAttribute('aria-label', siteLabel ? `Editar atendimento ${siteLabel}` : 'Editar atendimento');
      } else {
        if (row.hasAttribute('tabindex')) row.removeAttribute('tabindex');
        if (row.hasAttribute('aria-label')) row.removeAttribute('aria-label');
      }

      for (const cell of row.cells) {
        const field = cell.querySelector('.cell-input');
        if (!field) continue;
        if (rowEditable) {
          if (field.getAttribute('tabindex') !== '-1') field.setAttribute('tabindex', '-1');
        } else if (!mobile.matches && field.getAttribute('tabindex') === '-1') {
          field.removeAttribute('tabindex');
        }
        if (cell.dataset.label === 'Observação') continue;

        let preview = cell.querySelector('.mobile-field-value');
        if (!preview) {
          preview = document.createElement('span');
          preview.className = 'mobile-field-value';
          preview.setAttribute('aria-hidden', 'true');
          cell.append(preview);
        }
        const value = field.tagName === 'SELECT' ? field.selectedOptions[0]?.textContent || '' : field.value;
        if (preview.textContent !== (value || '—')) preview.textContent = value || '—';
        const custom = field.dataset.custom === 'true';
        if (preview.hasAttribute('data-custom') !== custom) preview.toggleAttribute('data-custom', custom);
        if (custom) {
          /* The unregistered mark has its own finish: drop the block copied from the table field. */
          preview.removeAttribute('style');
          preview.removeAttribute('data-status');
        } else if (field.matches('.status-input, .priority-input')) {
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
        if (preview.style.fontSize) preview.style.fontSize = '';
        previews.push(preview);
      }
      renderPairedField(row, 'site');
      renderPairedField(row, 'technician');
    }
    if (mobile.matches) fitPreviews(previews);

    if (editorDialog.open) {
      if (!resolveActiveRow()) editorDialog.close('removed');
      else syncDrawerFromRow();
    }

    if (!mobile.matches) {
      wrapper.removeAttribute('tabindex');
      wrapper.removeAttribute('aria-label');
      return;
    }
    wrapper.tabIndex = 0;
    wrapper.setAttribute('aria-label', 'Atendimentos por estação');
    document.querySelectorAll('.report-filter .menu-select-trigger').forEach(trigger => {
      const select = trigger.previousElementSibling;
      trigger.dataset.mobileCaption = select.value || ({ 'filter-base': 'Bases', 'filter-priority': 'Níveis', 'filter-status': 'Status' }[select.id] || 'Filtrar');
    });
    exit.hidden = claro || Boolean(signoutBtn?.hidden);
  }

  function schedule() { if (!frame) frame = requestAnimationFrame(render); }
  records.addEventListener('input', schedule);
  records.addEventListener('change', schedule);
  window.addEventListener('beforeprint', render);
  document.querySelector('.report-filters')?.addEventListener('change', schedule);
  document.getElementById('shift-supervisor')?.addEventListener('change', schedule);
  new MutationObserver(schedule).observe(records, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'data-custom'] });
  const signoutEl = document.getElementById('signout-button');
  if (signoutEl) new MutationObserver(schedule).observe(signoutEl, { attributes: true, attributeFilter: ['hidden'] });
  mobile.addEventListener('change', () => { window.cellOptions?.close(); schedule(); });
  window.addEventListener('resize', schedule);
  new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  schedule();
})();
