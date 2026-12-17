const eventHeaders = { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store',
  'x-content-type-options': 'nosniff', 'x-accel-buffering': 'no' };
const eventText = (name, data) => 'event: ' + name + '\ndata: ' + JSON.stringify(data) + '\n\n';
const webTools = [
  { name: 'word-parts', title: 'Look up a reviewed English root guide', input: true,
    hint: 'Try hypothetical', detail: 'Searches the reviewed word list without calling an AI provider.' },
  { name: 'text-stats', title: 'Count words, characters and lines', input: true,
    hint: 'Text to analyze', detail: 'Counts whitespace-separated words, Unicode characters and lines.' },
];
function containsCredential(text, value) {
  return [value.apiKey, value.commandKey, value.commandBase, value.baseUrl, openAIBase,
    value.commandBase && new URL(value.commandBase).origin].some(secret => secret && text.includes(secret));
}

const activeChecks = new Set();
function runXgd(item, input, value, user, request, transport) {
  if (!input || Object.keys(input).length) return json('Unexpected arguments.', 400);
  if (item.reason) return json(item.reason, 409);
  if (activeChecks.has(user)) return json('Wait for the previous command.', 429);
  const controller = new AbortController();
  const abort = () => controller.abort();
  request.signal?.addEventListener('abort', abort, { once: true });
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    async start(stream) {
      activeChecks.add(user);
      const emit = (name, data) => {
        if (!request.signal?.aborted && stream.desiredSize !== null)
          stream.enqueue(encoder.encode(eventText(name, data)));
      };
      const timeout = setTimeout(abort, 60000);
      try {
        emit('start', { name: item.name });
        const result = await run(item.name, undefined, { commands: value.commandBase, key: value.commandKey },
          (base, path, key, payload) => sendOnce(transport, base + '/' + path, {
            method: 'POST', signal: controller.signal,
            headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          }));
        const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
        if (containsCredential(text, value)) throw new Error();
        emit('stdout', { text });
        emit('exit', { code: 0 });
      } catch {
        emit('failure', { message: 'Check the Qwen command provider and key.' });
      } finally {
        clearTimeout(timeout);
        request.signal?.removeEventListener('abort', abort);
        activeChecks.delete(user);
        emit('done', {});
        if (stream.desiredSize !== null) stream.close();
      }
    },
    cancel: abort,
  });
  return new Response(body, { headers: eventHeaders });
}

async function localCommands(path, input, env, user, request, transport) {
  if (path === '/api/commands/stream' || xgdNames.some(name => path === '/api/commands/' + name + '/run')) {
    const { value } = await readConnection(env, user);
    const list = catalog(xgdNames.join(','), commandProvider(value.commandBase), value.commandKey);
    if (path === '/api/commands/stream') {
      return new Response(eventText('commands', { commands: [...webTools, ...list] }) +
        eventText('done', {}), { headers: eventHeaders });
    }
    const item = list.find(op => path === '/api/commands/' + op.name + '/run');
    return runXgd(item, input, value, user, request, transport);
  }
  const op = webTools.find(item => path === '/api/commands/' + item.name + '/run');
  if (!op) return json('Command unavailable.', 404);
  if (typeof input?.text !== 'string' || Object.keys(input).length !== 1 || !input.text.trim() ||
      input.text.length > 4000) return json('Enter 1 to 4000 characters.', 400);
  const { text } = input;
  let result;
  if (op.name === 'word-parts') {
    const parts = readWordParts(null, text);
    result = parts ? displayMnemonic({ kind: 'word', mnemonic: parts }).text : 'No reviewed split for this word. Try Learning for more context.';
  } else {
    result = JSON.stringify({ words: text.trim().split(/\s+/u).length, characters: [...text].length,
      lines: text.split(/\r?\n/u).length }, null, 2);
  }
  return new Response(eventText('start', { name: op.name }) + eventText('stdout', { text: result }) +
    eventText('exit', { code: 0 }) + eventText('done', {}), { headers: eventHeaders });
}

async function hosted(request, env, path, user, body, transport) {
  let input;
  if (body) {
    try { input = JSON.parse(new TextDecoder().decode(body)); }
    catch { return json('Invalid input.', 400); }
    if (!input || typeof input !== 'object' || Array.isArray(input)) return json('Invalid input.', 400);
  }
  if (path.startsWith('/api/commands/')) return localCommands(path, input, env, user, request, transport);
  if (path === '/api/settings') return connectionRoute(request, env, user, input);
  const { value } = await readConnection(env, user);
  const ready = learningReady(value);
  if (path.startsWith('/api/learn/images/'))
    return imageResponse(request, env, path, user, ready ? value.apiKey : '', value.model, value.images, input, transport);
  if (path === '/api/learn/speech/run') return streamSpeech(request, user, value, input, transport);
  if (path === '/api/capabilities') return Response.json({ learning: ready, speech: ready,
    message: '' },
    { headers: { 'cache-control': 'no-store' } });
  if (path !== '/api/selection-assistant/run') return json('Unavailable operation.', 404);
  if (!ready) return json('Set up Learning in Settings.', 409);
  if (typeof input?.inputText !== 'string' || Object.keys(input).length !== 1 ||
      !input.inputText.trim() || input.inputText.length > 4000) return json('Enter 1 to 4000 characters.', 400);
  return streamLearning(request, user, value, input.inputText.trim(), transport);
}
