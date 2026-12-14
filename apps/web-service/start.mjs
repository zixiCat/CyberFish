import { createWebService } from './server.mjs';

try {
  const { FISH_WEB_BIND: host, FISH_WEB_PORT: port } = process.env;
  if (!['127.0.0.1', '::1'].includes(host) || !/^\d{1,5}$/.test(port ?? '') || !+port || +port > 65535)
    throw new Error();
  const app = await createWebService(process.env);
  await app.listen({ host, port: Number(port) });
  process.stdout.write('CyberFish web service ready.\n');
} catch {
  process.stderr.write('Could not start CyberFish web service. Check runtime settings and private storage.\n');
  process.exitCode = 1;
}
