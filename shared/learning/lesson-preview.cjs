const { readPartsOfSpeech } = require('./parts-of-speech.cjs');
const { readMnemonic } = require('./word-parts.cjs');
const { readVerbForms } = require('./verb-forms.cjs');

// Accept cumulative provider text. Scan each new character once, keeping only
// completed top-level properties and the current display string/list. Never
// repair or reuse this projection as the authoritative final lesson.
function createLessonPreview(input, publish, secrets = []) {
  let offset = 0, depth = 0, start = 0, quoted = false, escape = false, previous = '', previousScene = '';
  const fields = Object.create(null);
  const keys = secrets.filter(Boolean);
  const english = value => typeof value === 'string' && value.length <= 4000 &&
    !/\p{Script=Han}/u.test(value) ? value.trim().replace(/[\uD800-\uDBFF]$/, '') : '';
  const list = (value, limit) => Array.isArray(value) ? value.slice(0, limit).map(english).filter(Boolean) : [];

  return output => {
    if (output.length > 100000) throw new Error('Learning response too long.');
    for (; offset < output.length; offset++) {
      const c = output[offset];
      if (quoted) {
        if (escape) escape = false;
        else if (c === '\\') escape = true;
        else if (c === '"') quoted = false;
        continue;
      }
      if (depth === 1 && (c === ',' || c === '}')) {
        try { Object.assign(fields, JSON.parse('{' + output.slice(start, offset) + '}')); }
        catch { offset = Infinity; return; }
        start = offset + 1;
      }
      if (c === '"') quoted = true;
      if (c === '{' || c === '[') {
        if (++depth === 1) start = offset + 1;
      } else if (c === '}' || c === ']') depth--;
    }

    const current = output.slice(start).trimStart();
    const live = { ...fields };
    // Only finish an open string or a flat list of strings for display.
    // Incomplete escapes, property names and nested objects wait for more data.
    if (depth && depth <= 2 && /^"(kind|headword|ipa|correction|suggestion|casual|similar|simple|explanation|examples)"\s*:/.test(current)) {
      try {
        const suffix = (quoted ? '"' : '') + (depth === 2 ? ']' : '');
        Object.assign(live, JSON.parse('{' + current + suffix + '}'));
      } catch { return; }
    }
    const { kind } = live;
    const headword = english(live.headword);
    if (!headword || !['word', 'phrase', 'sentence', 'interpretation'].includes(kind)) return;
    const word = kind === 'word';
    const correction = english(live.correction);
    const preview = {
      // Wait for the complete property so a partial label cannot change meaning.
      partsOfSpeech: readPartsOfSpeech(kind, fields.partsOfSpeech),
      verbForms: readVerbForms(kind, fields.partsOfSpeech, fields.verbForms),
      kind, headword, ipa: word ? english(live.ipa) || null : null,
      correction: live.correction === null || correction.toLowerCase() === input.toLowerCase() ? null : correction,
      suggestion: english(live.suggestion), casual: english(live.casual),
      similar: list(live.similar, 5), simple: english(live.simple), explanation: english(live.explanation),
      // Never stream a partial cue or an unfinished breakdown.
      mnemonic: !depth || ['mnemonic', 'wordParts', 'etymology'].some(key => Object.hasOwn(fields, key))
        ? readMnemonic(fields) : null,
      examples: word || kind === 'phrase' ? list(live.examples, 4) : [],
    };
    const snapshot = JSON.stringify(preview);
    const scene = readMemoryScene(fields, keys);
    const sceneKey = JSON.stringify(scene) || '';
    if ((snapshot === previous && sceneKey === previousScene) || /\p{Script=Han}/u.test(snapshot)) return;
    // Withhold even a split credential echoed at the end of a growing field.
    const growing = quoted && live[current.split('"')[1]];
    const tail = Array.isArray(growing) ? growing.at(-1) : growing;
    for (const key of keys) {
      if (snapshot.includes(key)) return;
      if (typeof tail !== 'string') continue;
      for (let i = Math.max(0, tail.length - key.length + 1); i < tail.length; i++) {
        if (tail[i] === key[0] && key.startsWith(tail.slice(i))) return;
      }
    }
    // Only committed top-level fields can authorize an image. Display strings
    // above may still be growing, so they must never select a meaning or scene.
    previousScene = sceneKey;
    previous = snapshot;
    publish(snapshot, scene);
  };
}

function readMemoryScene(fields, secrets = []) {
  if (!fields || !['word', 'phrase'].includes(fields.kind)) return;
  const names = ['headword', 'simple', 'scene'];
  if (!names.every(name => typeof fields[name] === 'string' && fields[name].trim() && fields[name].length <= 4000)) return;
  const scene = Object.fromEntries(['kind', ...names].map(name => [name, fields[name]]));
  const text = JSON.stringify(scene);
  if (/\p{Script=Han}/u.test(text) || secrets.some(key => key && text.includes(key))) return;
  return scene;
}

function sameMemoryScene(a, b) {
  return !!a && !!b && ['kind', 'headword', 'simple', 'scene'].every(key => a[key] === b[key]);
}

module.exports = { createLessonPreview, readMemoryScene, sameMemoryScene };
