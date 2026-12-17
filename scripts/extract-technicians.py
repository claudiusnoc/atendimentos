"""Build regional first-name presets solely from the supplied Tipologia sheet."""
import collections
import hashlib
import json
import re
from pathlib import Path
import sys
import unicodedata
from openpyxl import load_workbook

source = Path(sys.argv[1])
root = Path(__file__).resolve().parent.parent
workbook = load_workbook(source, read_only=True, data_only=True)
sheet = workbook['Tipologia']
columns = {30: 'Técnico Energia I', 31: 'Técnico Energia II', 33: 'Técnico Climatização', 34: 'Técnico GMG'}
assert sheet['AB5'].value == 'Cluster EQS'
assert sheet['AC5'].value == 'Base Técnica'
for index, header in columns.items():
    assert sheet.cell(5, index + 1).value == header

def token(value):
    return ''.join(c for c in unicodedata.normalize('NFD', value.upper()) if c.isalnum())

ignored = {'N/A', 'ACIONAR QMC', 'ACIONAR SUPERVISÃO', 'AGUARDANDO ATUALIZAÇÃO', ''}
names = {region: {} for region in ('BH', 'METRO')}
bases = {region: collections.defaultdict(set) for region in names}
provenance = []
site_bases = {}
for row_number, row in enumerate(sheet.iter_rows(min_row=6, values_only=True), 6):
    site = re.sub(r'\s+', '', str(row[3] or '').upper())
    site_base = str(row[28] or '').strip().upper()
    if site and site_base and site_base != 'N/A':
        site_bases[site] = site_base
    region = {'BH': 'BH', 'METROPOLITANO': 'METRO'}.get(str(row[27]).strip().upper())
    if not region:
        continue
    for index in columns:
        full_name = str(row[index] or '').strip()
        if full_name.upper() in ignored:
            continue
        first = full_name.split()[0].upper()
        key = token(first)
        names[region].setdefault(key, first)
        base = str(row[28] or '').strip().upper()
        if base and base != 'N/A':
            bases[region][key].add(base)
        provenance.append({'row': row_number, 'column': columns[index], 'region': region, 'full_name': full_name, 'first_name': names[region][key]})

presets = {region: {'technicians': sorted(names[region].values(), key=token), 'technicianBases': {key: next(iter(values)) for key, values in bases[region].items() if len(values) == 1}} for region in names}
assert all(presets[region]['technicians'] for region in presets)
(root / 'public' / 'technician-presets.js').write_text('// Generated from Tipologia: Cluster EQS (AB), Base Técnica (AC), Energia I (AE), Energia II (AF), Climatização (AH), GMG (AI).\nwindow.ATENDIMENTOS_TECHNICIANS = ' + json.dumps(presets, ensure_ascii=False, indent=2) + ';\nwindow.ATENDIMENTOS_SITE_BASES = ' + json.dumps(site_bases, ensure_ascii=False, indent=2) + ';\n', encoding='utf-8')
audit = root / 'work' / 'tipologia-import' / 'technicians-source.json'
audit.parent.mkdir(parents=True, exist_ok=True)
audit.write_text(json.dumps({'source_sha256': hashlib.sha256(source.read_bytes()).hexdigest(), 'presets': presets, 'provenance': provenance}, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps({region: data['technicians'] for region, data in presets.items()}, ensure_ascii=True, indent=2))
workbook.close()
