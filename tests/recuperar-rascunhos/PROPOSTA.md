# Proposta: recuperar rascunhos de abas fechadas

**Problema (confirmado no cenário C3, vale para a versão no ar e a nova):** o rascunho tem o id da aba. Fechou a aba, outra não o encontra.

**Solução:** cada aba segura um "crachá" (Web Locks) enquanto existe. Rascunho sem crachá é de aba fechada: aparece um aviso, e só com clique ele é enviado. Campo que mudou no banco não é reaplicado; exclusão pendente não é reaplicada; o que sobra continua guardado.

## Mudanças (não aplicadas: a Visão UI está no app.js)

1. Copiar `draft-recovery.js` para a raiz e incluir em `scripts/prepare-vercel.mjs` (lista `files`).
2. Em `index.html`, antes do `app.js`: `<script src="/draft-recovery.js"></script>`
3. Em `loadReport()`, logo depois da linha que carrega `pendingChanges` de `draftKey()`:

```js
window.draftRecovery?.hold(draftKey(), navigator.locks);
```

4. Em `loadReport()`, logo depois de `if (pendingChanges.size) saveCloudRows();`:

```js
window.draftRecovery?.offer({
  storage: localStorage, locks: navigator.locks, doc: document,
  prefix: () => `${reportCacheKey()}.${cloudUser?.id}.`, ownKey: draftKey,
  remote: () => [...cloudBaseline.values()], pending: () => pendingChanges, persist: persistDraft,
  done: () => { acceptCloudRows([...cloudBaseline.values()]); saveCloudRows(); },
});
```

## Testes
- `node --test tests/recuperar-rascunhos/draft-recovery.test.mjs` (8 casos, com o `cloud-sync.js` real).
- No navegador, com as mudanças aplicadas só numa cópia temporária:
  `SIM_PROPOSTA=1 SIM_PORT=4312 node tests/upgrade-sim/server.mjs`, abrir `http://127.0.0.1:4312/__test/?only=P` (3 cenários).

## Limites
- Só recupera no mesmo navegador e perfil.
- Aba **duplicada** herda o id da original e as duas disputam o mesmo rascunho (já é assim hoje; não corrigido aqui).
- Aba ainda aberta com a versão antiga não tem crachá e pode aparecer no aviso. O envio continua protegido contra sobrescrever.
- Rascunhos não têm data: o aviso mostra o conteúdo para a pessoa decidir.
- O visual do aviso é provisório; a Visão UI pode estilizar `#draft-recovery`.
