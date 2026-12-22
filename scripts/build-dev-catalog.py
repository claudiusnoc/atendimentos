"""Gera dev-data.json: catálogo local de estações para o servidor de demonstração.

Lê somente a aba Tipologia e grava apenas código, prioridade, quantidade, base
técnica e cluster. O arquivo gerado é local (ignorado pelo Git e pela Vercel).

Uso: python -I scripts/build-dev-catalog.py "<planilha.xlsx>"
"""
import collections
import json
import re
import sys
from pathlib import Path

from openpyxl import load_workbook

HEADER_ROW = 5
# índice (base 0) -> cabeçalho esperado na linha 5
COLUMNS = {
    'site': (3, 'Estação'),
    'priority': (6, 'Nível de Prioridade'),
    'quantity': (11, 'Quantidade de Estações Que Carrega'),
    'cluster': (27, 'Cluster EQS'),
    'base': (28, 'Base Técnica'),
}


def text(value):
    if value is None:
        return ''
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    output = Path(__file__).resolve().parent.parent / 'dev-data.json'
    workbook = load_workbook(Path(sys.argv[1]), read_only=True, data_only=True)
    sheet = workbook['Tipologia']
    headers = [text(v) for v in next(sheet.iter_rows(min_row=HEADER_ROW, max_row=HEADER_ROW, values_only=True))]
    for index, header in COLUMNS.values():
        if headers[index] != header:
            sys.exit(f'Coluna divergente no índice {index}: {headers[index]!r} (esperado {header!r})')

    sites = {}
    source_rows = 0
    empty, invalid, duplicates, divergent = [], [], [], []
    for number, row in enumerate(sheet.iter_rows(min_row=HEADER_ROW + 1, values_only=True), HEADER_ROW + 1):
        if not any(value is not None for value in row):
            continue
        source_rows += 1
        record = {key: text(row[index]) if len(row) > index else '' for key, (index, _) in COLUMNS.items()}
        record['site'] = re.sub(r'\s+', '', record['site'].upper())
        code = record['site']
        if not code:
            empty.append(number)
        elif not re.fullmatch(r'[A-Z0-9_-]+', code):
            invalid.append(number)
        elif code in sites:
            duplicates.append(number)
            if sites[code] != record:
                divergent.append(number)
        else:
            sites[code] = record
    workbook.close()

    if not sites:
        sys.exit('Nenhuma estação válida na aba Tipologia; dev-data.json não foi alterado.')

    temporary = output.with_name('dev-data.json.tmp')
    temporary.write_text(
        json.dumps({'sites': [sites[code] for code in sorted(sites)]}, ensure_ascii=False, separators=(',', ':')),
        encoding='utf-8',
    )
    temporary.replace(output)

    print(json.dumps({
        'linhas_com_dados': source_rows,
        'sites_no_catalogo': len(sites),
        'codigo_vazio': empty,
        'codigo_invalido': invalid,
        'duplicados': duplicates,
        'duplicados_divergentes': divergent,
        'sem_base': sum(1 for r in sites.values() if r['base'] in ('', 'N/A')),
        'por_cluster': collections.Counter(r['cluster'] for r in sites.values()),
    }, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
