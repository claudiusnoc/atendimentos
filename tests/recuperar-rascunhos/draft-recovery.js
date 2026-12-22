/* PROPOSTA, ainda não faz parte do site: recuperar edições não enviadas de abas já fechadas.
 * Regras: nada é enviado sem clique; campo que mudou no banco não é reaplicado; exclusão pendente
 * não é reaplicada; o que não for recuperado continua guardado. A trava contra sobrescrever
 * continua sendo o ReportSync.commit (cloud-sync.js), que recebe a "base" original.
 * Integração com o app.js: ver PROPOSTA.md. */
(function (root) {
  const LOCK = 'tempest-draft:';
  const SUFFIX = '.pending.v2';
  const LABELS = { site: 'Estação', priority: 'Prioridade', quantity: 'Quantidade', technician: 'Técnico', base: 'Base', failure: 'Falha', status: 'Status', notes: 'Observação', ordem: 'Ordem' };
  const equal = (a, b) => (a ?? '') === (b ?? '');

  // "Crachá" da aba: o navegador solta sozinho quando ela fecha, mesmo se travar.
  function hold(key, locks) {
    locks?.request(LOCK + key, { ifAvailable: true }, lock => (lock ? new Promise(() => {}) : undefined))?.catch(() => {});
  }

  function readDraft(storage, key) {
    try {
      const value = JSON.parse(storage.getItem(key) || '[]');
      return Array.isArray(value) ? value.filter(entry => Array.isArray(entry) && entry[1]?.patch) : [];
    } catch { return []; }
  }

  async function findOrphans({ storage, locks, prefix, ownKey }) {
    if (!locks) return []; // sem como saber se a outra aba está viva: não mexe
    const state = await locks.query();
    const busy = new Set([...state.held, ...state.pending].map(lock => lock.name));
    return Array.from({ length: storage.length }, (_, index) => storage.key(index))
      .filter(key => key.startsWith(prefix) && key.endsWith(SUFFIX) && key !== ownKey && !busy.has(LOCK + key) && readDraft(storage, key).length)
      .sort();
  }

  // Divide uma operação em: o que dá para reaproveitar (apply) e o que fica guardado (keep).
  function split(operation, remote) {
    const { base, patch, deleted } = operation;
    if (deleted) return { apply: null, keep: operation };
    if (!base) {
      if (!remote) return { apply: operation, keep: null }; // linha nova que nunca chegou
      const same = Object.entries(patch).every(([key, value]) => equal(value, remote[key]));
      return { apply: null, keep: same ? null : operation };
    }
    if (!remote) return { apply: null, keep: operation }; // a linha foi removida no banco
    const apply = {};
    const keep = {};
    for (const [key, value] of Object.entries(patch)) {
      if (equal(value, remote[key])) continue; // já está no banco
      (equal(base[key], remote[key]) ? apply : keep)[key] = value;
    }
    const part = changes => (Object.keys(changes).length ? { ...operation, patch: changes } : null);
    return { apply: part(apply), keep: part(keep) };
  }

  function plan({ storage, keys, remoteRows, pending }) {
    const remote = new Map(remoteRows.map(row => [row.id, row]));
    const apply = new Map();
    const rewrites = [];
    const blocked = [];
    for (const key of keys) {
      const left = [];
      for (const [id, operation] of readDraft(storage, key)) {
        // Linha que já tem edição nesta aba (ou em outro rascunho desta rodada) não é tocada.
        const part = pending.has(id) || apply.has(id) ? { apply: null, keep: operation } : split(operation, remote.get(id));
        if (part.apply) apply.set(id, part.apply);
        if (part.keep) {
          left.push([id, part.keep]);
          blocked.push({ id, operation: part.keep, remote: remote.get(id) });
        }
      }
      rewrites.push([key, left]);
    }
    return { apply, rewrites, blocked };
  }

  // Grava primeiro no rascunho desta aba e só depois tira do rascunho antigo.
  function adopt({ storage, plan: result, pending, persist, ownKey }) {
    for (const [id, operation] of result.apply) pending.set(id, operation);
    persist();
    const saved = new Set(readDraft(storage, ownKey).map(([id]) => id));
    if (![...result.apply.keys()].every(id => saved.has(id))) return false;
    for (const [key, left] of result.rewrites) {
      if (left.length) storage.setItem(key, JSON.stringify(left));
      else storage.removeItem(key);
    }
    return true;
  }

  function describe(operation, remote) {
    const site = operation.patch.site || operation.base?.site || remote?.site || 'linha sem sigla';
    if (operation.deleted) return `${site}: exclusão que não foi enviada`;
    const changes = Object.entries(operation.patch)
      .filter(([key, value]) => LABELS[key] && value !== '' && key !== 'ordem')
      .map(([key, value]) => `${LABELS[key]} “${value}”`);
    return `${operation.base ? '' : 'linha nova '}${site}: ${changes.join(', ') || 'campos apagados'}`;
  }

  function banner(doc, { apply, blocked }, onRecover) {
    doc.querySelector('#draft-recovery')?.remove();
    const box = doc.createElement('section');
    box.id = 'draft-recovery';
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-label', 'Alterações não enviadas');
    box.style.cssText = 'position:fixed;left:16px;right:16px;bottom:16px;z-index:9999;max-width:640px;margin:auto;max-height:50vh;overflow:auto;padding:16px;border-radius:12px;background:#111827;color:#f9fafb;box-shadow:0 12px 40px #0008;font:14px/1.4 system-ui';
    const add = (tag, text, parent = box) => {
      const element = doc.createElement(tag);
      element.textContent = text;
      parent.append(element);
      return element;
    };
    const list = (title, texts) => {
      if (!texts.length) return;
      add('p', title);
      const ul = add('ul', '');
      texts.forEach(text => add('li', text, ul));
    };
    add('strong', 'Há alterações de uma aba fechada que não foram enviadas.');
    list('Podem ser enviadas agora:', [...apply.values()].map(operation => describe(operation)));
    list('Ficam guardadas, porque o banco mudou depois (confira à mão):', blocked.map(item => describe(item.operation, item.remote)));
    if (apply.size) add('button', 'Recuperar e enviar').addEventListener('click', () => { box.remove(); onRecover(); });
    add('button', 'Agora não').addEventListener('click', () => box.remove());
    doc.body.append(box);
  }

  // prefix, ownKey, remote e pending são funções: mudam quando a regional ou a sessão mudam.
  async function offer({ storage, locks, doc, prefix, ownKey, remote, pending, persist, done }) {
    const key = ownKey();
    const gather = async () => {
      const keys = await findOrphans({ storage, locks, prefix: prefix(), ownKey: key });
      return plan({ storage, keys, remoteRows: remote(), pending: pending() });
    };
    const found = await gather();
    if (!found.apply.size && !found.blocked.length) return;
    banner(doc, found, async () => {
      if (ownKey() !== key) return; // trocou de regional ou de sessão com o aviso aberto
      const fresh = await gather(); // a outra aba pode ter sido reaberta nesse meio tempo
      if (fresh.apply.size && adopt({ storage, plan: fresh, pending: pending(), persist, ownKey: key })) done();
    });
  }

  const api = { hold, offer, findOrphans, split, plan, adopt, describe };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.draftRecovery = api;
})(typeof window !== 'undefined' ? window : globalThis);
