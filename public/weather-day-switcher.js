// Clima dentro da folha: a cidade escolhida aparece na faixa; a lista com a chuva de todas abre no popover.
(function () {
  const card = document.querySelector('.wx');
  if (!card) return;
  const button = card.querySelector('.wx-open');
  const pop = card.querySelector('.wx-pop');
  const list = card.querySelector('.wx-cities');
  const icon = card.querySelector('.wx-icon use');
  const place = card.querySelector('#wx-place');
  const rain = card.querySelector('#wx-rain');
  const condition = card.querySelector('#wx-cond');
  const temperature = card.querySelector('#wx-temp');
  const status = card.querySelector('#wx-source-status');
  const amount = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  let cities = [];
  let selected = '';
  let manual = false;
  let late = false;

  const reading = city => Number.isFinite(city.precipitation) ? amount.format(city.precipitation) + ' mm' : '—';
  const draw = (name, value, text, symbol, rainText) => {
    place.textContent = name;
    temperature.textContent = Number.isFinite(value) ? Math.round(value) + '°' : '—';
    condition.textContent = text;
    icon.setAttribute('href', '#wx-icon-' + symbol);
    rain.textContent = rainText;
  };

  function select(index) {
    const city = cities[index];
    if (!city) return;
    selected = city.name;
    Array.from(list.children).forEach((item, i) => item.setAttribute('aria-pressed', String(i === index)));
    draw(city.name, city.temperature, city.condition, city.icon, ' · ' + reading(city) + (late ? ' · atrasado' : ''));
  }

  list.addEventListener('click', event => {
    const item = event.target.closest('button');
    if (!item) return;
    manual = true;
    select(Number(item.dataset.index));
  });

  pop.addEventListener('toggle', event => {
    if (event.newState !== 'open') return;
    const box = button.getBoundingClientRect();
    // Com várias regiões a lista é longa: rola abaixo do clima, sem cobrir o topo da página.
    const room = innerHeight - box.bottom - 12;
    pop.style.maxHeight = document.body.dataset.regions && room >= 240 ? room + 'px' : '';
    pop.style.top = Math.max(8, Math.min(box.bottom + 4, innerHeight - pop.offsetHeight - 8)) + 'px';
    pop.style.left = Math.max(8, box.right - pop.offsetWidth) + 'px';
  });
  addEventListener('resize', () => { if (pop.matches(':popover-open')) pop.hidePopover(); });

  window.WeatherDaySwitcher = {
    reset() {
      selected = '';
      manual = false;
      if (pop.matches(':popover-open')) pop.hidePopover();
    },
    update(nextCities, featured, stale, options) {
      if (options?.reset) { selected = ''; manual = false; }
      const focused = Array.from(list.children).indexOf(document.activeElement);
      cities = nextCities;
      late = !!stale;
      list.replaceChildren(...cities.map((city, i) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.dataset.index = i;
        item.title = city.condition;
        const name = document.createElement('span');
        name.textContent = city.name;
        const value = document.createElement('strong');
        value.textContent = reading(city);
        item.append(name, value);
        return item;
      }));
      status.textContent = stale ? 'Dados atrasados' : 'Dados atuais';
      let index = manual ? cities.findIndex(city => city.name === selected) : -1;
      if (index < 0) { manual = false; index = cities.findIndex(city => city.name === featured); }
      select(Math.max(0, index));
      if (focused >= 0) list.children[focused]?.focus();
    },
    unavailable(message = 'Sem dados atuais') {
      cities = [];
      selected = '';
      manual = false;
      list.replaceChildren();
      draw('Clima da regional', null, message, 'cloud', '');
      status.textContent = message;
    }
  };
})();
