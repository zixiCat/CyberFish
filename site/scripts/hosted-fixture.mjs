import { createHash, randomUUID } from 'node:crypto';
import { createWorker } from '../.sites-runtime/fixture.mjs';
import { speechFixture } from './speech-fixture.mjs';

import { openAIBase } from '../worker/web-providers.mjs';
export const testOrigin = () => 'https:' + '//' + randomUUID() + '.invalid';
export function hostedFixture() {
  const user = 'local-test';
  const key = 'connection/' + createHash('sha256').update(user).digest('hex') + '.json';
  const connection = { apiKey: randomUUID(), model: 'fixture-model', baseUrl: openAIBase };
  const objects = new Map([[key, { etag: randomUUID(), json: async () => connection }]]);
  const calls = [];
  const SETTINGS = {
    get: async id => objects.get(id),
    async put(id, body, { onlyIf }) {
      if (body instanceof Uint8Array) {
        objects.set(id, { arrayBuffer: async () => body.slice().buffer });
        return {};
      }
      if (onlyIf instanceof Headers ? objects.has(id) : objects.get(id)?.etag !== onlyIf.etagMatches) return null;
      const item = { etag: randomUUID(), json: async () => JSON.parse(body) };
      objects.set(id, item);
      return item;
    },
  };
  const worker = createWorker(async (url, init) => {
    const records = await Promise.all([...objects.values()].filter(o => o.json).map(o => o.json()));
    const matches = field => records.some(record => record[field] && init.headers.authorization === 'Bearer ' + record[field]);
    if (init.redirect !== 'manual') throw new Error('Unexpected redirect');
    if (matches('apiKey') && url === openAIBase + '/live/sessions' && init.headers.Upgrade === 'websocket')
      return speechFixture().response;
    if (matches('commandKey') && records.some(record => record.commandBase && url === record.commandBase + '/chat/completions'))
      return Response.json({ choices: [{ message: { content: 'Fixture Qwen answer' } }] });
    if (matches('apiKey') && url.startsWith(openAIBase + '/models/')) return Response.json({});
    if (matches('apiKey') && url === openAIBase + '/responses' && JSON.parse(init.body).tools) {
      const payload = JSON.parse(init.body);
      calls.push(payload);
      if (payload.input.includes('mock-gif-failure') && calls.filter(c => c.input.includes('mock-gif-failure')).length === 1)
        return new Response(null, { status: 403 });
      // Visible teal and purple frames, 200 ms each. The provider requests only one repeat.
      const bytes = Buffer.from('47494638396120002000800000009e88af52ec21ff0b4e45545343415045322e300301010000' +
        '21f90400140000002c000000002000200000021e848fa9cbed0fa39cb4da8bb3debcfb0f86e24896e689a6eacab6ee0b9b0500' +
        '21f90400140000002c000000002000200000021e8c8fa9cbed0fa39cb4da8bb3debcfb0f86e24896e689a6eacab6ee0b9b05003b', 'hex');
      return Response.json({ status: 'completed', id: 'resp_gif', output: [
        { type: 'image_generation_call', status: 'completed', result: bytes.toString('base64') },
      ] }, { headers: { 'x-request-id': 'req_gif' } });
    }
    if (url !== openAIBase + '/responses' || !matches('apiKey')) throw new Error('Unexpected request');
    const { input, instructions } = JSON.parse(init.body);
    if (!instructions.includes('hypothetical')) throw new Error('Missing instructions');
    if (input === 'mock-network') throw new Error('Synthetic network failure');
    if (input === 'mock-quota') return Response.json({ error: { code: 'insufficient_quota' } }, { status: 429 });
    if (input === 'mock-key') return Response.json({ error: { code: 'invalid_api_key' } }, { status: 401 });
    const phrase = ['get rid of', 'take care of', 'in the long run'].includes(input);
    const word = !input.includes(' ');
    const answer = {
      kind: word ? 'word' : phrase ? 'phrase' : 'sentence', headword: word || phrase ? input : 'An imagined situation',
      partsOfSpeech: input === 'hypothetical' ? ['adjective'] : input === 'nonce' ? ['n.']
        : input === 'take care of' || input === 'get rid of' ? ['verb phrase'] : [],
      ipa: word ? '/ˌhaɪpəˈθetɪkəl/' : null, correction: null, suggestion: input,
      casual: 'Just imagine it.', similar: ['supposed', 'imaginary'], simple: 'Based on an assumption.',
      explanation: 'Used to consider what might happen.', mnemonic: input === 'get rid of' ? 'Carry the last box of clutter out the door.' : null,
      scene: 'One clear action.',
      examples: phrase ? ['I want to get rid of these old clothes.', 'We should get rid of this clutter.'] : ['That is a hypothetical question.', 'Consider a hypothetical case.'],
      chinese: { meaning: 'Hidden meaning fixture', explanation: 'Hidden explanation fixture' },
    };
    if (input === 'nonce') Object.assign(answer, {
      ipa: '/nɑns/', suggestion: 'Use a new nonce.', casual: 'Use it once.', similar: ['one-time value'],
      simple: 'A value used only once, often for security.',
      explanation: 'In computing, a nonce helps distinguish a particular operation or prevent reuse.',
      examples: ['The server generates a nonce for each request.'], scene: 'A ticket is stamped once.',
    });
    if (input === 'why you use that') Object.assign(answer, {
      headword: 'Why do you use that?', correction: 'Why do you use that?', suggestion: 'Why do you use that?',
      casual: 'Why use that?', simple: 'Why do you use it?', similar: ['What do you use that for?'],
      explanation: 'Add the auxiliary verb do to form a present-tense question.',
    });
    if (input === 'open') Object.assign(answer, {
      partsOfSpeech: ['transitive verb', 'intransitive verb'], ipa: '/ˈoʊpən/',
      suggestion: 'Open the door.', casual: 'Push it open.', similar: ['uncover', 'unfold'],
      simple: 'Make something no longer closed, or become no longer closed.',
      explanation: 'Use an object for what you open. Without an object, the subject itself opens.',
      examples: ['Open the door.', 'The door opened.'],
      verbForms: { pastTense: ['opened'], pastParticiple: ['opened'] },
    });
    const verbs = {
      hide: { partsOfSpeech: ['vt.'], ipa: '/haɪd/', pastTense: ['hid'], pastParticiple: ['hidden'] },
      walk: { partsOfSpeech: ['vi.'], ipa: '/wɔk/', pastTense: ['walked'], pastParticiple: ['walked'] },
      learn: { partsOfSpeech: ['v.'], ipa: '/lɜrn/', pastTense: ['learned', 'learnt'], pastParticiple: ['learned', 'learnt'] },
    };
    if (verbs[input]) {
      const { partsOfSpeech, ipa, ...verbForms } = verbs[input];
      Object.assign(answer, { partsOfSpeech, ipa, verbForms, suggestion: input,
        simple: 'A verb lesson for ' + input + '.', explanation: 'Use ' + input + ' as a verb.',
        examples: ['I ' + input + ' every day.'], scene: 'An action that shows ' + input + '.' });
    }
    if (input === 'take care of') Object.assign(answer, {
      simple: 'Look after someone or something.', explanation: 'Provide what someone or something needs.',
      examples: ['Can you take care of my cat?'], similar: ['look after'],
    });
    if (input === 'went') answer.mnemonic = {
      kind: 'mnemonic', parts: [{ chunk: 'went', meaning: 'yesterday I went home' }], sense: 'past of go',
    };
    if (input === 'streaming' || input === 'take care of') {
      // Exercise the provider's requested sense-first field order in the UI.
      const { kind, headword, simple, scene, ...rest } = answer;
      const output = JSON.stringify({ kind, headword, simple, scene, ...rest });
      const split = output.indexOf('Just imagine') + 6;
      const frame = data => new TextEncoder().encode('data: ' + JSON.stringify(data) + '\n\n');
      let timer;
      return new Response(new ReadableStream({
        start(stream) {
          stream.enqueue(frame({ type: 'response.output_text.delta', delta: output.slice(0, split) }));
          timer = setTimeout(() => {
            stream.enqueue(frame({ type: 'response.output_text.delta', delta: output.slice(split) }));
            stream.enqueue(frame({ type: 'response.completed' }));
            stream.close();
          }, 3500);
        },
        cancel() { clearTimeout(timer); },
      }));
    }
    const delta = { type: 'response.output_text.delta', delta: JSON.stringify(answer) };
    return new Response('data: ' + JSON.stringify(delta) + '\n\ndata: {"type":"response.completed"}\n\n');
  });
  return { worker, calls, secrets: { SETTINGS }, connection, user, close: async () => objects.clear() };
}
