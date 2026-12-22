/* Apresentação da direção "A pasta": a folha sai da pasta, volta para ela e troca de regional.
   Não lê nem grava dados: quem chama entrega a mudança pronta em `commit`. */
(() => {
  // A troca de regional mora na orelha no computador e na barra no celular.
  const desktop = matchMedia('screen and (min-width: 1024px), screen and (min-width: 768px) and (pointer: fine)');
  const trigger = document.getElementById('region-trigger');
  const slot = document.getElementById('sheet-region');
  const home = trigger?.nextElementSibling;
  const place = () => {
    if (!trigger || !slot) return;
    if (desktop.matches) slot.append(trigger);
    else if (home) home.before(trigger);
  };
  place();
  desktop.addEventListener('change', place);

  /* Tempos em ms. As curvas de sair e crescer se emendam: uma termina com a velocidade em que a outra começa. */
  const SAIR = 280, CRESCER = 560, ENCOLHER = 400, GUARDAR = 260;
  const DESCER = 190, SUBIR = 330, FUNDO = 88, ESPERA = 4000;
  const EMBALO = 'cubic-bezier(.3, .2, .6, .85)';
  const POUSO = 'cubic-bezier(.3, .32, .12, 1)';
  const VOLTA = 'cubic-bezier(.4, 0, .3, .9)';

  const root = document.documentElement;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const direct = () => !document.startViewTransition || still.matches || document.hidden;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const one = selector => document.querySelector(selector);

  /* ------------------------------------------------- a pasta: atendimentos à vista, vidro aberto */
  const option = region => one(`.regional-option[data-region="${region}"]`);
  const CARD = { width: 272, height: 184 };
  const RATIO = CARD.height / CARD.width;
  let pose = null;

  function lift(folder, duration) {
    const move = (element, frame, easing = EMBALO) => element?.animate([frame], { duration, easing, fill: 'both' });
    const value = (element, name) => parseFloat(getComputedStyle(element).getPropertyValue(name)) || 0;
    const animations = [
      move(folder.querySelector('.gf-tilt'), { transform: 'perspective(1400px) rotateX(0deg) rotateY(0deg)' }),
      move(folder.querySelector('.gf-front'), { transform: 'perspective(760px) rotateX(-24deg)', backdropFilter: 'blur(0px) saturate(1)' }),
      ...[...folder.querySelectorAll('.gf-sheet')].map(card => {
        const depth = value(card, '--gf-depth'), fan = value(card, '--gf-slot');
        return move(card, { transform: `translate(${value(card, '--gf-jx') + fan * 30}px, ${-128 - depth * 24}px) rotate(${value(card, '--gf-jr') + fan * 4.5}deg)` });
      }),
    ].filter(Boolean);
    return { folder, animations, wanted: true };
  }
  // Solta a pasta de vez (sem animar): ela volta a obedecer ao próprio desenho.
  function release(target = pose) {
    if (!target) return;
    target.animations.forEach(animation => animation.cancel());
    target.float?.cancel();
    if (pose === target) pose = null;
  }
  // Guarda os atendimentos e fecha o vidro.
  async function tuck(target = pose) {
    if (!target || !target.wanted) return;
    target.wanted = false;
    target.float?.cancel();
    target.animations.forEach(animation => { animation.updatePlaybackRate(-SAIR / GUARDAR); animation.play(); });
    await Promise.race([Promise.allSettled(target.animations.map(animation => animation.finished)), wait(GUARDAR + 200)]);
    if (!target.wanted) release(target);
  }

  // Primeiro tempo da abertura, no instante do clique. Os dados carregam enquanto isso.
  function tirar(region) {
    const folder = option(region);
    if (!folder || direct()) return;
    if (!desktop.matches) { pose = { folder, animations: [], wanted: true, ready: wait(450) }; return; }
    if (pose?.folder === folder) {
      pose.wanted = true;
      pose.animations.forEach(animation => { animation.updatePlaybackRate(1); animation.play(); });
    } else {
      void tuck();
      pose = lift(folder, SAIR);
    }
    const current = pose;
    current.ready = Promise.race([Promise.allSettled(current.animations.map(animation => animation.finished)), wait(SAIR + 120)]);
    // Dados demorando: os atendimentos flutuam à vista, sem congelar.
    current.ready.then(() => wait(90)).then(() => {
      if (pose !== current || !current.wanted || running) return;
      current.float = folder.querySelector('.gf-files')?.animate(
        [{ translate: '0 0' }, { translate: '0 -5px' }, { translate: '0 0' }],
        { duration: 1800, easing: 'ease-in-out', iterations: Infinity },
      );
    });
  }

  /* --------------------------------------------------------------------- as duas pontas do caminho */
  // Centro, inclinação e largura do atendimento da frente. Sem atendimentos, o lugar onde ele estaria.
  function cardSpot(folder) {
    const card = [...folder.querySelectorAll('.gf-sheet')].at(-1);
    const box = folder.querySelector('.gf-root').getBoundingClientRect();
    const scale = box.width / 340;
    if (!card) return { x: box.left + 170 * scale, y: box.top + 114 * scale, angle: 0, width: CARD.width * scale };
    const place = card.getBoundingClientRect();
    const matrix = new DOMMatrixReadOnly(getComputedStyle(card).transform);
    return {
      x: place.left + place.width / 2,
      y: place.top + place.height / 2,
      angle: Math.atan2(matrix.b, matrix.a) * 180 / Math.PI,
      width: CARD.width * scale,
    };
  }
  function sheetSpot() {
    const box = one('.folha').getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.width * RATIO / 2, angle: 0, width: box.width, height: box.height };
  }
  const at = (spot, base) => `translate(${spot.x}px, ${spot.y}px) rotate(${spot.angle}deg) scale(${spot.width / base}) translate(${-base / 2}px, ${-base * RATIO / 2}px)`;

  /* ------------------------------------------------------------------------------------- passagens */
  let running = null;
  let named = [];
  const clear = () => { named.forEach(element => { element.style.viewTransitionName = element.style.viewTransitionClass = ''; }); named = []; };
  const name = pairs => pairs.forEach(([element, value]) => {
    if (!element) return;
    // O retrato do vidro perde o recorte da orelha: ele volta pela camada (folha.css).
    if (value === 'v-vidro') root.style.setProperty('--vidro', element.style.clipPath);
    element.style.viewTransitionName = value;
    element.style.viewTransitionClass = value.startsWith('v-carta') ? 'carta' : '';
    named.push(element);
  });
  const folderNames = folder => [
    [folder.querySelector('.gf-back-group'), 'v-fundo'],
    ...[...folder.querySelectorAll('.gf-sheet')].reverse().map((card, index) => [card, index ? `v-carta-${index}` : 'v-folha']),
    [folder.querySelector('.gf-front'), 'v-vidro'],
    [folder.querySelector('.gf-title'), 'v-regiao'],
  ];
  const sheetNames = () => [[one('.fundo'), 'v-fundo'], [one('.folha'), 'v-folha'], [one('#brand-region'), 'v-regiao']];
  // Os efeitos com preenchimento continuam ligados ao html mesmo sem o
  // pseudo-elemento. Libere só os criados aqui, inclusive em interrupções.
  const effects = new Set();
  function clearEffects() {
    effects.forEach(effect => effect.cancel());
    effects.clear();
  }
  function paint(part, frames, options) {
    const effect = root.animate(frames, { fill: 'both', ...options, pseudoElement: `::view-transition-${part}(v-folha)` });
    effects.add(effect);
    return effect;
  }
  const drawn = part => {
    const transform = getComputedStyle(root, `::view-transition-${part}(v-folha)`).transform;
    return transform && transform !== 'none' ? transform : null;
  };
  // Recorte só na parte de baixo: do atendimento (com espaço para a sombra) e da folha (cantos de baixo redondos).
  const cutCard = bottom => `inset(-80px -80px ${bottom}px -80px)`;
  const cutSheet = bottom => `inset(-4px 0px ${bottom}px 0px round 0px 0px 16px 16px)`;

  // `names` marca o que está na tela; `commit` muda a tela e marca o que ficou; `ready` anima.
  function start(step, names, commit, ready) {
    running?.skipTransition();
    clearEffects();
    clear();
    name(names);
    root.dataset.passo = step;
    const transition = document.startViewTransition(() => { clear(); commit(); });
    running = transition;
    transition.ready.then(() => { if (running === transition) return ready?.(transition); }).catch(() => {});
    return transition.finished.catch(() => {}).then(() => {
      if (running !== transition) return;
      running = null;
      clearEffects();
      clear();
      for (const key of ['--passo', '--curva', '--vidro', '--folha-w', '--folha-h']) root.style.removeProperty(key);
      delete root.dataset.passo;
    });
  }
  function travel({ from, to, width, height, duration, curve }) {
    root.style.setProperty('--folha-w', `${width}px`);
    root.style.setProperty('--folha-h', `${height}px`);
    paint('group', { transform: [typeof from === 'string' ? from : at(from, width), at(to, width)] }, { duration, easing: curve });
  }
  function pace(duration, curve) {
    root.style.setProperty('--passo', `${duration}ms`);
    root.style.setProperty('--curva', curve);
  }

  // Segundo tempo da abertura: o atendimento da frente cresce até virar a folha.
  async function abrir(commit) {
    const folder = option(document.body.dataset.region);
    const current = pose;
    if (current && !direct()) await current.ready;
    if (direct()) { commit(); release(current); return; }
    if (!desktop.matches || !folder) { void start('simples', [], commit); release(current); return; }
    current?.float?.pause();
    const midway = running && drawn('group');
    const hasCard = !!folder.querySelector('.gf-sheet');
    let from;
    pace(CRESCER, POUSO);
    await start('abre', folderNames(folder), () => {
      from = midway || cardSpot(folder);
      commit();
      scrollTo(0, 0);
      trigger?.focus({ preventScroll: true });
      name(sheetNames());
    }, () => {
      const to = sheetSpot();
      const card = to.width * RATIO;
      const spare = Math.max(0, card - to.height);
      travel({ from, to, width: to.width, height: to.height, duration: CRESCER, curve: POUSO });
      paint('new', { clipPath: [cutSheet(Math.max(0, to.height - card)), cutSheet(0)] }, { duration: CRESCER, easing: POUSO });
      paint('new', { opacity: [0, 1] }, { duration: CRESCER * .32, easing: 'ease-out' });
      if (hasCard) {
        paint('old', { clipPath: [cutCard(0), cutCard(spare)] }, { duration: CRESCER * .4, easing: 'ease-out' });
        // Sem quadro final explícito o navegador retorna à opacidade original.
        paint('old', { opacity: [1, 1, 0, 0], offset: [0, .24, .5, 1] }, { duration: CRESCER });
      }
    });
    release(current);
  }

  // O inverso, um pouco mais rápido: a folha encolhe até o atendimento, que entra na pasta.
  async function voltar(commit) {
    const region = document.body.dataset.region;
    if (direct()) { commit(); return; }
    if (!desktop.matches || !option(region)) { void start('simples', [], commit); return; }
    const midway = running && drawn('group');
    const from = sheetSpot();
    const { width, height } = from;
    let current;
    pace(ENCOLHER, VOLTA);
    await start('fecha', sheetNames(), () => {
      release();
      commit();
      current = pose = lift(option(region), SAIR);
      current.ready = Promise.resolve();
      current.animations.forEach(animation => animation.finish());
      name(folderNames(current.folder));
    }, () => {
      travel({ from: midway || from, to: cardSpot(current.folder), width, height, duration: ENCOLHER, curve: VOLTA });
      paint('old', { clipPath: [cutSheet(0), cutSheet(Math.max(0, height - width * RATIO))] }, { duration: ENCOLHER, easing: VOLTA });
      paint('old', { opacity: [1, 1, 0], offset: [0, .88, 1] }, { duration: ENCOLHER });
      if (current.folder.querySelector('.gf-sheet')) paint('new', { opacity: [0, 0, 1], offset: [0, .5, .86] }, { duration: ENCOLHER });
    });
    if (pose === current) await tuck(current);
  }

  // Troca na orelha: a folha desce para dentro da pasta, tudo muda lá embaixo e a nova sobe.
  // `commit` muda regional e linhas de uma vez e devolve a promessa da carga.
  let queued = 0;
  let turn = 0;
  async function trocar(commit) {
    const mine = ++turn;
    const sheet = one('.fichario');
    const load = () => {
      // A lista guarda a altura enquanto carrega: a folha não encolhe para crescer de novo.
      sheet.style.setProperty('--lista', `${Math.max(220, one('.table-wrap').offsetHeight)}px`);
      sheet.setAttribute('aria-busy', 'true');
      return Promise.resolve(commit()).finally(() => { if (mine === turn) sheet.removeAttribute('aria-busy'); });
    };
    if (direct() || !desktop.matches) return load();
    const height = () => { const matrix = drawn('new'); return matrix ? new DOMMatrixReadOnly(matrix).m42 : 0; };
    const low = y => ({ transform: `translateY(${y}px)`, clipPath: cutSheet(y) });
    const begin = running && root.dataset.passo === 'troca' ? Math.min(FUNDO, Math.max(0, height())) : 0;
    const down = Math.max(70, DESCER * (1 - begin / FUNDO));
    const names = () => [...sheetNames().slice(0, 2), [one('.topbar'), 'v-barra']];
    let loaded;
    queued++;
    pace(down, 'linear');
    await start('troca', names(), () => {
      queued--;
      loaded = load();
      name(names());
    }, async transition => {
      const fall = { duration: down, easing: 'cubic-bezier(.45, .05, .7, .8)' };
      paint('old', [low(begin), low(FUNDO)], fall);
      paint('old', { opacity: [1, 1, 0], offset: [0, .98, 1] }, { duration: down });
      const last = paint('new', [low(begin), low(FUNDO)], fall);
      paint('new', { opacity: [0, 0, 1], offset: [0, .5, .96] }, { duration: down });
      // Enquanto os dados não chegam, a folha segue assentando devagar no fundo da pasta.
      const settle = paint('new', [low(FUNDO), low(FUNDO + 16)], { duration: ESPERA, delay: down, fill: 'forwards', easing: 'cubic-bezier(.1, .6, .3, 1)' });
      await last.finished;
      await Promise.race([loaded, wait(ESPERA - 200)]);
      if (running !== transition) return;
      const y = height() || FUNDO;
      paint('new', [low(y), low(0)], { duration: SUBIR, easing: 'cubic-bezier(.32, .12, .14, 1)' });
      settle.cancel();
    });
    return loaded;
  }

  // Resolve quando nada está em movimento: quem redesenha as pastas espera por isso.
  async function quieta() { while (running || pose) await wait(50); }

  window.folha = { tirar, abrir, voltar, trocar, quieta, soltar: () => tuck(), pendente: () => queued > 0 };
})();
