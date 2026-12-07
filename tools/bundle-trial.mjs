// Build a single-file trial build of FINAL WHISTLE for the user to open in a browser:
// inlines game/index.html + every ES module under game/src into one HTML file.
// Only for local playtesting — the submitted entry keeps the split sources under game/.
// Usage: node tools/bundle-trial.mjs [out-path]
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outPath = process.argv[2] ?? join(root, 'final-whistle-trial.html');

const entry = join(root, 'game', 'src', 'main.js');
const modules = new Map(); // abs path -> source

function load(abs) {
  if (modules.has(abs)) return;
  const src = readFileSync(abs, 'utf8');
  modules.set(abs, src);
  for (const m of src.matchAll(/from\s+['"](\.\/[^'"]+)['"]/g)) {
    load(resolve(dirname(abs), m[1]));
  }
}
load(entry);

// Topological order: dependencies first (DFS post-order from main.js).
const ordered = [];
const seen = new Set();
function visit(abs) {
  if (seen.has(abs)) return;
  seen.add(abs);
  for (const m of modules.get(abs).matchAll(/from\s+['"](\.\/[^'"]+)['"]/g)) {
    visit(resolve(dirname(abs), m[1]));
  }
  ordered.push(abs);
}
visit(entry);

const defined = new Map(); // exported/top-level name -> file (collision check)
const parts = [];
for (const abs of ordered) {
  let src = modules.get(abs);
  src = src.replace(/^import\s+[^;]+;\s*$/gm, '');
  src = src.replace(/^export\s+(?=const|let|var|function|class)/gm, '');
  src = src.replace(/^export\s*\{[^}]*\};?\s*$/gm, '');
  for (const m of src.matchAll(/^(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/gm)) {
    const prev = defined.get(m[1]);
    if (prev && prev !== abs) {
      throw new Error(`top-level name collision: ${m[1]} in ${prev} and ${abs}`);
    }
    defined.set(m[1], abs);
  }
  parts.push(`\n// ---- ${abs.slice(root.length + 1)} ----\n${src}`);
}

const html = readFileSync(join(root, 'game', 'index.html'), 'utf8');
const bundled = html.replace(
  '<script type="module" src="./src/main.js"></script>',
  `<script type="module">\n${parts.join('\n')}\n</script>`,
);
if (bundled === html) throw new Error('entry script tag not found in index.html');
writeFileSync(outPath, bundled);
console.log(`wrote ${outPath} (${bundled.length} bytes, ${ordered.length} modules inlined)`);
