import type { ProviderIds } from './responses';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { LearningResult } from './learning-result';
import { inspectLearningGif } from './gif';
import { imageFailure, type LearningImageOptions } from './image-provider';

export interface ImageJobState extends ProviderIds {
  key: string; phase: 'loading' | 'complete' | 'error'; message: string;
  url?: string; previewUrl?: string; frames?: number; width?: number; height?: number; durationMs?: number;
}
interface ImageJob { state: ImageJobState; completion: Promise<void> }
export function createLearningImageJobs(root: string, generate: (options: LearningImageOptions, result: LearningResult, signal: AbortSignal, ids: ProviderIds) => Promise<Buffer>) {
  const jobs = new Map<string, ImageJob>();
  const controllers = new Set<AbortController>();
  const validKey = (key: string) => /^[a-f0-9]{64}$/.test(key);
  const file = (key: string, preview: boolean) => path.join(root, key + (preview ? '.preview.gif' : '.gif'));
  const start = (options: LearningImageOptions, result: LearningResult, provider: string, retry = false): ImageJob => {
    const key = createHash('sha256').update(JSON.stringify(['learn-gif-v4', provider, options, result.headword.toLowerCase(), result.simple.toLowerCase()])).digest('hex');
    const existing = jobs.get(key);
    if (existing && (existing.state.phase !== 'error' || !retry)) return existing;
    if (controllers.size >= 2) throw new Error('Two memory GIFs are already generating. Retry after one finishes.');
    if (jobs.size >= 100) for (const [id, job] of jobs) { if (job.state.phase !== 'loading') { jobs.delete(id); break; } }
    const job: ImageJob = { state: { key, phase: 'loading', message: 'Generating a memory GIF…' }, completion: Promise.resolve() };
    jobs.set(key, job);
    const controller = new AbortController(); controllers.add(controller);
    job.completion = Promise.resolve().then(async () => {
      const ids: ProviderIds = {};
      try {
        let bytes: Buffer | undefined;
        try { bytes = await readFile(file(key, false)); inspectLearningGif(bytes); } catch { bytes = undefined; }
        if (!bytes) bytes = await generate(options, result, controller.signal, ids);
        const info = inspectLearningGif(bytes);
        if (controller.signal.aborted) return;
        await mkdir(root, { recursive: true });
        for (const [preview, content] of [[false, bytes], [true, info.preview]] as const) {
          const destination = file(key, preview), temporary = destination + '.' + randomUUID() + '.tmp';
          try { await writeFile(temporary, content, { flag: 'wx', mode: 0o600 }); await rename(temporary, destination); }
          finally { await rm(temporary, { force: true }); }
        }
        job.state = { ...ids, key, phase: 'complete', message: 'Generated memory GIF', url: `/learn/images/${key}.gif`, previewUrl: `/learn/images/${key}.preview.gif`, frames: info.frames, width: info.width, height: info.height, durationMs: info.durationMs };
        // Bound persisted media to 100 animations, evicting oldest completed files.
        const files = (await readdir(root)).filter(name => /^[a-f0-9]{64}\.gif$/.test(name));
        if (files.length > 100) {
          const ordered = await Promise.all(files.map(async name => ({ name, time: (await stat(path.join(root, name))).mtimeMs })));
          for (const old of ordered.sort((a, b) => a.time - b.time).slice(0, files.length - 100)) {
            await rm(path.join(root, old.name), { force: true });
            await rm(path.join(root, old.name.replace('.gif', '.preview.gif')), { force: true });
            if (old.name.slice(0, 64) !== key) jobs.delete(old.name.slice(0, 64));
          }
        }
      } catch (error) { job.state = { ...ids, key, phase: 'error', message: imageFailure(error) }; }
      finally { controllers.delete(controller); }
    });
    return job;
  };
  return {
    start,
    read: async (key: string, preview: boolean) => {
      if (!validKey(key)) return null;
      try { const bytes = await readFile(file(key, preview)); if (!preview) inspectLearningGif(bytes); return bytes; }
      catch { return null; }
    },
    close: async () => { controllers.forEach(controller => controller.abort()); await Promise.all([...jobs.values()].map(job => job.completion)); },
  };
}
