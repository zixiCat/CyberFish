function partsText(parts) {
  const prefix = parts.kind === 'guide' ? 'Root guide · ' : parts.kind === 'mnemonic' ? 'Mnemonic: ' : '';
  return prefix + parts.parts.map(part => part.chunk + ' (' + part.meaning + ')').join(' + ') +
    (parts.sense ? ' → ' + parts.sense : '') + (parts.origin ? '\n' + parts.origin : '');
}

function parseLesson(raw, input) {
  const source = JSON.parse(raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'));
  const field = text => {
    if (typeof text !== 'string' || !text.trim() || text.length > 4000) throw new Error();
    return text.trim();
  };
  const list = (values, max) => {
    if (!Array.isArray(values) || values.length > max) throw new Error();
    return values.map(field);
  };
  const { kind } = source;
  if (!['word', 'phrase', 'sentence', 'interpretation'].includes(kind)) throw new Error();
  const vocabulary = kind === 'word' || kind === 'phrase';
  const headword = field(source.headword);
  const english = {
    partsOfSpeech: readPartsOfSpeech(kind, source.partsOfSpeech),
    kind, headword, ipa: kind === 'word' && source.ipa ? field(source.ipa) : null,
    correction: source.correction ? field(source.correction) : null,
    suggestion: field(source.suggestion), casual: field(source.casual), similar: list(source.similar, 5),
    simple: field(source.simple), explanation: field(source.explanation),
    wordParts: kind === 'word' ? readWordParts(source.wordParts, headword, source.simple) : null,
    scene: field(source.scene || source.simple),
    examples: vocabulary ? list(source.examples, 4) : [],
  };
  if ((vocabulary && !english.examples.length) || /\p{Script=Han}/u.test(JSON.stringify(english))) throw new Error();
  if (english.correction?.toLowerCase() === input.trim().toLowerCase()) english.correction = null;
  return { ...english, chinese: { meaning: field(source.chinese.meaning), explanation: field(source.chinese.explanation) } };
}
