const keys = ["site", "priority", "quantity", "technician", "base", "failure", "status", "notes"];
const storageKey = "atendimentos.grid.v5";
const regionStorageKey = "atendimentos.region.v1";
const VALID_REGIONS = ["BH", "METRO", "OESTE", "NORTE/LESTE", "SUL", "ZONA DA MATA"];
function parseValidRegion(value) {
  const normalized = String(value || "").trim().toUpperCase();
  return VALID_REGIONS.includes(normalized) ? normalized : null;
}
function normalizeRegion(value) {
  return parseValidRegion(value) || "METRO";
}
const isClaroMode =
  window.location.pathname.toLowerCase().startsWith("/claro") ||
  new URLSearchParams(window.location.search).get("modo")?.toLowerCase() === "claro";
document.body.dataset.viewerMode = isClaroMode ? "claro" : "supervisor";
let activeRegion = (() => {
  try { return normalizeRegion(localStorage.getItem(regionStorageKey)); }
  catch { return "METRO"; }
})();
document.body.dataset.region = activeRegion;
// Só o link Claro marca mais de uma região. `folderRegion` é a da pasta aberta; `activeRegion` é sempre uma das marcadas.
let folderRegion = activeRegion;
let selectedRegions = [activeRegion];
const multiRegion = () => isClaroMode && selectedRegions.length > 1;
function notifyActiveRegion(region = activeRegion) {
  const normalized = normalizeRegion(region);
  document.body.dataset.region = normalized;
  // As marcadas, na ordem de sempre: "BH+METRO". Não existe com uma região só.
  const several = multiRegion() ? selectedRegions.join("+") : "";
  if (several) document.body.dataset.regions = several;
  else delete document.body.dataset.regions;
  window.dispatchEvent(new CustomEvent("tempest:region-change", { detail: { region: normalized } }));
  window.RegionalWeather?.setRegion?.(several || normalized);
}
const authRecoveryRequested = !isClaroMode && new URLSearchParams(window.location.hash.slice(1)).get("type") === "recovery";
const cloudConfig = window.ATENDIMENTOS_SUPABASE;
const cloudOptions = window.ATENDIMENTOS_OPTIONS;
const cloudRequested = Boolean(cloudConfig?.url && cloudConfig?.key);
const createCloudClient = (auth = {}) => window.supabase.createClient(cloudConfig.url, cloudConfig.key, { auth: { autoRefreshToken: !isClaroMode, persistSession: !isClaroMode, detectSessionInUrl: !isClaroMode, ...auth } });
// Um código por região. BH e METRO são a conta de sempre, na chave de sempre (quem está conectado segue).
// As outras quatro têm conta própria; o código de cada uma é a senha dela no Supabase Auth.
// Os e-mails daqui e os de supabase/codigos-por-regiao-ida.sql precisam ser iguais.
const SHARED_EMAIL = "claudius.rangel@eqsengenharia.com.br";
const REGION_ACCOUNTS = {
  "BH": SHARED_EMAIL,
  "METRO": SHARED_EMAIL,
  "OESTE": "oeste@tempest.invalid",
  "NORTE/LESTE": "norte-leste@tempest.invalid",
  "SUL": "sul@tempest.invalid",
  "ZONA DA MATA": "zona-da-mata@tempest.invalid",
};
const sharedClient = cloudConfig?.url && cloudConfig?.key && window.supabase?.createClient ? createCloudClient() : null;
const accountClients = new Map(); // e-mail -> cliente
const accountUsers = new Map(); // e-mail -> usuário com sessão neste aparelho
if (sharedClient) {
  accountClients.set(SHARED_EMAIL, sharedClient);
  if (!isClaroMode) for (const [region, email] of Object.entries(REGION_ACCOUNTS)) {
    if (accountClients.has(email)) continue;
    const slug = region.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    accountClients.set(email, createCloudClient({ storageKey: `tempest.sessao.${slug}.v1`, detectSessionInUrl: false }));
  }
}
// Cliente da conta da regional aberta. Trocar só com o realtime desligado e nada pendente.
let cloudClient = sharedClient;
const accountOf = region => REGION_ACCOUNTS[normalizeRegion(region)];
const regionUnlocked = region => isClaroMode || !cloudRequested || accountUsers.has(accountOf(region));
function useRegionAccount(region) {
  if (isClaroMode || !sharedClient) return;
  cloudClient = accountClients.get(accountOf(region));
  cloudUser = accountUsers.get(accountOf(region)) || null;
}
// A última regional aberta nesta aba: BH/METRO e cada uma das outras podem estar em abas diferentes.
const tabRegionKey = "tempest.regional-da-aba.v1";
const readTabRegion = () => { try { return parseValidRegion(sessionStorage.getItem(tabRegionKey)); } catch { return null; } };
const rememberTabRegion = region => { try { sessionStorage.setItem(tabRegionKey, region); } catch { /* Só perde a volta automática. */ } };
const canReadCloud = () => Boolean(cloudClient && (cloudUser || isClaroMode));
const reportCacheKey = (region = activeRegion) => cloudClient ? `atendimentos.cloud.grid.v2.${region}` : (region === "METRO" ? storageKey : `${storageKey}.${region}`);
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
  // No Claro o único filtro em menu é o de regiões. Zerados, os três de baixo não escondem nenhuma linha.
  document.querySelector(".report-filters").hidden = true;
  document.querySelectorAll(".report-filters select").forEach(select => { select.value = ""; });
  document.querySelector(".aba").append(document.querySelector("#restore-columns"));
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
  const fallbackPreset = window.ATENDIMENTOS_TECHNICIANS?.[activeRegion] || {};
  const hasCloudTechnicians = Array.isArray(options?.technicians) && options.technicians.length > 0;
  technicianChoices = hasCloudTechnicians ? options.technicians : (fallbackPreset.technicians || []);
  technicianBases = (options?.technicianBases && Object.keys(options.technicianBases).length)
    ? options.technicianBases
    : (fallbackPreset.technicianBases || {});
  referenceSiteBases = (options?.siteBases && Object.keys(options.siteBases).length)
    ? options.siteBases
    : (window.ATENDIMENTOS_SITE_BASES || {});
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
const cacheKey = (region = activeRegion) => `${reportCacheKey(region)}.${cloudUser?.id || (isClaroMode ? "claro" : "local")}.confirmed.v2`;
// Antes dos códigos por região, o que se fazia nestas regionais ficava guardado na conta de BH/METRO.
// Na primeira abertura com a conta nova, o que não foi enviado (e a cópia local) passa para ela.
function adoptSharedStorage() {
  const shared = accountUsers.get(SHARED_EMAIL);
  if (!shared || !cloudUser || cloudUser.id === shared.id) return;
  for (const suffix of [`${syncTabId}.pending.v2`, "confirmed.v2"]) {
    const from = `${reportCacheKey()}.${shared.id}.${suffix}`, to = `${reportCacheKey()}.${cloudUser.id}.${suffix}`;
    try {
      const value = localStorage.getItem(from), current = localStorage.getItem(to);
      if (value === null || value === "[]" || (current !== null && current !== "[]")) continue;
      localStorage.setItem(to, value);
      localStorage.removeItem(from);
    } catch { /* Sem armazenamento, o antigo fica onde está. */ }
  }
}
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
  const several = multiRegion();
  const normalized = normalizeRegion(region);
  const regions = several ? [...selectedRegions] : [normalized];
  const watched = regions.join("+");
  if (realtimeChannel && realtimeRegion === watched) return;
  unsubscribeRealtime();
  realtimeRegion = watched;
  const regionSlug = watched.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  const generation = sessionGeneration;
  try {
    let channel = cloudClient.channel(`atendimentos-${regionSlug}-${syncTabId}`);
    const current = () => generation === sessionGeneration && (several || normalized === activeRegion);
    for (const watchedRegion of regions) channel = channel
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "atendimentos", filter: `region=eq.${watchedRegion}` },
        () => { if (current()) scheduleRealtimeRefresh(); }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "regional_turnos", filter: `region=eq.${watchedRegion}` },
        (payload) => {
          if (!current()) return;
          const nextSupervisor = payload?.new?.supervisor;
          if (!nextSupervisor) return;
          applySupervisorSelection(watchedRegion, nextSupervisor, { persistLocal: true });
          if (several) void renderSelectedSupervisors();
        }
      );
    realtimeChannel = channel;
    channel.subscribe();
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
  cellOptions.close({ redraw: true }); body.replaceChildren();
  addRows(visible.length ? visible.map(displayCloudRow) : (isClaroMode ? [] : [{}]));
  records = [...body.rows].map(read); rememberScreen(); applySearch();
  // Com várias regiões, cada uma já guardou a própria cópia (readSelectedRegions).
  if (multiRegion()) return;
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
// Free text in Falha and Status. Shared with the mobile report through window.*.
const CUSTOM_TEXT_LIMIT = 40;
const foldText = (value) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const registeredChoices = (kind) => {
  const loaded = kind === "status" ? statusChoices : failureChoices;
  return loaded?.length ? loaded : (kind === "status" ? cloudOptions?.statuses : cloudOptions?.failures) || [];
};
const registeredMatch = (value, kind) => {
  const folded = foldText(value);
  return folded ? registeredChoices(kind).find((choice) => foldText(choice) === folded) : undefined;
};
const isCustomText = (value, kind) => Boolean(foldText(value)) && registeredChoices(kind).length > 0 && !registeredMatch(value, kind);
const canonicalText = (value, kind) => registeredMatch(value, kind)
  ?? String(value ?? "").replace(/\s+/g, " ").trim().toLocaleUpperCase("pt-BR").slice(0, CUSTOM_TEXT_LIMIT).trimEnd();
window.isCustomStatus = (value) => isCustomText(value, "status");
window.isCustomFailure = (value) => isCustomText(value, "failure");
window.canonicalStatus = (value) => canonicalText(value, "status");
window.canonicalFailure = (value) => canonicalText(value, "failure");
const customNotes = { status: "Status não cadastrado", failure: "Falha não cadastrada" };
function customNoteId(kind) {
  const id = `custom-${kind}-note`;
  if (!document.getElementById(id)) {
    const element = Object.assign(document.createElement("span"), { id, className: "sr-only", textContent: customNotes[kind] });
    document.body.append(element);
  }
  return id;
}
// A custom value never borrows the colour of a registered one, even if the tokens collide.
const paintChoice = (input, kind) => {
  const custom = isCustomText(input.value, kind);
  input.dataset[kind] = custom ? "nao-cadastrado" : statusToken(input.value);
  if (custom) {
    input.dataset.custom = "true";
    input.title = customNotes[kind];
    input.setAttribute("aria-describedby", customNoteId(kind));
  } else if (input.dataset.custom) {
    delete input.dataset.custom;
    input.removeAttribute("title");
    input.removeAttribute("aria-describedby");
  }
};
const paintStatus = (input) => paintChoice(input, "status");
const paintFailure = (input) => paintChoice(input, "failure");
function repaintChoices() {
  body.querySelectorAll(".status-input").forEach(paintStatus);
  body.querySelectorAll(".failure-input").forEach(paintFailure);
}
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
    if (!query) return { items: [], details: [] };
    // Whole plant, never filtered by region. Codes that start with the query come first.
    const pattern = query.replace(/[\\%_]/g, "\\$&");
    const find = (like) => cloudClient.from("tipologia_sites").select("site,dados").eq("source_current", true).ilike("site", like).order("site").limit(16);
    const results = await Promise.all([find(`${pattern}%`), find(`%${pattern}%`)]);
    const failed = results.find((result) => result.error);
    if (failed) throw failed.error;
    const rows = [...new Map(results.flatMap((result) => result.data || []).map((row) => [row.site, row])).values()].slice(0, 16);
    return {
      items: rows.map((row) => row.site),
      details: rows.map((row) => ({ site: row.site, base: row.dados?.["Base Técnica"] || "", cluster: row.dados?.["Cluster EQS"] || "" })),
    };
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
  cellOptions.close({ redraw: true });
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
      const details = new Map((Array.isArray(result.details) ? result.details : []).map(item => [item.site, item]));
      siteSuggestions.set(input, (result.items || []).map(site => {
        const { base, cluster } = details.get(site) || {};
        return { value: site, label: site, hint: [base, cluster].map(text => (text && !["N/A", "-"].includes(text) ? text : "")) };
      }));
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
function fitField(input) {
  input.style.height = "26px";
  if (input.offsetWidth) input.style.height = `${Math.max(26, input.scrollHeight + 2)}px`;
}
// Falha and Status: typing only filters; Enter or leaving the field saves, Esc restores.
function bindChoiceField(input, kind) {
  let committed = input.value;
  let selectOnRelease = false;
  const cell = input.closest("td");
  const paint = () => paintChoice(input, kind);
  const commit = () => {
    if (input.value !== committed) input.value = canonicalText(input.value, kind);
    committed = input.value;
    paint();
    sync();
  };
  input.maxLength = CUSTOM_TEXT_LIMIT;
  input.addEventListener("focus", () => {
    committed = input.value;
    // Hold the row height while the editor floats above the columns.
    cell.style.height = `${cell.offsetHeight}px`;
    cell.classList.add("is-editing");
    fitField(input);
    input.select();
    selectOnRelease = true;
  });
  input.addEventListener("mouseup", event => {
    if (selectOnRelease) event.preventDefault();
    selectOnRelease = false;
  });
  input.addEventListener("blur", () => {
    cell.classList.remove("is-editing");
    cell.style.height = "";
    if (input.value !== committed) commit();
    fitField(input);
  });
  input.addEventListener("input", () => {
    if (document.activeElement === input) { fitField(input); return; }
    // Values written by the mobile editor arrive here without focus.
    paint();
    sync();
  });
  input.addEventListener("change", commit);
  input.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.isComposing) event.preventDefault();
    if (event.key !== "Escape" || input.value === committed) return;
    event.preventDefault();
    input.value = committed;
    fitField(input);
    input.select();
  });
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
    if (key === 'failure' || key === 'status') { bindChoiceField(input, key); return; }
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
    markRegion(row);
    body.append(fragment);
    return;
  }
  cellOptions.attach(rowFields.technician, () => technicianChoices, { freeText: true, blurOnCommit: true });
  cellOptions.attach(rowFields.failure, () => failureChoices, { freeText: true, blurOnCommit: true, formatCustom: (text) => canonicalText(text, "failure") });
  cellOptions.attach(rowFields.status, () => statusChoices, { kind: "status", freeText: true, blurOnCommit: true, formatCustom: (text) => canonicalText(text, "status") });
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
      rowFields.priority.value = String(site.priority || "").toLocaleUpperCase("pt-BR");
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
// Marca leve da região: só aparece com mais de uma marcada (folha.css; no celular, mobile-report.js).
const REGION_MARKS = { "NORTE/LESTE": "N/LESTE", "ZONA DA MATA": "Z. MATA" };
function regionMark(region) {
  const mark = Object.assign(document.createElement("span"), { className: "region-mark" });
  const short = Object.assign(document.createElement("span"), { textContent: REGION_MARKS[region] || region });
  short.setAttribute("aria-hidden", "true");
  mark.append(short,
    Object.assign(document.createElement("span"), { textContent: `Região ${region}`, className: "sr-only" }));
  return mark;
}
window.regionMark = regionMark;
function markRegion(row) { row.querySelector(".site-input").after(regionMark(row.dataset.region)); }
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
function addRow() {
  if (isClaroMode) return;
  window.reportDashboard?.clear();
  createRow();
  sync();
  const row = body.lastElementChild;
  row.classList.add("is-new");
  row.addEventListener("animationend", () => row.classList.remove("is-new"), { once: true });
  row.querySelector(".site-input").focus();
}
document.querySelector("#add-row-button").addEventListener("click", addRow);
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
const supervisorProfiles = {
  METRO: [
    { value: "CLAUDIUS IGOR", label: "Claudius Igor", role: "Supervisor operacional" },
    { value: "LEANDRO MENEZES", label: "Leandro Menezes", role: "Supervisor operacional" },
  ],
  BH: [
    { value: "RAFAEL PORTO", label: "Rafael Porto", role: "Supervisor operacional" },
    { value: "RENATO PARREIRAS", label: "Renato Parreiras", role: "Supervisor operacional" },
  ],
  OESTE: [
    { value: "ARTHUR GOMES", label: "Arthur Gomes", role: "Supervisor operacional" },
    { value: "DIEGO JOSÉ", label: "Diego José", role: "Coordenador operacional" },
  ],
  "NORTE/LESTE": [
    { value: "PAULO DE FREITAS", label: "Paulo de Freitas", role: "Supervisor operacional" },
    { value: "AGNO CHRISTIAN", label: "Agno Christian", role: "Coordenador operacional" },
  ],
  SUL: [
    { value: "ADRIANO FRANCISCO", label: "Adriano Francisco", role: "Supervisor operacional" },
    { value: "MATEUS DE CARVALHO", label: "Mateus de Carvalho", role: "Coordenador operacional" },
  ],
  "ZONA DA MATA": [
    { value: "MARCELO MIRANDA", label: "Marcelo Miranda", role: "Supervisor operacional" },
    { value: "ÉDER AUGUSTO", label: "Éder Augusto", role: "Coordenador operacional" },
  ],
};
function setDisplayedSupervisorName(name, role = "Supervisor operacional") {
  const desktopName = document.querySelector("#supervisor-name");
  if (desktopName) desktopName.textContent = name;
  const roleElement = document.querySelector(".supervisor-role");
  if (roleElement) roleElement.textContent = role || "Supervisor operacional";
  const mobileName = document.querySelector("#mobile-supervisor-name");
  if (mobileName) mobileName.textContent = name;
}
function applySupervisorSelection(region, value, { persistLocal = false } = {}) {
  const normalized = normalizeRegion(region);
  const list = supervisorProfiles[normalized] || supervisorProfiles.METRO;
  const chosen = list.find(person => person.value === value) || list[0];
  if (normalized === activeRegion && !multiRegion()) {
    supervisorPicker.value = chosen.value;
    if (supervisorPicker.selectedOptions[0]) supervisorPicker.selectedOptions[0].dataset.displayName = chosen.label;
    cellOptions.sync(supervisorPicker);
    setDisplayedSupervisorName(chosen.label, chosen.role);
  }
  if (persistLocal) {
    try { localStorage.setItem(`atendimentos.shift-supervisor.${normalized}.v1`, chosen.value); } catch { /* Ignore storage errors. */ }
  }
}
async function syncSupervisorFromCloud(region) {
  if (!canReadCloud()) return;
  const normalized = normalizeRegion(region);
  try {
    const { data, error } = await cloudClient
      .from("regional_turnos")
      .select("supervisor")
      .eq("region", normalized)
      .maybeSingle();
    if (!error && data?.supervisor) applySupervisorSelection(normalized, data.supervisor, { persistLocal: true });
  } catch { /* Optional table; falls back cleanly to local selection. */ }
}
async function saveSupervisorToCloud(region, supervisorValue) {
  if (isClaroMode || !cloudClient || !cloudUser) return;
  const normalized = normalizeRegion(region);
  try {
    await cloudClient
      .from("regional_turnos")
      .upsert({ region: normalized, supervisor: supervisorValue }, { onConflict: "region" });
  } catch { /* Optional table; local selection remains active. */ }
}
function renderSupervisorProfile(region) {
  if (multiRegion()) { void renderSelectedSupervisors(); return; }
  const normalized = normalizeRegion(region);
  const list = supervisorProfiles[normalized] || supervisorProfiles.METRO;
  const profileKey = `atendimentos.shift-supervisor.${normalized}.v1`;
  let selected = "";
  try {
    selected = localStorage.getItem(profileKey) || (normalized === "METRO" ? localStorage.getItem("atendimentos.shift-supervisor.v1") : "") || "";
  } catch { /* The first supervisor is used for this session. */ }
  supervisorPicker.replaceChildren(...list.map(person => new Option(person.label, person.value)));
  supervisorPicker.value = list.some(person => person.value === selected) ? selected : list[0].value;
  const chosen = list.find(person => person.value === supervisorPicker.value) || list[0];
  if (supervisorPicker.options[supervisorPicker.selectedIndex]) {
    supervisorPicker.options[supervisorPicker.selectedIndex].dataset.displayName = chosen.label;
  }
  cellOptions.sync(supervisorPicker);
  setDisplayedSupervisorName(chosen.label, chosen.role);
  if (canReadCloud()) void syncSupervisorFromCloud(normalized);
}
const supervisorLabel = (region, value) => supervisorProfiles[region]?.find(person => person.value === value)?.label || value;
function savedSupervisors() {
  const names = {};
  for (const region of VALID_REGIONS) {
    try {
      const saved = localStorage.getItem(`atendimentos.shift-supervisor.${region}.v1`);
      if (saved) names[region] = supervisorLabel(region, saved);
    } catch { /* Sem armazenamento, sem nome salvo. */ }
  }
  return names;
}
// Nomes confirmados no banco, ou null se a leitura falhar (a tabela é opcional).
async function cloudSupervisors() {
  try {
    const { data, error } = await cloudClient.from("regional_turnos").select("region,supervisor");
    if (error) return null;
    return Object.fromEntries((data || []).filter(row => row.supervisor).map(row => [row.region, supervisorLabel(row.region, row.supervisor)]));
  } catch { return null; }
}
// Várias regiões: conta só quem foi informado. Sem banco (demonstração), vale o mesmo nome que cada região mostra sozinha.
async function renderSelectedSupervisors() {
  const generation = sessionGeneration;
  const show = saved => {
    const informed = [...new Set(selectedRegions.map(region => saved[region] || (!cloudClient && supervisorProfiles[region]?.[0].label)).filter(Boolean))];
    const role = informed.length > 1 ? "Supervisores operacionais" : "Supervisor operacional";
    const count = `${informed.length} supervisores`;
    const names = informed.length > 2 ? count : informed.join(" e ") || "Não informado";
    setDisplayedSupervisorName(names, role);
    renderRegionTitle();
    // No celular nem tudo cabe: as regiões do título têm preferência sobre os dois nomes.
    if (informed.length === 2) {
      const cut = () => isCut(document.querySelector("#supervisor-name"));
      const shortened = () => document.querySelector("#brand-region").textContent === "2 regiões";
      if (cut() || shortened()) {
        setDisplayedSupervisorName(count, role);
        renderRegionTitle();
        if (shortened()) { setDisplayedSupervisorName(names, role); if (cut()) setDisplayedSupervisorName(count, role); }
      }
    }
    document.querySelector("#supervisor-trigger").setAttribute("aria-label", `${role}: ${informed.join(", ") || "não informado"}`);
  };
  show(savedSupervisors());
  if (!canReadCloud()) return;
  const names = await cloudSupervisors();
  if (names && generation === sessionGeneration && multiRegion()) show(names);
}
function readUserRegion(userId) {
  try {
    return parseValidRegion(localStorage.getItem(regionPreferenceKey(userId)));
  } catch { return null; }
}
function applyActiveRegion(region) {
  const nextRegion = normalizeRegion(region);
  if (activeRegion !== nextRegion) { removedRowsUndo.length = 0; removedRowsRedo.length = 0; }
  activeRegion = nextRegion;
  if (isClaroMode) { folderRegion = activeRegion; selectedRegions = [activeRegion]; }
  useRegionAccount(activeRegion);
  applyRegionalTechnicians();
  regionPicker.value = activeRegion;
  cellOptions.sync(regionPicker);
  renderSupervisorProfile(activeRegion);
  renderRegionTitle();
  notifyActiveRegion(activeRegion);
}
const isCut = element => element.scrollWidth > element.clientWidth;
function renderRegionTitle() {
  const title = document.querySelector("#brand-region"), trigger = document.querySelector("#region-trigger");
  if (!multiRegion()) {
    title.textContent = activeRegion;
    trigger.setAttribute("aria-label", `Regional atual ${activeRegion}. Selecionar regional`);
    return;
  }
  const count = selectedRegions.length;
  title.textContent = count === VALID_REGIONS.length ? "GERAL" : count === 2 ? selectedRegions.join(" + ") : `${count} regiões`;
  if (count === 2 && isCut(title)) title.textContent = "2 regiões";
  trigger.setAttribute("aria-label", `${title.textContent}: ${selectedRegions.join(", ")}. Selecionar regiões`);
}
// Marca e desmarca regiões no link Claro. O menu continua aberto; busca, cartões e classificação ficam.
function selectRegions(next) {
  const regions = VALID_REGIONS.filter(region => next.includes(region));
  if (!regions.length || regions.join() === selectedRegions.join()) return;
  unsubscribeRealtime();
  // Uma resposta da seleção anterior não pode entregar linhas nesta.
  sessionGeneration++;
  selectedRegions = regions;
  activeRegion = regions.includes(folderRegion) ? folderRegion : regions[0];
  applyRegionalTechnicians();
  regionPicker.value = activeRegion;
  renderSupervisorProfile(activeRegion);
  renderRegionTitle();
  notifyActiveRegion(activeRegion);
  [...body.rows].forEach(row => { if (!regions.includes(row.dataset.region)) row.remove(); });
  updateCount();
  document.querySelector("#sheet-count").textContent = "Carregando…";
  document.body.dataset.regionsLoading = "true";
  cloudLoaded = false;
  void loadReport();
}
if (isClaroMode) {
  cellOptions.multiple(regionPicker, {
    label: "Regiões",
    all: "GERAL",
    selected: () => selectedRegions,
    toggle: region => selectRegions(!region
      ? (selectedRegions.length === VALID_REGIONS.length ? [folderRegion] : VALID_REGIONS)
      : selectedRegions.includes(region) ? selectedRegions.filter(item => item !== region) : [...selectedRegions, region]),
  });
  window.addEventListener("resize", () => { if (multiRegion()) void renderSelectedSupervisors(); });
}
function workspaceViewKey() { return `atendimentos.view.v1.${cloudUser?.id || "local"}`; }
function readWorkspaceView() {
  try { return sessionStorage.getItem(workspaceViewKey()); } catch { return null; }
}
function saveWorkspaceView(view) {
  try { sessionStorage.setItem(workspaceViewKey(), view); } catch { /* Navigation still works without storage. */ }
}
// Tira a tela de código com o "Acesso confirmado" de sempre.
async function leaveCodeScreen() {
  const screen = document.querySelector("#auth-screen");
  if (screen.hidden) return;
  screen.dataset.phase = "leaving";
  screen.setAttribute("aria-busy", "true");
  document.querySelector("#auth-message").textContent = "Acesso confirmado";
  await new Promise(resolve => setTimeout(resolve, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 460));
  screen.hidden = true;
  delete screen.dataset.phase;
  screen.removeAttribute("aria-busy");
}
// As pastas aparecem sem código; o código é pedido por regional.
function showFolders() {
  saveWorkspaceView("regions");
  body.replaceChildren();
  cloudLoaded = false;
  document.body.dataset.auth = "locked";
  document.querySelector("#auth-screen").hidden = true;
  document.querySelector("#signout-button").hidden = true;
  document.querySelector("#region-setup-message").textContent = "";
  showRegionalSelection();
}
async function openSavedReport(region) {
  const generation = sessionGeneration;
  applyActiveRegion(region);
  await loadReport();
  if (generation !== sessionGeneration) return;
  document.body.dataset.auth = "ready";
  document.querySelector("#signout-button").hidden = !cloudClient || isClaroMode;
  document.body.dataset.regionalTransition = "entering";
  setTimeout(() => delete document.body.dataset.regionalTransition, 750);
}
const hasUnsentWork = () => Boolean(pendingChanges.size || cloudSaveRunning || cloudSaveTimer || editProblem);

// ---- Funções para a tela de código (window.acessoRegional) ----
let showCodeScreen = () => {}; // definida em configureAuthentication
let sessionsRead = Promise.resolve();
async function enterRegion(region, code) {
  const target = parseValidRegion(region);
  if (!target || !sharedClient || isClaroMode) return { resultado: "erro", mensagem: "O serviço de acesso não está disponível." };
  if (!/^\d{6}$/.test(String(code))) return { resultado: "codigo-errado" };
  const email = REGION_ACCOUNTS[target];
  try {
    const { data, error } = await accountClients.get(email).auth.signInWithPassword({ email, password: String(code) });
    if (error) throw error;
    accountUsers.set(email, data.user || data.session.user);
    return { resultado: "ok" };
  } catch (error) {
    if (/invalid login credentials/i.test(error.message || "")) return { resultado: "codigo-errado" };
    if (error.name === "AuthRetryableFetchError" || error.status === 0 || error instanceof TypeError || navigator.onLine === false) return { resultado: "sem-conexao" };
    return { resultado: "erro", mensagem: error.message };
  }
}
// Abre o relatório de uma regional já liberada, pelo mesmo caminho do clique na pasta.
function openRegion(region) {
  const target = parseValidRegion(region);
  if (!target || (!isClaroMode && hasUnsentWork())) return false;
  if (!regionUnlocked(target)) { askRegionCode(target); return false; }
  document.querySelector("#region-setup-message").textContent = "";
  showRegionalSelection();
  const radio = document.querySelector(`input[name="account-region"][value="${target}"]`);
  if (radio) radio.checked = true;
  document.querySelector("#confirm-account-region").click();
  return true;
}
// A tela nova pode tratar este evento com preventDefault(); sem isso, abre a tela de código atual.
function askRegionCode(region) {
  if (window.dispatchEvent(new CustomEvent("tempest:pedir-codigo", { detail: { region }, cancelable: true }))) showCodeScreen(region);
}
window.acessoRegional = {
  get pronto() { return sessionsRead; },
  liberada: region => Boolean(parseValidRegion(region)) && regionUnlocked(region),
  entrar: enterRegion,
  abrir: openRegion,
};

renderSupervisorProfile(activeRegion);
regionPicker.value = activeRegion;
cellOptions.sync(regionPicker);
notifyActiveRegion(activeRegion);
supervisorPicker.addEventListener("change", () => {
  const list = supervisorProfiles[activeRegion] || supervisorProfiles.METRO;
  const chosen = list.find(person => person.value === supervisorPicker.value);
  const displayName = chosen?.label || supervisorPicker.selectedOptions[0]?.dataset.displayName || supervisorPicker.selectedOptions[0]?.textContent || "";
  setDisplayedSupervisorName(displayName, chosen?.role);
  try { localStorage.setItem(`atendimentos.shift-supervisor.${activeRegion}.v1`, supervisorPicker.value); } catch { /* The selected name still applies for this session. */ }
  void saveSupervisorToCloud(activeRegion, supervisorPicker.value);
});
window.addEventListener("storage", (event) => {
  if (event.key === `atendimentos.shift-supervisor.${activeRegion}.v1` && event.newValue) {
    applySupervisorSelection(activeRegion, event.newValue);
  }
});
regionPicker.addEventListener("change", async () => {
  const nextRegion = normalizeRegion(regionPicker.value);
  if (nextRegion === activeRegion && !window.folha?.pendente()) {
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
  if (!isClaroMode && cloudClient && !regionUnlocked(nextRegion)) {
    regionPicker.value = activeRegion;
    cellOptions.sync(regionPicker);
    notifyActiveRegion(activeRegion);
    askRegionCode(nextRegion);
    return;
  }
  if (!isClaroMode) {
    try {
      const owner = cloudClient ? accountUsers.get(accountOf(nextRegion)) : null;
      localStorage.setItem(owner ? regionPreferenceKey(owner.id) : regionStorageKey, nextRegion);
      rememberTabRegion(nextRegion);
    } catch {
      regionPicker.value = activeRegion;
      cellOptions.sync(regionPicker);
      notifyActiveRegion(activeRegion);
      setSyncStatus("Não foi possível salvar a regional desta conta neste navegador.", "error");
      return;
    }
  }
  // Regional e linhas mudam de uma vez; a folha decide só o instante (folha.js).
  const change = () => {
    unsubscribeRealtime();
    // Uma carga ainda em andamento da regional anterior não pode entregar linhas nesta.
    sessionGeneration++;
    activeRegion = nextRegion;
    useRegionAccount(activeRegion);
    if (!isClaroMode) saveWorkspaceView("report");
    syncConflict = null; editProblem = false;
    applyRegionalTechnicians();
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
    return loadReport();
  };
  await (window.folha ? window.folha.trocar(change) : change());
});
regionSetupDialog.addEventListener("cancel", event => event.preventDefault());
document.querySelector("#confirm-account-region").addEventListener("click", async () => {
  const selected = parseValidRegion(document.querySelector('input[name="account-region"]:checked')?.value);
  const message = document.querySelector("#region-setup-message");
  if (!selected) {
    message.textContent = "Escolha uma regional para continuar.";
    return;
  }
  if (cloudClient && !isClaroMode && !regionUnlocked(selected)) {
    message.textContent = `Digite o código da regional ${selected} para continuar.`;
    askRegionCode(selected);
    return;
  }
  if (!isClaroMode) {
    const owner = cloudClient ? accountUsers.get(accountOf(selected)) : null;
    try { localStorage.setItem(owner ? regionPreferenceKey(owner.id) : regionStorageKey, selected); }
    catch {
      message.textContent = "Não foi possível salvar a preferência desta conta neste navegador.";
      return;
    }
    rememberTabRegion(selected);
  }
  if (selected !== activeRegion || multiRegion()) {
    unsubscribeRealtime();
    sessionGeneration++;
    syncConflict = null; editProblem = false;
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
  if (window.folha) window.folha.abrir(() => regionSetupDialog.close());
  else regionSetupDialog.close();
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
  // Com o painel de exportação aberto, nenhum atalho chega à tabela.
  if (document.querySelector("#export-dialog").open) return;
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
    addRow();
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
// Última leitura boa de cada região nesta aba, para uma falha não apagar o que já estava na tela.
const lastRegionRows = new Map();
async function readSelectedRegions() {
  const generation = sessionGeneration, regions = [...selectedRegions];
  const results = await Promise.allSettled(regions.map(region => readRegionRows(region, ReportSync.select)));
  if (generation !== sessionGeneration) return null;
  const rows = [], missing = [], stale = [], seen = new Set();
  results.forEach((result, position) => {
    const region = regions[position];
    let own = result.value;
    if (result.status === "fulfilled") {
      lastRegionRows.set(region, own);
      if (cloudClient) try { localStorage.setItem(cacheKey(region), JSON.stringify(own)); } catch { /* A rede continua valendo. */ }
    } else {
      own = lastRegionRows.get(region);
      if (!own && cloudClient) try { own = JSON.parse(localStorage.getItem(cacheKey(region)) || "null"); } catch { /* Cópia inválida é ignorada. */ }
      (Array.isArray(own) ? stale : missing).push(region);
    }
    for (const row of Array.isArray(own) ? own : []) {
      if (row.id && seen.has(row.id)) continue;
      seen.add(row.id);
      rows.push({ ...row, region: row.region || region });
    }
  });
  // Nível 0 primeiro; no empate ficam a ordem das regiões e a ordem própria de cada uma.
  rows.sort((left, right) => priorityRank(left.priority || "") - priorityRank(right.priority || ""));
  return { rows: rows.map((row, position) => ({ ...row, ordem: position + 1 })), missing, stale };
}
function reportSelectedRegions({ rows, missing, stale }, message) {
  const names = regions => new Intl.ListFormat("pt-BR").format(regions);
  const warnings = [
    missing.length && `Lista incompleta: ${names(missing)} não ${missing.length > 1 ? "carregaram" : "carregou"}.`,
    stale.length && `${names(stale)} sem atualização: os dados podem estar desatualizados.`,
  ].filter(Boolean);
  if (warnings.length) setSyncStatus(warnings.join(" "), "error");
  else setSyncStatus(rows.length ? message : "Nenhum atendimento registrado nestas regiões.", "saved");
}
async function loadSelectedRegions() {
  const report = await readSelectedRegions();
  if (!report) return;
  failureChoices = cloudOptions.failures; statusChoices = cloudOptions.statuses;
  applyRegionalTechnicians();
  delete document.body.dataset.regionsLoading;
  reportSelectedRegions(report, "Relatório em modo consulta sincronizado.");
  if (cloudClient) acceptCloudRows(report.rows);
  else { cellOptions.close({ redraw: true }); body.replaceChildren(); addRows(report.rows); }
}

async function loadReport() {
  if (cloudLoaded) return;
  cloudLoaded = true;
  const generation = sessionGeneration;
  if (cloudClient) {
    failureChoices = cloudOptions.failures; statusChoices = cloudOptions.statuses;
    applyRegionalTechnicians();
    if (isClaroMode) pendingChanges = new Map();
    else {
      adoptSharedStorage();
      try { pendingChanges = new Map(JSON.parse(localStorage.getItem(draftKey()) || '[]')); } catch { pendingChanges = new Map(); }
    }
    subscribeRealtime(activeRegion);
    window.clearInterval(cloudPollTimer);
    cloudPollTimer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (!isClaroMode && pendingChanges.size && !syncConflict) saveCloudRows(); else refreshCloudRows();
    }, 15_000);
  }
  if (multiRegion()) return loadSelectedRegions();
  try {
    const [options, report, health] = await Promise.all([request("/api/options"), request(`/api/report?region=${encodeURIComponent(activeRegion)}`), request("/api/health")]);
    if (generation !== sessionGeneration) return;
    delete document.body.dataset.regionsLoading;
    failureChoices = options.failures;
    statusChoices = options.statuses;
    repaintChoices();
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
      if (isClaroMode) body.replaceChildren();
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
    delete document.body.dataset.regionsLoading;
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
    const selection = multiRegion() ? await readSelectedRegions() : null;
    if (generation !== sessionGeneration) return;
    const incoming = selection ? selection.rows : await getCloudRows();
    if (generation !== sessionGeneration || cloudSaveRunning || cloudSaveTimer || (!isClaroMode && (pendingChanges.size || Date.now() - lastGridEditAt < 1200))) return;
    if (draggedRow || body.querySelector(".is-dragging")) return;
    const current = [...body.rows].sort((a, b) => Number(a.dataset.order) - Number(b.dataset.order)).map(read).filter((row) => row.site);
    const signature = (rows) => JSON.stringify(rows.map((row) => [...keys.map((key) => row[key] || ""), row.id || ""]));
    if (signature(incoming.map(displayCloudRow)) === signature(current)) {
      cloudBaseline = new Map(incoming.map(row => [row.id, row]));
      window.reportDashboard?.confirmed(incoming);
      if (selection) { reportSelectedRegions(selection, "Relatório em modo consulta sincronizado."); return; }
      try { localStorage.setItem(cacheKey(), JSON.stringify(incoming)); } catch { /* Best effort. */ }
      setSyncStatus(isClaroMode ? "Relatório em modo consulta sincronizado." : "Relatório sincronizado com o Supabase.", "saved");
      return;
    }
    if (selection) reportSelectedRegions(selection, "Relatório atualizado em tempo real.");
    acceptCloudRows(incoming);
    if (!selection) setSyncStatus(isClaroMode ? "Relatório atualizado em tempo real." : "Relatório atualizado do Supabase.", "saved");
  } catch (error) {
    if (generation !== sessionGeneration) return;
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
  const back = document.querySelector("#auth-back");
  let codeRegion = null; // null = conta de BH/METRO, seguida da escolha de pasta
  let codeFromReport = false;
  let codeChanged = false;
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
    codeRegion = null;
    if (back) back.hidden = true;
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
  showCodeScreen = (region) => {
    codeFromReport = !regionSetupDialog.open;
    if (regionSetupDialog.open) { window.folha?.soltar(); regionSetupDialog.close(); }
    showLogin(`Código da regional ${region}.`);
    codeRegion = region;
    copy.textContent = `Digite o código da regional ${region}.`;
    if (back) back.hidden = false;
    clearAccessCode();
    codeInputs[0].focus();
  };
  back?.addEventListener("click", () => {
    codeRegion = null;
    clearAccessCode();
    if (!codeFromReport) { showFolders(); return; }
    screen.hidden = true;
    document.body.dataset.auth = "ready";
  });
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
    const region = codeRegion;
    const { resultado, mensagem } = await enterRegion(region || "METRO", code);
    submit.disabled = false;
    setAccessCodeDisabled(false);
    if (resultado !== "ok") {
      message.textContent = resultado === "codigo-errado" ? "Código inválido. Confira os seis números e tente novamente."
        : resultado === "sem-conexao" ? "Sem conexão. Confira a internet e tente novamente."
        : mensagem || "Não foi possível conectar ao serviço de autenticação.";
      clearAccessCode();
      codeInputs[0].focus();
      return;
    }
    clearAccessCode();
    await leaveCodeScreen();
    if (region) openRegion(region);
    else showFolders();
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
      codeChanged = true;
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
  // Fecha o relatório da conta aberta (Sair, sessão encerrada).
  const closeReport = () => {
    sessionGeneration++;
    unsubscribeRealtime();
    window.clearTimeout(cloudSaveTimer); cloudSaveTimer = 0;
    window.clearInterval(cloudPollTimer);
    pendingChanges.clear(); cloudBaseline.clear(); observedRows.clear(); syncConflict = null; editProblem = false;
    cloudUser = null;
    cloudLoaded = false;
    body.replaceChildren();
    window.reportDashboard?.clear();
    cellOptions.close();
    document.querySelector("#signout-button").hidden = true;
  };
  for (const [email, client] of accountClients) client.auth.onAuthStateChange((event, session) => {
    window.setTimeout(async () => {
      const wasOpen = accountUsers.has(email);
      if (session) accountUsers.set(email, session.user);
      else accountUsers.delete(email);
      if (client === sharedClient) {
        if (event === "PASSWORD_RECOVERY") {
          recoverySessionReady = true;
          window.clearTimeout(recoveryValidationTimer);
          showRecovery(true, "Link validado. Defina e confirme o novo código.");
          clearAuthHash();
          return;
        }
        if (recoveryMode) {
          if (session) showRecovery(false, "Aguardando a validação do link de recuperação…");
          else {
            closeReport();
            window.clearTimeout(recoveryValidationTimer);
            showRecovery(false, "Link inválido ou expirado. Solicite um novo link de recuperação.");
          }
          return;
        }
      }
      if (session) {
        if (client === cloudClient) cloudUser = session.user;
        return;
      }
      if (!wasOpen || client !== cloudClient) return;
      closeReport();
      if (regionSetupDialog.open) regionSetupDialog.close();
      if (codeChanged) { codeChanged = false; showLogin(); }
      else showFolders();
    }, 0);
  });

  // Sessões guardadas neste aparelho.
  const readSession = async (email) => {
    const { data: { session } } = await accountClients.get(email).auth.getSession();
    if (session) accountUsers.set(email, session.user);
    return session;
  };
  const reads = new Map([...accountClients.keys()].map(email => [email, readSession(email).catch(() => null)]));
  sessionsRead = Promise.all(reads.values()).then(() => {});

  document.body.dataset.auth = "locked";
  if (recoveryMode) {
    showRecovery(false, "Validando o link de recuperação…");
    recoveryValidationTimer = window.setTimeout(() => {
      if (recoveryMode && !recoverySessionReady) showRecovery(false, "Link inválido ou expirado. Solicite um novo link de recuperação.");
    }, 8000);
    sharedClient.auth.getSession().then(({ data: { session } }) => {
      if (!recoveryMode) return;
      if (session && recoverySessionReady) {
        window.clearTimeout(recoveryValidationTimer);
        showRecovery(true, "Link validado. Defina e confirme o novo código.");
        clearAuthHash();
      } else if (session) showRecovery(false, "Aguardando a validação do link de recuperação…");
      else {
        window.clearTimeout(recoveryValidationTimer);
        showRecovery(false, "Link inválido ou expirado. Solicite um novo link de recuperação.");
      }
    }).catch(() => {
      window.clearTimeout(recoveryValidationTimer);
      showRecovery(false, "Não foi possível validar o link. Confira a conexão ou solicite um novo link.");
    });
    return;
  }
  showLogin();
  (async () => {
    await reads.get(SHARED_EMAIL);
    const shared = accountUsers.get(SHARED_EMAIL);
    const region = readTabRegion() || (shared ? readUserRegion(shared.id) : null);
    if (region) await reads.get(accountOf(region));
    const unlocked = () => Boolean(region) && regionUnlocked(region);
    if (!unlocked()) await sessionsRead;
    // Quem já começou a digitar um código em outra regional não é interrompido.
    if (codeRegion || document.body.dataset.auth === "ready" || regionSetupDialog.open) return;
    if (unlocked()) useRegionAccount(region);
    const toReport = unlocked() && readWorkspaceView() === "report";
    if (accountUsers.size) await leaveCodeScreen();
    if (toReport) await openSavedReport(region);
    else showFolders();
  })();
}

// Leitura de uma regional, sem tocar na tabela aberta. Serve às pastas e à exportação.
async function readRegionRows(region, columns) {
  if (!cloudClient) {
    const result = await request(`/api/report?region=${encodeURIComponent(region)}`);
    if (isClaroMode) return (result.rows || []).filter(row => row.site);
    const key = region === "METRO" ? storageKey : `${storageKey}.${region}`;
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(key) || "null"); } catch { /* Use server data. */ }
    return (Array.isArray(cached) ? cached : result.rows || []).filter(row => row.site);
  }
  const rows = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await cloudClient.from("atendimentos")
      .select(columns).eq("region", region).order("ordem").order("created_at").order("id")
      .range(offset, offset + 499);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 500) break;
  }
  return rows;
}
window.regionalReports = async () => Object.fromEntries(await Promise.all(
  VALID_REGIONS.map(async region => [region, await readRegionRows(region, "id,site,status,priority")])
));

// Fonte do painel Exportar: só leitura. Não grava, não reordena e não dispara salvamento.
window.exportSource = {
  regions: VALID_REGIONS,
  get region() { return activeRegion; },
  get selected() { return multiRegion() ? [...selectedRegions] : [activeRegion]; },
  get ready() { return document.body.dataset.auth === "ready"; },
  statuses: () => cloudOptions?.statuses || [],
  async rows(region) {
    const unsent = !isClaroMode && cloudClient && region === activeRegion && (pendingChanges.size || editProblem || syncConflict);
    if (!unsent) return { rows: await readRegionRows(region, `id,${keys.join(",")}`), unsent: 0, withoutSite: 0 };
    // O que o supervisor digitou e ainda não foi enviado só existe na tabela aberta.
    const typed = [...body.rows]
      .sort((left, right) => Number(left.dataset.order) - Number(right.dataset.order))
      .map(read).filter(row => keys.some(key => row[key]));
    const rows = typed.filter(row => row.site);
    return { rows, unsent: pendingChanges.size || 1, withoutSite: typed.length - rows.length };
  },
  // Só nomes confirmados: o banco, a escolha salva neste aparelho ou o que a tela mostra agora.
  async supervisors() {
    // Sem a tabela, o relatório informa que o nome não está disponível.
    const names = cloudClient ? await cloudSupervisors() || {} : savedSupervisors();
    if (supervisorPicker.value && !multiRegion()) names[activeRegion] = supervisorLabel(activeRegion, supervisorPicker.value);
    return names;
  },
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
  try { savedRegion = parseValidRegion(localStorage.getItem(regionStorageKey)); } catch { /* Choose for this session. */ }
  if (readWorkspaceView() === "report" && savedRegion) {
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
  document.querySelector("#region-setup-message").textContent = "";
  cellOptions.close();
  if (window.folha) window.folha.voltar(showRegionalSelection);
  else showRegionalSelection();
});
