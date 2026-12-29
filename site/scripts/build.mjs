import { existsSync, mkdirSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const read = file => readFileSync(file, 'utf8').replaceAll('\r', '');
const { version } = JSON.parse(read('package.json'));
if (!version) throw new Error('Build from the CyberFish root with npm run site:build');
const release = 'CyberFish v' + version;
const assets = JSON.parse(read('worker/assets.json'));
const petAssets = {
  'idle-idle-breathing.webm': 'video/webm',
  'sleep-fall-asleep.webm': 'video/webm',
  'sleep-sleep.webm': 'video/webm',
  'sleep-wake-up.webm': 'video/webm',
  'poster.png': 'image/png',
  'NOTICE.md': 'text/plain; charset=utf-8',
};
for (const [name, type] of Object.entries(petAssets)) {
  assets['/assets/pets/bigfish/' + name] = { type, body: readFileSync('client/bigfish/' + name, 'base64') };
}
const get = path => Buffer.from(assets[path].body, 'base64').toString();
const put = (path, text) => { assets[path].body = Buffer.from(text).toString('base64'); };
const hash = text => createHash('sha256').update(text).digest('hex').slice(0, 20);

// Reuse the exact React, Ant Design, sse.js and feature modules from the original Site.
const grammar = read('worker/parts-of-speech.cjs').replace(/^module.exports = .*$/m, '');
const shared = grammar + '\n' + ['word-parts','verb-forms','result'].map(name => read('worker/' + name + '.js')).join('\n');
const webModules = ['web-providers','web-operations','image-settings','gif-format','memory-image'].map(name =>
  read('worker/' + name + '.mjs').replace(/^import .*$/gm, '').replace(/^export /gm, '')).join('\n');
const responseHelpers = read('worker/responses.cjs').replace(/^module.exports = .*$/m, '');
const backend = responseHelpers + '\n' + webModules + '\n' + ['gif-loop','lesson-preview','prompt','connection','provider','learning','images','speech','hosted','index'].map(name => read('worker/' + name + '.js')).join('\n');
const styles = '\n' + read('client/workspace.css') + '\n' + read('client/learning.css');
const workspace = `
const React=r,h=r.createElement,useSetState=Ms,Button=oh,Input=rh,Modal=lI,Checkbox=kO,SSE=ZC,
  useCapabilities=q$,useSettings=cl,SubmitTextArea=wE,BookIcon=Jk,VoiceButton=Y$,messageApi=_$,icon=dh,useTheme=mN,SettingsTrigger=bN,ThemeToggle=yN;
${shared}
${read('worker/image-settings.mjs').replace(/^export /gm, '')}
${read('client/quick-access.js').replace(/^export /gm, '')}
${read('client/speech.js').replace(/^export /gm, '')}
${['workspace','fish-girl','commands','settings','memory-gif','copy-highlight','learning'].map(name => read('client/' + name + '.js')).join('\n')}
return Workspace;`;
// The fingerprint identifies a particular deployment in build logs only.
const webBuild = hash(JSON.stringify([release, assets, workspace, styles, backend])).slice(0, 8);
let index = get('/index.html');
let sw = get('/sw.js');
const petPaths = Object.keys(petAssets).map(name => '/assets/pets/bigfish/' + name);
sw = sw.replace('SHELL=[', 'SHELL=[' + petPaths.map(path => JSON.stringify(path)).join(',') + ',');
for (const ext of ['js', 'css']) {
  const path = Object.keys(assets).find(name => name.startsWith('/main.') && name.endsWith('.' + ext));
  let text = get(path);
  if (ext === 'js') {
    if (!text.includes('/* CYBERFISH_WORKSPACE */')) throw new Error('Missing React adapter');
    const start = text.indexOf('function Q$({result:');
    const end = text.indexOf('const J$=dh("monitor"', start);
    if (start < 0 || end <= start) throw new Error('Missing Learning adapter');
    text = (text.slice(0, start) + text.slice(end))
      .replace('"data-web":vk', '"data-layout":"workspace"')
      .replace('/* CYBERFISH_WORKSPACE */', () => `const bL=(()=>{const webBuild="${webBuild}";const release=${JSON.stringify(release)};${workspace}})();`);
    if (/cyberfish-practice-v1|Memory note|Practice notebook|Saved practice items/.test(text))
      throw new Error('Retired editor found in shell');
  } else text += styles;
  const next = '/main.' + hash(text) + '.' + ext;
  assets[next] = assets[path];
  delete assets[path];
  put(next, text);
  index = index.replace(path.slice(1), next.slice(1));
  sw = sw.replace(path, next);
}
put('/index.html', index);
put('/sw.js', sw.replace(/cyberfish-shell-[a-f0-9]+/, 'cyberfish-shell-' + hash(index)));
mkdirSync('dist/server', { recursive: true });
const compiled = shared + '\n' + backend.replace('/* ASSETS */ {}', () => JSON.stringify(assets));
// Keep the injectable test factory outside the deployment entry point.
mkdirSync('.sites-runtime', { recursive: true });
writeFileSync('.sites-runtime/fixture.mjs', compiled);
writeFileSync('dist/server/index.js', compiled.replace('export const createWorker =', 'const createWorker ='));
if (existsSync('.openai/hosting.json')) {
  mkdirSync('dist/.openai', { recursive: true });
  copyFileSync('.openai/hosting.json', 'dist/.openai/hosting.json');
}
console.log('Web build ' + webBuild);
