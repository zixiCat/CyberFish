import assert from 'node:assert/strict';
import test from 'node:test';
import { createReadout } from '../client/speech.js';

const tick = () => new Promise(resolve => setImmediate(resolve));
function setup(block = false) {
  const actions = [], streams = [], errors = [], nodes = [], states = [];
  class Context {
    currentTime = 1;
    state = 'running';
    constructor() { actions.push('create'); }
    async resume() { actions.push('resume'); if (block) throw Error('private'); }
    async close() { actions.push('close'); }
    createBuffer(channels, length, rate) {
      const data = new Float32Array(length);
      return { getChannelData: () => data, data, channels, rate, duration: length / rate };
    }
    createBufferSource() {
      const node = { connect() {}, disconnect() {}, stop() { this.stopped = true; }, start(at) { this.at = at; } };
      nodes.push(node);
      return node;
    }
  }
  class Stream extends EventTarget {
    constructor(url, init) { super(); this.url = url; this.payload = JSON.parse(init.payload); streams.push(this); }
    stream() { actions.push('request'); }
    close() { this.closed = true; }
    emit(type, data) { this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) })); }
    audio() {
      this.emit('format', { encoding: 'pcm16le', channels: 1, rate: 24000 });
      this.emit('audio', { pcm: 'AID/fw==' });
    }
  }
  const player = createReadout(Context, Stream, state => states.push(state), msg => errors.push(msg));
  player.toggle('omni');
  return { player, actions, streams, errors, nodes, states };
}

test('resume on the original tap, schedule streamed PCM in order, replay without a second request', async () => {
  const { player, actions, streams, nodes, errors, states } = setup();
  assert.deepEqual(actions, ['create', 'resume']);
  await tick();
  assert.equal(actions.at(-1), 'request');
  const [stream] = streams;
  assert.equal(stream.url, '/api/learn/speech/run');
  assert.deepEqual(stream.payload, { text: 'omni' });
  stream.audio();
  stream.emit('audio', { pcm: 'AID/fw==' });
  assert.equal(nodes[0].buffer.rate, 24000);
  assert.equal(nodes[0].buffer.channels, 1);
  assert.deepEqual([...nodes[0].buffer.data], [-1, 32767 / 32768]);
  assert(nodes[1].at > nodes[0].at);
  assert.deepEqual(states.at(-1), { active: true, loading: false });
  stream.emit('done', { verified: true });
  nodes[0].onended();
  nodes[1].onended();
  assert.equal(states.at(-1).active, false);
  player.toggle('omni');
  assert.equal(actions.at(-1), 'resume');
  await tick();
  assert.equal(streams.length, 1);
  assert.equal(nodes.length, 4);
  player.toggle('omni');
  assert(nodes[2].stopped && nodes[3].stopped);
  player.dispose();
  player.start('omni');
  await tick();
  assert.equal(streams.length, 2);
  player.dispose();
  assert.deepEqual(errors, []);
});

test('cancel and supersede discard late events, partial and unverified clips', async () => {
  const { player, streams, nodes, errors } = setup();
  await tick();
  player.toggle('omni');
  assert(streams[0].closed);
  player.start('omni');
  await tick();
  streams[1].audio();
  player.start('next');
  assert(nodes[0].stopped && streams[1].closed);
  await tick();
  streams[1].emit('speechError', { code: 'access' });
  streams[0].audio();
  assert.equal(nodes.length, 1);
  streams[2].audio();
  streams[2].emit('done', { verified: false });
  nodes[1].onended();
  player.start('next');
  await tick();
  assert.equal(streams.length, 4);
  player.dispose();
  assert.deepEqual(errors, []);
});

test('playback blocked before billing, generation and format errors stay distinct', async () => {
  const blocked = setup(true);
  await tick();
  assert.match(blocked.errors[0], /blocked/);
  assert.equal(blocked.streams.length, 0);
  for (const [type, data, match] of [
    ['speechError', { code: 'key' }, /OpenAI rejected/],
    ['speechError', { code: 'model' }, /gpt-live-1.1/],
    ['speechError', { code: 'private' }, /finish generating/],
    ['error', {}, /connect to CyberFish/],
    ['format', { rate: 8000 }, /format/],
    ['audio', { pcm: 'AA==' }, /format/],
    ['done', {}, /finish generating/],
  ]) {
    const { player, streams, errors } = setup();
    await tick();
    if (type === 'audio') streams[0].audio();
    streams[0].emit(type, data);
    assert.match(errors[0], match);
    assert(streams[0].closed);
    player.dispose();
  }
});
