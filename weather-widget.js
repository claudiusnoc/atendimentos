/* Current precipitation estimates per region, using Open-Meteo's same 15-minute reading. */
(() => {
  const root = document.getElementById('weather-widget');
  if (!root) return;
  const $ = id => document.getElementById(id);
  const weatherData = window.MetroWeatherData;
  if (!weatherData) return;
  const cacheKeys = {
    BH: 'bh-weather-current-v2',
    METRO: 'metro-weather-current-v5',
    OESTE: 'oeste-weather-current-v1',
    'NORTE/LESTE': 'norte-leste-weather-current-v1',
    SUL: 'sul-weather-current-v1',
    'ZONA DA MATA': 'zona-da-mata-weather-current-v1',
  };
  const validRegions = Object.keys(cacheKeys);
  const cacheTtl = 5 * 60 * 1000;
  const staleLimit = 10 * 60 * 1000;
  const refreshEvery = 5 * 60 * 1000;
  const weatherTypes = {
    0: ['Céu limpo', 'sun'], 1: ['Predomínio de céu limpo', 'sun'], 2: ['Parcialmente nublado', 'partly'], 3: ['Nublado', 'cloud'],
    45: ['Neblina', 'fog'], 48: ['Neblina densa', 'fog'], 51: ['Garoa leve', 'drizzle'], 53: ['Garoa moderada', 'drizzle'],
    55: ['Garoa intensa', 'rain'], 56: ['Garoa congelante leve', 'drizzle'], 57: ['Garoa congelante intensa', 'rain'], 61: ['Chuva leve', 'rain'],
    63: ['Chuva moderada', 'rain'], 65: ['Chuva forte', 'rain'], 66: ['Chuva congelante leve', 'rain'], 67: ['Chuva congelante forte', 'rain'],
    71: ['Neve leve', 'snow'], 73: ['Neve moderada', 'snow'], 75: ['Neve forte', 'snow'], 77: ['Grãos de neve', 'snow'],
    80: ['Pancadas de chuva leves', 'rain'], 81: ['Pancadas de chuva moderadas', 'rain'], 82: ['Pancadas de chuva fortes', 'rain'],
    85: ['Pancadas de neve leves', 'snow'], 86: ['Pancadas de neve fortes', 'snow'], 95: ['Trovoadas', 'storm'],
    96: ['Trovoadas com granizo leve', 'storm'], 99: ['Trovoadas com granizo forte', 'storm']
  };
  const conditionFor = code => weatherTypes[Number(code)] || ['Condição variável', 'cloud'];
  const number = (value, digits = 0) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
    ? new Intl.NumberFormat('pt-BR', { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(Number(value)) : '—';
  const resolveRegion = candidate => {
    const raw = document.body?.dataset?.regions || candidate || document.body?.dataset?.region || $('region-select')?.value;
    if (typeof weatherData.normalizeRegion === 'function') return weatherData.normalizeRegion(raw);
    const value = String(raw || '').trim().toUpperCase();
    return validRegions.includes(value) ? value : 'METRO';
  };
  let activeRegion = resolveRegion();
  let lastLoadedAt = 0;
  let inFlight = null;
  let inFlightRegion = null;
  let inFlightController = null;
  let requestToken = 0;
  let featuredCityName = null;
  let renderedRegion = null;
  const isReportAvailable = () => {
    const authScreen = $('auth-screen');
    return document.body.dataset.auth !== 'locked' && (!authScreen || authScreen.hidden);
  };
  const locationsFor = region => weatherData.locationsFor(region);
  const isSeveral = region => region.includes('+');
  // Uma cópia só para seleções de várias regiões: a leitura confere se é da mesma seleção.
  const cacheKeyFor = region => isSeveral(region) ? 'selecao-weather-current-v1' : cacheKeys[region] || cacheKeys.METRO;
  const named = region => isSeveral(region) ? 's regionais ' + region.split('+').join(', ') : ' regional ' + region;
  function readCache(region) {
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKeyFor(region)) || 'null');
      return cached && cached.region === region && Array.isArray(cached.data)
        && cached.data.length === locationsFor(region).length && validLocations(cached.locations, region)
        && Number.isFinite(cached.savedAt) ? cached : null;
    } catch { return null; }
  }
  function validLocations(locations, region) {
    const expected = locationsFor(region);
    return Array.isArray(locations) && locations.length === expected.length && expected.every((city, index) =>
      locations[index]?.name === city.name && Number(locations[index]?.latitude) === city.latitude && Number(locations[index]?.longitude) === city.longitude);
  }
  function render(data, { stale = false, locations = locationsFor(activeRegion), region = activeRegion } = {}) {
    if (region !== activeRegion) return;
    const readings = Array.isArray(data) ? data : [data];
    if (!validLocations(locations, region) || readings.length !== locations.length) throw new Error('Condições atuais indisponíveis para a regional.');
    const cities = locations.map((place, index) => {
      const reading = readings[index]; const current = reading?.current || {}; const [, kind] = conditionFor(current.weather_code);
      const readingNow = weatherData.readCurrent(reading);
      return { ...place, current, kind, precipitation: readingNow?.amount ?? null };
    });
    const available = cities.filter(city => Number.isFinite(city.precipitation));
    if (!available.length) throw new Error('Dados atuais de precipitação indisponíveis ou desatualizados.');
    const maximum = Math.max(...available.map(city => city.precipitation));
    const contenders = available.filter(city => Math.abs(city.precipitation - maximum) < 0.0001);
    const anchorCity = locations[0];
    const featured = maximum > 0 ? (contenders.find(city => city.name === featuredCityName) || contenders[0])
      : (available.find(city => city.name === anchorCity.name) || available[0]);
    const nextFeaturedName = featured?.name || null;
    featuredCityName = nextFeaturedName;
    const kind = maximum > 0 ? (featured.kind === 'storm' ? 'storm' : 'rain') : featured.kind;
    if (region !== activeRegion) return;
    root.dataset.condition = kind;
    const observations = cities.map(city => {
      const valid = Number.isFinite(city.precipitation);
      const [condition, type] = conditionFor(city.current.weather_code);
      const icon = ['storm','drizzle','snow'].includes(type) ? type : city.precipitation > 0 ? 'rain' : type;
      return {name:city.name, precipitation:city.precipitation, temperature:valid ? city.current.temperature_2m : null,
        condition:valid ? condition : 'Sem dados atuais', icon:valid ? icon : 'cloud'};
    });
    window.WeatherDaySwitcher?.update(observations, featured.name, stale);
    renderedRegion = region;
    root.setAttribute('aria-label', 'Clima atual nas cidades da' + named(region));
    root.querySelector('.wx-cities')?.setAttribute('aria-label', isSeveral(region) ? 'Cidades das regionais' : 'Cidades da regional');
    root.removeAttribute('title');
    root.dataset.weatherState = stale ? 'stale' : 'ready'; root.setAttribute('aria-busy', 'false');
  }
  function showError(message, region) {
    if (region !== activeRegion) return;
    renderedRegion = null;
    window.WeatherDaySwitcher?.unavailable();
    root.dataset.weatherState = 'error';
    root.dataset.condition = 'cloud';
    root.setAttribute('aria-label', `Dados atuais de clima indisponíveis na${named(region)}`);
    root.title = message || 'Sem dados atuais';
    root.setAttribute('aria-busy', 'false');
  }
  async function load({ force = false } = {}) {
    const region = activeRegion;
    if (inFlight && inFlightRegion === region) return inFlight;
    if (inFlight && inFlightRegion !== region) {
      inFlightController?.abort();
      inFlightController = null;
      requestToken++;
      inFlight = null;
      inFlightRegion = null;
    }
    const token = ++requestToken;
    const locations = locationsFor(region);
    const cache = readCache(region);
    const age = cache ? Date.now() - cache.savedAt : Infinity;
    if (!force && cache && cache.region === region && validLocations(cache.locations, region) && age >= 0 && age < cacheTtl) {
      try { render(cache.data, { locations: cache.locations, region }); lastLoadedAt = cache.savedAt; return; } catch { /* fetch fresh data */ }
    }
    if (renderedRegion !== region) {
      renderedRegion = null;
      window.WeatherDaySwitcher?.unavailable(isSeveral(region) ? 'Consultando regiões…' : 'Consultando regional…');
      root.dataset.weatherState = 'loading';
      root.setAttribute('aria-label', `Chuva atual estimada na${named(region)}`);
    }
    root.setAttribute('aria-busy', 'true');
    const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 12000);
    inFlightController = controller;
    inFlightRegion = region;
    const request = fetch(weatherData.requestUrl(region), { method: 'GET', mode: 'cors', credentials: 'omit', signal: controller.signal })
      .then(response => { if (!response.ok) throw new Error(`Serviço meteorológico indisponível (${response.status}).`); return response.json(); })
      .then(data => {
        if (token !== requestToken || region !== activeRegion) return;
        const savedAt = Date.now(); render(data, { locations, region }); lastLoadedAt = savedAt;
        try { localStorage.setItem(cacheKeyFor(region), JSON.stringify({ region, savedAt, data, locations })); } catch { /* keep current session data */ }
      })
      .catch(error => {
        if (token !== requestToken || region !== activeRegion) return;
        if (cache && cache.region === region && validLocations(cache.locations, region) && Date.now() - cache.savedAt >= 0 && Date.now() - cache.savedAt < staleLimit) {
          try { render(cache.data, { stale: true, locations: cache.locations, region }); lastLoadedAt = Date.now(); return; } catch { /* show service error */ }
        }
        showError(error instanceof TypeError ? 'Verifique a conexão e tente novamente.' : error.message, region);
      })
      .finally(() => {
        clearTimeout(timeout);
        if (token === requestToken) {
          root.setAttribute('aria-busy', 'false');
          inFlight = null;
          inFlightRegion = null;
          inFlightController = null;
        }
      });
    inFlight = request;
    return request;
  }
  function setRegion(region, opts = {}) {
    const nextRegion = resolveRegion(region);
    const force = Boolean(opts?.force);
    const changed = nextRegion !== activeRegion;
    if (changed) {
      inFlightController?.abort();
      inFlightController = null;
      requestToken++;
      inFlight = null;
      inFlightRegion = null;
      featuredCityName = null;
      lastLoadedAt = 0;
      activeRegion = nextRegion;
      window.WeatherDaySwitcher?.reset?.();
      root.setAttribute('aria-label', `Chuva atual estimada na${named(activeRegion)}`);
    }
    if (!isReportAvailable()) return;
    if (root.dataset.weatherStarted !== 'true') {
      root.dataset.weatherStarted = 'true';
      load({ force });
      return;
    }
    if (changed || force || (renderedRegion !== activeRegion && inFlightRegion !== activeRegion)) {
      load({ force });
    }
  }
  window.RegionalWeather = { setRegion };
  window.addEventListener('tempest:region-change', event => {
    setRegion(event?.detail?.region);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || root.dataset.weatherStarted !== 'true') return;
    const resolved = resolveRegion();
    if (resolved !== activeRegion) { setRegion(resolved); return; }
    if (Date.now() - lastLoadedAt >= refreshEvery) load();
  });
  setInterval(() => {
    if (document.hidden || root.dataset.weatherStarted !== 'true') return;
    const resolved = resolveRegion();
    if (resolved !== activeRegion) { setRegion(resolved, { force: true }); return; }
    load({ force: true });
  }, refreshEvery);
  function startWhenReportIsAvailable() {
    const authScreen = $('auth-screen');
    const start = () => {
      if (!isReportAvailable()) return false;
      const resolved = resolveRegion();
      if (root.dataset.weatherStarted === 'true') {
        if (resolved !== activeRegion || (renderedRegion !== activeRegion && inFlightRegion !== activeRegion)) {
          setRegion(resolved);
        }
        return true;
      }
      activeRegion = resolved;
      root.dataset.weatherStarted = 'true';
      load();
      return true;
    };
    start(); const observer = new MutationObserver(start);
    if (authScreen) observer.observe(authScreen, { attributes: true, attributeFilter: ['hidden'] });
    observer.observe(document.body, { attributes: true, attributeFilter: ['data-auth', 'data-region', 'data-regions'] });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startWhenReportIsAvailable, { once: true });
  else startWhenReportIsAvailable();
})();
