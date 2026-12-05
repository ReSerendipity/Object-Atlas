import { build } from 'esbuild';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
// npm run build 的工作目录是仓库根；直接执行本脚本时也先回到仓库根，保证 esbuild 与文件输入路径稳定。
const root = fileURLToPath(new URL('..', import.meta.url));
process.chdir(root);
const result = await build({ absWorkingDir: root, entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', write: false, outdir: 'dist', legalComments: 'inline', target: ['es2022'] });
let html = await readFile('index.html', 'utf8');
const js = result.outputFiles.find(file => file.path.endsWith('.js')).text.replaceAll('</script', '<\\/script');
const css = result.outputFiles.find(file => file.path.endsWith('.css'))?.text ?? '';
const dracoDecoder = await readFile('node_modules/three/examples/jsm/libs/draco/gltf/draco_decoder.js', 'utf8');
const dracoScript = `<script>globalThis.__ATLAS_DRACO_DECODER__=${JSON.stringify(dracoDecoder).replace(/<\/script/gi, '<\\/script')};</script>`;
const basisJs = await readFile('node_modules/three/examples/jsm/libs/basis/basis_transcoder.js', 'utf8');
const basisWasm = await readFile('node_modules/three/examples/jsm/libs/basis/basis_transcoder.wasm');
const basisScript = `<script>globalThis.__ATLAS_BASIS_JS__=${JSON.stringify(basisJs).replace(/<\/script/gi, '<\\/script')};globalThis.__ATLAS_BASIS_WASM__=${JSON.stringify(basisWasm.toString('base64'))};</script>`;
html = html.replace('<!-- APP_STYLE -->', () => `<style>${css}</style>`).replace('<!-- APP_SCRIPT -->', () => `${dracoScript}${basisScript}<script>${js}</script>`);
await mkdir('dist', { recursive: true });
await writeFile('dist/index.html', html);
console.log(`Built dist/index.html · ${(Buffer.byteLength(html) / 1024).toFixed(0)} KB · self-contained`);
