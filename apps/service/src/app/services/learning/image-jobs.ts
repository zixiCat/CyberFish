import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inspectLearningGif } from './gif';
import { imageFailure, type LearningImageOptions, type ImageScene, type ImageProviderIds } from './image-provider';

export interface ImageJobState extends ImageProviderIds {
  key: string; phase: 'loading' | 'complete' | 'error'; message: string;
  url?: string; previewUrl?: string; frames?: number; width?: number; height?: number; durationMs?: number;
  cacheHit?: boolean; totalMs?: number;
}
interface ImageJob { state: ImageJobState; completion: Promise<void>; cancel: () => void }
export function createLearningImageJobs(root: string, generate: (options: LearningImageOptions, result: ImageScene, signal: AbortSignal, ids: ImageProviderIds) => Promise<Buffer>) {
  const jobs = new Map<string, ImageJob>();
  const controllers = new Set<AbortController>();
  const pending = new Set<Promise<void>>();
  const validKey = (key: string) => /^[a-f0-9]{64}$/.test(key);
  const file = (key: string, preview: boolean) => path.join(root, key + (preview ? '.preview.gif' : '.gif'));
  const start = (options: LearningImageOptions, result: ImageScene, provider: string, retry = false): ImageJob => {
    const key = createHash('sha256').update(JSON.stringify(['learn-gif-v4', provider, options, result.headword.toLowerCase(), result.simple.toLowerCase()])).digest('hex');
    const existing = jobs.get(key);
    if (existing && (existing.state.phase !== 'error' || !retry)) return existing;
    if (controllers.size >= 2) throw new Error('Two memory GIFs are already generating. Retry after one finishes.');
    if (jobs.size >= 100) for (const [id, job] of jobs) { if (job.state.phase !== 'loading') { jobs.delete(id); break; } }
    const job: ImageJob = { state: { key, phase: 'loading', message: 'Generating a memory GIF…' }, completion: Promise.resolve(), cancel: () => {
      if (job.state.phase !== 'loading') return;
      controller.abort();
      job.state = { key, phase: 'error', message: 'Learning stopped before the memory GIF finished.' };
      if (jobs.get(key) === job) jobs.delete(key);
    } };
    jobs.set(key, job);
    const controller = new AbortController(); controllers.add(controller);
    job.completion = Promise.resolve().then(async () => {
      const ids: ImageProviderIds = {};
      const started = performance.now();
      try {
        let bytes: Buffer | undefined;
        try { bytes = await readFile(file(key, false)); inspectLearningGif(bytes); } catch { bytes = undefined; }
        const cacheHit = !!bytes;
        if (!bytes) bytes = await generate(options, result, controller.signal, ids);
        const info = inspectLearningGif(bytes);
        if (controller.signal.aborted) return;
        await mkdir(root, { recursive: true });
        for (const [preview, content] of [[false, bytes], [true, info.preview]] as const) {
          const destination = file(key, preview), temporary = destination + '.' + randomUUID() + '.tmp';
          try { await writeFile(temporary, content, { flag: 'wx', mode: 0o600 }); await rename(temporary, destination); }
          finally { await rm(temporary, { force: true }); }
        }
        job.state = { ...ids, cacheHit, totalMs: Math.round(performance.now() - started), key, phase: 'complete', message: 'Generated memory GIF', url: `/learn/images/${key}.gif`, previewUrl: `/learn/images/${key}.preview.gif`, frames: info.frames, width: info.width, height: info.height, durationMs: info.durationMs };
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
    pending.add(job.completion);
    void job.completion.finally(() => pending.delete(job.completion));
    return job;
  };
  return {
    start,
    read: async (key: string, preview: boolean) => {
      if (!validKey(key)) return null;
      try { const bytes = await readFile(file(key, preview)); if (!preview) inspectLearningGif(bytes); return bytes; }
      catch { return null; }
    },
    close: async () => { controllers.forEach(controller => controller.abort()); await Promise.all(pending); },
  };
}
