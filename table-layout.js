// Column presentation stays independent of report values and sorting.
(() => {
  const table = document.querySelector("#attendance-table");
  const wrapper = table.closest(".table-wrap");
  const headers = table.tHead.rows[0].cells;
  const restoreButton = document.querySelector("#restore-columns");
  // Each region keeps its own widths.
  const storageKey = region => `atendimentos.column-widths.v4.${region}`;
  // The single adjustment of the previous version: read for METRO until it has its own, never written.
  const legacyKey = "atendimentos.column-widths.v3";
  // width: starting point of the automatic layout, which stays at `comfort` or above while there is room.
  // min: the narrowest a person can drag to. floor: the same in very narrow windows.
  const columns = [
    { key: "site", label: "estação", width: 138, comfort: 112, min: 88, floor: 84 },
    { key: "priority", label: "prioridade", width: 140, comfort: 124, min: 120, floor: 84 },
    { key: "quantity", label: "estações que carrega", width: 164, comfort: 112, min: 108, floor: 84 },
    { key: "technician", label: "técnico", width: 212, comfort: 162, min: 98, floor: 98 },
    { key: "base", label: "base técnica", width: 84, comfort: 82, min: 82, floor: 52 },
    { key: "failure", label: "falha", width: 192, comfort: 120, min: 110, floor: 90 },
    { key: "status", label: "status", width: 156, comfort: 136, min: 134, floor: 92 },
    { key: "notes", label: "observação", width: 164, comfort: 144, min: 106, floor: 72 },
  ];
  const last = columns.length - 1;
  const all = columns.map((_, index) => index);
  const sum = values => values.reduce((total, value) => total + value, 0);
  const desktop = matchMedia("screen and (min-width: 1024px), screen and (min-width: 768px) and (pointer: fine)");

  const makeCol = key => {
    const col = document.createElement("col");
    col.dataset.column = key;
    return col;
  };
  const toolsCol = makeCol("row-tools");
  const cols = columns.map(({ key }) => makeCol(key));
  const group = document.createElement("colgroup");
  group.append(toolsCol, ...cols);
  table.insertBefore(group, table.tHead);

  let region = document.body.dataset.region;
  // With several regions marked (Claro link) nothing here is saved: each region keeps the widths it had.
  let several = Boolean(document.body.dataset.regions);
  let adjusted = false;
  const markRoom = 26; // For the region mark, beside the site code.
  // Widths chosen by a person for this region, or null while the automatic layout is in charge.
  let chosen = readChosen();
  // Whole pixels on screen now, one per column; they always add up to the room available.
  let current = [];
  let drag = null;

  function readChosen() {
    try {
      const saved = localStorage.getItem(storageKey(region)) ?? (region === "METRO" ? localStorage.getItem(legacyKey) : null);
      const value = JSON.parse(saved);
      const widths = columns.map(({ key }) => value.widths[key]);
      if (widths.every(width => Number.isInteger(width) && width >= 40 && width <= 5000)) return widths;
    } catch { /* Missing, invalid or unavailable preferences use the automatic layout. */ }
    return null;
  }
  function persist() {
    if (several) { adjusted = true; showRestore(); return; }
    // Restored columns are kept as "null", so the previous version's adjustment does not come back.
    const value = chosen && { widths: Object.fromEntries(columns.map(({ key }, index) => [key, chosen[index]])) };
    try { localStorage.setItem(storageKey(region), JSON.stringify(value)); }
    catch { /* Resizing still works when storage is unavailable. */ }
    showRestore();
  }
  function showRestore() {
    if (restoreButton) restoreButton.hidden = !chosen;
  }

  /* ---------------------------------------------------------------- space */
  // The row-tools column does not exist in the read-only view.
  const toolsWidth = () => document.body.dataset.viewerMode === "claro" ? 0 : 44;
  const roomNow = () => Math.floor(parseFloat(getComputedStyle(wrapper).width) || 0) - toolsWidth();
  // Pixels the page scrollbar takes from the table. It comes and goes with the number of rows, so only
  // the end of the table gives way to it: filtering or changing region never moves the other columns.
  function scrollbarNow() {
    const visible = document.documentElement.clientWidth;
    return document.querySelector(".app-shell").offsetWidth < visible ? 0 : Math.max(0, innerWidth - visible);
  }
  // Limits for dragging: always leaves some slack, even in narrow windows.
  function limitsFor(room) {
    const minimum = columns.map(column => column.min);
    const floor = columns.map(column => column.floor);
    const excess = sum(minimum) - room * .93;
    if (excess <= 0) return minimum;
    const share = Math.min(1, excess / (sum(minimum) - sum(floor)));
    return minimum.map((value, index) => Math.floor(value - (value - floor[index]) * share));
  }
  // Takes `amount` from the columns in the order given, each down to its limit. Returns what was taken.
  function take(widths, order, limits, amount) {
    let left = amount;
    for (const index of order) {
      const cut = Math.min(left, Math.max(0, widths[index] - limits[index]));
      widths[index] -= cut;
      left -= cut;
      if (left <= 0) break;
    }
    return amount - left;
  }
  // Moves only the right edge of the table, from the last column back.
  function fitEnd(widths, room) {
    const result = [...widths];
    const extra = room - sum(result);
    if (extra >= 0) { result[last] += extra; return result; }
    const missing = -extra - take(result, [...all].reverse(), limitsFor(room), -extra);
    return missing > 0 ? scale(result, room) : result;
  }
  // Same proportions in another width; a column that would pass its limit stops there and the others share the rest.
  function scale(widths, room) {
    const total = sum(widths);
    if (total === room) return [...widths];
    const limits = limitsFor(room).map((limit, index) => Math.min(limit, widths[index]));
    const held = new Set();
    let exact = [];
    for (;;) {
      const free = all.filter(index => !held.has(index));
      if (!free.length) { exact = limits.map(limit => limit * room / sum(limits)); break; }
      const factor = (room - sum([...held].map(index => limits[index]))) / sum(free.map(index => widths[index]));
      exact = widths.map((width, index) => held.has(index) ? limits[index] : width * factor);
      const under = free.filter(index => exact[index] < limits[index]);
      if (!under.length) break;
      under.forEach(index => held.add(index));
    }
    const whole = exact.map(Math.floor);
    const byFraction = [...all].sort((a, b) => (exact[b] - whole[b]) - (exact[a] - whole[a]) || a - b);
    for (let spare = room - sum(whole), n = 0; spare > 0; spare -= 1, n += 1) whole[byFraction[n % byFraction.length]] += 1;
    return whole;
  }
  // The divider to the right of column `index` moves by `delta`. Growing takes room from the next columns,
  // shrinking gives it to the neighbour on the right; nothing on the other side moves. Always measured
  // from the starting widths, so moving back returns every column to where it was.
  function moveDivider(start, index, delta, limits) {
    const widths = [...start];
    if (delta > 0) widths[index] += take(widths, all.slice(index + 1), limits, delta);
    else if (delta < 0) widths[index + 1] += take(widths, all.slice(0, index + 1).reverse(), limits, -delta);
    return widths;
  }

  /* ---------------------------------------------------------- text widths */
  // A hidden copy of the text gives its true width (uppercase, tabular digits and webfont included).
  const probe = document.createElement("span");
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText = "position:fixed;left:-9999px;top:0;visibility:hidden;white-space:pre";
  function measure(text, style) {
    for (const property of ["fontFamily", "fontSize", "fontWeight", "fontStyle", "fontVariantNumeric", "letterSpacing", "textTransform"]) probe.style[property] = style[property];
    probe.textContent = text;
    return probe.offsetWidth;
  }
  const pixels = (...values) => sum(values.map(value => parseFloat(value) || 0));
  // On a computer priority, status and failure are drawn over the field with friendlier text.
  function drawnLabel(cell) {
    const style = getComputedStyle(cell, "::after");
    const text = /^"(.*)"$/.exec(style.content)?.[1];
    return text ? { text, style } : null;
  }
  function textWidth(index, asDrawn) {
    let widest = 0;
    document.body.append(probe);
    for (const row of table.tBodies[0]?.rows || []) {
      const cell = row.cells[index + 1];
      const field = cell?.querySelector("input, textarea");
      if (!field?.value || !field.offsetWidth) continue;
      const style = getComputedStyle(field);
      const cellStyle = getComputedStyle(cell);
      const label = asDrawn && drawnLabel(cell);
      const chrome = pixels(cellStyle.paddingLeft, cellStyle.paddingRight, style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth);
      const mark = cell.querySelector(".region-mark")?.offsetWidth || 0;
      widest = Math.max(widest, Math.ceil(measure(label ? label.text : field.value, label ? label.style : style) + chrome + mark) + 4);
    }
    probe.remove();
    return widest;
  }

  /* --------------------------------------------------------------- render */
  // For whoever never adjusted a column: widths follow the content.
  function automatic(room) {
    const rendered = columns.map(column => column.width);
    const need = columns.map(column => column.comfort);
    for (const index of [2, 3, 4, 5]) {
      need[index] = Math.min(320, Math.max(need[index], textWidth(index)));
      rendered[index] = Math.max(rendered[index], need[index]);
    }
    let excess = sum(rendered) - room;
    excess -= take(rendered, [7, 0, 5, 1, 6, 3, 2, 4], need, Math.max(0, excess));
    // Narrow windows: every column gives way in proportion to what it has above each limit.
    for (const limits of [...["comfort", "min", "floor"].map(name => columns.map(column => column[name])), all.map(() => 0)]) {
      if (excess <= 0) break;
      const slack = rendered.map((width, index) => Math.max(0, width - limits[index]));
      const share = Math.min(1, excess / (sum(slack) || 1));
      slack.forEach((value, index) => { rendered[index] -= value * share; });
      excess -= sum(slack) * share;
    }
    const whole = rendered.map(Math.floor);
    const spare = Math.max(0, room - sum(whole));
    // Spare width goes mostly to the columns people read (failure and technician).
    if (spare > columns.length) {
      whole[3] += Math.floor(spare * .32);
      whole[5] += Math.floor(spare * .45);
    }
    whole[last] += Math.max(0, room - sum(whole));
    return whole;
  }
  function apply(widths) {
    const changed = all.filter(index => widths[index] !== current[index]);
    current = widths;
    const tools = toolsWidth();
    toolsCol.style.width = `${tools}px`;
    table.style.width = `${sum(widths) + tools}px`;
    if (!changed.length) return;
    changed.forEach(index => { cols[index].style.width = `${widths[index]}px`; });
    const limits = limitsFor(sum(widths));
    handles.forEach((handle, index) => {
      const slack = sum(all.slice(index + 1).map(other => Math.max(0, widths[other] - limits[other])));
      handle.setAttribute("aria-valuemin", String(Math.min(limits[index], widths[index])));
      handle.setAttribute("aria-valuemax", String(widths[index] + slack));
      handle.setAttribute("aria-valuenow", String(widths[index]));
      handle.setAttribute("aria-valuetext", `${widths[index]} pixels`);
    });
    // Wrapped text needs its height again when its column changes.
    window.reportDashboard?.fitRows(changed.map(index => index + 1));
  }
  // On a computer the table is always exactly as wide as its sheet: it never scrolls sideways.
  // Phones and paper have their own fixed layout in CSS.
  function render() {
    if (!desktop.matches) return;
    const room = roomNow();
    if (room <= 0) return;
    if (drag) {
      drag.start = fitEnd(drag.start, room);
      drag.limits = limitsFor(room);
      return apply(moveDivider(drag.start, drag.index, drag.delta, drag.limits));
    }
    const widths = chosen ? fitEnd(scale(chosen, room + scrollbarNow()), room) : automatic(room);
    if (several && !(chosen && adjusted)) widths[0] += take(widths, [3], limitsFor(room), markRoom);
    apply(widths);
  }
  function choose() {
    // Kept as if the page had no scrollbar, so the choice does not depend on how many rows there are.
    chosen = [...current];
    chosen[last] += scrollbarNow();
    persist();
  }
  function step(index, delta) {
    const next = moveDivider(current, index, delta, limitsFor(sum(current)));
    if (next.every((width, other) => width === current[other])) return;
    apply(next);
    choose();
  }
  // Double click and Home: as wide as the longest value of the column.
  function fitContent(index) {
    if (!current.length) return;
    const { key } = columns[index];
    const cap = key === "priority" || key === "status" ? 152 : 480;
    const width = Math.max(limitsFor(sum(current))[index], Math.min(cap, textWidth(index, true)));
    step(index, width - current[index]);
  }

  /* -------------------------------------------------------------- headers */
  const handles = [];
  columns.forEach((column, index) => {
    const header = headers[index + 1];
    const target = header.querySelector(".sort-button") || header;
    const label = document.createElement("span");
    label.className = "column-label";
    // Existing heading text is retained verbatim; only its wrapper is added.
    const text = [...target.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
    const caption = document.createElement("span");
    caption.textContent = text?.textContent || "";
    text?.remove();
    label.prepend(caption);
    target.prepend(label);
    // The last column ends at the edge of the sheet: there is nothing to move there.
    if (index === last) return;
    const handle = document.createElement("span");
    handle.className = "column-resizer";
    handle.tabIndex = 0;
    handle.setAttribute("role", "separator");
    handle.setAttribute("aria-orientation", "vertical");
    handle.setAttribute("aria-label", `Largura da coluna ${column.label}`);
    handle.setAttribute("aria-controls", "attendance-table");
    handle.title = "Arraste para ajustar • Duplo clique para ajustar ao conteúdo";
    handle.addEventListener("click", (event) => event.stopPropagation());
    // Keeps the focus (and the text being typed) where it is.
    handle.addEventListener("mousedown", (event) => event.preventDefault());
    handle.addEventListener("dblclick", (event) => { event.stopPropagation(); fitContent(index); });
    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || drag || !current.length) return;
      event.stopPropagation();
      window.cellOptions?.close();
      drag = { index, handle, pointer: event.pointerId, x: event.clientX, delta: 0, start: [...current], original: [...current], limits: limitsFor(sum(current)) };
      handle.setPointerCapture(event.pointerId);
      handle.classList.add("is-resizing");
      document.body.classList.add("resizing-columns");
      window.addEventListener("keydown", cancelOnEscape, true);
      drawGuide();
    });
    handle.addEventListener("pointermove", (event) => {
      if (drag?.pointer !== event.pointerId) return;
      // The button was released where the browser could not tell us.
      if (!(event.buttons & 1)) return finish(true);
      drag.delta = Math.round(event.clientX - drag.x);
      apply(moveDivider(drag.start, drag.index, drag.delta, drag.limits));
      drawGuide();
    });
    const released = (event) => { if (drag?.pointer === event.pointerId) finish(event.type !== "pointercancel"); };
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) handle.addEventListener(type, released);
    handle.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home"].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      if (drag || !current.length) return;
      if (event.key === "Home") return fitContent(index);
      step(index, (event.key === "ArrowRight" ? 1 : -1) * (event.shiftKey ? 24 : 8));
    });
    handles.push(handle);
    header.append(handle);
  });
  // The line of the divider goes down to the last row while it is dragged.
  function drawGuide() {
    const bottom = table.tBodies[0].getBoundingClientRect().bottom;
    drag.handle.style.setProperty("--guia", `${Math.max(0, Math.round(bottom - headers[drag.index + 1].getBoundingClientRect().bottom))}px`);
  }
  function cancelOnEscape(event) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    finish(false);
  }
  function finish(keep) {
    const { handle, pointer, original } = drag;
    drag = null;
    handle.classList.remove("is-resizing");
    handle.style.removeProperty("--guia");
    document.body.classList.remove("resizing-columns");
    window.removeEventListener("keydown", cancelOnEscape, true);
    if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
    if (!keep) return apply(fitEnd(original, roomNow()));
    if (current.some((width, index) => width !== original[index])) choose();
  }

  restoreButton?.addEventListener("click", () => {
    chosen = null;
    persist();
    render();
    // The button leaves the screen: the keyboard continues from the first heading.
    headers[1].querySelector(".sort-button")?.focus({ preventScroll: true });
  });

  // Sent while the sheet is down in the folder, together with the change of rows (see folha.js).
  window.addEventListener("tempest:region-change", ({ detail }) => {
    const nowSeveral = Boolean(document.body.dataset.regions);
    if (detail.region === region && nowSeveral === several) return;
    if (drag) finish(false);
    region = detail.region;
    // Marking one more region does not move the columns.
    if (several && nowSeveral) return;
    several = nowSeveral;
    adjusted = false;
    chosen = readChosen();
    showRestore();
    render();
  });

  // A value that does not fit shows in full in the tooltip.
  wrapper.addEventListener("pointerover", (event) => {
    const cell = event.target.closest?.("#records td");
    const field = cell?.querySelector(".cell-input");
    if (!field || cell.contains(event.relatedTarget)) return;
    const label = drawnLabel(cell);
    let cut = field.scrollWidth > field.clientWidth + 1;
    if (label) {
      document.body.append(probe);
      cut = measure(label.text, label.style) > pixels(label.style.width) + 1;
      probe.remove();
    }
    if (cut && desktop.matches) cell.title = label?.text || field.value;
    else cell.removeAttribute("title");
  });

  showRestore();
  render();
  new ResizeObserver(render).observe(wrapper);
  desktop.addEventListener("change", render);
  // Rows are redrawn when the region changes; the webfont changes text widths once it loads.
  if (table.tBodies[0]) new MutationObserver(() => { if (!drag) render(); }).observe(table.tBodies[0], { childList: true });
  document.fonts?.ready.then(() => { if (!drag) render(); });
})();
