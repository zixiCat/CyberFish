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
    || !Array.isArray(value.parts) || value.parts.length < 2 || value.parts.length > 6) return null;
  const parts = [];
  for (const part of value.parts) {
    const chunk = hyphens(clean(part?.chunk ?? part?.part)).replace(/^-\s+|\s+-$/g, '-');
    const meaning = clean(part?.meaning ?? part?.gloss);
    if (chunk.length > 24 || !/^-?[a-z]+-?$/i.test(chunk) || !shortEnglish(meaning, 60, 8)) return null;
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

function readWordParts(value, headword) {
  const key = hyphens(clean(headword)).toLowerCase();
  if (!/^[a-z]+(?:-[a-z]+)*$/.test(key)) return null;
  const known = reviewed.get(key);
  if (known) return normalize(known, key);
  const candidate = normalize(value, key);
  const local = fallback(key);
  if (!candidate || candidate.kind === 'mnemonic' || (local?.kind === 'guide' && !candidate.sense)) {
    return normalize(local, key) ?? candidate;
  }
  return candidate;
}

module.exports = { readWordParts };
