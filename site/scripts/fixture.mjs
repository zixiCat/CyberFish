import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createWorker } from '../.sites-runtime/fixture.mjs';

const fakeOrigin = () => 'https:' + '//' + randomUUID() + '.invalid';
export async function fixture(serviceDirectory, providers = false) {
  const { createWebService } = await import(pathToFileURL(resolve(serviceDirectory, 'server.mjs')));
  const directory = await mkdtemp(join(tmpdir(), 'fish-fixture-'));
  const token = randomBytes(32).toString('hex');
  const secrets = { FISH_WEB_ORIGIN: fakeOrigin(), FISH_WEB_TOKEN: token };
  const config = {
    ...(providers && { FISH_WEB_LEARNING_BASE: fakeOrigin(), FISH_WEB_COMMAND_BASE: fakeOrigin() }),
    FISH_WEB_DATA: directory, FISH_WEB_STORE_KEY: randomBytes(32).toString('hex'), FISH_WEB_TOKEN: token,
    FISH_WEB_MODEL: 'demo-model', FISH_WEB_COMMANDS: 'text-stats,xgd-qwen-chat-llm-test',
  };
  const start = () => createWebService(config, async () => { throw new Error('No external requests.'); });
  let service = await start();
  const worker = createWorker(async (url, options) => {
    if (url.origin !== secrets.FISH_WEB_ORIGIN) throw new Error();
    const result = await service.inject({
      method: options.method, url: url.pathname, headers: Object.fromEntries(options.headers),
      payload: options.body && Buffer.from(options.body),
    });
    return new Response(result.body, { status: result.statusCode, headers: { 'content-type': result.headers['content-type'] } });
  });
  return {
    worker, secrets, origin: fakeOrigin(), directory,
    restart: async () => { await service.close(); service = await start(); },
    close: async () => { await service.close(); await rm(directory, { recursive: true, force: true }); },
  };
}
