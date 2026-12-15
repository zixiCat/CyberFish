import { createHash, randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { legacySettings, settingsCatalog, type SettingKey } from './catalog';
import { updateEnvDocument } from './env-document';
import { parseHotkey } from '../../automation/selection-shortcuts/hotkey';
import { imageChoices } from '../learning/image-options';

const failure = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode });
const revisionOf = (source: string) => createHash('sha256').update(source).digest('hex');

const validateUpdates = (updates: Record<string, string>) => {
  for (const [key, value] of Object.entries(updates)) {
    if (!settingsCatalog.some((field) => field.key === key)) throw failure(400, 'Unknown setting.');
    if (/[\r\n\0]/.test(value) || value.length > 4096) throw failure(400, 'Settings must be single-line values of at most 4096 characters.');
    if (key in imageChoices && value && !(imageChoices[key as keyof typeof imageChoices] as readonly string[]).includes(value)) {
      throw failure(400, 'Choose a supported learning image setting.');
    }
    if (key.endsWith('BASE_URL') && key !== 'XGD_LLM_BASE_URL' && value) {
      let url: URL;
      try { url = new URL(value); } catch { throw failure(400, 'Enter a valid base URL.'); }
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw failure(400, 'Base URLs must use HTTP or HTTPS without embedded credentials.');
    }
    if (key === 'SELECTION_SPEAKER_MAX_INPUT_LENGTH' && value && (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 100000)) {
      throw failure(400, 'Maximum characters must be between 1 and 100000.');
    }
    if ((key === 'SELECTION_ASSISTANT_SHORTCUT' || key === 'SELECTION_SPEAKER_SHORTCUT') && value) {
      try { parseHotkey(value); } catch { throw failure(400, 'Enter a valid selection shortcut, such as Ctrl+Shift+0.'); }
    }
  }
};

const commandProviderUpdates = (existing: NodeJS.Dict<string>, updates: Record<string, string>): Record<string, string> => {
  const { XGD_LLM_BASE_URL: base, XGD_LLM_API_KEY: key } = updates;
  if (base === undefined && !key) return {};

  // The Windows scripts source .env in Bash. Keep these values single-quoted by encodeValue.
  if (key && (!/^[!-~]+$/.test(key) || key.includes("'"))) {
    throw failure(400, 'Use a Qwen command key without spaces, control characters or single quotes.');
  }
  const savedBase = existing.XGD_LLM_BASE_URL ?? '';
  const destination = base ?? savedBase;
  if (destination) {
    let url: URL;
    try { url = new URL(destination); } catch { throw failure(400, 'Enter a valid command provider base URL.'); }
    // The scripts append the operation path and pass the result to curl with globbing enabled.
    if (!/^https:\/\/[^/]/i.test(destination) || url.username || url.password ||
        /[\s\\'?#{}]/.test(destination) || url.pathname.includes('[') || url.pathname.includes(']')) {
      throw failure(400, 'Use an HTTPS command provider base without credentials, query parameters or fragments.');
    }
  } else if (key) {
    throw failure(400, 'Set a command provider base URL before saving a Qwen command key.');
  }
  const normalized = destination.replace(/\/+$/, '');
  if (existing.XGD_LLM_API_KEY && key === undefined && normalized !== savedBase.replace(/\/+$/, '')) {
    throw failure(400, 'Replace or clear the saved Qwen command key when changing the command provider.');
  }
  return base === undefined ? {} : { XGD_LLM_BASE_URL: normalized };
};

export const createSettingsStore = (filePath: string) => {
  let restartRequired = false;
  let pending = Promise.resolve();
  const read = async () => {
    try { return await readFile(filePath, 'utf8'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return ''; throw error; }
  };
  const describe = (source: string) => {
    const values = parseEnv(source);
    return {
      filePath, revision: revisionOf(source), restartRequired,
      fields: settingsCatalog.map((field) => {
        const value = values[field.key] || values[legacySettings[field.key] ?? ''] || '';
        return { ...field, secret: 'secret' in field && field.secret,
          value: 'secret' in field && field.secret ? '' : value,
          configured: Boolean(value.trim()) };
      }),
    };
  };
  const save = async (revision: string, updates: Record<string, string>) => {
    validateUpdates(updates);
    const source = await read();
    if (revision !== revisionOf(source)) throw failure(409, 'Settings changed elsewhere. Reload settings before saving.');
    let next: string;
    const existing = parseEnv(source);
    const replacements = { ...updates, ...commandProviderUpdates(existing, updates) };
    for (const key of Object.keys(updates)) {
      const legacy = legacySettings[key as SettingKey];
      if (legacy && Object.hasOwn(existing, legacy)) replacements[legacy] = '';
    }
    try { next = updateEnvDocument(source, replacements); }
    catch (error) { throw failure(400, (error as Error).message); }
    const temporary = `${filePath}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, next, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      if (revision !== revisionOf(await read())) throw failure(409, 'Settings changed elsewhere. Reload settings before saving.');
      await rename(temporary, filePath);
    } finally { await rm(temporary, { force: true }); }
    restartRequired = true;
    return describe(next);
  };
  return {
    read: async () => describe(await read()),
    save: (revision: string, updates: Record<string, string>) => {
      const result = pending.then(() => save(revision, updates));
      pending = result.then(() => undefined, () => undefined);
      return result;
    },
  };
};
