#!/usr/bin/env node
// CLI for the Object Atlas layout gate. Run from the repository root.
//   node scripts/inspect-exhibit.mjs [--only <id>] [--file <draft.json>] [--verbose]
// Shares its rules with the in-page 体检 via src/audit.js. Exit code 1 only on warns.
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';

const root = process.cwd();
const option = name => {
  const index = process.argv.indexOf(name);
  return index === -1 ? null : process.argv[index + 1];
};
const only = option('--only');
const file = option('--file');
const verbose = process.argv.includes('--verbose');

const { validateRecipe } = await import(pathToFileURL(path.resolve(root, 'src/recipe.js')).href);
const { auditLayout } = await import(pathToFileURL(path.resolve(root, 'src/audit.js')).href);

const loadRecipes = async () => {
  if (file) {
    const raw = JSON.parse(await readFile(path.resolve(root, file), 'utf8'));
    const bundle = raw.format === 'object-atlas' ? raw.recipe : raw;
    return [validateRecipe(Array.isArray(bundle) ? bundle[0] : bundle)];
  }
  const { recipes } = await import(pathToFileURL(path.resolve(root, 'src/recipes.js')).href);
  return recipes.map(validateRecipe);
};

let failures = 0;
for (const recipe of await loadRecipes()) {
  if (only && recipe.id !== only) continue;
  const audit = auditLayout(recipe);
  const size = audit.bounds ? audit.bounds.getSize(new THREE.Vector3()) : null;
  const spread = Math.max(...recipe.layers.map(layer => layer.exploded[1])) - Math.min(...recipe.layers.map(layer => layer.exploded[1]));
  failures += audit.warns.length;
  console.log(`\n${recipe.id}  ${recipe.kind}/${recipe.stage}  ${recipe.layers.length} 件${size ? `  合拢 ${size.x.toFixed(2)}×${size.y.toFixed(2)}×${size.z.toFixed(2)}  拆解跨度 ${spread.toFixed(2)}` : '  (GLB 资产，无程序化布局可探)'}`);
  for (const warn of audit.warns) console.log(`  ! ${warn.text}`);
  if (verbose) for (const note of [...new Set(audit.notes.map(item => item.text))]) console.log(`  - ${note}`);
  if (!audit.warns.length) console.log(`  ok  无脱离接触、展开后互不遮挡${verbose ? '' : '（--verbose 查看 SINK/NEST 复核项）'}`);
}
console.log(`\n${failures ? `FAIL ${failures} 项` : 'PASS'}`);
process.exitCode = failures ? 1 : 0;
