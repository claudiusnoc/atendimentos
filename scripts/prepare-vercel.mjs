import { cp, mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'dist');
if (output !== path.resolve(root, 'dist') || !output.startsWith(`${root}${path.sep}`)) {
  throw new Error('Diretório de saída inválido.');
}

const files = [
  'index.html', 'sw.js',
  'styles.css', 'refinements.css', 'sync.css', 'report-layout.css',
  'weather-widget.css', 'mobile-report.css', 'theme.css',
  'app.js', 'cloud-sync.js', 'table-layout.js', 'cell-options.js',
  'report-dashboard.js', 'table-order.js', 'weather-data.js',
  'weather-widget.js', 'mobile-report.js', 'theme-mode.js',
  'supabase-config.js',
  'eqs_engenharia_logo.jpg', 'site-critico-icon.png',
  'em-deslocamento-icon.png', 'gmg-acoplado-icon-side.png',
];

await rm(output, { recursive: true, force: true });
await mkdir(output);
for (const file of files) {
  const source = path.join(root, file);
  if (!(await stat(source)).isFile()) throw new Error(`Arquivo ausente: ${file}`);
  await cp(source, path.join(output, file));
}
await cp(path.join(root, 'public'), path.join(output, 'public'), { recursive: true });
process.stdout.write(`Pacote estático pronto em ${output}\n`);
