const searchWords = text => text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

// Keep the same word boundaries and ranking as desktop quick-access-results.ts.
function rankMatches(items, terms) {
  if (!terms.length) return [];
  const phrase = terms.join(' ');
  return items.flatMap(item => {
    const [label, , keywords = ''] = item;
    const tokens = [label, keywords].map(searchWords);
    const words = tokens.flat();
    if (!terms.every(term => words.some(word => word.startsWith(term)))) return [];

    const phrases = tokens.map(field => field.join(' '));
    const hasPhrase = field => (' ' + field + ' ').includes(' ' + phrase + ' ');
    const score = phrases[0] === phrase ? 5
      : hasPhrase(phrases[0]) ? 4
      : phrases.some(hasPhrase) ? 3
      : terms.every(term => words.includes(term)) ? 2
      : terms.every(term => tokens[0].some(word => word.startsWith(term))) ? 1 : 0;
    return [{ item, score }];
  }).sort((a, b) => b.score - a.score).map(match => match.item);
}

export function quickAccessActions(query, commands, { navigate, settings, open }) {
  const text = query.trim();
  const actions = [
    ['Learning', () => navigate('learn'), 'learn assistant translation dictionary meaning lookup language explain'],
    ['Commands', () => navigate('command-library', ''), 'command library saved commands'],
    ['Settings', settings, 'preferences configuration config OpenAI API keys models'],
    ['Keyboard shortcuts', () => open('Keyboard shortcuts'), 'hotkeys keybindings reference help F1'],
    ...commands.map(item => [item.name, () => navigate('command-library', item.name), item.title]),
  ];
  if (!text) return actions;
  const matches = rankMatches(actions, searchWords(text));
  matches.push(['Learn “' + text + '”', () => navigate('learn', text)]);
  return matches;
}
