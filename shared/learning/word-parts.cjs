// Used for fresh responses and saved snapshots. Only match complete words.
// No general prefix stripping: "re-" in "recover" depends on the sense.
const reviewed = new Map([
  // https://www.merriam-webster.com/dictionary/reinforce
  // https://www.etymonline.com/word/reinforce
  ['reinforce', { kind: 'origin', parts: [
    { chunk: 're-', meaning: 'again' }, { chunk: 'inforce', meaning: 'strengthen; older enforce' },
  ] }],
  // https://www.merriam-webster.com/dictionary/monopoly
  ['monopoly', { kind: 'origin', parts: [
    { chunk: 'mono-', meaning: 'one' }, { chunk: '-poly', meaning: 'selling; Greek pōlein' },
  ] }],
  // https://www.dictionary.com/browse/approval and https://www.etymonline.com/word/approve
  ['approval', { kind: 'morphology', parts: [
    { chunk: 'approv-', meaning: 'approve; accept as good' }, { chunk: '-al', meaning: 'act or result' },
  ], origin: 'Approve comes through French from Latin approbare: ad- (to) + probare (test or prove). Approval adds -al, dropping the final e.' }],
]);

// Spelling-aligned teaching guides. These connect roots to a modern meaning,
// without claiming that English speakers assembled the word in these steps.
// https://www.ahdictionary.com/word/search.html?q=hypothetical
// https://www.etymonline.com/word/hypothetical and /word/-ical
const guide = (sense, ...parts) => ({
  kind: 'guide', parts: parts.map(([chunk, meaning]) => ({ chunk, meaning })), sense,
});
const hypothesisRoot = [['hypo-', 'under'], ['-thet-', 'put/place']];
reviewed.set('hypothetical', guide('based on a supposition', ...hypothesisRoot, ['-ical', 'relating to']));
const guides = new Map([
  ['hypothetically', guide('assuming something for discussion', ...hypothesisRoot, ['-ical', 'relating to'], ['-ly', 'in this way'])],
  ['hypothesis', guide('an idea put forward for testing', ['hypo-', 'under'], ['thesis', 'a placing or proposal'])],
  // https://www.etymonline.com/word/photosynthesis
  ['photosynthesis', guide('using light to make sugars', ['photo-', 'light'], ['synthesis', 'putting together'])],
  // https://www.ahdictionary.com/word/search.html?q=telescope
  ['telescope', guide('viewing distant objects', ['tele-', 'far'], ['-scope', 'viewing instrument'])],
]);

// Apply productive endings only to reviewed base/ending combinations.
const endings = [
  ['ful', 'full of', new Map([['care', 'attention'], ['hope', 'expectation'], ['joy', 'delight'], ['power', 'strength']])],
  ['less', 'without', new Map([['care', 'attention'], ['hope', 'expectation'], ['fear', 'fright'], ['power', 'strength']])],
  ['ness', 'state of being', new Map([['kind', 'caring'], ['dark', 'without light'], ['weak', 'lacking strength'], ['happi', 'happy']])],
];
function fallback(key) {
  if (guides.has(key)) return guides.get(key);
  for (const [ending, meaning, bases] of endings) {
    if (!key.endsWith(ending)) continue;
    const stem = key.slice(0, -ending.length);
    if (bases.has(stem)) return { kind: 'morphology', parts: [
      { chunk: stem, meaning: bases.get(stem) }, { chunk: '-' + ending, meaning },
    ] };
  }
  return null;
}

const clean = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
const hyphens = text => text.replace(/[\u2010-\u2015\u2212\ufe63\uff0d]/g, '-');
const shortEnglish = (text, length, words) => text && text.length <= length
  && text.split(' ').length <= words && /[a-z]/i.test(text) && !/\p{Script=Han}/u.test(text)
  && !/^(?:no (?:reliable |useful |clear )?(?:split|breakdown|word parts)|cannot be split)\b/i.test(text)
  && !/^(?:unknown|uncertain|unclear|n\/a|null|none)\.?$/i.test(text);

// Repair a supplied base only when one regular spelling change gives an
// exact match. Never invent a missing part or guess from a partial root.
function alignSpelling(parts, spelling, kind) {
  const chunks = parts.map(part => part.chunk.replaceAll('-', '').toLowerCase());
  if (chunks.join('') === spelling) return true;
  if (kind !== 'morphology') return false;
  for (let i = 0; i < chunks.length - 1; i++) {
    const base = chunks[i], suffix = chunks[i + 1];
    let surface;
    if (/[bcdfghjklmnpqrstvwxyz]y$/.test(base) && /^(ness|ly|er|est|ed|es)$/.test(suffix)) {
      surface = base.slice(0, -1) + 'i';
    } else if (/[a-z]{2,}e$/.test(base) && /^(able|ing|al|er|est|ation|ity)$/.test(suffix)) {
      surface = base.slice(0, -1);
    } else continue;
    if (chunks.slice(0, i).join('') + surface + chunks.slice(i + 1).join('') !== spelling) continue;
    parts[i].chunk = surface + '-';
    return true;
  }
  return false;
}

function normalize(value, key) {
  const kind = clean(value?.kind).toLowerCase();
  if (!['morphology', 'origin', 'guide', 'mnemonic'].includes(kind)
    || !Array.isArray(value.parts) || value.parts.length < (kind === 'mnemonic' ? 1 : 2) || value.parts.length > 6) return null;
  const parts = [];
  for (const part of value.parts) {
    const chunk = hyphens(clean(part?.chunk ?? part?.part)).replace(/^-\s+|\s+-$/g, '-');
    const meaning = clean(part?.meaning ?? part?.gloss);
    const whole = kind === 'mnemonic' && value.parts.length === 1;
    if (chunk.length > 24 || !/^-?[a-z]+-?$/i.test(chunk)
      || !shortEnglish(meaning, whole ? 100 : 60, whole ? 14 : 8)) return null;
    parts.push({ chunk, meaning });
  }
  if (!alignSpelling(parts, key.replaceAll('-', ''), kind)) return null;

  // An empty/oversized optional note must not discard valid chunks.
  const result = { kind, parts };
  const sense = clean(value.sense);
  const origin = clean(value.origin);
  if (shortEnglish(sense, 100, 14)) result.sense = sense;
  if ((kind === 'morphology' || kind === 'origin') && shortEnglish(origin, 240, 50)) result.origin = origin;
  return result;
}

// A mnemonic is a teaching device even when a provider calls it an origin.
// The historical n came from the preceding article in Middle English.
function nonceAid(definition) {
  if (/\b(occasion|coined|invented word|time being)\b/i.test(definition)) {
    return { kind: 'mnemonic', parts: [{ chunk: 'nonce', meaning: 'just for this occasion' }] };
  }
  return { kind: 'mnemonic', parts: [
    { chunk: 'N', meaning: 'number' }, { chunk: 'once', meaning: 'one time' },
  ], sense: 'a value used only once' };
}

// Old snapshots may lack structured parts. Use the lesson's own visual
// example without modifying the saved lesson or requesting another image.
function displayWordParts(lesson) {
  if (lesson.kind !== 'word') return null;
  if (lesson.wordParts || !lesson.scene) return lesson.wordParts;
  const cues = [lesson.scene, lesson.examples?.[0], lesson.simple].map(clean);
  const cue = cues.find(text => shortEnglish(text, 100, 16))
    || clean(lesson.simple).split(' ').slice(0, 14).join(' ').slice(0, 100) + '…';
  return { kind: 'mnemonic', parts: [{ chunk: lesson.headword, meaning: cue }] };
}

function readWordParts(value, headword, definition = '') {
  const key = hyphens(clean(headword)).toLowerCase();
  if (!/^[a-z]+(?:-[a-z]+)*$/.test(key)) return null;
  if (key === 'nonce') return nonceAid(clean(definition));
  const known = reviewed.get(key);
  if (known) return normalize(known, key);
  let candidate = normalize(value, key);
  // Preserve an explicit, usable mnemonic even if the split itself is malformed.
  if (!candidate && clean(value?.kind).toLowerCase() === 'mnemonic') {
    candidate = normalize({ kind: 'mnemonic', parts: [{ chunk: key, meaning: value.sense }] }, key);
  }
  if (key === 'resign' && /\b(quit|leave|step down|give up)\b/i.test(clean(definition))
    && candidate?.parts.length > 1) return null;
  const local = fallback(key);
  if (!candidate || candidate.kind === 'mnemonic' || (local?.kind === 'guide' && !candidate.sense)) {
    return normalize(local, key) ?? candidate;
  }
  return candidate;
}

module.exports = { readWordParts, displayWordParts };
