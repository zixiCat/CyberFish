import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

export function imageStore(root, subject) {
  if (!/^[a-f0-9]{64}$/.test(subject)) throw new Error();
  const folder = join(root, 'learning-gifs', subject);
  const path = (id, preview) => {
    if (!/^[a-f0-9]{64}$/.test(id)) throw new Error();
    return join(folder, id + (preview ? '.preview.gif' : '.gif'));
  };
  async function write(file, data) {
    const tmp = file + '.' + randomUUID();
    try {
      await writeFile(tmp, data, { flag: 'wx', mode: 0o600 });
      await rename(tmp, file);
    } finally { await rm(tmp, { force: true }); }
  }
  async function prune() {
    const files = (await readdir(folder)).filter(name => /^[a-f0-9]{64}\.gif$/.test(name));
    if (files.length <= 100) return;
    const entries = await Promise.all(files.map(async file =>
      ({ id: file.slice(0, 64), time: (await stat(join(folder, file))).mtimeMs })));
    for (const { id } of entries.sort((a, b) => b.time - a.time).slice(100)) {
      await rm(path(id), { force: true });
      await rm(path(id, true), { force: true });
    }
  }
  return {
    async get(id, preview = false) {
      try { return await readFile(path(id, preview)); }
      catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
    },
    async put(id, bytes, preview) {
      await mkdir(folder, { recursive: true, mode: 0o700 });
      await write(path(id, true), preview);
      await write(path(id), bytes);
      await prune().catch(() => {});
    },
  };
}
