/* Banco simulado para os testes de exportação. Todos os dados são fictícios.
   Vale na página (window.__sim, usado por ../upgrade-sim/fake-supabase.js) e no Node (dados de origem). */
(() => {
  const REGIONS = ['BH', 'METRO', 'OESTE', 'NORTE/LESTE', 'SUL', 'ZONA DA MATA'];
  const PRIORITIES = ['NÍVEL 0', 'NÍVEL 1', 'NÍVEL 2', 'NÍVEL 3', 'NÍVEL 4', 'NÍVEL 5', 'EM IMPLANTAÇÃO', ''];
  const STATUSES = ['ACIONADO', 'EM DESLOCAMENTO', 'NO SITE', 'GMG ACOPLADO', 'MONITORANDO', 'AGUARD. CONCESS.', 'AGUARD. APOIO', 'AGUARD. ACESSO', 'INDISP. TÉCNICA', 'SEM ACESSO', 'NORMALIZADO'];
  const FAILURES = ['FALHA DE AC', 'FALHA NO GMG', 'BATERIA EM DESCARGA', 'BAIXO NÍVEL COMBUSTÍVEL', 'RET NÃO URGENTE', 'ALTA TEMPERATURA', 'Falha digitada à mão, fora da lista'];
  const TEAM = ['TÉCNICO ALFA', 'TÉCNICO BRAVO', 'TÉCNICO CHARLIE', 'TÉCNICO DELTA', 'APOIO ECO'];
  const NOTES = [
    'Equipe a caminho, previsão de chegada às 16h20.',
    '',
    'Concessionária informou retorno em até 4 horas. Protocolo 000123.\nEquipe de apoio com GMG no local.',
    'Sem energia desde as 13h05. O gerador da estação não partiu, a equipe trocou a bateria de partida, refez o teste de carga e aguarda a concessionária para religar a rede. Acesso só pela portaria dos fundos, chave com a vigilância; avisar 30 minutos antes de chegar. Nova atualização prevista para o fim da tarde.',
    '=SOMA(1;2)',
    'Normalizado após troca do disjuntor "geral"; seguir monitorando.',
    '<b>texto</b> & símbolos <script>alert(1)</script>',
  ];
  const SIZES = {
    pequeno: { METRO: 3, SUL: 11 },
    muitas: { METRO: 60, SUL: 11 },
    grande: { BH: 12, METRO: 14, OESTE: 9, 'NORTE/LESTE': 11, SUL: 8, 'ZONA DA MATA': 6 },
  };
  // Cenário "cores": uma linha por falha do catálogo, passando por todos os status e prioridades; a última é digitada à mão.
  const ALL_FAILURES = ['INOPERANTE', 'FALHA DE AC', 'FALHA DE DISJUNTOR', 'GMG OPERANDO', 'FALHA NO GMG', 'ALTA TEMPERATURA', 'TROCAR DE CALOR', 'BAIXO NÍVEL COMBUSTÍVEL', 'BATERRY CURRENT OUT OF RANGE', 'FALHA INVERSOR', 'BATERIA EM DESCARGA', 'RET URGENTE', 'RET NÃO URGENTE', 'TEXTO DIGITADO'];
  function rows(scenario) {
    if (scenario === 'cores') return ALL_FAILURES.map((failure, index) => ({
      id: `cccccccc-0000-4000-8000-${String(index + 1).padStart(12, '0')}`, region: 'METRO', ordem: index + 1, site: `TSTC${String(index + 1).padStart(2, '0')}`,
      priority: PRIORITIES[index % 7], quantity: '2', technician: TEAM[index % 5], base: 'DIV', failure, status: failure === 'TEXTO DIGITADO' ? failure : STATUSES[index % 11], notes: 'Nota curta',
      created_at: '2026-12-20T08:00:00+00:00', updated_at: '2026-12-21T09:00:00.123456+00:00',
    }));
    let n = 0;
    return REGIONS.flatMap((region, area) => Array.from({ length: SIZES[scenario]?.[region] || 0 }, (_, index) => {
      n += 1;
      const pick = (from, step) => from[(index * step + area) % from.length];
      return {
        id: `bbbbbbbb-0000-4000-8000-${String(n).padStart(12, '0')}`, region, ordem: index + 1,
        site: `TST${'ABCDEF'[area]}${String(index + 1).padStart(2, '0')}`, priority: pick(PRIORITIES, 1), quantity: index % 3 ? String(index % 9) : '',
        technician: pick(TEAM, 1), base: `BASE ${1 + (index % 4)}`, failure: pick(FAILURES, 1),
        status: index === 5 ? '' : pick(STATUSES, 3), notes: pick(NOTES, 1),
        created_at: '2026-12-20T08:00:00+00:00', updated_at: '2026-12-21T09:00:00.123456+00:00',
      };
    }));
  }
  if (typeof module !== 'undefined' && module.exports) { module.exports = { REGIONS, rows }; return; }

  const scenario = localStorage.getItem('__cenario') || 'pequeno';
  window.__sim = {
    writes: [], fail: new Set(),
    db: { atendimentos: rows(scenario), regional_turnos: REGIONS.slice(0, 5).map((region, n) => ({ region, supervisor: `SUPERVISOR ${[3, 2, 5, 8, 9][n]}` })), tipologia_sites: [] },
    subscribe() {}, unsubscribe() {},
    exec(_client, json) {
      const q = JSON.parse(json);
      const error = message => JSON.stringify({ data: null, error: { message } });
      if (q.op !== 'select') { this.writes.push(q); return error('TypeError: Failed to fetch'); }
      const value = column => q.filters.find(filter => filter[0] === 'eq' && filter[1] === column)?.[2];
      if (q.table === 'atendimentos' && this.fail.has(value('region'))) return error('TypeError: Failed to fetch');
      if (!this.db[q.table]) return error('tabela inexistente');
      let found = this.db[q.table].filter(row => q.filters.every(([kind, column, arg]) => kind !== 'eq' || row[column] === arg));
      for (const column of [...q.order].reverse()) found = [...found].sort((a, b) => (a[column] < b[column] ? -1 : a[column] > b[column] ? 1 : 0));
      if (q.range) found = found.slice(q.range[0], q.range[1] + 1);
      if (q.limit) found = found.slice(0, q.limit);
      return JSON.stringify({ data: q.single ? found[0] || null : found, error: null });
    },
  };
})();
