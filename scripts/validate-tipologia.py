"""Read only the supplied Tipologia sheet and stage a validated catalogue import."""
import collections
import datetime
import hashlib
import json
import re
import sys
from pathlib import Path
from openpyxl import load_workbook
from openpyxl.utils import get_column_letter

source = Path(sys.argv[1])
output = Path(__file__).resolve().parent.parent / 'work' / 'tipologia-import'
output.mkdir(parents=True, exist_ok=True)
values_book = load_workbook(source, read_only=True, data_only=True)
formula_book = load_workbook(source, read_only=True, data_only=False)
sheet = values_book['Tipologia']
formula_sheet = formula_book['Tipologia']
headers = [str(v).strip() if v is not None else '' for v in next(sheet.iter_rows(min_row=5, max_row=5, values_only=True))]
assert len(headers) == len(set(headers)) and all(headers), 'Cabeçalhos ausentes ou repetidos.'
expected = {'D': 'Estação', 'G': 'Nível de Prioridade', 'L': 'Quantidade de Estações Que Carrega', 'H': 'Cluster Claro', 'AB': 'Cluster EQS', 'AC': 'Base Técnica', 'AE': 'Técnico Energia I', 'AF': 'Técnico Energia II'}
for column, name in expected.items():
    assert sheet[f'{column}5'].value == name, f'Coluna divergente: {column}'

def serial(value):
    if isinstance(value, datetime.timedelta):
        seconds = int(value.total_seconds())
        return f'{seconds // 3600:02d}:{seconds % 3600 // 60:02d}'
    return value.isoformat() if isinstance(value, (datetime.datetime, datetime.date, datetime.time)) else value

def text(value):
    if value is None:
        return ''
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()

rows, problems, identical = {}, [], []
normalized = []
clusters, priorities = collections.Counter(), collections.Counter()
samples = []
source_rows = 0
for number, (cells, formula_cells) in enumerate(zip(sheet.iter_rows(min_row=6), formula_sheet.iter_rows(min_row=6)), 6):
    values = [cell.value for cell in cells]
    if not any(value is not None for value in values):
        continue
    source_rows += 1
    original_site = text(values[3])
    site = re.sub(r'\s+', '', original_site.upper())
    if site != original_site:
        normalized.append({'row': number, 'original': original_site, 'site': site})
    if not site or not re.fullmatch(r'[A-Z0-9_-]+', site):
        problems.append({'row': number, 'issue': 'Estação inválida', 'site': site})
        continue
    for index, (cell, formula) in enumerate(zip(cells, formula_cells)):
        if cell.data_type == 'e' or (formula.data_type == 'f' and cell.value is None):
            problems.append({'row': number, 'column': get_column_letter(index + 1), 'issue': 'Erro Excel ou fórmula sem resultado salvo'})
    record = {'site': site, 'priority': text(values[6]), 'quantity': text(values[11]), 'dados': dict(zip(headers, map(serial, values)))}
    if not record['priority'] or not record['quantity']:
        problems.append({'row': number, 'site': site, 'issue': 'Prioridade ou quantidade vazia'})
    if site in rows:
        if rows[site]['record'] != record:
            problems.append({'row': number, 'site': site, 'other_row': rows[site]['row'], 'issue': 'Estação repetida com dados divergentes'})
        else:
            identical.append({'row': number, 'site': site, 'other_row': rows[site]['row']})
        continue
    rows[site] = {'row': number, 'record': record}
    clusters[text(values[27])] += 1
    priorities[record['priority']] += 1
    if len(samples) < 5 or site in ('MGJML01', 'MGJML03', 'MGCN02', 'MGCMD01', 'MGAME01'):
        samples.append({'row': number, 'site': site, 'priority': record['priority'], 'quantity': record['quantity'], 'cluster_claro': text(values[7]), 'cluster_eqs': text(values[27]), 'base': text(values[28])})

report = {'source': str(source), 'sha256': hashlib.sha256(source.read_bytes()).hexdigest(), 'sheet': 'Tipologia', 'header_row': 5, 'data_start_row': 6, 'columns': {get_column_letter(i+1): h for i,h in enumerate(headers)}, 'source_rows': source_rows, 'unique_sites': len(rows), 'normalized_sites': normalized, 'identical_duplicates': identical, 'problems': problems, 'clusters_eqs': dict(clusters), 'priorities': dict(priorities), 'samples': samples}
(output / 'validation.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
(output / 'catalogue.json').write_text(json.dumps([r['record'] for r in rows.values()], ensure_ascii=False), encoding='utf-8')
print(json.dumps({k:report[k] for k in ('source_rows','unique_sites','identical_duplicates','problems','clusters_eqs','priorities','samples')}, ensure_ascii=True, indent=2))
values_book.close()
formula_book.close()
sys.exit(1 if problems else 0)
