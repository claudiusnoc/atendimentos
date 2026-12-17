(function () {
  var card = document.querySelector('.wx');
  if (!card) return;
  var root = card;
  var ms = function (name, fb) {
    var v = parseFloat(getComputedStyle(root).getPropertyValue(name));
    return Number.isFinite(v) ? v : (fb || 0);
  };



  var bg = card.querySelector('.wx-bg');
  var big = card.querySelector('.wx-big');
  var dayEl = card.querySelector('#wx-place');
  var condEl = card.querySelector('#wx-cond');
  var tempEl = card.querySelector('#wx-temp');
  var panel = card.querySelector('#wx-panel');

  // Rain streaks for the backdrop (deterministic spread).
  card.querySelectorAll('.wx-rain').forEach(function (rain) {
    var n = parseInt(rain.getAttribute('data-count'), 10) || 12;
    for (var i = 0; i < n; i++) {
      var s = document.createElement('span');
      var x = ((i * 37) % 100) + (i % 3) * 2;
      s.style.setProperty('--x', Math.min(x, 112) + '%');
      s.style.setProperty('--d', ((i * 0.618) % 1).toFixed(3));
      s.style.setProperty('--len', (12 + (i * 7) % 10) + 'px');
      rain.appendChild(s);
    }
  });

  // Number pop-in
  function setDigits(group, str) {
    group.setAttribute('aria-label',str);
    group.setAttribute('role','text');
    var prev = group.textContent.replace(/\s+/g, '');
    if (prev === str) return;
    var same = 0;
    while (same < prev.length && same < str.length && prev[same] === str[same]) same++;
    group.classList.remove('is-animating');
    group.replaceChildren();
    var chars = str.split('');
    chars.forEach(function (ch, i) {
      var span = document.createElement('span');
      span.className = 't-digit';
      span.setAttribute('aria-hidden','true');
      span.textContent = ch;
      if (i < same) span.dataset.same = '';
      if (i === chars.length - 2) span.dataset.stagger = '1';
      else if (i === chars.length - 1) span.dataset.stagger = '2';
      group.appendChild(span);
    });
    void group.offsetHeight;
    group.classList.add('is-animating');
  }

  // Text states swap
  function swapText(el, next) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { clearTimeout(el._swapTimer); el.textContent=next; el.dataset.next=next; el.classList.remove("is-exit","is-enter-start"); return; }
    var target = el.dataset.next || el.textContent;
    if (target === next) return;
    el.dataset.next = next;
    clearTimeout(el._swapTimer);
    el.classList.remove('is-enter-start');
    el.classList.add('is-exit');
    el._swapTimer = setTimeout(function () {
      el.textContent = next;
      el.classList.remove('is-exit');
      el.classList.add('is-enter-start');
      void el.offsetHeight;
      el.classList.remove('is-enter-start');
    }, ms('--text-swap-dur', 150));
  }

  // Text morph
  function morphText(el, next) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { clearTimeout(el._morphTimer); el.textContent=next; el.dataset.text=next; return; }
    var prev = el.dataset.text != null ? el.dataset.text : el.textContent;
    if (prev === next) return;
    el.dataset.text = next;
    clearTimeout(el._morphTimer);
    var a = 0;
    while (a < prev.length && a < next.length && prev[a] === next[a]) a++;
    var b = 0;
    while (b < prev.length - a && b < next.length - a &&
           prev[prev.length - 1 - b] === next[next.length - 1 - b]) b++;
    var swap = document.createElement('span');
    swap.className = 't-morph-swap';
    var out = document.createElement('span');
    out.className = 't-morph-old';
    out.setAttribute('aria-hidden', 'true');
    out.textContent = prev.slice(a, prev.length - b);
    var inn = document.createElement('span');
    inn.className = 't-morph-new';
    inn.textContent = next.slice(a, next.length - b);
    swap.append(out, inn);
    el.textContent = '';
    el.append(next.slice(0, a), swap, next.slice(next.length - b));
    swap.style.width = out.getBoundingClientRect().width + 'px';
    void swap.offsetWidth;
    swap.classList.add('is-morphing');
    swap.style.width = inn.getBoundingClientRect().width + 'px';
    el._morphTimer = setTimeout(function () {
      el.textContent = next;
    }, Math.max(ms('--text-morph-dur'), ms('--text-morph-resize-dur')) + 40);
  }

  const bar = card.querySelector('.wx-tabs');
  const status = card.querySelector('#wx-source-status');
  const amount = new Intl.NumberFormat('pt-BR', {minimumFractionDigits: 1, maximumFractionDigits: 1});
  let cities = [];
  let selected = '';
  let manual = false;

  function select(index, focus = false) {
    const city = cities[index];
    const tab = bar.children[index];
    if (!city || !tab) return;
    selected = city.name;
    Array.from(bar.children).forEach((button, i) => {
      button.setAttribute('aria-selected', String(i === index));
      button.tabIndex = i === index ? 0 : -1;
    });
    if (focus) tab.focus();
    panel.setAttribute('aria-labelledby', tab.id);
    const icon = city.icon;
    bg.dataset.wx = {sun:'clear', cloud:'cloudy', rain:'rain', bolt:'storm'}[icon];
    big.dataset.state = icon;
    morphText(dayEl, city.name);
    swapText(condEl, city.condition);
    setDigits(tempEl, Number.isFinite(city.temperature) ? String(Math.round(city.temperature)) : '—');
  }

  bar.addEventListener('click', event => {
    const tab = event.target.closest('[role=tab]');
    if (tab) { manual = true; select(Number(tab.dataset.index)); }
  });
  bar.addEventListener('keydown', event => {
    const i = cities.findIndex(city => city.name === selected);
    const n = cities.length;
    const target = {ArrowDown:(i+1)%n, ArrowUp:(i+n-1)%n, Home:0, End:n-1}[event.key];
    if (target === undefined || !n) return;
    event.preventDefault();
    manual = true;
    select(target, true);
  });

  window.WeatherDaySwitcher = {
    reset() {
      selected = '';
      manual = false;
    },
    update(nextCities, featured, stale, options) {
      if (options?.reset) {
        selected = '';
        manual = false;
      }
      const hadFocus = bar.contains(document.activeElement);
      cities = nextCities;
      const tabs = cities.map((city, i) => {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.id = 'wx-city-' + i;
        tab.dataset.index = i;
        tab.setAttribute('role','tab');
        tab.setAttribute('aria-controls',panel.id);
        const reading = Number.isFinite(city.precipitation) ? amount.format(city.precipitation)+' mm' : '—';
        tab.title = city.name+' · '+city.condition+' · '+reading+' nos últimos 15 minutos';
        const label = document.createElement('span');
        label.textContent = city.name;
        const value = document.createElement('strong');
        value.textContent = reading;
        tab.append(label,value);
        return tab;
      });
      bar.replaceChildren(...tabs);
      status.textContent = stale ? 'Dados atrasados' : 'Chuva · 15 min';
      let i = manual ? cities.findIndex(city => city.name === selected) : -1;
      if (i < 0) {
        manual = false;
        i = cities.findIndex(city => city.name === featured);
      }
      select(Math.max(0,i),hadFocus);
    },
    unavailable(message='Sem dados atuais') {
      cities = [];
      selected = '';
      manual = false;
      bar.replaceChildren();
      panel.removeAttribute('aria-labelledby');
      bg.dataset.wx = 'cloudy';
      big.dataset.state = 'cloud';
      morphText(dayEl,'Clima da regional');
      swapText(condEl,message);
      setDigits(tempEl,'—');
      status.textContent = message;
    }
  };
})();
