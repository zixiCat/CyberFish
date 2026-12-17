// Kept identical in the Site's worker/parts-of-speech.cjs. Only the provider
// knows which uses the lesson teaches. Never infer them from the spelling.
const wordClasses = {
  'n.': 'noun', 'v.': 'verb', 'vt.': 'transitive verb', 'vi.': 'intransitive verb',
  'adj.': 'adjective', 'adv.': 'adverb', 'prep.': 'preposition', 'pron.': 'pronoun',
  'conj.': 'conjunction', 'det.': 'determiner', 'interj.': 'interjection',
  'aux.': 'auxiliary verb', 'modal': 'modal verb', 'art.': 'article', 'num.': 'numeral',
  'part.': 'particle', 'pref.': 'prefix', 'suff.': 'suffix', 'comb. form': 'combining form',
};
const phraseClasses = {
  'phr. v.': 'phrasal verb', 'v. phr.': 'verb phrase', 'n. phr.': 'noun phrase',
  'adj. phr.': 'adjective phrase', 'adv. phr.': 'adverb phrase', 'prep. phr.': 'prepositional phrase',
};
const partNames = { ...wordClasses, ...phraseClasses };
const partKey = text => text.toLowerCase().trim().replace(/\./g, '').replace(/[ _-]+/g, ' ');
const partAliases = new Map([
  ['transitive', 'vt.'], ['intransitive', 'vi.'], ['v t', 'vt.'], ['v i', 'vi.'],
  ['verb transitive', 'vt.'], ['verb intransitive', 'vi.'], ['auxiliary', 'aux.'],
  ['aux v', 'aux.'], ['phrasal v', 'phr. v.'], ['phr v', 'phr. v.'],
  ['adverbial phrase', 'adv. phr.'], ['adjectival phrase', 'adj. phr.'],
]);
for (const [label, name] of Object.entries(partNames)) {
  partAliases.set(partKey(label), label);
  partAliases.set(name, label);
}

function readPartsOfSpeech(kind, value) {
  const allowed = kind === 'word' ? wordClasses : kind === 'phrase' ? phraseClasses : null;
  if (!allowed) return [];
  const labels = new Set();
  for (const item of Array.isArray(value) ? value.slice(0, 12) : [value]) {
    if (typeof item !== 'string' || item.length > 80) continue;
    for (const token of item.split(/[,;/|]/)) {
      const label = partAliases.get(partKey(token));
      if (label && Object.hasOwn(allowed, label)) labels.add(label);
    }
  }
  if (labels.has('vt.') || labels.has('vi.')) labels.delete('v.');
  return [...labels].slice(0, 3);
}

module.exports = { partNames, readPartsOfSpeech };
