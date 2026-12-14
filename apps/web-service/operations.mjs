import { Type } from '@sinclair/typebox';

const question = 'What is machine learning?';
const examples = ['Machine learning is a subset of AI.', 'Python is a programming language.'];
const chat = model => ({
  route: 'chat/completions',
  body: { model, messages: [{ role: 'user', content: 'What model are you using' }],
    ...(model === 'qwen-omni' && { modalities: ['text'] }) },
  extract(data) {
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) throw new Error();
    return text;
  },
});
const operations = new Map([
  ['text-stats', { title: 'Count words, characters and lines', input: true }],
  ['xgd-qwen-chat-llm-test', { title: 'Ask Qwen 3.5 which model it is using', ...chat('qwen3.5') }],
  ['xgd-qwen-chat-omni-test', { title: 'Ask Qwen Omni for a text response', ...chat('qwen-omni') }],
  ['xgd-qwen-embed-test', {
    title: 'Compare embeddings for three sample sentences', route: 'embeddings',
    body: { model: 'qwen-embed', input: [question, ...examples] },
    extract(data) {
      if (data.data?.length !== 3) throw new Error();
      return data.data.map(({ embedding }, index) => {
        if (!Array.isArray(embedding) || !embedding.length || !embedding.every(Number.isFinite)) throw new Error();
        return { sentence: index + 1, dimensions: embedding.length, firstValues: embedding.slice(0, 8) };
      });
    },
  }],
  ['xgd-qwen-rerank-test', {
    title: 'Rank three documents by relevance to a question', route: 'rerank',
    body: { model: 'qwen-rerank', query: question, documents: [...examples, 'Deep learning uses neural networks.'] },
    extract(data) {
      if (!Array.isArray(data.results) || !data.results.length) throw new Error();
      return data.results.map(({ index, relevance_score: score }) => {
        if (![0, 1, 2].includes(index) || !Number.isFinite(score)) throw new Error();
        return { document: this.body.documents[index], score };
      });
    },
  }],
]);

export const runSchema = Type.Object({
  text: Type.Optional(Type.String({ minLength: 1, maxLength: 4000 })),
}, { additionalProperties: false });

export function catalog(names, endpoint, key) {
  const enabled = [...new Set(names.split(',').map(x => x.trim()).filter(Boolean))];
  if (!enabled.length || enabled.some(name => !operations.has(name))) throw new Error('Invalid command list');
  return enabled.map(name => {
    const op = operations.get(name);
    const reason = op.input ? '' : !endpoint ? 'Provider unavailable' : !key ? 'Add command key in Settings' : '';
    return { name, title: op.title, input: !!op.input, reason, request: op.body ?? null };
  });
}

export async function run(name, text, config, request) {
  const op = operations.get(name);
  if (op.input) {
    return { words: text.trim().split(/\s+/u).length, characters: [...text].length, lines: text.split(/\r?\n/u).length };
  }
  const response = await request(config.commands, op.route, config.key, op.body);
  if (!response.ok) throw new Error();
  let bytes = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    if ((bytes += chunk.length) > 1024 * 1024) throw new Error();
    chunks.push(chunk);
  }
  const result = op.extract(JSON.parse(Buffer.concat(chunks).toString()));
  if (typeof result === 'string' && result.length > 16000) throw new Error();
  return result;
}
