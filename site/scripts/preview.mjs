// Local validation only. A synthetic identity, temporary files and zero outbound calls.
import { Readable } from 'node:stream';
import { createServer } from 'node:http';
import { fixture } from './fixture.mjs';
import { hostedFixture } from './hosted-fixture.mjs';

const state = process.argv[2] ? await fixture(process.argv[2]) : hostedFixture();
const host = '127.0.0.1';
const server = createServer(async (req, res) => {
  try {
    const origin = 'http:' + '//' + host + ':' + server.address().port;
    if (req.headers.host !== new URL(origin).host) { res.writeHead(403).end(); return; }
    if (req.url === '/phone-preview') {
      res.writeHead(200, { 'content-type': 'text/html' }).end('<style>body{margin:0;display:flex;gap:10px;align-items:flex-start}iframe{border:0}</style><iframe width="390" height="760" src="/"></iframe><iframe width="360" height="760" src="/unconfigured#learn"></iframe><iframe width="320" height="760" src="/"></iframe>');
      return;
    }
    const headers = new Headers({ ...req.headers,
      'oai-authenticated-user-id': req.headers.referer?.includes('/unconfigured') ? 'empty-user' : 'local-test' });
    const options = { headers, method: req.method };
    if (req.method === 'POST') Object.assign(options, { body: req, duplex: 'half' });
    const result = await state.worker.fetch(new Request(new URL(req.url, origin), options), state.secrets);
    const outgoing = Object.fromEntries(result.headers);
    if (req.url === '/unconfigured') outgoing['referrer-policy'] = 'same-origin';
    if (req.url === '/sw.js') { res.writeHead(404).end(); return; }
    res.writeHead(result.status, outgoing);
    if (!result.body) return res.end();
    const source = Readable.fromWeb(result.body);
    res.on('close', () => source.destroy());
    source.on('error', () => res.destroy()).pipe(res);
  } catch { res.writeHead(500).end(); }
});
server.listen(0, host, () => process.stdout.write('Preview port ' + server.address().port + '\n'));
const close = () => server.close(async () => { await state.close(); process.exit(0); });
process.on('SIGINT', close);
process.on('SIGTERM', close);
setTimeout(close, 1200000).unref();
