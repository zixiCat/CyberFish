import { imageChoices, imageSettings } from './image-settings.mjs';
import { createHash, createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Type } from '@sinclair/typebox';

const keyField = Type.Optional(Type.String({ maxLength: 4096, pattern: '^[!-~]*$' }));
export const settingsSchema = Type.Object({
  revision: Type.String({ minLength: 1, maxLength: 64 }),
  model: Type.String({ pattern: '^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$' }),
  images: Type.Optional(Type.Object(Object.fromEntries(Object.entries(imageChoices).map(([name, values]) =>
    [name, Type.Optional(Type.Union(values.map(v => Type.Literal(v))))])), { additionalProperties: false })),
  learningKey: keyField, commandKey: keyField,
  clearLearning: Type.Optional(Type.Boolean()), clearCommand: Type.Optional(Type.Boolean()),
}, { additionalProperties: false });

export const describe = ({ revision, model, images, learningKey, commandKey, legacyLearning }) => ({
  revision, model, images: imageSettings(images), legacyLearning: !!legacyLearning, learningConfigured: !!learningKey, commandConfigured: !!commandKey,
});

export async function settingsStore(directory, key, defaultModel, learning, commands) {
  const fingerprint = base => base && createHash('sha256').update(base).digest('hex');
  const learningId = fingerprint(learning);
  const commandId = fingerprint(commands);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const pathFor = id => join(directory, id + '.bin');
  const pending = new Map();
  async function read(id) {
    let data;
    try { data = await readFile(pathFor(id)); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return { revision: 'new', model: defaultModel, learningKey: '', commandKey: '' };
    }
    const cipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
    cipher.setAAD(Buffer.from(id));
    cipher.setAuthTag(data.subarray(12, 28));
    const stored = JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString());
    // An operator changing a destination cannot silently redirect an existing key.
    if (stored.learningId !== learningId && stored.learningKey) {
      stored.legacyLearning = { id: stored.learningId, key: stored.learningKey };
      stored.learningKey = '';
    }
    if (stored.commandId !== commandId) stored.commandKey = '';
    return stored;
  }
  async function save(id, changes) {
    const old = await read(id);
    if (old.revision !== changes.revision) return null;
    const next = {
      revision: randomUUID(), model: changes.model, images: imageSettings(changes.images ?? old.images), learningId, commandId,
      learningKey: changes.clearLearning ? '' : changes.learningKey || old.learningKey,
      commandKey: changes.clearCommand ? '' : changes.commandKey || old.commandKey,
    };
    if (old.legacyLearning && !changes.clearLearning && !changes.learningKey) next.legacyLearning = old.legacyLearning;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(id));
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(next)), cipher.final()]);
    const tmp = pathFor(id) + '.' + next.revision;
    try {
      await writeFile(tmp, Buffer.concat([iv, cipher.getAuthTag(), encrypted]), { flag: 'wx', mode: 0o600 });
      await rename(tmp, pathFor(id));
    } finally { await rm(tmp, { force: true }); }
    return describe(next);
  }
  return { read, async update(id, changes) {
    const job = (pending.get(id) ?? Promise.resolve()).catch(() => {}).then(() => save(id, changes));
    pending.set(id, job);
    try { return await job; }
    finally { if (pending.get(id) === job) pending.delete(id); }
  } };
}
