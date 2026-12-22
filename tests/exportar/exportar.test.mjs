import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { csvText, display, fileTitle, keepStatuses, statusesOf } = createRequire(import.meta.url)('../../export-report.js');

const row = (site, status, extra = {}) => ({ site, priority: 'NÍVEL 1', quantity: '2', technician: 'TÉCNICO ALFA', base: 'BASE 1', failure: 'FALHA DE AC', status, notes: 'nota', ...extra });

test('planilha de uma macroárea mantém o formato de antes', () => {
  assert.equal(csvText([{ region: 'METRO', rows: [row('TST01', 'NO SITE', { notes: 'a "b"; c' })] }], true),
    '\ufeff"ESTAÇÃO";"PRIORIDADE";"ESTAÇÕES QUE CARREGA";"TÉCNICO";"BASE TÉCNICA";"FALHA";"STATUS";"OBSERVAÇÃO"\n"TST01";"NÍVEL 1";"2";"TÉCNICO ALFA";"BASE 1";"FALHA DE AC";"NO SITE";"a ""b""; c"');
});
test('planilha com duas macroáreas ganha a coluna; sem observações perde a última', () => {
  const lines = csvText([{ region: 'METRO', rows: [row('TST01', '')] }, { region: 'SUL', rows: [row('TST02', '')] }], false).slice(1).split('\n');
  assert.equal(lines.length, 3);
  assert.ok(lines[0].startsWith('"MACROÁREA";"ESTAÇÃO"') && lines[0].endsWith('"STATUS"'));
  assert.ok(lines[2].startsWith('"SUL";"TST02"'));
});
test('fórmula vira texto e números continuam números', () => {
  const cells = value => csvText([{ region: 'SUL', rows: [row('TST01', '', { notes: value })] }], true).split('\n')[1].split(';').at(-1);
  for (const bad of ['=1+1', '+cmd', '-2+3', '@x']) assert.equal(cells(bad), `"'${bad}"`);
  for (const good of ['-5', '+3,2', '---', '12']) assert.equal(cells(good), `"${good}"`);
});
test('status: ordem do sistema, digitados e vazios; o filtro não mexe na origem', () => {
  const rows = [row('A', ''), row('B', 'zebra'), row('C', 'NORMALIZADO'), row('D', 'ACIONADO'), row('E', 'Acionado')];
  assert.deepEqual(statusesOf(rows, ['ACIONADO', 'NORMALIZADO']).map(item => item.label), ['Acionado', 'Normalizado', 'zebra', 'Sem status']);
  assert.deepEqual(keepStatuses(rows, new Set(['acionado', ''])).map(item => item.site), ['B', 'C']);
  assert.equal(rows.length, 5);
});
test('rótulos como na tela; texto digitado fica igual', () => {
  assert.equal(display('GMG ACOPLADO'), 'GMG acoplado');
  assert.equal(display('NÍVEL 0'), 'Nível 0');
  assert.equal(display('RET NÃO URGENTE'), 'RET não urgente');
  assert.equal(display('Aguardando VISTORIA'), 'Aguardando VISTORIA');
});
test('nome do arquivo sem barra e na hora de Brasília', () => {
  const date = new Date('2026-12-22T18:42:00Z');
  assert.equal(fileTitle(['METRO'], 6, date), 'Relatório de atendimentos METRO 22-12-2026 15h42');
  assert.equal(fileTitle(['NORTE/LESTE', 'SUL'], 6, date), 'Relatório de atendimentos NORTE-LESTE e SUL 22-12-2026 15h42');
  assert.equal(fileTitle(['A', 'B'], 2, date), 'Relatório de atendimentos todas as macroáreas 22-12-2026 15h42');
});
