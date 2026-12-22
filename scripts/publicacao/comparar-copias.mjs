// Compara duas cópias de segurança (a consulta C de 1-conferir-e-copiar.sql). Não acessa o banco.
//
//   node scripts/publicacao/comparar-copias.mjs antes.json depois.json
//   ... --restaurar faltantes.sql   gera INSERTs SÓ das linhas que sumiram (revisar antes de rodar)
//
// Saída: 0 = nada sumiu nem mudou de forma estranha; 1 = PARAR; 2 = arquivo ilegível.
import { readFileSync, writeFileSync } from 'node:fs';

// Aceita o JSON puro, o "[{backup: ...}]" do editor ou o CSV de uma coluna.
export function parseBackup(text) {
  let body = text.replace(/^\uFEFF/, '').trim();
  if (/^"?backup"?\s*\r?\n/i.test(body)) body = body.slice(body.indexOf('\n') + 1).trim();
  if (body.startsWith('"')) body = body.slice(1, -1).replace(/""/g, '"');
  let data = JSON.parse(body);
  if (Array.isArray(data)) data = data[0];
  if (data?.backup) data = typeof data.backup === 'string' ? JSON.parse(data.backup) : data.backup;
  if (!Array.isArray(data?.atendimentos)) throw new Error('a lista "atendimentos" não está no arquivo');
  return data;
}

export function compare(before, after) {
  const now = new Map(after.atendimentos.map(row => [row.id, row]));
  const was = new Set(before.atendimentos.map(row => row.id));
  const missing = [];
  const edited = [];
  const suspicious = [];
  for (const row of before.atendimentos) {
    const next = now.get(row.id);
    if (!next) { missing.push(row); continue; }
    const fields = Object.keys({ ...row, ...next }).filter(key => JSON.stringify(row[key]) !== JSON.stringify(next[key]));
    if (!fields.length) continue;
    // Edição normal avança o updated_at (gatilho do banco). Mudança sem isso não veio da tela.
    const list = Date.parse(next.updated_at) > Date.parse(row.updated_at) ? edited : suspicious;
    list.push({ id: row.id, region: row.region, site: row.site, fields, antes: row, depois: next });
  }
  return { missing, edited, suspicious, added: after.atendimentos.filter(row => !was.has(row.id)) };
}

export function restoreSql(rows) {
  const insert = row => `insert into public.atendimentos\nselect * from jsonb_populate_record(null::public.atendimentos, '${JSON.stringify(row).replace(/'/g, "''")}'::jsonb)\non conflict (id) do nothing;`;
  return `-- ${rows.length} linha(s) que sumiram. Confira se alguma foi apagada de propósito antes de rodar.\nbegin;\n${rows.map(insert).join('\n')}\ncommit;\n`;
}

function main([beforeFile, afterFile, flag, sqlFile]) {
  if (!beforeFile || !afterFile) throw new Error('uso: comparar-copias.mjs antes depois [--restaurar saida.sql]');
  const before = parseBackup(readFileSync(beforeFile, 'utf8'));
  const after = parseBackup(readFileSync(afterFile, 'utf8'));
  const result = compare(before, after);
  const count = data => data.atendimentos.reduce((total, row) => ({ ...total, [row.region]: (total[row.region] || 0) + 1 }), {});
  console.log('Linhas por regional  antes:', count(before), ' depois:', count(after));
  const name = row => `${row.region} ${row.site} (${row.id})`;
  console.log(`Sumiram: ${result.missing.length}`); result.missing.forEach(row => console.log('  ', name(row)));
  console.log(`Mudaram sem avançar updated_at: ${result.suspicious.length}`); result.suspicious.forEach(row => console.log('  ', name(row), row.fields.join(', ')));
  console.log(`Editadas no intervalo: ${result.edited.length}`); result.edited.forEach(row => console.log('  ', name(row), row.fields.filter(key => !key.startsWith('updated')).join(', ')));
  console.log(`Novas: ${result.added.length}`); result.added.forEach(row => console.log('  ', name(row)));
  if (flag === '--restaurar' && sqlFile && result.missing.length) writeFileSync(sqlFile, restoreSql(result.missing));
  const stop = result.missing.length || result.suspicious.length;
  console.log(stop ? 'PARAR: confirme com o supervisor cada linha acima antes de seguir.' : 'OK: nenhuma linha sumiu.');
  return stop ? 1 : 0;
}

if (process.argv[1]?.endsWith('comparar-copias.mjs')) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (error) { console.error(`Erro: ${error.message}`); process.exitCode = 2; }
}
