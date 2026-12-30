import { recordProviderIds } from '../../shared/learning/responses.cjs';
import { createLessonPreview, sameMemoryScene } from '../../shared/learning/lesson-preview.cjs';
import { normalizeMnemonic } from '../../shared/learning/word-parts.cjs';
import { imageTicket } from './memory-image.mjs';
import { nextReasoning } from './web-providers.mjs';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Type } from '@sinclair/typebox';
import { partNames, readPartsOfSpeech } from '../../shared/learning/parts-of-speech.cjs';
import { readVerbForms } from '../../shared/learning/verb-forms.cjs';
import { Value } from '@sinclair/typebox/value';

const instructions = readFileSync(new URL('./learning.txt', import.meta.url), 'utf8');
const field = Type.String({ minLength: 1, maxLength: 4000 });
const optional = Type.Union([field, Type.Null()]);
const schema = Type.Object({
  kind: Type.Union(['word', 'phrase', 'sentence', 'interpretation'].map(x => Type.Literal(x))),
  partsOfSpeech: Type.Optional(Type.Array(Type.Union(Object.keys(partNames).map(label => Type.Literal(label))),
    { maxItems: 3, uniqueItems: true })),
  headword: field, ipa: optional, correction: optional, suggestion: field, casual: field,
  verbForms: Type.Optional(Type.Union([Type.Object({
    pastTense: Type.Array(Type.String({ minLength: 1, maxLength: 80 }), { maxItems: 6 }),
    pastParticiple: Type.Array(Type.String({ minLength: 1, maxLength: 80 }), { maxItems: 6 }),
  }, { additionalProperties: false }), Type.Null()])),
  similar: Type.Array(field, { maxItems: 5 }), simple: field, explanation: field, mnemonic: Type.Union([optional, Type.Object({
    kind: field, parts: Type.Array(Type.Object({ chunk: field, meaning: field }), { maxItems: 6 }),
    sense: Type.Optional(field), origin: Type.Optional(field), cue: Type.Optional(field),
  })]),
  examples: Type.Array(field, { maxItems: 4 }), contrast: Type.Optional(field), scene: field,
  chinese: Type.Object({ meaning: field, explanation: field }, { additionalProperties: false }),
}, { additionalProperties: false });

async function* deltas(response, entry, settings) {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of response.body) {
    buffer = (buffer + decoder.decode(chunk, { stream: true })).replace(/\r\n/g, '\n');
    if (buffer.length > 200000) throw new Error();
    let end;
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      const data = buffer.slice(0, end).split('\n').filter(x => x.startsWith('data:'))
        .map(x => x.slice(5).trimStart()).join('\n');
      buffer = buffer.slice(end + 2);
      if (!data || data === '[DONE]') continue;
      const item = JSON.parse(data);
      if (item.response) recordProviderIds(entry, undefined, item.response.id, settings.learningKey, settings.commandKey);
      if (item.type === 'response.completed') return;
      if (['error', 'response.failed', 'response.incomplete'].includes(item.type)) throw new Error();
      if (item.type === 'response.output_text.delta' && typeof item.delta === 'string') yield item.delta;
    }
  }
  throw new Error();
}

export async function learn(inputText, settings, endpoint, request, emit, check, user) {
  const entry = { id: randomUUID(), createdAt: new Date().toISOString(), inputText, outputText: '',
    status: 'loading', promptFilePath: '', model: settings.model, errorMessage: '' };
  const update = () => emit('entry', { entry });
  update();
  try {
    const terra = settings.model === 'gpt-6.1-terra';
    let response;
    let effort = 'none';
    for (;;) {
      response = await request(endpoint, 'responses', settings.learningKey, {
        ...(terra && { text: { format: { type: 'text' }, verbosity: 'low' } }),
        model: settings.model, instructions, input: inputText, stream: true, store: true, ...(effort && { reasoning: { effort } }),
      });
      delete entry.requestId;
      recordProviderIds(entry, response.headers.get('x-request-id'), undefined, settings.learningKey, settings.commandKey);
      if (response.ok) break;
      if (terra || response.status !== 400) throw new Error();
      const reader = response.body.getReader();
      const error = await reader.read();
      await reader.cancel();
      const message = new TextDecoder().decode(error.value);
      let detail;
      try { detail = JSON.parse(message).error; } catch { detail = { message }; }
      const next = nextReasoning(settings.model, effort, response.status, detail);
      if (!next) throw new Error();
      effort = next === 'omit' ? undefined : next;
    }
    let output = '';
    let imageScene, imageTask;
    entry.status = 'streaming';
    const preview = createLessonPreview(inputText, (snapshot, scene) => {
      check(snapshot);
      if (imageScene && !sameMemoryScene(imageScene, scene)) throw new Error();
      if (scene && !imageTask) {
        check(JSON.stringify(scene));
        imageScene = scene;
        imageTask = imageTicket(user, settings.learningKey, scene).then(ticket => {
          if (entry.status !== 'streaming') return;
          entry.image = ticket;
          if (entry.status === 'streaming') update();
        });
        // The final path observes signing failures without an unhandled rejection.
        imageTask.catch(() => {});
      }
      entry.outputText = snapshot;
      update();
    }, [settings.learningKey, settings.commandKey]);
    for await (const delta of deltas(response, entry, settings)) {
      output += delta;
      preview(output);
    }
    check(output);
    const value = JSON.parse(output.replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'));
    const vocabulary = value.kind === 'word' || value.kind === 'phrase';
    value.partsOfSpeech = readPartsOfSpeech(value.kind, value.partsOfSpeech);
    value.verbForms = readVerbForms(value.kind, value.partsOfSpeech, value.verbForms);
    normalizeMnemonic(value);
    if (!vocabulary) value.examples = [];
    if (!Value.Check(schema, value) || (vocabulary && !value.examples.length)) throw new Error();
    const { chinese, ...english } = value;
    if (/\p{Script=Han}/u.test(JSON.stringify(english))) throw new Error();
    if (value.correction?.trim().toLowerCase() === inputText.toLowerCase()) value.correction = null;
    if (value.kind !== 'word') value.ipa = null;
    entry.outputText = JSON.stringify(value);
    check(entry.outputText);
    if (imageScene && !sameMemoryScene(imageScene, value)) throw new Error();
    if (imageTask) await imageTask;
    else entry.image = await imageTicket(user, settings.learningKey, value);
    entry.status = 'complete';
  } catch {
    entry.outputText = '';
    delete entry.image;
    entry.status = 'error';
    entry.errorMessage = 'Learning could not finish. Check your key and model, then retry.';
  }
  update();
}
