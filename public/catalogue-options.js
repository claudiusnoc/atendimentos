/* Regional options derived from the authenticated station catalogue. */
(function (root) {
  const technicianColumns = ['Técnico Energia I', 'Técnico Energia II', 'Técnico Climatização', 'Técnico GMG'];
  const placeholders = new Set(['', 'N/A', 'ACIONAR QMC', 'ACIONAR SUPERVISÃO', 'AGUARDANDO ATUALIZAÇÃO']);
  const token = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  function build(rows, region) {
    const cluster = region === 'BH' ? 'BH' : 'METROPOLITANO';
    const names = new Map(), bases = new Map(), siteBases = {};
    for (const row of rows) {
      const data = row.dados || {};
      if (String(data['Cluster EQS'] || '').trim().toUpperCase() !== cluster) continue;
      const base = String(data['Base Técnica'] || '').trim().toUpperCase();
      if (base && base !== 'N/A') siteBases[row.site] = base;
      for (const column of technicianColumns) {
        const full = String(data[column] || '').trim().toUpperCase();
        if (placeholders.has(full)) continue;
        const first = full.split(/\s+/)[0], key = token(first);
        if (!key) continue;
        if (!names.has(key)) names.set(key, first);
        if (!bases.has(key)) bases.set(key, new Set());
        if (base && base !== 'N/A') bases.get(key).add(base);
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
    const cluster = region === 'BH' ? 'BH' : 'METROPOLITANO';
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await client.from('tipologia_sites').select('site,dados')
        .eq('dados->>Cluster EQS', cluster).eq('source_current', true).order('site').range(offset, offset + pageSize - 1);
      if (error) throw error;
      rows.push(...(data || []));
      if ((data || []).length < pageSize) break;
    }
    return build(rows, region);
  }
  root.CatalogueOptions = { build, load };
  if (typeof module !== 'undefined') module.exports = root.CatalogueOptions;
})(typeof window === 'undefined' ? globalThis : window);
