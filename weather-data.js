/* Open-Meteo city-centre coordinates, verified with its BR/MG geocoding results. */
((root, factory) => {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MetroWeatherData = api;
})(typeof window === 'undefined' ? globalThis : window, () => {
  const bhLocations = Object.freeze([
    { name: 'Belo Horizonte', latitude: -19.92083, longitude: -43.93778 },
    { name: 'Contagem', latitude: -19.93167, longitude: -44.05361 },
    { name: 'Ibirité', latitude: -20.02194, longitude: -44.05889 },
    { name: 'Nova Lima', latitude: -19.98556, longitude: -43.84667 },
    { name: 'Santa Luzia', latitude: -19.76972, longitude: -43.85139 }
  ].map(Object.freeze));
  const metroLocations = Object.freeze([
    { name: 'Conselheiro Lafaiete', latitude: -20.66028, longitude: -43.78611 },
    { name: 'Mariana', latitude: -20.37778, longitude: -43.41611 },
    { name: 'Divinópolis', latitude: -20.14355, longitude: -44.89065 },
    { name: 'João Monlevade', latitude: -19.81, longitude: -43.17361 },
    { name: 'Ponte Nova', latitude: -20.41639, longitude: -42.90861 }
  ].map(Object.freeze));
  const oesteLocations = Object.freeze([
    { name: 'Uberlândia', latitude: -18.91861, longitude: -48.27722 },
    { name: 'Uberaba', latitude: -19.74833, longitude: -47.93194 },
    { name: 'Patos de Minas', latitude: -18.57889, longitude: -46.51806 },
    { name: 'Araxá', latitude: -19.59333, longitude: -46.94056 },
    { name: 'Araguari', latitude: -18.64722, longitude: -48.18722 }
  ].map(Object.freeze));
  const norteLesteLocations = Object.freeze([
    { name: 'Ipatinga', latitude: -19.46833, longitude: -42.53667 },
    { name: 'Montes Claros', latitude: -16.73500, longitude: -43.86167 },
    { name: 'Governador Valadares', latitude: -18.85111, longitude: -41.94944 },
    { name: 'Teófilo Otoni', latitude: -17.85750, longitude: -41.50528 },
    { name: 'Manhuaçu', latitude: -20.25806, longitude: -42.03361 }
  ].map(Object.freeze));
  const sulLocations = Object.freeze([
    { name: 'Pouso Alegre', latitude: -22.23000, longitude: -45.93639 },
    { name: 'Varginha', latitude: -21.55139, longitude: -45.43028 },
    { name: 'Poços de Caldas', latitude: -21.78778, longitude: -46.56139 },
    { name: 'Itajubá', latitude: -22.42556, longitude: -45.45278 },
    { name: 'Lavras', latitude: -21.24528, longitude: -45.00000 }
  ].map(Object.freeze));
  const zonaDaMataLocations = Object.freeze([
    { name: 'Juiz de Fora', latitude: -21.76417, longitude: -43.35028 },
    { name: 'Barbacena', latitude: -21.22583, longitude: -43.77361 },
    { name: 'Viçosa', latitude: -20.75389, longitude: -42.88194 },
    { name: 'Ubá', latitude: -21.12000, longitude: -42.94278 },
    { name: 'Muriaé', latitude: -21.13056, longitude: -42.36639 }
  ].map(Object.freeze));
  const locationsByRegion = Object.freeze({
    BH: bhLocations,
    METRO: metroLocations,
    OESTE: oesteLocations,
    'NORTE/LESTE': norteLesteLocations,
    SUL: sulLocations,
    'ZONA DA MATA': zonaDaMataLocations,
  });
  const regions = Object.freeze(Object.keys(locationsByRegion));
  const normalizeRegion = region => {
    const key = String(region || '').trim().toUpperCase();
    // "BH+METRO": as regiões marcadas no link Claro.
    const several = key.split('+');
    if (several.length > 1 && several.every(name => regions.includes(name))) return key;
    return Object.prototype.hasOwnProperty.call(locationsByRegion, key) ? key : 'METRO';
  };
  const locationsFor = region => normalizeRegion(region).split('+').flatMap(name => locationsByRegion[name]);
  function readCurrent(reading, now = Date.now()) {
    const current = reading?.current;
    // Current precipitation is a backward-looking model sum, not an hourly forecast.
    // Null, old observations and a different unit/interval must never become zero rain.
    if (!current || typeof current.precipitation !== 'number' || !Number.isFinite(current.precipitation)
      || current.precipitation < 0 || reading.current_units?.precipitation !== 'mm'
      || reading.current_units?.time !== 'unixtime' || current.interval !== 900
      || typeof current.time !== 'number' || !Number.isFinite(current.time)) return null;
    const age = now - current.time * 1000;
    if (age > 30 * 60 * 1000 || age < -5 * 60 * 1000) return null;
    return { amount: current.precipitation, time: current.time * 1000, intervalMinutes: 15 };
  }
  function requestUrl(region = 'METRO') {
    const locations = locationsFor(region);
    const params = new URLSearchParams({
      latitude: locations.map(city => city.latitude).join(','),
      longitude: locations.map(city => city.longitude).join(','),
      current: 'weather_code,precipitation,temperature_2m', precipitation_unit: 'mm',
      timezone: 'America/Sao_Paulo', timeformat: 'unixtime', forecast_days: '1'
    });
    return `https://api.open-meteo.com/v1/forecast?${params}`;
  }
  return { locations: metroLocations, locationsByRegion, regions, normalizeRegion, locationsFor, readCurrent, requestUrl };
});
