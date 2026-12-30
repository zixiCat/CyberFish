// Only fixed error categories and validated provider IDs may leave the provider boundary.
class LearningFailure extends Error {
  constructor(code) { super(code); this.code = code; }
}

function providerFailure(status, detail) {
  const code = detail?.code || detail?.type;
  if (code === 'insufficient_quota' || code === 'billing_hard_limit_reached') return 'quota';
  if (code === 'model_not_found' || detail?.param === 'model') return 'model';
  if (status === 401 || code === 'invalid_api_key') return 'key';
  if (status === 403 || code === 'permission_denied') return 'access';
  if (status === 429 || code === 'rate_limit_exceeded') return 'rate';
  if (status === 404 || status === 405) return 'endpoint';
  if (status >= 500 || code === 'server_error') return 'upstream';
  return 'request';
}

async function boundedJSON(response, limit) {
  const decoder = new TextDecoder();
  let body = '';
  for await (const bytes of response.body) {
    body += decoder.decode(bytes, { stream: true });
    if (body.length > limit) throw new LearningFailure('format');
  }
  return JSON.parse(body + decoder.decode());
}

async function requestLesson(connection, text, signal, transport, entry) {
  const endpoint = openAIBase + '/responses';
  const body = { model: connection.model, store: true, stream: true,
    instructions: learningInstructions, input: text, reasoning: { effort: 'none' } };
  const terra = connection.model === 'gpt-6.1-terra';
  if (terra) body.text = { format: { type: 'text' }, verbosity: 'low' };
  for (;;) {
    const response = await sendOnce(transport, endpoint, {
      method: 'POST', signal,
      headers: { authorization: 'Bearer ' + connection.apiKey, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    delete entry.requestId;
    recordProviderIds(entry, response.headers.get('x-request-id'), undefined, connection.apiKey, connection.commandKey);
    if (response.ok) return response;
    const problem = await boundedJSON(response, 16384).catch(() => null);
    const detail = problem?.error ?? problem;
    const next = !terra && nextReasoning(connection.model, body.reasoning?.effort, response.status, detail);
    if (!next) throw new LearningFailure(providerFailure(response.status, detail));
    if (next === 'omit') delete body.reasoning;
    else body.reasoning.effort = next;
  }
}

function completedText(response, fallback = '') {
  if (response?.error || response?.status === 'failed')
    throw new LearningFailure(providerFailure(0, response.error));
  if (response?.status && response.status !== 'completed') throw new LearningFailure('incomplete');
  const parts = (response?.output ?? []).filter(item => item?.type === 'message')
    .flatMap(item => item.content || []);
  if (parts.some(part => part?.type === 'refusal')) throw new LearningFailure('refusal');
  return parts.filter(part => part?.type === 'output_text' && typeof part.text === 'string')
    .map(part => part.text).join('') || fallback;
}

async function readLesson(response, preview, identify) {
  if (/^application\/json\b/i.test(response.headers.get('content-type') || '')) {
    const result = await boundedJSON(response, 200000);
    identify(result);
    return completedText(result);
  }
  const decoder = new TextDecoder();
  let buffer = '', output = '', finalText = '';
  for await (const chunk of response.body) {
    buffer = (buffer + decoder.decode(chunk, { stream: true })).replace(/\r\n/g, '\n');
    let end;
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      if (end > 200000) throw new LearningFailure('format');
      const data = buffer.slice(0, end).split('\n').filter(x => x.startsWith('data:'))
        .map(x => x.slice(5).trimStart()).join('\n');
      buffer = buffer.slice(end + 2);
      if (!data || data === '[DONE]') continue;
      const event = JSON.parse(data);
      if (event.response) identify(event.response);
      if (event.type === 'response.completed') return completedText(event.response, finalText || output);
      if (event.type === 'error' || event.type === 'response.failed')
        throw new LearningFailure(providerFailure(0, event.response?.error ?? event.error ?? event));
      if (event.type === 'response.incomplete') throw new LearningFailure('incomplete');
      if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') {
        output += event.delta;
        preview(output);
      }
      if (event.type === 'response.output_text.done' && typeof event.text === 'string') finalText += event.text;
      if (output.length > 100000 || finalText.length > 100000) throw new LearningFailure('format');
    }
    if (buffer.length > 200000) throw new LearningFailure('format');
  }
  throw new LearningFailure('incomplete');
}

async function providerResult(connection, text, signal, transport, entry, publish) {
  if (!learningReady(connection)) throw new LearningFailure('setup');
  const response = await requestLesson(connection, text, signal, transport, entry);
  try {
    const preview = createLessonPreview(text, (snapshot, scene) => {
      if (containsCredential(snapshot, connection)) throw new LearningFailure('format');
      if (scene && containsCredential(JSON.stringify(scene), connection)) throw new LearningFailure('format');
      if (!signal.aborted) publish(snapshot, scene);
    }, [connection.apiKey, connection.commandKey, connection.commandBase, openAIBase]);
    const output = await readLesson(response, preview, result =>
      recordProviderIds(entry, undefined, result?.id, connection.apiKey, connection.commandKey));
    if (signal.aborted) throw new LearningFailure('timeout');
    if (!output || output.length > 100000) throw new LearningFailure('format');
    const lesson = JSON.stringify(parseLesson(output, text));
    if (containsCredential(lesson, connection)) throw new LearningFailure('format');
    return lesson;
  } catch (error) {
    if (error instanceof LearningFailure) throw error;
    throw new LearningFailure('format');
  }
}
