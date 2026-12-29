const { readPartsOfSpeech } = require('./parts-of-speech.cjs');

// Optional provider data: never guess a conjugation from spelling or upgrade a
// saved lesson by making another request. Use the lesson's taught word classes.
function readVerbForms(kind, partsOfSpeech, value) {
  if (kind !== 'word' || !readPartsOfSpeech(kind, partsOfSpeech)
    .some(part => ['v.', 'vt.', 'vi.', 'aux.', 'modal'].includes(part))) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const forms = {};
  for (const key of ['pastTense', 'pastParticiple']) {
    const items = value[key];
    if (!Array.isArray(items) || items.length > 6 || items.some(item =>
      typeof item !== 'string' || !item.trim() || item.length > 80 ||
      /[\p{Script=Han}\p{Cc}]/u.test(item))) return null;
    const seen = new Set();
    forms[key] = items.map(item => item.trim()).filter(item => {
      const normalized = item.toLowerCase();
      if (seen.has(normalized)) return false;
      seen.add(normalized);
      return true;
    });
  }
  return forms.pastTense.length || forms.pastParticiple.length ? forms : null;
}

module.exports = { readVerbForms };
