const keys = ["site", "priority", "quantity", "technician", "base", "failure", "status", "notes"];
const storageKey = "atendimentos.grid.v5";
const regionStorageKey = "atendimentos.region.v1";
const isClaroMode =
  window.location.pathname.toLowerCase().startsWith("/claro") ||
  new URLSearchParams(window.location.search).get("modo")?.toLowerCase() === "claro";
document.body.dataset.viewerMode = isClaroMode ? "claro" : "supervisor";
let activeRegion = (() => {
  try { return localStorage.getItem(regionStorageKey) === "BH" ? "BH" : "METRO"; }
  catch { return "METRO"; }
})();
document.body.dataset.region = activeRegion;
function notifyActiveRegion(region = activeRegion) {
  const normalized = region === "BH" ? "BH" : "METRO";
  document.body.dataset.region = normalized;
  window.dispatchEvent(new CustomEvent("tempest:region-change", { detail: { region: normalized } }));
  window.RegionalWeather?.setRegion?.(normalized);
}
const authRecoveryRequested = !isClaroMode && new URLSearchParams(window.location.hash.slice(1)).get("type") === "recovery";
const cloudConfig = window.ATENDIMENTOS_SUPABASE;
const cloudOptions = window.ATENDIMENTOS_OPTIONS;
const cloudRequested = Boolean(cloudConfig?.url && cloudConfig?.key);
const cloudClient = cloudConfig?.url && cloudConfig?.key && window.supabase?.createClient
  ? window.supabase.createClient(cloudConfig.url, cloudConfig.key, { auth: { autoRefreshToken: !isClaroMode, persistSession: !isClaroMode, detectSessionInUrl: !isClaroMode } })
  : null;
const canReadCloud = () => Boolean(cloudClient && (cloudUser || isClaroMode));
const reportCacheKey = () => cloudClient ? `atendimentos.cloud.grid.v2.${activeRegion}` : (activeRegion === "METRO" ? storageKey : `${storageKey}.${activeRegion}`);
const body = document.querySelector("#records");
const template = document.querySelector("#row-template");
const note = document.querySelector("#source-note");
if (isClaroMode) {
  const authScreen = document.querySelector("#auth-screen");
  if (authScreen) authScreen.hidden = true;
  const signoutButton = document.querySelector("#signout-button");
  if (signoutButton) signoutButton.hidden = true;
  const supervisorTrigger = document.querySelector("#supervisor-trigger");
  if (supervisorTrigger) {
    supervisorTrigger.disabled = true;
    supervisorTrigger.setAttribute("aria-label", "Supervisor operacional do turno");
  }
  const addRowButton = document.querySelector("#add-row-button");
  if (addRowButton) addRowButton.hidden = true;
  const editRowsButton = document.querySelector("#edit-report-rows");
  if (editRowsButton) editRowsButton.hidden = true;
  const undoRemovalButton = document.querySelector("#undo-mobile-removal");
  if (undoRemovalButton) undoRemovalButton.hidden = true;
  const tableCaption = document.querySelector("#attendance-table caption");
  if (tableCaption) tableCaption.textContent = "Lista de atendimentos massivos";
}
const siteSuggestions = new WeakMap();
const siteSuggestionTimers = new WeakMap();
const siteSuggestionRequests = new WeakMap();
let records = [];
let failureChoices = [];
let statusChoices = [];
let technicianBases = {};
let technicianChoices = [];
let referenceSiteBases = {};
function applyRegionalTechnicians(options) {
  const preset = cloudClient ? options : window.ATENDIMENTOS_TECHNICIANS?.[activeRegion];
  technicianChoices = preset?.technicians || [];
  technicianBases = preset?.technicianBases || {};
  referenceSiteBases = cloudClient ? preset?.siteBases || {} : window.ATENDIMENTOS_SITE_BASES || {};
}
let sortState = { key: "", direction: 1 };
let draggedRow = null;
let cloudUser = null;
let cloudSaveTimer = 0;
let cloudSaveRunning = false;
let cloudSaveAgain = false;
let cloudRefreshRunning = false;
let cloudLoaded = false;
let lastGridEditAt = 0;
let cloudPollTimer = 0;
let realtimeChannel = null;
let realtimeRegion = null;
let realtimeRefreshTimer = 0;
let cloudBaseline = new Map();
let observedRows = new Map();
let pendingChanges = new Map();
let syncConflict = null;
let sessionGeneration = 0;
let editProblem = false;
const syncTabId = (() => {
  try {
    const id = sessionStorage.getItem('atendimentos.tab') || crypto.randomUUID();
    sessionStorage.setItem('atendimentos.tab', id); return id;
  } catch { return crypto.randomUUID(); }
})();
const draftKey = () => `${reportCacheKey()}.${cloudUser?.id}.${syncTabId}.pending.v2`;
const cacheKey = () => `${reportCacheKey()}.${cloudUser?.id || (isClaroMode ? "claro" : "local")}.confirmed.v2`;
function persistDraft() {
  if (isClaroMode || !cloudUser) return;
  try { localStorage.setItem(draftKey(), JSON.stringify([...pendingChanges])); }
  catch { setSyncStatus('Cache indisponível. Mantenha a página aberta até confirmar o salvamento.', 'error'); }
}
function unsubscribeRealtime() {
  window.clearTimeout(realtimeRefreshTimer);
  realtimeRefreshTimer = 0;
  if (realtimeChannel && cloudClient) {
    const channel = realtimeChannel;
    realtimeChannel = null;
    realtimeRegion = null;
    try { cloudClient.removeChannel(channel); } catch { /* Ignore cleanup errors. */ }
  }
}
function scheduleRealtimeRefresh() {
  if (!canReadCloud()) return;
  window.clearTimeout(realtimeRefreshTimer);
  realtimeRefreshTimer = window.setTimeout(() => {
    realtimeRefreshTimer = 0;
    if (!canReadCloud()) return;
    refreshCloudRows({ onResume: isClaroMode });
  }, 250);
}
function subscribeRealtime(region) {
  if (!canReadCloud() || typeof cloudClient.channel !== "function") return;
  if (realtimeChannel && realtimeRegion === region) return;
  unsubscribeRealtime();
  realtimeRegion = region;
  const generation = sessionGeneration;
  try {
    realtimeChannel = cloudClient
      .channel(`atendimentos-${region}-${syncTabId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "atendimentos", filter: `region=eq.${region}` },
        () => {
          if (generation !== sessionGeneration || region !== activeRegion) return;
          scheduleRealtimeRefresh();
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "regional_turnos", filter: `region=eq.${region}` },
        (payload) => {
          if (generation !== sessionGeneration || region !== activeRegion) return;
          const nextSupervisor = payload?.new?.supervisor;
          if (nextSupervisor) applySupervisorSelection(region, nextSupervisor, { persistLocal: true });
        }
      )
      .subscribe();
  } catch {
    realtimeChannel = null;
    realtimeRegion = null;
  }
}
const displayCloudRow = row => ({ ...row });
function rememberScreen() {
  observedRows = new Map([...body.rows].map((row, index) => {
    const record = read(row);
    return [record.id, ReportSync.payload(record, Number(row.dataset.order) || index + 1)];
  }));
}
function acceptCloudRows(rows) {
  cloudBaseline = new Map(rows.map(row => [row.id, { ...row }]));
  window.reportDashboard?.confirmed(rows);
  const displayed = new Map(rows.map(row => [row.id, { ...row }]));
  for (const [id, operation] of pendingChanges) {
    if (operation.deleted) displayed.delete(id);
    else displayed.set(id, { ...(displayed.get(id) || operation.base || {}), ...operation.patch, id });
  }
  const visible = [...displayed.values()].sort((a, b) => a.ordem - b.ordem);
  cellOptions.close(); body.replaceChildren();
  addRows(visible.length ? visible.map(displayCloudRow) : (isClaroMode ? [] : [{}]));
  records = [...body.rows].map(read); rememberScreen(); applySearch();
  try { localStorage.setItem(cacheKey(), JSON.stringify(rows)); } catch { /* Network remains authoritative. */ }
}

function setSyncStatus(message, state = "neutral") {
  note.textContent = message;
  note.dataset.sync = state;
  window.reportDashboard?.sync(message, state);
  const resolve = document.querySelector('#resolve-conflict');
  if (resolve) resolve.hidden = !syncConflict;
}

const fields = (row) => ({
  site: row.querySelector(".site-input"), priority: row.querySelector(".priority-input"), quantity: row.querySelector(".quantity-input"),
  technician: row.querySelector(".technician-input"), base: row.querySelector(".base-input"), failure: row.querySelector(".failure-input"),
  status: row.querySelector(".status-input"), notes: row.querySelector(".notes-input")
});
const normalizeSite = (value) => value.toUpperCase().replace(/\s/g, "");
const technicianToken = (value) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const priorityToken = (value) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, "-");
const paintPriority = (input) => { input.dataset.priority = priorityToken(input.value); };
const statusToken = (value) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
const paintStatus = (input) => { input.dataset.status = statusToken(input.value); };
const paintFailure = (input) => { input.dataset.failure = statusToken(input.value); };
async function getCloudRows() {
  const { data, error } = await cloudClient.from("atendimentos")
    .select(ReportSync.select)
    .eq("region", activeRegion)
    .order("ordem").order("created_at");
  if (error) throw error;
  return data || [];
}
const request = async (url) => {
  if (!cloudClient) {
    if (url === "/api/options") return cloudOptions;
    const response = await fetch(url);
    if (!response.ok) throw new Error("Não foi possível consultar a referência.");
    return response.json();
  }
  if (url === "/api/options") {
    if (isClaroMode) return cloudOptions;
    return { ...cloudOptions, ...await window.CatalogueOptions.load(cloudClient, activeRegion) };
  }
  if (url === "/api/health") return { source: "Supabase", reportSourceAvailable: true };
  if (url.startsWith("/api/report")) return { rows: await getCloudRows() };
  if (url.startsWith("/api/sites?q=")) {
    const query = new URL(url, location.origin).searchParams.get("q")?.trim().toUpperCase();
    if (!query) return { items: [] };
    const { data, error } = await cloudClient.from("tipologia_sites").select("site").ilike("site", `%${query}%`).order("site").limit(16);
    if (error) throw error;
    return { items: (data || []).map((row) => row.site) };
  }
  if (url.startsWith("/api/sites/")) {
    const siteCode = decodeURIComponent(url.split("/").at(-1));
    const { data, error } = await cloudClient.from("tipologia_sites").select("site,priority,quantity,dados").eq("site", siteCode).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Estação não localizada na Tipologia.");
    return data;
  }
  throw new Error("Consulta não reconhecida.");
};
const save = () => {
  if (isClaroMode) return;
  if (!cloudClient) try { localStorage.setItem(reportCacheKey(), JSON.stringify(records)); } catch { /* Local mode only. */ }
  if (cloudClient && cloudUser) {
    window.clearTimeout(cloudSaveTimer);
    cloudSaveTimer = 0;
    if (pendingChanges.size && !syncConflict) {
      setSyncStatus('Alterações pendentes de envio…', 'pending');
      cloudSaveTimer = window.setTimeout(() => { cloudSaveTimer = 0; saveCloudRows(); }, 450);
    }
  }
};
const read = (row) => ({ ...Object.fromEntries(Object.entries(fields(row)).map(([key, element]) => [key, element.value.trim()])), region: row.dataset.region || activeRegion, id: row.dataset.recordId || "" });
const updateCount = () => {
  window.reportDashboard?.update([...body.rows].filter(row => row.dataset.validSite === 'true').map(read));
  applySearch();
};
const sync = () => {
  if (isClaroMode) return;
  lastGridEditAt = Date.now(); records = [...body.rows].map(read); editProblem = false;
  if (cloudClient && cloudUser) {
    for (const [index, row] of [...body.rows].entries()) {
      const record = read(row);
      try {
        const value = ReportSync.payload(record, Number(row.dataset.order) || index + 1);
        const previous = observedRows.get(record.id) || {};
        const changed = Object.fromEntries(Object.entries(value).filter(([key, val]) => !ReportSync.equal(previous[key], val)));
        if (Object.keys(changed).length && (record.site || cloudBaseline.has(record.id))) {
          const existing = pendingChanges.get(record.id);
          const base = existing ? existing.base : cloudBaseline.get(record.id) || null;
          pendingChanges.set(record.id, { id: record.id, base, patch: base ? { ...(existing?.patch || {}), ...changed } : value, valid: row.dataset.validSite === 'true' });
        }
        const operation = pendingChanges.get(record.id);
        if (operation) operation.valid = row.dataset.validSite === 'true';
        observedRows.set(record.id, value);
      } catch (error) { editProblem = true; setSyncStatus(error.message, 'error'); }
    }
    persistDraft();
  }
  save(); updateCount();
};
const priorityRank = (value) => {
  const match = priorityToken(value).match(/(?:nivel-*)?(\d+)/i);
  if (match) return Number(match[1]);
  return value.toLocaleLowerCase("pt-BR").includes("implant") ? 6 : 99;
};
const quantityRank = (value) => {
  const match = value.replace(",", ".").match(/\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : Number.POSITIVE_INFINITY;
};
function sortableValue(record, key) {
  if (key === "priority") return priorityRank(record[key] || "");
  if (key === "quantity") return quantityRank(record[key] || "");
  return (record[key] || "").toLocaleLowerCase("pt-BR");
}
function applySearch() {
  const query = document.querySelector("#search").value.toLocaleLowerCase("pt-BR");
  [...body.rows].forEach((row) => { const record = read(row); row.hidden = !Object.values(record).join(" ").toLocaleLowerCase("pt-BR").includes(query) || (window.reportDashboard && !window.reportDashboard.matches(record)); });
  window.reportDashboard?.visible([...body.rows].filter(row => !row.hidden && row.dataset.validSite === 'true').length);
}
function updateSortIndicators() {
  document.querySelector("#sort-summary").textContent = "";
  document.querySelectorAll(".sort-button").forEach((button) => {
    const active = sortState.key === button.dataset.sortKey;
    button.dataset.direction = active ? (sortState.direction === 1 ? "asc" : "desc") : "";
    button.setAttribute("aria-pressed", String(active));
    button.closest("th").setAttribute("aria-sort", active ? (sortState.direction === 1 ? "ascending" : "descending") : "none");
    const name = button.querySelector(".column-label > span").textContent.toLocaleLowerCase("pt-BR");
    button.title = `Classificar por ${name}: ${active && sortState.direction === 1 ? "decrescente" : "crescente"}`;
    const icon = button.querySelector(".sort-icon");
    icon.innerHTML = active ? '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M10 3v14m-5-5 5 5 5-5"/></svg>' : '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7"><path d="m6 7 4-4 4 4M6 13l4 4 4-4"/></svg>';
    if (active) document.querySelector("#sort-summary").textContent = `${name.charAt(0).toUpperCase() + name.slice(1)} · ${sortState.direction === 1 ? "crescente" : "decrescente"}`;
  });
}
function sortRows(key) {
  if (sortState.key === key && sortState.direction === -1) {
    sortState = { key: "", direction: 1 };
    const manualOrder = [...body.rows].sort((left, right) => Number(left.dataset.order) - Number(right.dataset.order));
    cellOptions.close(); body.replaceChildren(...manualOrder);
    applySearch(); updateSortIndicators();
    return;
  }
  sortState = sortState.key === key ? { key, direction: sortState.direction * -1 } : { key, direction: 1 };
  applyCurrentSort();
  applySearch();
  updateSortIndicators();
}
function applyCurrentSort() {
  const key = sortState.key;
  if (!key) return;
  const sorted = [...body.rows].sort((leftRow, rightRow) => {
    const left = read(leftRow);
    const right = read(rightRow);
    const leftValue = sortableValue(left, key);
    const rightValue = sortableValue(right, key);
    const leftEmpty = !String(left[key] || "").trim();
    const rightEmpty = !String(right[key] || "").trim();
    if (leftEmpty !== rightEmpty) return leftEmpty ? 1 : -1;
    if (leftValue === rightValue) return 0;
    const result = typeof leftValue === "number" && typeof rightValue === "number" ? leftValue - rightValue : String(leftValue).localeCompare(String(rightValue), "pt-BR", { numeric: true, sensitivity: "base" });
    return sortState.direction * result;
  });
  cellOptions.close();
  body.replaceChildren(...sorted);
}

function canReorderRows() {
  return !document.querySelector("#search").value.trim() && [...body.rows].every(row => !row.hidden);
}
function reindexRows() {
  [...body.rows].forEach((row, index) => { row.dataset.order = String(index + 1); });
}
function moveRowTo(row, targetRow, afterTarget) {
  if (isClaroMode) return false;
  if (!canReorderRows()) {
    setSyncStatus("Para mover uma linha, limpe a busca e os filtros.", "neutral");
    return false;
  }
  const rows = [...body.rows];
  const fromIndex = rows.indexOf(row);
  const targetIndex = rows.indexOf(targetRow);
  if (fromIndex < 0 || targetIndex < 0 || fromIndex === targetIndex) return false;
  const destination = AttendanceTableOrder.targetIndexAfterDrop(fromIndex, targetIndex, afterTarget);
  if (destination === fromIndex) return false;
  // A deliberate drop makes the visible sequence the new manual order.
  if (sortState.key) {
    sortState = { key: "", direction: 1 };
    updateSortIndicators();
  }
  body.replaceChildren(...AttendanceTableOrder.move(rows, fromIndex, destination));
  reindexRows();
  sync();
  applySearch();
  return true;
}

async function saveCloudRows() {
  if (isClaroMode || !cloudClient || !cloudUser) return;
  window.clearTimeout(cloudSaveTimer); cloudSaveTimer = 0;
  if (cloudSaveRunning) { cloudSaveAgain = true; return; }
  if (syncConflict || !pendingChanges.size) return;
  cloudSaveRunning = true;
  const generation = sessionGeneration;
  try {
    setSyncStatus('Salvando no Supabase…', 'pending');
    for (const [id, operation] of [...pendingChanges]) {
      if (generation !== sessionGeneration) return;
      if (!operation.deleted && !operation.valid) continue;
      const sent = structuredClone(operation);
      const saved = await ReportSync.commit(cloudClient, sent);
      if (generation !== sessionGeneration) return;
      if (saved) cloudBaseline.set(id, saved); else cloudBaseline.delete(id);
      window.reportDashboard?.confirmed([...cloudBaseline.values()]);
      const latest = pendingChanges.get(id);
      if (latest) {
        if (sent.deleted && !latest.deleted && !saved) {
          const restored = [...body.rows].find(row => row.dataset.recordId === id);
          pendingChanges.set(id, { ...latest, base: null, patch: restored ? ReportSync.payload(read(restored), Number(restored.dataset.order) || 1) : latest.patch });
          cloudSaveAgain = true;
          persistDraft();
          continue;
        }
        const remaining = Object.fromEntries(Object.entries(latest.patch).filter(([key, val]) => !ReportSync.equal(sent.patch[key], val)));
        if (Object.keys(remaining).length || latest.deleted !== sent.deleted) {
          pendingChanges.set(id, { ...latest, base: saved, patch: remaining }); cloudSaveAgain = true;
        } else pendingChanges.delete(id);
      }
      persistDraft();
    }
    setSyncStatus(pendingChanges.size || editProblem ? 'Há campos pendentes. Confira os dados antes de sair.' : 'Alterações salvas no Supabase.', pendingChanges.size || editProblem ? 'error' : 'saved');
  } catch (error) {
    if (error.name === 'SyncConflict') syncConflict = error;
    setSyncStatus(`${syncConflict ? 'Conflito entre dispositivos' : 'Falha ao salvar na nuvem'}: ${error.message || 'Verifique a conexão.'} Sua edição permanece neste navegador.`, 'error');
  } finally {
    cloudSaveRunning = false;
    if (cloudSaveAgain && !syncConflict) { cloudSaveAgain = false; saveCloudRows(); }
  }
}

function deleteCloudRow(id) {
  if (isClaroMode || !id || !cloudClient || !cloudUser) return;
  const existing = pendingChanges.get(id);
  const base = existing?.base || cloudBaseline.get(id);
  if (!base && !cloudSaveRunning) pendingChanges.delete(id);
  else pendingChanges.set(id, { id, base: base || null, patch: existing?.patch || {}, deleted: true });
  observedRows.delete(id); persistDraft();
}

let removalPromptOpen = false;
const removalCounts = new Map();
const removalCountKey = () => "tempest.removal-confirmations.v1." + (cloudUser?.id || "local");
function confirmationCount(key) {
  try { return Math.max(removalCounts.get(key) || 0, Number(localStorage.getItem(key)) || 0); }
  catch { return removalCounts.get(key) || 0; }
}
const removedRowsUndo = [];
const removedRowsRedo = [];
function restoreRemovedRow(entry) {
  if (isClaroMode) return;
  const { row, nextSibling } = entry;
  body.insertBefore(row, nextSibling?.parentNode === body ? nextSibling : null);
  if (cloudClient && cloudUser) {
    const record = read(row);
    const value = ReportSync.payload(record, Number(row.dataset.order) || [...body.rows].indexOf(row) + 1);
    pendingChanges.set(record.id, { id: record.id, base: cloudBaseline.get(record.id) || null, patch: value, valid: row.dataset.validSite === "true" });
    observedRows.set(record.id, value);
  }
  sync();
  row.querySelector(".remove-button").focus();
}
function removeHistoryRow(entry) {
  if (isClaroMode) return;
  if (cloudClient && cloudUser) deleteCloudRow(entry.row.dataset.recordId);
  entry.row.remove();
  sync();
  document.querySelector("#add-row-button").focus();
}
function undoRowRemoval() {
  if (isClaroMode) return false;
  const entry = removedRowsUndo.pop();
  if (!entry || entry.region !== activeRegion) return false;
  restoreRemovedRow(entry);
  removedRowsRedo.push(entry);
  return true;
}
function redoRowRemoval() {
  if (isClaroMode) return false;
  const entry = removedRowsRedo.pop();
  if (!entry || entry.region !== activeRegion) return false;
  entry.nextSibling = entry.row.nextSibling;
  removeHistoryRow(entry);
  removedRowsUndo.push(entry);
  return true;
}
function commitRowRemoval(row) {
  if (isClaroMode) return;
  const entry = { row, nextSibling: row.nextSibling, region: activeRegion };
  removeHistoryRow(entry);
  removedRowsUndo.push(entry);
  if (removedRowsUndo.length > 20) removedRowsUndo.shift();
  removedRowsRedo.length = 0;
}

function confirmRowRemoval(row, trigger) {
  if (isClaroMode || removalPromptOpen) return;
  const key = removalCountKey();
  if (confirmationCount(key) >= 3) {
    commitRowRemoval(row);
    return;
  }
  removalPromptOpen = true;
  window.dispatchEvent(new CustomEvent("report:confirm-removal", { detail: {
    site: row.querySelector(".site-input").value.trim(),
    finish(remove) {
      removalPromptOpen = false;
      if (!remove || row.parentNode !== body || key !== removalCountKey()) {
        if (trigger.isConnected) trigger.focus();
        return;
      }
      commitRowRemoval(row);
      const count = Math.min(3, confirmationCount(key) + 1);
      removalCounts.set(key, count);
      try { localStorage.setItem(key, String(count)); } catch { /* Use the session count. */ }
    }
  }}));
}

function suggestSites(input) {
  const query = normalizeSite(input.value);
  const oldTimer = siteSuggestionTimers.get(input);
  if (oldTimer) window.clearTimeout(oldTimer);
  const requestId = (siteSuggestionRequests.get(input) || 0) + 1;
  siteSuggestionRequests.set(input, requestId);
  if (!query) {
    siteSuggestions.set(input, []);
    cellOptions.setEmptyMessage(input, "");
    cellOptions.refresh(input);
    return;
  }
  cellOptions.setEmptyMessage(input, "");
  const timer = window.setTimeout(async () => {
    try {
      const result = await request(`/api/sites?q=${encodeURIComponent(query)}`);
      if (siteSuggestionRequests.get(input) !== requestId || normalizeSite(input.value) !== query) return;
      siteSuggestions.set(input, (result.items || []).map(site => ({ value: site, label: site })));
      cellOptions.setEmptyMessage(input, "");
      cellOptions.refresh(input);
    } catch {
      if (siteSuggestionRequests.get(input) !== requestId) return;
      siteSuggestions.set(input, []);
      cellOptions.setEmptyMessage(input, "Falha ao consultar a Tipologia. Confira a conexão e tente novamente.");
    }
  }, 180);
  siteSuggestionTimers.set(input, timer);
}
function createRow(record = {}) {
  const fragment = template.content.cloneNode(true);
  const row = fragment.querySelector("tr");
  if (cloudClient || record.id) row.dataset.recordId = record.id || crypto.randomUUID();
  row.dataset.region = record.region || activeRegion;
  row.dataset.order = record.ordem || Math.max(0, ...[...body.rows].map(item => Number(item.dataset.order) || 0)) + 1;
  if (record.site) row.dataset.validSite = "true";
  // Replace native selects with the same styled combobox used by technicians.
  row.querySelectorAll("select").forEach((select) => {
    const input = document.createElement("textarea");
    input.rows = 1;
    input.className = select.className;
    input.setAttribute("aria-label", select.getAttribute("aria-label"));
    input.autocomplete = "off";
    select.replaceWith(input);
  });
  const oldNotes = row.querySelector('.notes-input');
  const notesArea = document.createElement('textarea');
  notesArea.className = oldNotes.className; notesArea.rows = 1;
  notesArea.setAttribute('aria-label', 'Observação');
  oldNotes.replaceWith(notesArea);
  const rowFields = fields(row);
  Object.entries(rowFields).forEach(([key, input]) => {
    const paint = () => { if (key === "priority") paintPriority(input); if (key === "status") paintStatus(input); if (key === "failure") paintFailure(input); };
    const value = key === "technician" && record[key] === "APOIO OS" ? "APOIO OESTE" : String(record[key] || "");
    input.value = value;
    paint();
    if (isClaroMode) {
      input.readOnly = true;
      input.disabled = true;
      return;
    }
    if (key === 'notes') input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); input.blur(); } });
    ["input", "change"].forEach((event) => input.addEventListener(event, () => {
      if (key === 'site') row.dataset.validSite = '';
      if (key === 'technician') {
        const referenceBase = referenceSiteBases[normalizeSite(rowFields.site.value)] || row.dataset.referenceBase || technicianBases[technicianToken(input.value)];
        if (referenceBase) rowFields.base.value = referenceBase;
      }
      paint(); sync();
    }));
  });
  const removeButton = row.querySelector(".remove-button");
  const dragHandle = row.querySelector(".row-drag-handle");
  if (isClaroMode) {
    dragHandle.draggable = false;
    dragHandle.disabled = true;
    removeButton.disabled = true;
    body.append(fragment);
    return;
  }
  cellOptions.attach(rowFields.technician, () => technicianChoices, { freeText: true, blurOnCommit: true });
  cellOptions.attach(rowFields.failure, () => failureChoices, { freeText: true, blurOnCommit: true });
  cellOptions.attach(rowFields.status, () => statusChoices, { kind: "status" });
  let siteLookupSequence = 0;
  siteSuggestions.set(rowFields.site, []);
  cellOptions.attach(rowFields.site, () => siteSuggestions.get(rowFields.site) || [], {
    freeText: true,
    openOnClick: false,
    enterSelectFirst: true,
    onInput: () => suggestSites(rowFields.site)
  });
  rowFields.site.addEventListener("input", () => {
    rowFields.site.value = normalizeSite(rowFields.site.value);
    row.dataset.validSite = "";
    siteLookupSequence++;
    if (normalizeSite(rowFields.site.value) !== row.dataset.resolvedSite) {
      rowFields.priority.value = "";
      rowFields.quantity.value = "";
      paintPriority(rowFields.priority);
    }
    if (!rowFields.site.value.trim()) {
      row.dataset.resolvedSite = "";
      siteSuggestions.set(rowFields.site, []);
    }
  });
  rowFields.site.addEventListener("change", async () => {
    const code = normalizeSite(rowFields.site.value);
    const lookupSequence = ++siteLookupSequence;
    rowFields.site.value = code;
    siteSuggestions.set(rowFields.site, []);
    cellOptions.close();
    if (!code) {
      row.dataset.validSite = "";
      row.dataset.resolvedSite = "";
      rowFields.priority.value = "";
      rowFields.quantity.value = "";
      paintPriority(rowFields.priority);
      sync();
      return;
    }
    if (code !== row.dataset.resolvedSite) {
      row.dataset.referenceBase = '';
      rowFields.priority.value = "";
      rowFields.quantity.value = "";
      paintPriority(rowFields.priority);
    }
    try {
      const site = await request(`/api/sites/${encodeURIComponent(code)}`);
      if (lookupSequence !== siteLookupSequence || normalizeSite(rowFields.site.value) !== code || !row.isConnected) return;
      row.dataset.validSite = "true";
      row.dataset.resolvedSite = code;
      rowFields.priority.value = site.priority || "";
      paintPriority(rowFields.priority);
      rowFields.quantity.value = site.quantity || "";
      const referenceBase = site.dados?.['Base Técnica'] || site.base || referenceSiteBases[code];
      row.dataset.referenceBase = referenceBase && referenceBase !== 'N/A' ? referenceBase : '';
      if (referenceBase && referenceBase !== 'N/A') rowFields.base.value = referenceBase;
      note.textContent = `${code}: referências da Tipologia aplicadas à linha.`;
    } catch {
      if (lookupSequence !== siteLookupSequence || normalizeSite(rowFields.site.value) !== code || !row.isConnected) return;
      row.dataset.validSite = "";
      row.dataset.resolvedSite = "";
      rowFields.priority.value = "";
      rowFields.quantity.value = "";
      paintPriority(rowFields.priority);
      note.textContent = "Estação não localizada na Tipologia. Confira a sigla digitada.";
    }
    sync();
  });
  removeButton.addEventListener("click", () => confirmRowRemoval(row, removeButton));
  dragHandle.addEventListener("dragstart", event => {
    if (!canReorderRows()) {
      event.preventDefault();
      setSyncStatus("Para mover uma linha, limpe a busca e os filtros.", "neutral");
      return;
    }
    draggedRow = row;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", row.dataset.recordId || "row");
    row.classList.add("is-dragging");
    cellOptions.close();
  });
  dragHandle.addEventListener("dragend", () => clearRowDrag());
  body.append(fragment);
}
function addRows(items) { items.forEach(createRow); applyCurrentSort(); updateCount(); }
function clearRowDrag() {
  draggedRow?.classList.remove("is-dragging");
  document.querySelectorAll("#records tr[data-drop-position]").forEach(row => delete row.dataset.dropPosition);
  draggedRow = null;
}
body.addEventListener("dragover", event => {
  if (isClaroMode || !draggedRow) return;
  const targetRow = event.target.closest("tr");
  if (!targetRow || targetRow === draggedRow || !body.contains(targetRow) || !canReorderRows()) return;
  event.preventDefault();
  const after = event.clientY >= targetRow.getBoundingClientRect().top + targetRow.getBoundingClientRect().height / 2;
  document.querySelectorAll("#records tr[data-drop-position]").forEach(row => delete row.dataset.dropPosition);
  targetRow.dataset.dropPosition = after ? "after" : "before";
  event.dataTransfer.dropEffect = "move";
});
body.addEventListener("drop", event => {
  if (isClaroMode || !draggedRow) return;
  const targetRow = event.target.closest("tr");
  if (!targetRow || targetRow === draggedRow || !body.contains(targetRow)) return clearRowDrag();
  event.preventDefault();
  moveRowTo(draggedRow, targetRow, targetRow.dataset.dropPosition === "after");
  clearRowDrag();
});
body.addEventListener("dragend", clearRowDrag);
function exportCsv() {
  const lines = [...body.rows].map(read).filter((row) => Object.values(row).some(Boolean));
  if (!lines.length) { note.textContent = "Inclua ao menos uma instalação antes de exportar."; return; }
  const headers = ["ESTAÇÃO", "PRIORIDADE", "ESTAÇÕES QUE CARREGA", "TÉCNICO", "BASE TÉCNICA", "FALHA", "STATUS", "OBSERVAÇÃO"];
  const quote = (value) => `"${String(value || "").replaceAll('"', '""')}"`;
  const csv = [headers, ...lines.map((row) => keys.map((key) => row[key]))].map((line) => line.map(quote).join(";")).join("\n");
  const url = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type:"text/csv;charset=utf-8" }));
  const link = Object.assign(document.createElement("a"), { href:url, download:"relatorio-atendimentos.csv" }); link.click(); URL.revokeObjectURL(url);
}

document.querySelector("#add-row-button").addEventListener("click", () => {
  if (isClaroMode) return;
  window.reportDashboard?.clear();
  createRow();
  sync();
  body.lastElementChild.querySelector(".site-input").focus();
});
const supervisorPicker = document.querySelector("#shift-supervisor");
const regionPicker = document.querySelector("#region-select");
const regionPreferenceKey = userId => `atendimentos.region.user.v1.${userId}`;
const regionSetupDialog = document.querySelector("#region-setup-dialog");
function showRegionalSelection() {
  if (regionSetupDialog.open) return;
  regionSetupDialog.showModal();
  // Keep initial dialog focus off the first folder: focus-within expands it.
  regionSetupDialog.focus({ preventScroll: true });
}
let regionSetupUserId = null;
const supervisorProfiles = {
  METRO: [{ value: "CLAUDIUS IGOR", label: "Claudius Igor" }, { value: "LEANDRO MENEZES", label: "Leandro Menezes" }],
  BH: [{ value: "RAFAEL PORTO", label: "Rafael Porto" }, { value: "RENATO PARREIRAS", label: "Renato Parreiras" }],
};
function setDisplayedSupervisorName(name) {
  const desktopName = document.querySelector("#supervisor-name");
  if (desktopName) desktopName.textContent = name;
  const mobileName = document.querySelector("#mobile-supervisor-name");
  if (mobileName) mobileName.textContent = name;
}
function applySupervisorSelection(region, value, { persistLocal = false } = {}) {
  const list = supervisorProfiles[region] || supervisorProfiles.METRO;
  const chosen = list.find(person => person.value === value) || list[0];
  if (region === activeRegion) {
    supervisorPicker.value = chosen.value;
    if (supervisorPicker.selectedOptions[0]) supervisorPicker.selectedOptions[0].dataset.displayName = chosen.label;
    cellOptions.sync(supervisorPicker);
    setDisplayedSupervisorName(chosen.label);
  }
  if (persistLocal) {
    try { localStorage.setItem(`atendimentos.shift-supervisor.${region}.v1`, chosen.value); } catch { /* Ignore storage errors. */ }
  }
}
async function syncSupervisorFromCloud(region) {
  if (!canReadCloud()) return;
  try {
    const { data, error } = await cloudClient
      .from("regional_turnos")
      .select("supervisor")
      .eq("region", region)
      .maybeSingle();
    if (!error && data?.supervisor) applySupervisorSelection(region, data.supervisor, { persistLocal: true });
  } catch { /* Optional table; falls back cleanly to local selection. */ }
}
async function saveSupervisorToCloud(region, supervisorValue) {
  if (isClaroMode || !cloudClient || !cloudUser) return;
  try {
    await cloudClient
      .from("regional_turnos")
      .upsert({ region, supervisor: supervisorValue }, { onConflict: "region" });
  } catch { /* Optional table; local selection remains active. */ }
}
function renderSupervisorProfile(region) {
  const profileKey = `atendimentos.shift-supervisor.${region}.v1`;
  let selected = "";
  try {
    selected = localStorage.getItem(profileKey) || (region === "METRO" ? localStorage.getItem("atendimentos.shift-supervisor.v1") : "") || "";
  } catch { /* The first supervisor is used for this session. */ }
  supervisorPicker.replaceChildren(...supervisorProfiles[region].map(person => new Option(person.label, person.value)));
  supervisorPicker.value = supervisorProfiles[region].some(person => person.value === selected) ? selected : supervisorProfiles[region][0].value;
  const label = supervisorProfiles[region].find(person => person.value === supervisorPicker.value).label;
  supervisorPicker.options[supervisorPicker.selectedIndex].dataset.displayName = label;
  cellOptions.sync(supervisorPicker);
  setDisplayedSupervisorName(label);
  if (canReadCloud()) void syncSupervisorFromCloud(region);
}
function readUserRegion(userId) {
  try {
    const region = localStorage.getItem(regionPreferenceKey(userId));
    return region === "BH" || region === "METRO" ? region : null;
  } catch { return null; }
}
function applyActiveRegion(region) {
  const nextRegion = region === "BH" ? "BH" : "METRO";
  if (activeRegion !== nextRegion) { removedRowsUndo.length = 0; removedRowsRedo.length = 0; }
  activeRegion = nextRegion;
  regionPicker.value = activeRegion;
  cellOptions.sync(regionPicker);
  renderSupervisorProfile(activeRegion);
  document.querySelector("#brand-region").textContent = activeRegion;
  document.querySelector("#region-trigger").setAttribute("aria-label", `Regional atual ${activeRegion}. Selecionar regional`);
  notifyActiveRegion(activeRegion);
}
function workspaceViewKey() { return `atendimentos.view.v1.${cloudUser?.id || "local"}`; }
function readWorkspaceView() {
  try { return sessionStorage.getItem(workspaceViewKey()); } catch { return null; }
}
function saveWorkspaceView(view) {
  try { sessionStorage.setItem(workspaceViewKey(), view); } catch { /* Navigation still works without storage. */ }
}
let authEntryPending = null;
let explicitLogin = false;
async function enterAuthenticatedUser(user) {
  if (authEntryPending) return authEntryPending;
  if (cloudUser?.id === user.id && (cloudLoaded || regionSetupUserId === user.id)) return;
  const generation = sessionGeneration;
  cloudUser = user;
  const chooseRegion = explicitLogin || readWorkspaceView() !== "report" || !readUserRegion(user.id);
  explicitLogin = false;
  authEntryPending = (async () => {
    const screen = document.querySelector("#auth-screen");
    const visible = !screen.hidden;
    if (visible) {
      screen.dataset.phase = "leaving";
      screen.setAttribute("aria-busy", "true");
      document.querySelector("#auth-message").textContent = "Acesso confirmado";
      await new Promise(resolve => setTimeout(resolve, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 460));
    }
    if (generation !== sessionGeneration) return;
    if (chooseRegion) {
      saveWorkspaceView("regions");
      regionSetupUserId = user.id;
      body.replaceChildren();
      document.body.dataset.auth = "locked";
      document.querySelector("#region-setup-message").textContent = "";
      showRegionalSelection();
      screen.hidden = true;
    } else {
      regionSetupUserId = null;
      applyActiveRegion(readUserRegion(user.id));
      await loadReport();
      if (generation !== sessionGeneration) return;
      document.body.dataset.auth = "ready";
      document.querySelector("#signout-button").hidden = !cloudClient || isClaroMode;
      screen.hidden = true;
      document.body.dataset.regionalTransition = "entering";
      setTimeout(() => delete document.body.dataset.regionalTransition, 750);
    }
    delete screen.dataset.phase;
    screen.removeAttribute("aria-busy");
  })();
  try { await authEntryPending; } finally { authEntryPending = null; }
}

renderSupervisorProfile(activeRegion);
regionPicker.value = activeRegion;
cellOptions.sync(regionPicker);
notifyActiveRegion(activeRegion);
supervisorPicker.addEventListener("change", () => {
  const displayName = supervisorPicker.selectedOptions[0]?.dataset.displayName || supervisorPicker.selectedOptions[0]?.textContent || "";
  setDisplayedSupervisorName(displayName);
  try { localStorage.setItem(`atendimentos.shift-supervisor.${activeRegion}.v1`, supervisorPicker.value); } catch { /* The selected name still applies for this session. */ }
  void saveSupervisorToCloud(activeRegion, supervisorPicker.value);
});
window.addEventListener("storage", (event) => {
  if (event.key === `atendimentos.shift-supervisor.${activeRegion}.v1` && event.newValue) {
    applySupervisorSelection(activeRegion, event.newValue);
  }
});
regionPicker.addEventListener("change", async () => {
  const nextRegion = regionPicker.value === "BH" ? "BH" : "METRO";
  if (nextRegion === activeRegion) {
    notifyActiveRegion(activeRegion);
    return;
  }
  if (!isClaroMode && (pendingChanges.size || cloudSaveRunning || cloudSaveTimer)) {
    regionPicker.value = activeRegion;
    cellOptions.sync(regionPicker);
    notifyActiveRegion(activeRegion);
    setSyncStatus("Aguarde as alterações desta regional serem salvas antes de trocar.", "pending");
    return;
  }
  if (!isClaroMode) {
    try {
      if (cloudUser) localStorage.setItem(regionPreferenceKey(cloudUser.id), nextRegion);
      else localStorage.setItem(regionStorageKey, nextRegion);
    } catch {
      regionPicker.value = activeRegion;
      cellOptions.sync(regionPicker);
      notifyActiveRegion(activeRegion);
      setSyncStatus("Não foi possível salvar a regional desta conta neste navegador.", "error");
      return;
    }
  }
  unsubscribeRealtime();
  activeRegion = nextRegion;
  removedRowsUndo.length = 0; removedRowsRedo.length = 0;
  renderSupervisorProfile(activeRegion);
  document.querySelector("#brand-region").textContent = activeRegion;
  document.querySelector("#region-trigger").setAttribute("aria-label", `Regional atual ${activeRegion}. Selecionar regional`);
  notifyActiveRegion(activeRegion);
  window.reportDashboard?.clear();
  cellOptions.close();
  body.replaceChildren();
  cloudBaseline.clear(); observedRows.clear();
  cloudLoaded = false;
  lastGridEditAt = 0;
  await loadReport();
});
regionSetupDialog.addEventListener("cancel", event => event.preventDefault());
document.querySelector("#confirm-account-region").addEventListener("click", async () => {
  const userId = regionSetupUserId;
  const selected = document.querySelector('input[name="account-region"]:checked')?.value;
  const message = document.querySelector("#region-setup-message");
  if (cloudClient && !isClaroMode && (!userId || cloudUser?.id !== userId)) return;
  if (selected !== "METRO" && selected !== "BH") {
    message.textContent = "Escolha METRO ou BH para continuar.";
    return;
  }
  if (!isClaroMode) {
    try { localStorage.setItem(userId ? regionPreferenceKey(userId) : regionStorageKey, selected); }
    catch {
      message.textContent = "Não foi possível salvar a preferência desta conta neste navegador.";
      return;
    }
  }
  regionSetupUserId = null;
  if (selected !== activeRegion) {
    unsubscribeRealtime();
    sessionGeneration++;
    cloudLoaded = false;
    cloudBaseline.clear(); observedRows.clear();
    body.replaceChildren();
    window.reportDashboard?.clear();
    lastGridEditAt = 0;
  }
  const generation = sessionGeneration;
  applyActiveRegion(selected);
  if (cloudLoaded && isClaroMode) {
    if (cloudClient) await refreshCloudRows({ onResume: true });
    else {
      cloudLoaded = false;
      body.replaceChildren();
      await loadReport();
    }
  } else {
    await loadReport();
  }
  if (generation !== sessionGeneration) return;
  document.body.dataset.auth = "ready";
  document.querySelector("#auth-screen").hidden = true;
  document.querySelector("#signout-button").hidden = !cloudClient || isClaroMode;
  saveWorkspaceView("report");
  document.body.dataset.regionalTransition = "entering";
  regionSetupDialog.close();
  setTimeout(() => delete document.body.dataset.regionalTransition, 750);
});
const reportClock = document.querySelector("#report-clock");
const renderReportClock = () => {
  const now = new Date();
  reportClock.dateTime = now.toISOString();
  reportClock.textContent = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short", hourCycle: "h23" }).format(now);
};
renderReportClock();
window.setInterval(renderReportClock, 30_000);
document.querySelector("#export-button").addEventListener("click", exportCsv);
const searchInput = document.querySelector("#search");
searchInput.addEventListener("input", applySearch);
searchInput.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (searchInput.value) {
    event.preventDefault();
    searchInput.value = "";
    applySearch();
  } else {
    searchInput.blur();
  }
});
const searchShortcut = document.querySelector(".search-shortcut");
if (searchShortcut && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)) {
  searchShortcut.textContent = "⌘K";
}
document.querySelectorAll(".sort-button").forEach((button) => button.addEventListener("click", () => sortRows(button.dataset.sortKey)));
document.addEventListener("keydown", event => {
  const key = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && !event.altKey && key === "k") {
    if (searchInput && !regionSetupDialog.open && document.body.dataset.auth === "ready") {
      event.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
    return;
  }
  if (isClaroMode) return;
  const editable = event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.matches("input, textarea, select"));
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !editable && !removalPromptOpen) {
    const undo = key === "z" && !event.shiftKey;
    const redo = key === "y" || (key === "z" && event.shiftKey);
    if ((undo && removedRowsUndo.length && removedRowsUndo.at(-1).region === activeRegion) || (redo && removedRowsRedo.length && removedRowsRedo.at(-1).region === activeRegion)) {
      event.preventDefault();
      if (undo) undoRowRemoval(); else redoRowRemoval();
      return;
    }
  }
  const table = document.querySelector("#attendance-table");
  const activeMenu = document.querySelector(".cell-options:not([hidden])");
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && table.contains(event.target)) {
    event.preventDefault();
    window.reportDashboard?.clear();
    createRow();
    sync();
    body.lastElementChild.querySelector(".site-input").focus();
    return;
  }
  if (!(event.altKey && event.shiftKey && ["ArrowUp", "ArrowDown"].includes(event.key)) || activeMenu) return;
  const row = event.target.closest?.("tr");
  if (!row || !body.contains(row)) return;
  event.preventDefault();
  const rows = [...body.rows];
  const index = rows.indexOf(row);
  const targetIndex = index + (event.key === "ArrowUp" ? -1 : 1);
  if (targetIndex < 0 || targetIndex >= rows.length) return;
  const focusTarget = event.target;
  if (moveRowTo(row, rows[targetIndex], event.key === "ArrowDown")) focusTarget.focus({ preventScroll: true });
});
updateSortIndicators();
async function loadReport() {
  if (cloudLoaded) return;
  cloudLoaded = true;
  const generation = sessionGeneration;
  if (cloudClient) {
    failureChoices = cloudOptions.failures; statusChoices = cloudOptions.statuses;
    applyRegionalTechnicians();
    if (isClaroMode) pendingChanges = new Map();
    else {
      try { pendingChanges = new Map(JSON.parse(localStorage.getItem(draftKey()) || '[]')); } catch { pendingChanges = new Map(); }
    }
    subscribeRealtime(activeRegion);
    window.clearInterval(cloudPollTimer);
    cloudPollTimer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (!isClaroMode && pendingChanges.size && !syncConflict) saveCloudRows(); else refreshCloudRows();
    }, 15_000);
  }
  try {
    const [options, report, health] = await Promise.all([request("/api/options"), request(`/api/report?region=${activeRegion}`), request("/api/health")]);
    if (generation !== sessionGeneration) return;
    failureChoices = options.failures;
    statusChoices = options.statuses;
    applyRegionalTechnicians(options);
    if (cloudClient) {
      acceptCloudRows(report.rows);
      if (isClaroMode) {
        setSyncStatus(report.rows.length ? "Relatório em modo consulta sincronizado." : "Nenhum atendimento registrado nesta regional.", "saved");
      } else {
        setSyncStatus(report.rows.length ? "Relatório sincronizado com o Supabase." : "Tipologia conectada. Adicione uma linha para iniciar o relatório.", "saved");
        if (pendingChanges.size) saveCloudRows();
      }
    } else {
      let saved = null;
      if (!isClaroMode) {
        try { saved = JSON.parse(localStorage.getItem(reportCacheKey()) || "null"); } catch { /* Start with the workbook when there is no usable browser cache. */ }
      }
      const initialRows = saved?.length ? saved : report.rows;
      addRows(initialRows.length ? initialRows : (isClaroMode ? [] : [{}]));
      note.textContent = isClaroMode
        ? (initialRows.length ? "Relatório em modo consulta carregado." : "Nenhum atendimento registrado nesta regional.")
        : (health.reportSourceAvailable ? "Referências e listas suspensas prontas." : "Referências da Tipologia e técnicos prontos.");
    }
    document.body.dataset.auth = "ready";
    document.querySelector("#auth-screen").hidden = true;
    document.querySelector("#signout-button").hidden = !cloudClient || isClaroMode;
  } catch (error) {
    if (generation !== sessionGeneration) return;
    if (cloudClient) {
      let cached = null;
      try { cached = JSON.parse(localStorage.getItem(cacheKey()) || "null"); } catch { /* An invalid cache is ignored. */ }
      acceptCloudRows(cached || []);
      setSyncStatus(`Sem conexão com o Supabase. Exibindo cópia local, que pode estar desatualizada. ${error.message || "Reconecte para sincronizar."}`, "error");
      document.body.dataset.auth = "ready";
      document.querySelector("#auth-screen").hidden = true;
      document.querySelector("#signout-button").hidden = isClaroMode;
      return;
    }
    addRows(isClaroMode ? [] : [{}]);
    note.textContent = "Não foi possível carregar as referências locais.";
    document.body.dataset.auth = "ready";
    document.querySelector("#auth-screen").hidden = true;
  }
}

async function refreshCloudRows({ onResume = false } = {}) {
  if (!canReadCloud() || cloudRefreshRunning || cloudSaveRunning || cloudSaveTimer || (!isClaroMode && (pendingChanges.size || editProblem))) return;
  if (!isClaroMode && Date.now() - lastGridEditAt < 1200) return;
  if (!onResume && !isClaroMode && document.activeElement?.closest?.("#attendance-table")) return;
  cloudRefreshRunning = true;
  const generation = sessionGeneration;
  try {
    const incoming = await getCloudRows();
    if (generation !== sessionGeneration || cloudSaveRunning || cloudSaveTimer || (!isClaroMode && (pendingChanges.size || Date.now() - lastGridEditAt < 1200))) return;
    if (draggedRow || body.querySelector(".is-dragging")) return;
    const current = [...body.rows].sort((a, b) => Number(a.dataset.order) - Number(b.dataset.order)).map(read).filter((row) => row.site);
    const signature = (rows) => JSON.stringify(rows.map((row) => [...keys.map((key) => row[key] || ""), row.id || ""]));
    if (signature(incoming.map(displayCloudRow)) === signature(current)) {
      cloudBaseline = new Map(incoming.map(row => [row.id, row]));
      window.reportDashboard?.confirmed(incoming);
      try { localStorage.setItem(cacheKey(), JSON.stringify(incoming)); } catch { /* Best effort. */ }
      setSyncStatus(isClaroMode ? "Relatório em modo consulta sincronizado." : "Relatório sincronizado com o Supabase.", "saved");
      return;
    }
    acceptCloudRows(incoming);
    setSyncStatus(isClaroMode ? "Relatório atualizado em tempo real." : "Relatório atualizado do Supabase.", "saved");
  } catch (error) {
    setSyncStatus(`Sem sincronização com o Supabase. Os dados na tela podem estar desatualizados. ${error.message || "Verifique a conexão."}`, "error");
  } finally {
    cloudRefreshRunning = false;
  }
}

function configureAuthentication() {
  const screen = document.querySelector("#auth-screen");
  const form = document.querySelector("#auth-form");
  const codeInputs = [...form.querySelectorAll(".otp-digit")];
  const message = document.querySelector("#auth-message");
  const submit = document.querySelector("#auth-submit");
  const recoveryForm = document.querySelector("#password-recovery-form");
  const recoveryMessage = document.querySelector("#recovery-message");
  const recoverySubmit = document.querySelector("#recovery-submit");
  const newCodeInput = document.querySelector("#new-access-code");
  const confirmCodeInput = document.querySelector("#confirm-access-code");
  const title = document.querySelector("#auth-title");
  const copy = document.querySelector("#auth-copy");
  let recoveryMode = authRecoveryRequested;
  let recoverySessionReady = false;
  let recoveryValidationTimer = 0;
  const showLogin = (notice = "") => {
    delete screen.dataset.phase;
    screen.removeAttribute("aria-busy");
    recoveryMode = false;
    recoverySessionReady = false;
    window.clearTimeout(recoveryValidationTimer);
    title.textContent = "Acesse o relatório";
    copy.textContent = "Digite o código de acesso para consultar e editar os atendimentos.";
    form.hidden = false;
    recoveryForm.hidden = true;
    recoverySubmit.disabled = false;
    if (notice) message.textContent = notice;
    screen.hidden = false;
    document.body.dataset.auth = "locked";
  };
  const showRecovery = (sessionReady, notice) => {
    recoveryMode = true;
    recoverySessionReady = sessionReady;
    title.textContent = "Defina seu código de acesso";
    copy.textContent = "Crie um novo código numérico de seis dígitos para acessar o relatório.";
    form.hidden = true;
    recoveryForm.hidden = false;
    recoverySubmit.disabled = !sessionReady;
    recoveryMessage.textContent = notice || (sessionReady ? "Confirme o novo código para salvar." : "Link inválido ou expirado. Solicite um novo link de recuperação.");
    screen.hidden = false;
    document.body.dataset.auth = "locked";
  };
  const clearAuthHash = () => {
    if (!window.location.hash) return;
    window.history.replaceState(null, document.title, `${window.location.pathname}${window.location.search}`);
  };
  const digitsOnly = (input) => {
    input.addEventListener("input", () => {
      const digits = input.value.replace(/\D/g, "").slice(0, 6);
      if (input.value !== digits) input.value = digits;
    });
  };
  const accessCode = () => codeInputs.map((input) => input.value).join("");
  const accessCodeComplete = () => codeInputs.every((input) => /^\d$/.test(input.value));
  const setAccessCodeDisabled = (disabled) => codeInputs.forEach((input) => { input.disabled = disabled; });
  const clearAccessCode = () => codeInputs.forEach((input) => { input.value = ""; });
  const distributeAccessCode = (startIndex, value) => {
    const digits = String(value).replace(/\D/g, "").slice(0, codeInputs.length - startIndex);
    if (!digits) return;
    message.textContent = "";
    digits.split("").forEach((digit, offset) => { codeInputs[startIndex + offset].value = digit; });
    const nextIndex = startIndex + digits.length;
    if (accessCodeComplete()) {
      codeInputs[codeInputs.length - 1].focus();
      form.requestSubmit();
    } else codeInputs[Math.min(nextIndex, codeInputs.length - 1)].focus();
  };
  codeInputs.forEach((input, index) => {
    input.addEventListener("input", () => {
      const digits = input.value.replace(/\D/g, "");
      if (digits.length > 1) {
        distributeAccessCode(index, digits);
        return;
      }
      input.value = digits.slice(-1);
      message.textContent = "";
      if (input.value && index < codeInputs.length - 1) codeInputs[index + 1].focus();
      if (accessCodeComplete()) form.requestSubmit();
    });
    input.addEventListener("paste", (event) => {
      const pasted = event.clipboardData?.getData("text") || "";
      if (!pasted) return;
      event.preventDefault();
      distributeAccessCode(index, pasted);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Backspace" && !input.value && index > 0) {
        codeInputs[index - 1].value = "";
        codeInputs[index - 1].focus();
      } else if (event.key === "ArrowLeft" && index > 0) codeInputs[index - 1].focus();
      else if (event.key === "ArrowRight" && index < codeInputs.length - 1) codeInputs[index + 1].focus();
    });
  });
  digitsOnly(newCodeInput);
  digitsOnly(confirmCodeInput);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    submit.disabled = true;
    message.textContent = "Validando acesso…";
    const code = accessCode();
    if (!/^\d{6}$/.test(code)) {
      submit.disabled = false;
      message.textContent = "Digite os seis números do código de acesso.";
      codeInputs.find((input) => !input.value)?.focus();
      return;
    }
    setAccessCodeDisabled(true);
    explicitLogin = true;
    let result;
    try {
      result = await cloudClient.auth.signInWithPassword({ email: "claudius.rangel@eqsengenharia.com.br", password: code });
    } catch (error) {
      submit.disabled = false;
      setAccessCodeDisabled(false);
      message.textContent = error.message || "Não foi possível conectar ao serviço de autenticação.";
      return;
    }
    submit.disabled = false;
    setAccessCodeDisabled(false);
    if (result.error) {
      explicitLogin = false;
      message.textContent = /invalid login credentials/i.test(result.error.message || "")
        ? "Código inválido. Confira os seis números e tente novamente."
        : result.error.message;
      clearAccessCode();
      codeInputs[0].focus();
      return;
    }
    const user = result.data.user || result.data.session?.user;
    if (user) await enterAuthenticatedUser(user);
  });
  recoveryForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!recoverySessionReady) {
      recoveryMessage.textContent = "Link inválido ou expirado. Solicite um novo link de recuperação.";
      return;
    }
    const newCode = newCodeInput.value;
    const confirmCode = confirmCodeInput.value;
    if (!/^\d{6}$/.test(newCode) || !/^\d{6}$/.test(confirmCode)) {
      recoveryMessage.textContent = "O código deve conter exatamente seis números.";
      return;
    }
    if (newCode !== confirmCode) {
      recoveryMessage.textContent = "Os códigos não coincidem. Confira os dois campos.";
      confirmCodeInput.focus();
      return;
    }
    recoverySubmit.disabled = true;
    recoveryMessage.textContent = "Salvando novo código…";
    try {
      const { error } = await cloudClient.auth.updateUser({ password: newCode });
      if (error) throw error;
      recoveryMode = false;
      recoverySessionReady = false;
      clearAuthHash();
      newCodeInput.value = "";
      confirmCodeInput.value = "";
      showLogin("Código atualizado. Entre com o novo código para acessar o relatório.");
      recoveryMessage.textContent = "";
      const { error: signOutError } = await cloudClient.auth.signOut({ scope: "global" });
      if (signOutError) message.textContent = "Código atualizado. Saia das outras sessões antes de testar o novo acesso.";
    } catch (error) {
      recoverySubmit.disabled = false;
      recoveryMessage.textContent = error.message || "Não foi possível salvar. Verifique o link e a conexão e tente novamente.";
    }
  });
  document.querySelector("#signout-button").addEventListener("click", async () => {
    await saveCloudRows();
    if (pendingChanges.size || editProblem) { setSyncStatus('Existem alterações não salvas. Resolva-as antes de sair.', 'error'); return; }
    await cloudClient.auth.signOut();
  });
  cloudClient.auth.onAuthStateChange((event, session) => {
    window.setTimeout(async () => {
      if (event === "PASSWORD_RECOVERY") {
        recoverySessionReady = true;
        window.clearTimeout(recoveryValidationTimer);
        showRecovery(true, "Link validado. Defina e confirme o novo código.");
        clearAuthHash();
        return;
      }
      if (recoveryMode && session) {
        showRecovery(false, "Aguardando a validação do link de recuperação…");
        return;
      }
      if (!session) {
        sessionGeneration++;
        unsubscribeRealtime();
        window.clearTimeout(cloudSaveTimer); cloudSaveTimer = 0;
        window.clearInterval(cloudPollTimer);
        pendingChanges.clear(); cloudBaseline.clear(); observedRows.clear(); syncConflict = null;
        cloudUser = null;
        regionSetupUserId = null;
        if (regionSetupDialog.open) regionSetupDialog.close();
        cloudLoaded = false;
        body.replaceChildren();
        if (recoveryMode) {
          window.clearTimeout(recoveryValidationTimer);
          showRecovery(false, "Link inválido ou expirado. Solicite um novo link de recuperação.");
        }
        else showLogin();
        document.querySelector("#signout-button").hidden = true;
        return;
      }
      if (cloudUser?.id !== session.user.id || !cloudLoaded) {
        document.querySelector("#auth-message").textContent = "";
        await enterAuthenticatedUser(session.user);
      }
    }, 0);
  });
  document.body.dataset.auth = "locked";
  if (recoveryMode) {
    showRecovery(false, "Validando o link de recuperação…");
    recoveryValidationTimer = window.setTimeout(() => {
      if (recoveryMode && !recoverySessionReady) showRecovery(false, "Link inválido ou expirado. Solicite um novo link de recuperação.");
    }, 8000);
  }
  else showLogin();
  cloudClient.auth.getSession().then(({ data: { session } }) => {
    if (recoveryMode) {
      if (session && recoverySessionReady) {
        window.clearTimeout(recoveryValidationTimer);
        showRecovery(true, "Link validado. Defina e confirme o novo código.");
        clearAuthHash();
      } else if (session) showRecovery(false, "Aguardando a validação do link de recuperação…");
      else {
        window.clearTimeout(recoveryValidationTimer);
        showRecovery(false, "Link inválido ou expirado. Solicite um novo link de recuperação.");
      }
      return;
    }
    if (session) {
      enterAuthenticatedUser(session.user);
    }
  }).catch(() => {
    if (recoveryMode) {
      window.clearTimeout(recoveryValidationTimer);
      showRecovery(false, "Não foi possível validar o link. Confira a conexão ou solicite um novo link.");
    }
    else message.textContent = "Não foi possível validar a sessão. Atualize a página e tente novamente.";
  });
}

window.regionalReports = async () => {
  const entries = await Promise.all(["BH", "METRO"].map(async region => {
    if (!cloudClient) {
      const result = await request(`/api/report?region=${region}`);
      if (isClaroMode) return [region, (result.rows || []).filter(row => row.site)];
      const key = region === "METRO" ? storageKey : `${storageKey}.${region}`;
      let cached = null;
      try { cached = JSON.parse(localStorage.getItem(key) || "null"); } catch { /* Use server data. */ }
      return [region, (Array.isArray(cached) ? cached : result.rows || []).filter(row => row.site)];
    }
    if (!cloudUser && !isClaroMode) throw new Error("Autenticação necessária.");
    const rows = [];
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await cloudClient.from("atendimentos")
        .select("id,site,status,priority").eq("region", region).order("ordem").order("created_at").order("id")
        .range(offset, offset + 499);
      if (error) throw error;
      rows.push(...(data || []));
      if (!data || data.length < 500) break;
    }
    return [region, rows];
  }));
  return Object.fromEntries(entries);
};

if (isClaroMode) {
  document.querySelector("#auth-screen").hidden = true;
  document.querySelector("#signout-button").hidden = true;
  document.body.dataset.auth = "locked";
  showRegionalSelection();
} else if (cloudClient) {
  configureAuthentication();
} else if (cloudRequested) {
  document.body.dataset.auth = "locked";
  document.querySelector("#auth-screen").hidden = false;
  if (authRecoveryRequested) {
    document.querySelector("#auth-title").textContent = "Recuperação indisponível";
    document.querySelector("#auth-copy").textContent = "O serviço de autenticação não carregou.";
    document.querySelector("#auth-form").hidden = true;
    document.querySelector("#password-recovery-form").hidden = false;
    document.querySelector("#recovery-submit").disabled = true;
    document.querySelector("#recovery-message").textContent = "Verifique a conexão e atualize a página antes de tentar novamente.";
  } else document.querySelector("#auth-message").textContent = "O serviço de autenticação não carregou. Verifique a conexão e atualize a página.";
} else {
  let savedRegion = null;
  try { savedRegion = localStorage.getItem(regionStorageKey); } catch { /* Choose for this session. */ }
  if (readWorkspaceView() === "report" && (savedRegion === "BH" || savedRegion === "METRO")) {
    applyActiveRegion(savedRegion);
    loadReport();
  } else {
    document.body.dataset.auth = "locked";
    showRegionalSelection();
  }
}
window.addEventListener("online", () => {
  if (!canReadCloud()) return;
  if (cloudLoaded) subscribeRealtime(activeRegion);
  if (!isClaroMode && pendingChanges.size) saveCloudRows(); else refreshCloudRows({ onResume: true });
});
const refreshWhenVisible = () => {
  if (document.visibilityState === "visible" && canReadCloud()) {
    if (cloudLoaded) subscribeRealtime(activeRegion);
    if (!isClaroMode && pendingChanges.size) saveCloudRows(); else refreshCloudRows({ onResume: true });
  } else if (document.visibilityState === 'hidden' && !isClaroMode && pendingChanges.size) saveCloudRows();
};
document.addEventListener("visibilitychange", refreshWhenVisible);
window.addEventListener("focus", refreshWhenVisible);
window.addEventListener("pageshow", refreshWhenVisible);
window.addEventListener('beforeunload', event => {
  if (!isClaroMode && (pendingChanges.size || cloudSaveRunning || editProblem)) { event.preventDefault(); event.returnValue = ''; }
});
document.querySelector('#retry-sync').addEventListener('click', async () => {
  if (!isClaroMode && pendingChanges.size) {
    await saveCloudRows();
    return;
  }
  if (cloudClient) {
    lastGridEditAt = 0;
    await refreshCloudRows({ onResume: true });
    return;
  }
  if (isClaroMode) {
    cloudLoaded = false;
    body.replaceChildren();
    await loadReport();
  }
});
document.querySelector('#resolve-conflict').addEventListener('click', () => {
  if (isClaroMode) return;
  const operation = pendingChanges.get(syncConflict?.id);
  if (!operation) return;
  const labels = { region: 'Regional', site: 'Estação', priority: 'Prioridade', quantity: 'Estações que carrega', technician: 'Técnico', base: 'Base', failure: 'Falha', status: 'Status', notes: 'Observação', ordem: 'Ordem' };
  const list = document.querySelector('#conflict-values'); list.replaceChildren();
  for (const key of Object.keys(operation.patch)) {
    const item = document.createElement('li');
    item.textContent = `${labels[key] || key}: neste aparelho “${operation.patch[key] ?? ''}”; na nuvem “${syncConflict.remote?.[key] ?? ''}”.`;
    list.append(item);
  }
  document.querySelector('#keep-local').disabled = !syncConflict.remote || Boolean(operation.deleted);
  document.querySelector('#conflict-dialog').showModal();
});
async function resolveConflict(keepLocal) {
  if (isClaroMode) return;
  const conflict = syncConflict;
  const operation = pendingChanges.get(conflict?.id);
  if (!operation) return;
  if (keepLocal && conflict.remote) operation.base = conflict.remote;
  else pendingChanges.delete(conflict.id);
  syncConflict = null; persistDraft();
  document.querySelector('#conflict-dialog').close();
  setSyncStatus('Sincronizando decisão…', 'pending');
  lastGridEditAt = 0;
  if (pendingChanges.size) await saveCloudRows();
  await refreshCloudRows({ onResume: true });
}
document.querySelector('#keep-local').addEventListener('click', () => resolveConflict(true));
document.querySelector('#use-cloud').addEventListener('click', () => resolveConflict(false));
document.querySelector('#close-conflict').addEventListener('click', () => document.querySelector('#conflict-dialog').close());

document.querySelector("#back-to-regions").addEventListener("click", () => {
  if (!isClaroMode && (pendingChanges.size || cloudSaveRunning || cloudSaveTimer || editProblem)) {
    setSyncStatus("Aguarde as alterações serem salvas antes de voltar às regionais.", "pending");
    return;
  }
  saveWorkspaceView("regions");
  regionSetupUserId = cloudUser?.id || null;
  document.querySelector("#region-setup-message").textContent = "";
  cellOptions.close();
  showRegionalSelection();
});
