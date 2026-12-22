// Gera as imagens das pastas (e a faixa atrás da folha) com o mesmo desenho do componente GlassFolder.
// Rodar só quando a arte mudar: node scripts/generate-folder-art.mjs  (precisa de Python com Pillow).
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const out = join(root, "public", "folder-art");
const work = await mkdtemp(join(tmpdir(), "folder-art-"));
const bundle = join(work, "art.mjs");
await build({
  stdin: { contents: 'export { createArtJob, ART_PRESETS } from "./components/ui/glass-folder-cards"', resolveDir: root, loader: "ts" },
  bundle: true, format: "esm", platform: "node", outfile: bundle, tsconfig: join(root, "tsconfig.json"), jsx: "automatic", logLevel: "error",
  banner: { js: 'import{createRequire}from"node:module";const require=createRequire(' + JSON.stringify(pathToFileURL(join(root, "package.json")).href) + ");" },
});
const { createArtJob, ART_PRESETS } = await import(pathToFileURL(bundle).href);

const marble = { style: "marble", colors: ["#0b1a24", "#134e5e", "#287d8a", "#263159", "#c87d28", "#e8a849", "#f9e3b4"], scale: 0.72, warp: 3.1, angle: 0.45, gloss: 0.48, veins: 0.45 };
const regions = [
  ["bh", ART_PRESETS.aurora, 3],
  ["metro", ART_PRESETS.ember, 11],
  ["oeste", ART_PRESETS.dusk, 19],
  ["norte-leste", marble, 29],
  ["sul", ART_PRESETS.glacier, 37],
  ["zona-da-mata", ART_PRESETS.verdant, 43],
];
const jobs = [];
for (const [name, recipe, seed] of regions) {
  for (const [suffix, w, h] of [["", 546, 444], ["-faixa", 1440, 200]]) {
    const job = createArtJob(w, h, recipe, seed);
    while (!job.step(64));
    const raw = join(work, `${name}${suffix}.rgba`);
    await writeFile(raw, job.pixels);
    jobs.push([raw, w, h, join(out, `${name}${suffix}.webp`)]);
  }
}
await mkdir(out, { recursive: true });
execFileSync("python", ["-I", "-c",
  "import sys,json\nfrom PIL import Image\nfor raw,w,h,dst in json.loads(sys.argv[1]):\n    Image.frombytes('RGBA',(w,h),open(raw,'rb').read()).convert('RGB').save(dst,'WEBP',quality=80,method=6)",
  JSON.stringify(jobs)]);
await rm(work, { recursive: true, force: true });
console.log(`${jobs.length} imagens em public/folder-art`);
