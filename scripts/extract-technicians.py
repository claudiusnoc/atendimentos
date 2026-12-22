"""Build regional technician presets solely from the supplied Tipologia sheet."""
import collections
import hashlib
import json
import re
import sys
import unicodedata
from pathlib import Path
from openpyxl import load_workbook

REGION_ORDER = ('BH', 'METRO', 'OESTE', 'NORTE/LESTE', 'SUL', 'ZONA DA MATA')
CLUSTER_TO_REGION = {
    'BH': 'BH',
    'METROPOLITANO': 'METRO',
    'OESTE': 'OESTE',
    'NORTE': 'NORTE/LESTE',
    'LESTE': 'NORTE/LESTE',
    'SUL': 'SUL',
    'ZONA DA MATA': 'ZONA DA MATA',
}
COLUMNS = {
    30: 'Técnico Energia I',
    31: 'Técnico Energia II',
    32: 'Técnico Energia III',
    33: 'Técnico Climatização',
    34: 'Técnico GMG',
}
CONNECTORS = {'DE', 'DA', 'DO', 'DOS', 'DAS', 'DI', 'DEL', 'D', 'E'}
PLACEHOLDER_EXACT = {'', '-', '—', '–', 'N/A', 'NA'}
PLACEHOLDER_SUBSTRINGS = ('ACIONAR', 'AGUARDANDO', 'ESCALON', 'SUPERVIS', 'QMC')


def strip_accents(value):
    return ''.join(c for c in unicodedata.normalize('NFD', str(value or '')) if unicodedata.category(c) != 'Mn')


def token(value):
    return re.sub(r'[^A-Z0-9]', '', strip_accents(value).upper())


def accent_score(value):
    return sum(1 for ch in str(value or '') if ord(ch) > 127)


def is_placeholder(value):
    norm = re.sub(r'\s+', ' ', strip_accents(value).upper()).strip()
    if norm in PLACEHOLDER_EXACT:
        return True
    return any(sub in norm for sub in PLACEHOLDER_SUBSTRINGS)


def format_technician_name(part):
    if is_placeholder(part):
        return ''
    raw_words = [w.strip('.,;:-_()[]').upper() for w in re.split(r'\s+', str(part or '').strip())]
    words = [w for w in raw_words if w]
    if not words:
        return ''
    if len(words) == 1:
        return words[0] if len(token(words[0])) > 1 else ''
    second_norm = strip_accents(words[1]).upper()
    if second_norm in CONNECTORS and len(words) >= 3:
        selected = words[:3]
    else:
        selected = words[:2]
    if len(token(selected[0])) <= 1:
        return ''
    formatted = ' '.join(selected)
    return formatted if len(token(formatted)) > 1 else ''


def extract_cell_names(raw_value):
    if is_placeholder(raw_value):
        return []
    extracted = []
    for piece in re.split(r'[|;/]+', str(raw_value or '').strip()):
        formatted = format_technician_name(piece)
        if formatted:
            extracted.append(formatted)
    return extracted


def pick_preferred_spelling(current, candidate):
    if not current:
        return candidate
    if (accent_score(candidate), len(candidate)) > (accent_score(current), len(current)):
        return candidate
    return current


def main():
    source = Path(sys.argv[1])
    root = Path(__file__).resolve().parent.parent
    workbook = load_workbook(source, read_only=True, data_only=True)
    sheet = workbook['Tipologia']
    assert sheet['AB5'].value == 'Cluster EQS'
    assert sheet['AC5'].value == 'Base Técnica'
    for index, header in COLUMNS.items():
        assert sheet.cell(5, index + 1).value == header, f'Coluna divergente no índice {index}: {sheet.cell(5, index + 1).value!r}'

    names = {region: {} for region in REGION_ORDER}
    bases = {region: collections.defaultdict(set) for region in REGION_ORDER}
    provenance = []
    site_bases = {}

    for row_number, row in enumerate(sheet.iter_rows(min_row=6, values_only=True), 6):
        if not any(v is not None for v in row):
            continue
        site = re.sub(r'\s+', '', str(row[3] or '').upper())
        site_base = str(row[28] or '').strip().upper()
        if site and site_base and not is_placeholder(site_base):
            site_bases[site] = site_base
        cluster_raw = str(row[27] or '').strip().upper()
        region = CLUSTER_TO_REGION.get(cluster_raw)
        if not region:
            continue
        for index, col_name in COLUMNS.items():
            raw_cell = str(row[index] or '').strip() if len(row) > index else ''
            for formatted in extract_cell_names(raw_cell):
                key = token(formatted)
                if not key or len(key) <= 1:
                    continue
                names[region][key] = pick_preferred_spelling(names[region].get(key), formatted)
                if site_base and not is_placeholder(site_base):
                    bases[region][key].add(site_base)
                provenance.append({
                    'row': row_number,
                    'column': col_name,
                    'cluster_eqs': cluster_raw,
                    'region': region,
                    'raw_value': raw_cell,
                    'formatted_name': names[region][key],
                })

    # Absorb single-word names into matching multi-word names within the same region
    for region in REGION_ORDER:
        multi_by_first = collections.defaultdict(list)
        for key, label in names[region].items():
            if ' ' in label:
                first_tok = token(label.split()[0])
                multi_by_first[first_tok].append(key)
        for key, label in list(names[region].items()):
            if ' ' in label:
                continue
            matches = multi_by_first.get(token(label), [])
            if matches:
                if len(matches) == 1:
                    bases[region][matches[0]].update(bases[region].get(key, set()))
                del names[region][key]
                bases[region].pop(key, None)

    presets = {
        region: {
            'technicians': sorted(names[region].values(), key=token),
            'technicianBases': {
                key: next(iter(values))
                for key, values in sorted(bases[region].items())
                if len(values) == 1
            },
        }
        for region in REGION_ORDER
    }
    assert all(presets[region]['technicians'] for region in REGION_ORDER)

    (root / 'public' / 'technician-presets.js').write_text(
        '// Generated from Tipologia: Cluster EQS (AB), Base Técnica (AC), Energia I (AE), Energia II (AF), Energia III (AG), Climatização (AH), GMG (AI).\n'
        'window.ATENDIMENTOS_TECHNICIANS = ' + json.dumps(presets, ensure_ascii=False, indent=2) + ';\n'
        'window.ATENDIMENTOS_SITE_BASES = ' + json.dumps(dict(sorted(site_bases.items())), ensure_ascii=False, indent=2) + ';\n',
        encoding='utf-8',
    )
    audit = root / 'work' / 'tipologia-import' / 'technicians-source.json'
    audit.parent.mkdir(parents=True, exist_ok=True)
    audit.write_text(
        json.dumps(
            {
                'source_sha256': hashlib.sha256(source.read_bytes()).hexdigest(),
                'presets': presets,
                'provenance': provenance,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding='utf-8',
    )
    print(json.dumps({region: data['technicians'] for region, data in presets.items()}, ensure_ascii=False, indent=2))
    workbook.close()


if __name__ == '__main__':
    main()
