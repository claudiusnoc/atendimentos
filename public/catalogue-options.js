/* Regional options derived from the authenticated station catalogue. */
(function (root) {
  const REGION_CLUSTERS = {
    BH: ['BH'],
    METRO: ['METROPOLITANO'],
    OESTE: ['OESTE'],
    'NORTE/LESTE': ['NORTE', 'LESTE'],
    SUL: ['SUL'],
    'ZONA DA MATA': ['ZONA DA MATA'],
  };
  const technicianColumns = [
    'Técnico Energia I',
    'Técnico Energia II',
    'Técnico Energia III',
    'Técnico Climatização',
    'Técnico GMG',
  ];
  const CONNECTORS = new Set(['DE', 'DA', 'DO', 'DOS', 'DAS', 'DI', 'DEL', 'D', 'E']);
  const PLACEHOLDER_EXACT = new Set(['', '-', '—', '–', 'N/A', 'NA']);
  const PLACEHOLDER_SUBSTRINGS = ['ACIONAR', 'AGUARDANDO', 'ESCALON', 'SUPERVIS', 'QMC'];

  const stripAccents = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const token = value => stripAccents(value).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const accentScore = value => {
    let count = 0;
    for (const ch of String(value || '')) {
      if (ch.charCodeAt(0) > 127) count += 1;
    }
    return count;
  };
  const isPlaceholder = value => {
    const norm = stripAccents(value).toUpperCase().replace(/\s+/g, ' ').trim();
    if (PLACEHOLDER_EXACT.has(norm)) return true;
    return PLACEHOLDER_SUBSTRINGS.some(sub => norm.includes(sub));
  };

  function formatTechnicianName(part) {
    if (isPlaceholder(part)) return '';
    const words = String(part || '')
      .trim()
      .split(/\s+/)
      .map(w => w.replace(/^[.,;:\-_()\[\]]+|[.,;:\-_()\[\]]+$/g, '').toUpperCase())
      .filter(Boolean);
    if (!words.length) return '';
    if (words.length === 1) {
      return token(words[0]).length > 1 ? words[0] : '';
    }
    const secondNorm = stripAccents(words[1]).toUpperCase();
    const selected = (CONNECTORS.has(secondNorm) && words.length >= 3) ? words.slice(0, 3) : words.slice(0, 2);
    if (token(selected[0]).length <= 1) return '';
    const formatted = selected.join(' ');
    return token(formatted).length > 1 ? formatted : '';
  }

  function extractCellNames(rawValue) {
    if (isPlaceholder(rawValue)) return [];
    const results = [];
    for (const piece of String(rawValue || '').trim().split(/[|;/]+/)) {
      const formatted = formatTechnicianName(piece);
      if (formatted) results.push(formatted);
    }
    return results;
  }

  function pickPreferredSpelling(current, candidate) {
    if (!current) return candidate;
    const curAccent = accentScore(current), candAccent = accentScore(candidate);
    if (candAccent > curAccent || (candAccent === curAccent && candidate.length > current.length)) {
      return candidate;
    }
    return current;
  }

  function clustersForRegion(region) {
    const key = String(region || '').trim().toUpperCase();
    return REGION_CLUSTERS[key] || REGION_CLUSTERS.METRO;
  }

  function build(rows, region) {
    const allowedClusters = new Set(clustersForRegion(region));
    const names = new Map(), bases = new Map(), siteBases = {};
    for (const row of rows) {
      const data = row.dados || {};
      const cluster = String(data['Cluster EQS'] || '').trim().toUpperCase();
      if (!allowedClusters.has(cluster)) continue;
      const base = String(data['Base Técnica'] || '').trim().toUpperCase();
      if (base && !isPlaceholder(base)) siteBases[row.site] = base;
      for (const column of technicianColumns) {
        const extracted = extractCellNames(data[column]);
        for (const formatted of extracted) {
          const key = token(formatted);
          if (!key || key.length <= 1) continue;
          names.set(key, pickPreferredSpelling(names.get(key), formatted));
          if (!bases.has(key)) bases.set(key, new Set());
          if (base && !isPlaceholder(base)) bases.get(key).add(base);
        }
      }
    }

    // Absorb single-word names into matching multi-word names within the same region
    const multiByFirst = new Map();
    for (const [key, label] of names.entries()) {
      if (!label.includes(' ')) continue;
      const firstTok = token(label.split(' ')[0]);
      if (!multiByFirst.has(firstTok)) multiByFirst.set(firstTok, []);
      multiByFirst.get(firstTok).push(key);
    }
    for (const [key, label] of [...names.entries()]) {
      if (label.includes(' ')) continue;
      const matches = multiByFirst.get(token(label)) || [];
      if (matches.length) {
        if (matches.length === 1) {
          const targetSet = bases.get(matches[0]) || new Set();
          for (const b of (bases.get(key) || [])) targetSet.add(b);
          bases.set(matches[0], targetSet);
        }
        names.delete(key);
        bases.delete(key);
      }
    }

    return {
      technicians: [...names.values()].sort((a, b) => token(a).localeCompare(token(b))),
      technicianBases: Object.fromEntries([...bases].filter(([, set]) => set.size === 1).map(([key, set]) => [key, [...set][0]])),
      siteBases,
    };
  }

  async function load(client, region) {
    const rows = [], pageSize = 500;
    const clusters = clustersForRegion(region);
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await client.from('tipologia_sites').select('site,dados')
        .in('dados->>Cluster EQS', clusters).eq('source_current', true).order('site').range(offset, offset + pageSize - 1);
      if (error) throw error;
      rows.push(...(data || []));
      if ((data || []).length < pageSize) break;
    }
    return build(rows, region);
  }

  root.CatalogueOptions = {
    REGION_CLUSTERS,
    technicianColumns,
    formatTechnicianName,
    extractCellNames,
    build,
    load,
  };
  if (typeof module !== 'undefined') module.exports = root.CatalogueOptions;
})(typeof window === 'undefined' ? globalThis : window);
