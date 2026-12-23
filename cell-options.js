// One lightweight, keyboard-friendly menu surface shared by table fields,
// filters, the supervisor picker, and asynchronously loaded site suggestions.
(() => {
  const panel = document.createElement("div");
  panel.className = "cell-options";
  panel.hidden = true;
  panel.setAttribute("data-menu-surface", "true");
  const list = document.createElement("div");
  list.className = "options-list";
  list.id = "cell-options-list";
  list.setAttribute("role", "listbox");
  panel.append(list);
  document.body.append(panel);

  let active = null;
  let items = [];
  let index = -1;
  let closeTimer = 0;
  let typeaheadBuffer = "";
  let typeaheadTimer = 0;
  const configs = new WeakMap();
  const normalize = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim();
  const toItem = value => typeof value === "string" ? { value, label: value } : value;
  const currentValue = config => config.select ? config.select.value : config.input.value;

  function updateTrigger(config) {
    if (!config.select) return;
    config.input.dataset.open = String(active?.input === config.input);
    if (config.multiple) return; // O texto do botão é de quem guarda a seleção (app.js).
    const selected = config.select.selectedOptions?.[0];
    if (config.labelTarget) config.labelTarget.textContent = selected?.dataset.displayName || selected?.textContent || "";
    else if (config.caption) config.caption.textContent = selected?.textContent || "";
    config.input.setAttribute("aria-label", config.ariaLabel || selected?.textContent || "Selecionar opção");
    config.input.setAttribute("aria-valuetext", selected?.textContent || "Nenhuma opção selecionada");
    config.input.dataset.selected = String(Boolean(config.select.value));
  }

  // `redraw`: a tabela vai ser redesenhada. O menu de regiões não é dela e continua aberto.
  function close({ resetTypeahead = true, animate = true, redraw = false } = {}) {
    if (redraw && active?.multiple) return;
    clearTimeout(closeTimer);
    if (resetTypeahead) {
      window.clearTimeout(typeaheadTimer);
      typeaheadBuffer = "";
    }
    const previous = active;
    active = null;
    if (previous) {
      previous.input.setAttribute("aria-expanded", "false");
      previous.input.removeAttribute("aria-activedescendant");
      previous.input.dataset.open = 'false';
      if (previous.select) updateTrigger(previous);
    }
    index = -1;
    window.AppDropdowns.close(list);
    panel.dataset.closing = 'true';
    if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) closeTimer = setTimeout(() => { panel.hidden = true; }, 160);
    else panel.hidden = true;
    panel.classList.remove("is-opening");
  }

  function highlight(next) {
    index = next;
    [...list.querySelectorAll('[role="option"],[role="menuitem"]')].forEach((option, position) => {
      option.classList.toggle("is-active", position === index);
    });
    const option = list.querySelectorAll('[role="option"],[role="menuitem"]')[index];
    if (option) {
      if (active.actions) option.focus({ preventScroll: true });
      else active.input.setAttribute("aria-activedescendant", option.id);
      option.scrollIntoView({ block: "nearest" });
    } else active.input.removeAttribute("aria-activedescendant");
  }

  function choose(option, config = active) {
    if (!config || !option) return;
    if (config.actions) {
      close();
      config.input.focus({ preventScroll: true });
      option.action?.click();
      return;
    }
    if (config.select) {
      config.select.value = option.value;
      config.select.dispatchEvent(new Event("change", { bubbles: true }));
      updateTrigger(config);
    } else {
      config.input.value = option.value;
      config.input.dispatchEvent(new Event("change", { bubbles: true }));
      config.onSelect?.(option.value);
    }
    close();
    if (config.blurOnCommit) config.input.blur();
    else config.input.focus({ preventScroll: true });
  }

  function position(config) {
    const preview = config.input.closest('td')?.querySelector('.mobile-field-value');
    const typography = getComputedStyle(preview && getComputedStyle(preview).display !== 'none' ? preview : config.input);
    panel.style.setProperty('--dropdown-font-size', config.input.id === 'region-trigger' ? '14px' : typography.fontSize);
    panel.style.setProperty('--dropdown-font-family', typography.fontFamily);
    panel.style.setProperty('--dropdown-font-weight', typography.fontWeight);
    const rect = config.input.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth;
    const maxWidth = Math.max(156, Math.min(280, viewportWidth - 24));
    // Largura fixa: o botão muda de tamanho a cada marcação e o menu não pode mudar com ele.
    const triggerWidth = config.multiple ? 208 : rect.width;
    const below = Math.max(64, window.innerHeight - rect.bottom - 16);
    const above = Math.max(64, rect.top - 16);
    const upward = below < 180 && above > below;
    const available = upward ? above : below;
    panel.style.width = "max-content";
    panel.style.minWidth = `${Math.min(Math.max(triggerWidth, items.some(item => item.hint) ? 232 : 160), maxWidth)}px`;
    panel.style.maxWidth = `${maxWidth}px`;
    panel.style.left = `${Math.max(12, Math.min(rect.left, viewportWidth - maxWidth - 12))}px`;
    list.style.maxHeight = `${Math.max(56, Math.min(config.multiple ? 340 : 248, available - 14))}px`;
    list.style.setProperty('--dropdown-max-height', list.style.maxHeight);
    panel.hidden = false;
    delete panel.dataset.closing;
    panel.dataset.placement = upward ? "above" : "below";
    const panelWidth = panel.offsetWidth;
    panel.style.width = `${panelWidth}px`;
    panel.style.left = `${Math.max(12, Math.min(rect.left, viewportWidth - panelWidth - 12))}px`;
    panel.style.top = `${upward ? Math.max(12, rect.top - panel.offsetHeight - 5) : rect.bottom + 5}px`;
  }

  function normalizeChoices(config, query) {
    if (config.multiple) return [{ value: "", label: config.multiple.all, separator: true },
      ...[...config.select.options].map(option => ({ value: option.value, label: option.textContent }))];
    const raw = config.actions ? config.actions.map(action => ({ value: action.id, label: action.textContent.trim(), action })) : config.select
      ? [...config.select.options].map(option => ({ value: option.value, label: option.textContent }))
      : (config.choices?.() || []).map(toItem);
    const filtered = query ? raw.filter(option => normalize(option.label).includes(normalize(query))) : raw;
    if (query) {
      const typed = config.formatCustom?.(query);
      if (!typed || raw.some(option => normalize(option.value) === normalize(typed))) return filtered;
      return [...filtered, { value: typed, label: `Usar “${typed}”`, custom: true }];
    }
    return config.clearable === false || !currentValue(config)
      ? filtered
      : [{ value: "", label: "Limpar campo", clear: true }, ...filtered];
  }

  // Extras the shared list component does not render: site base/area and the free-text action.
  function decorate() {
    items.forEach((item, position) => {
      const option = list.querySelector(`#cell-option-${position}`);
      if (!option) return;
      option.classList.toggle("is-custom-action", Boolean(item.custom));
      option.querySelector(".option-hint")?.remove();
      if (!item.hint?.some(Boolean)) return;
      const hint = document.createElement("span");
      hint.className = "option-hint";
      hint.append(...item.hint.map(text => Object.assign(document.createElement("span"), { textContent: text ? ` ${text}` : "" })));
      option.querySelector(".dropdown-option-label").append(hint);
    });
  }

  // Lista de marcar: desenha de novo no lugar, sem fechar e sem perder a linha em foco.
  function renderMultiple(config) {
    const marked = config.multiple.selected();
    const complete = marked.length === items.length - 1;
    window.AppDropdowns.render(list, {
      open: true, placement: panel.dataset.placement,
      selectedIds: items.filter(item => item.value ? marked.includes(item.value) : complete).map(item => item.value),
      items: items.map(item => ({ id: item.value, label: item.label, separator: item.separator })),
      onChange: item => { highlight(items.findIndex(option => option.value === item.id)); toggle(config, item.id); },
    });
  }

  function toggle(config, value) {
    config.multiple.toggle(value);
    if (active !== config) return;
    renderMultiple(config);
    highlight(index);
    position(config);
  }

  function openMultiple(config) {
    close({ animate: false });
    active = config;
    config.input.focus({ preventScroll: true }); // no Safari o clique não leva o foco, e o Esc depende dele
    updateTrigger(config);
    list.setAttribute("aria-label", config.multiple.label);
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-multiselectable", "true");
    items = normalizeChoices(config);
    renderMultiple(config);
    position(config);
    config.input.setAttribute("aria-expanded", "true");
    highlight(items.findIndex(item => item.value && config.multiple.selected().includes(item.value)));
  }

  function open(config, query = "") {
    if (config.multiple) { openMultiple(config); return; }
    list.removeAttribute("aria-multiselectable");
    close({ resetTypeahead: false, animate: false });
    active = config;
    config.input.dataset.open = 'true';
    if (config.select) updateTrigger(config);
    list.setAttribute("aria-label", config.ariaLabel || config.input.getAttribute("aria-label") || "Opções disponíveis");
    list.setAttribute('role', config.actions ? 'menu' : 'listbox');
    items = normalizeChoices(config, query);
    const rect = config.input.getBoundingClientRect();
    const above = window.innerHeight - rect.bottom - 16 < 180 && rect.top > window.innerHeight - rect.bottom;
    window.AppDropdowns.render(list, {
      open: true, selectedId: items.find(item => !item.clear && normalize(item.value) === normalize(currentValue(config)))?.value ?? currentValue(config), placement: above ? 'above' : 'below', actions: Boolean(config.actions),
      emptyMessage: config.emptyMessage || (config.freeText && config.input.value.trim() ? 'Pressione Enter para usar o texto digitado.' : 'Nenhuma opção encontrada'),
      items: items.map(item => ({ id: item.value, label: item.label || 'Limpar campo', clear: item.clear,
        status: config.kind === 'status' && item.value && !item.custom ? normalize(item.value).replace(/[^a-z0-9]+/g, '-').replace(/-$/g, '') : undefined })),
      onChange: item => choose(items.find(option => option.value === item.id)),
    });
    decorate();
    position(config);
    config.input.setAttribute("aria-expanded", "true");
    index = -1;
    // Enter keeps what was typed, so show that as the active choice.
    if (query && config.formatCustom) {
      const typed = normalize(config.formatCustom(query));
      const match = items.findIndex(item => item.custom || normalize(item.value) === typed);
      if (match >= 0) highlight(match);
    }
    if (config.actions && items.length) highlight(0);
    if (!config.freeText && !config.actions) {
      const selectedIndex = items.findIndex(item => item.value === currentValue(config));
      if (selectedIndex >= 0) highlight(selectedIndex);
    }
  }

  function handleKeydown(config, event) {
    if (event.isComposing) return;
    if (event.altKey && event.shiftKey && ["ArrowUp", "ArrowDown"].includes(event.key)) return;
    if (event.key === "Escape") {
      if (active?.input === config.input) {
        event.preventDefault();
        close();
        config.input.focus({ preventScroll: true });
      }
      return;
    }
    if (event.key === "Tab") {
      if (active?.input === config.input) { close(); if (config.actions) config.input.focus({ preventScroll: true }); }
      return;
    }
    if (config.multiple && active?.input === config.input && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (event.key === " " || event.key === "Enter") {
        event.preventDefault();
        if (!event.repeat && items[index]) toggle(config, items[index].value);
        return;
      }
      // Uma letra leva à próxima região que começa com ela, sem esconder as outras.
      if (event.key.length === 1) {
        event.preventDefault();
        const order = items.map((_, position) => (index + 1 + position) % items.length);
        const match = order.find(position => normalize(items[position].label).startsWith(normalize(event.key)));
        if (match !== undefined) highlight(match);
        return;
      }
    }
    if (config.multiple && event.key.length === 1 && event.key !== " ") return;
    if (!config.freeText && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      if (active?.input !== config.input) typeaheadBuffer = "";
      typeaheadBuffer += event.key;
      window.clearTimeout(typeaheadTimer);
      typeaheadTimer = window.setTimeout(() => { typeaheadBuffer = ""; }, 850);
      open(config, typeaheadBuffer);
      if (items.length) highlight(0);
      return;
    }
    if (!config.freeText && event.key === "Backspace" && active?.input === config.input && typeaheadBuffer) {
      event.preventDefault();
      typeaheadBuffer = typeaheadBuffer.slice(0, -1);
      open(config, typeaheadBuffer);
      if (items.length) highlight(0);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (active?.input !== config.input) { open(config); if (config.multiple) return; }
      if (items.length) highlight(index < 0 ? (event.key === "ArrowDown" ? 0 : items.length - 1) : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
    } else if (event.key === "Home" || event.key === "End") {
      if (active?.input === config.input && items.length) {
        event.preventDefault();
        highlight(event.key === "Home" ? 0 : items.length - 1);
      }
    } else if (event.key === "Enter" || (event.key === " " && !config.freeText)) {
      if (config.select && active?.input !== config.input) { event.preventDefault(); open(config); return; }
      event.preventDefault();
      if (active?.input === config.input && index >= 0 && items[index]) choose(items[index]);
      else if (active?.input === config.input && config.enterSelectFirst && items[0]) choose(items[0]);
      else if (!config.select && config.freeText) {
        const exact = normalizeChoices(config, '').find(item => !item.clear && normalize(item.value) === normalize(config.input.value));
        if (exact) { choose(exact, config); return; }
        config.input.dispatchEvent(new Event("change", { bubbles: true }));
        close();
        if (config.blurOnCommit) config.input.blur();
      } else if (active?.input !== config.input) open(config);
    } else if (!config.select && !config.freeText && ["Backspace", "Delete"].includes(event.key)) {
      event.preventDefault();
      config.input.value = "";
      config.input.dispatchEvent(new Event("change", { bubbles: true }));
      close();
    }
  }

  function attach(input, choices, { freeText = false, kind = "", openOnClick = true, clearable = true, enterSelectFirst = false, blurOnCommit = false, formatCustom, onSelect, onInput } = {}) {
    const config = { input, choices, freeText, kind, openOnClick, clearable, enterSelectFirst, blurOnCommit, formatCustom, onSelect, onInput, emptyMessage: "" };
    configs.set(input, config);
    input.removeAttribute("list");
    input.readOnly = !freeText;
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-haspopup", "listbox");
    input.setAttribute("aria-expanded", "false");
    input.setAttribute("aria-controls", list.id);
    input.setAttribute("aria-autocomplete", freeText ? "list" : "none");
    input.addEventListener("click", () => {
      if (!openOnClick && !input.value.trim()) return;
      active?.input === input ? close() : open(config, freeText && !openOnClick ? input.value : "");
    });
    if (freeText) input.addEventListener("input", () => {
      if (!input.value.trim() && !openOnClick) {
        if (active?.input === input) close();
        config.onInput?.(input.value);
        return;
      }
      open(config, input.value);
      config.onInput?.(input.value);
    });
    input.addEventListener("blur", () => { if (active?.input === input) close(); });
    input.addEventListener("keydown", event => handleKeydown(config, event));
  }

  function bindSelect(select, { trigger = null, labelTarget = null, ariaLabel = "", clearable = false } = {}) {
    const config = { select, clearable, ariaLabel, labelTarget };
    if (!trigger) {
      trigger = document.createElement("button");
      trigger.type = "button";
      trigger.className = "menu-select-trigger";
      trigger.id = `${select.id}-trigger`;
      trigger.setAttribute("aria-label", ariaLabel || select.getAttribute("aria-label") || "Selecionar opção");
      config.caption = document.createElement("span");
      config.caption.className = "menu-select-label";
      const chevron = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      chevron.setAttribute("viewBox", "0 0 24 24");
      chevron.setAttribute("aria-hidden", "true");
      chevron.classList.add("menu-select-chevron");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", "m7 10 5 5 5-5");
      chevron.append(path);
      trigger.append(config.caption, chevron);
      select.after(trigger);
    }
    config.input = trigger;
    configs.set(select, config);
    select.classList.add("dropdown-native-source");
    select.tabIndex = -1;
    select.setAttribute("aria-hidden", "true");
    trigger.setAttribute("role", "combobox");
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-controls", list.id);
    if (ariaLabel) trigger.setAttribute("aria-label", ariaLabel);
    trigger.addEventListener("click", () => active?.input === trigger ? close() : open(config));
    trigger.addEventListener("keydown", event => handleKeydown(config, event));
    select.addEventListener("change", () => updateTrigger(config));
    new MutationObserver(() => {
      updateTrigger(config);
      if (active?.input === trigger) open(config);
    }).observe(select, { childList: true, subtree: true, characterData: true });
    updateTrigger(config);
    return { trigger, sync: () => updateTrigger(config) };
  }

  // Transforma um menu já ligado em lista de marcar. Quem chama guarda a seleção e escreve o botão.
  function multiple(select, options) {
    const config = configs.get(select);
    if (!config) return;
    config.multiple = options;
    config.input.removeAttribute("aria-valuetext");
    updateTrigger(config);
  }

  // A página se mexeu com a lista de marcar aberta: ela acompanha o botão, ou fecha se ele saiu da tela.
  function follow() {
    const rect = active.input.getBoundingClientRect();
    if (rect.width && rect.bottom > 0 && rect.top < window.innerHeight) position(active);
    else close({ animate: false });
  }

  function refresh(input) {
    const config = configs.get(input);
    if (active?.input === input) open(active, input.value);
    else if (config?.freeText && config.openOnClick === false && document.activeElement === input && input.value.trim()) open(config, input.value);
  }

  function setEmptyMessage(input, message) {
    const config = configs.get(input);
    if (!config) return;
    if (config.emptyMessage === message) return;
    config.emptyMessage = message;
    refresh(input);
  }

  document.addEventListener("pointerdown", event => {
    if (!active || event.target === active.input || panel.contains(event.target)) return;
    // Tocar no texto ou na seta do botão é tocar no botão: o clique que vem a seguir fecha.
    if (active.multiple && active.input.contains(event.target)) return;
    close();
  });
  list.addEventListener('keydown', event => { if (active?.actions) handleKeydown(active, event); });
  window.addEventListener("resize", () => { if (active?.multiple) follow(); else close(); });
  document.addEventListener("scroll", event => {
    if (!active || panel.contains(event.target)) return;
    if (active.multiple) follow(); else close();
  }, true);
  window.cellOptions = { attach, bindSelect, multiple, refresh, setEmptyMessage, sync: select => configs.get(select) && updateTrigger(configs.get(select)), close };

  document.querySelectorAll("select[data-menu-select]").forEach(select => bindSelect(select, {
    trigger: select.dataset.menuTrigger ? document.getElementById(select.dataset.menuTrigger) : null,
    labelTarget: select.dataset.menuLabel ? document.querySelector(select.dataset.menuLabel) : null,
    ariaLabel: select.getAttribute("aria-label") || "Selecionar filtro"
  }));
})();
