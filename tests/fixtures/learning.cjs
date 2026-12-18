const word = (headword = 'reinforce') => ({
  kind: 'word', headword, ipa: '/ˌriːɪnˈfɔːrs/', correction: null,
  suggestion: `Use ${headword} in a practical example.`, casual: 'Make it stronger.',
  similar: ['strengthen', 'support'], simple: headword === 'monopoly' ? 'Control by a single seller.' : 'Make something stronger.',
  explanation: 'Add support so something holds up better.', wordParts: headword === 'monopoly'
    ? { kind: 'origin', parts: [{ chunk: 'mono-', meaning: 'one' }, { chunk: '-poly', meaning: 'selling; Greek pōlein' }] }
    : { kind: 'origin', parts: [{ chunk: 're-', meaning: 'again' }, { chunk: 'inforce', meaning: 'strengthen; older enforce' }] },
  examples: ['Reinforce the bridge with steel.'],
  contrast: 'Weaken means to make less strong.', scene: 'Braces slide under a bridge and make it steady, then reset.',
  chinese: { meaning: '\u52a0\u56fa', explanation: '\u589e\u5f3a\u652f\u6301\uff0c\u4f7f\u5b83\u66f4\u575a\u56fa\u3002' },
});
const sentence = () => ({ ...word(), kind: 'sentence', headword: 'Making a clear request', ipa: null,
  correction: 'She goes to work.', suggestion: 'She goes to work.', casual: 'She heads to work.', wordParts: null,
});
const gif = () => {
  const header = Buffer.concat([Buffer.from('GIF89a'), Buffer.from([1, 0, 1, 0, 128, 0, 0, 255, 255, 255, 0, 0, 0])]);
  const frame = pixel => Buffer.from([0x21, 0xf9, 4, 0, 25, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, pixel ? 0x4c : 0x44, 1, 0]);
  return Buffer.concat([header, frame(0), frame(1), Buffer.from([0x3b])]);
};
const loopingGifFixture = () => {
  const bytes = gif();
  const loop = Buffer.from('21ff0b4e45545343415045322e300301000000', 'hex');
  return Buffer.concat([bytes.subarray(0, 19), loop, bytes.subarray(19)]);
};
module.exports = { word, sentence, gif, loopingGifFixture };
