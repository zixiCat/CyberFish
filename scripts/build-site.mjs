// Assemble the standalone Worker from the same sources and release as desktop.
// The Sites checkout supplies its own hosting identity and storage bindings.
import { buildSync } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const [checkout, projectId, ...extra] = process.argv.slice(2);
const target = checkout ? resolve(checkout) : join(root, 'tmp/site');
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const read = path => readFileSync(join(root, path), 'utf8').replaceAll('\r', '');
const version = JSON.parse(read('package.json')).version;
if (extra.length || Boolean(checkout) !== Boolean(projectId)) throw Error('Expected a Sites checkout and its project ID');
if (checkout) {
  const manifest = JSON.parse(readFileSync(join(target, '.openai/hosting.json'), 'utf8'));
  if (manifest.project_id !== projectId || manifest.static || manifest.r2 !== 'SETTINGS' ||
      git(target, 'rev-parse', '--show-prefix') || git(target, 'status', '--porcelain')) {
    throw Error('Expected the clean, verified CyberFish Worker checkout');
  }
}

const files = new Map();
for (const path of git(root, 'ls-files', '-z', '--', 'site/').split('\0').filter(Boolean)) {
  if (!/^site\/(client\/|worker\/|scripts\/|README\.md$|package\.json$|\.gitignore$|\.gitattributes$)/.test(path)) {
    throw Error('Unexpected Site source: ' + path);
  }
  files.set(path.slice('site/'.length), read(path));
}
// Bundle the same Motion controller and selection geometry into the standalone client.
const highlight = buildSync({
  entryPoints: [join(root, 'apps/web/src/app/features/learn/copy-highlight.ts')],
  format: 'iife', globalName: 'copyHighlight', bundle: true, minify: true, write: false,
});
files.set('client/copy-highlight.js', highlight.outputFiles[0].text);
const pkg = JSON.parse(files.get('package.json'));
files.set('package.json', JSON.stringify({ ...pkg, version }, null, 2) + '\n');
for (const name of ['poster.png', 'idle-idle-breathing.webm', 'sleep-fall-asleep.webm', 'sleep-sleep.webm', 'sleep-wake-up.webm']) {
  files.set('client/bigfish/' + name, readFileSync(join(root, 'apps/web/src/assets/pets/bigfish', name)));
}
for (const name of ['gif-format', 'image-settings', 'web-operations', 'web-providers', 'memory-image']) {
  files.set('worker/' + name + '.mjs', read('apps/web-service/' + name + '.mjs')
    .replace('../../shared/learning/responses.cjs', './responses.cjs'));
}
for (const name of ['parts-of-speech', 'responses']) {
  files.set('worker/' + name + '.cjs', read('shared/learning/' + name + '.cjs'));
}
for (const name of ['gif-loop', 'lesson-preview', 'word-parts', 'verb-forms']) {
  // These helpers are concatenated into the Worker and browser bundle.
  const code = read('shared/learning/' + name + '.cjs')
    .replace(/^const .* = require\(.*$/gm, '').replace(/^module.exports = .*$/gm, '')
    .replace(/^\s*\/\/ https?:\/\/.*$/gm, '');
  files.set('worker/' + name + '.js', code.trim() + '\n');
}
files.set('worker/prompt.js', 'const learningInstructions = ' + JSON.stringify(read('apps/web-service/learning.txt').trim()) + ';\n');

if (checkout) {
  for (const path of git(target, 'ls-files', '-z').split('\0').filter(Boolean)) {
    if (!files.has(path) && path !== '.openai/hosting.json') throw Error('Review unmatched deployment file: ' + path);
  }
}
for (const [path, contents] of files) {
  const dest = join(target, path);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, contents);
}
if (!checkout) execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: target, stdio: 'inherit' });
