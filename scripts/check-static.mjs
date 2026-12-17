import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const html = readFileSync(path.join(root, 'index.html'), 'utf8');
const references = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
  .map((match) => match[1])
  .filter((reference) => !reference.startsWith('http') && !reference.startsWith('#'))
  .map((reference) => reference.split('?')[0]);
references.push('public/folder-click.mp3');
references.push('sw.js');
const manifest = JSON.parse(readFileSync(path.join(root, 'public/manifest.webmanifest'), 'utf8'));
for (const icon of manifest.icons) {
  const iconPath = icon.src.replace(/^\//, '');
  references.push(iconPath);
  const png = readFileSync(path.join(root, iconPath));
  const dimensions = `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
  if (icon.sizes !== dimensions) throw new Error(`Dimensão incorreta do ícone: ${iconPath}`);
}

const missing = references.filter((reference) => !existsSync(path.join(root, reference)));
const forbidden = ['.env', '.env.local', '.mcp.json', '.vercel/project.json', 'server.py', 'dev-server.mjs', 'dev-data.json', 'src/main.tsx', 'supabase/schema.sql']
  .filter((file) => existsSync(path.join(root, file)));
if (missing.length || forbidden.length) {
  throw new Error(`Pacote inválido. Ausentes: ${missing.join(', ') || 'nenhum'}. Indevidos: ${forbidden.join(', ') || 'nenhum'}.`);
}
process.stdout.write(`Pacote verificado: ${references.length} referências, nenhum arquivo ausente ou indevido.\n`);
