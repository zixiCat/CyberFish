// Keep the v3 R2 object keys, field names and conditional-write protocol.
async function connectionKey(user) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(user));
  return 'connection/' + Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('') + '.json';
}

// An old key is usable only if it was already bound to OpenAI.
const legacyLearning = value => !!value.apiKey && !openAIDestination(value.baseUrl);
const learningReady = value => !!value.apiKey && !legacyLearning(value);

async function readConnection(env, user) {
  const key = await connectionKey(user);
  const item = await env.SETTINGS?.get(key);
  const value = item ? await item.json() : {
    model: env.SELECTION_ASSISTANT_MODEL?.trim() || defaultTextModel,
    apiKey: env.OPENAI_API_KEY?.trim() || '', baseUrl: env.OPENAI_BASE_URL?.trim() || '',
  };
  if (!value || !['model','apiKey','baseUrl'].every(field => typeof value[field] === 'string')) throw new Error();
  value.model = value.model.trim() || defaultTextModel;
  return { key, revision: item?.etag ?? 'new', value };
}

function connectionView({ revision, value }) {
  return Response.json({ revision, model: value.model, images: imageSettings(value.images), hosted: true,
    learningConfigured: learningReady(value), legacyLearning: legacyLearning(value), learningAvailable: true,
    commandBaseConfigured: !!value.commandBase, commandConfigured: !!value.commandKey, commandsAvailable: true },
    { headers: { 'cache-control': 'no-store' } });
}

async function connectionRoute(request, env, user, input) {
  const current = await readConnection(env, user);
  if (request.method === 'GET') return connectionView(current);
  if (!env.SETTINGS) return json('Settings storage unavailable.', 503);
  const fields = ['revision','images','model','learningKey','commandKey','commandBase','clearLearning','clearCommand','clearBase'];
  if (!input || Object.keys(input).some(k => !fields.includes(k)))
    return json('Reload CyberFish to use the current Settings form.', 400);
  const { model = current.value.model, learningKey = '', commandKey = '', commandBase = '',
    clearLearning = false, clearCommand = false, clearBase = false } = input;
  if (typeof model !== 'string' || !/^[^\s\x00-\x1f\x7f]{0,160}$/.test(model) ||
      ![learningKey, commandKey].every(key => typeof key === 'string' && /^[!-~]{0,4096}$/.test(key)) ||
      ![clearLearning, clearCommand, clearBase].every(flag => typeof flag === 'boolean') ||
      (clearLearning && learningKey) || (clearCommand && commandKey) ||
      typeof commandBase !== 'string' || (clearBase && commandBase)) return json('Check the settings fields.', 400);
  const conflict = () => json('Settings changed. Reload before saving.', 409);
  if (current.revision !== input.revision) return conflict();
  const old = current.value;
  const base = clearBase ? '' : commandBase ? commandProvider(commandBase) : old.commandBase || '';
  if (commandBase && (!base || new URL(base).origin === new URL(request.url).origin))
    return json('Enter a public HTTPS command provider URL without credentials, query or fragment.', 400);
  if (old.commandKey && base !== old.commandBase && !clearCommand && (!commandKey || commandKey === old.commandKey))
    return json('Replace or clear the saved Qwen command key when changing the URL.', 400);
  if (commandKey && !base) return json('Enter the command provider URL before saving a Qwen key.', 400);
  if ((commandKey && (commandKey === learningKey || commandKey === old.apiKey)) ||
      (learningKey && learningKey === old.commandKey)) return json('Use separate OpenAI and Qwen keys.', 400);
  let images;
  try { images = imageSettings(input.images === undefined ? old.images : input.images); }
  catch { return json('Check Learning images settings.', 400); }
  const value = { ...old, images, model: model || defaultTextModel,
    commandBase: base, commandKey: clearCommand ? '' : commandKey || old.commandKey || '' };
  // Leave legacy fields intact on unrelated edits. Replacement binds only to OpenAI.
  if (clearLearning || learningKey) {
    value.apiKey = learningKey;
    value.baseUrl = '';
  }
  const saved = await env.SETTINGS.put(current.key, JSON.stringify(value), {
    onlyIf: current.revision === 'new' ? new Headers({ 'If-None-Match': '*' }) : { etagMatches: current.revision },
    httpMetadata: { contentType: 'application/json', cacheControl: 'no-store' },
  });
  return saved ? connectionView({ ...current, value, revision: saved.etag }) : conflict();
}
