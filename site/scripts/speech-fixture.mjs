// Test-only GPT-Live transport. Emit a short chime without external calls.
export function speechFixture() {
  const socket = new EventTarget();
  const sent = [];
  let closed = false, emitted = false, text;
  function receive(type, fields = {}) {
    if (!closed) socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type, ...fields }) }));
  }
  socket.accept = () => {};
  socket.close = () => { closed = true; };
  socket.send = message => {
    const event = JSON.parse(message);
    sent.push(event);
    if (event.type === 'session.start') {
      text = JSON.parse(event.session.input[0].content[0].text.split('extra words: ').slice(1).join('extra words: '));
      queueMicrotask(() => receive('session.started'));
    } else if (event.type === 'session.input_audio.append' && !emitted) {
      emitted = true;
      if (text === 'mock-hang') return;
      if (text === 'mock-access') return receive('error', { error: { code: 'forbidden', message: 'private detail' } });
      if (text === 'mock-format') return receive('session.output_audio.delta', { delta: 'AA==' });
      if (text === 'mock-disconnect') return socket.dispatchEvent(new Event('close'));
      const bytes = Buffer.alloc(4800);
      receive('session.output_transcript.delta', { delta: text });
      for (let i = 0; i < 8; i++) {
        for (let j = 0; j < 2400; j++) {
          const phase = j / 2400;
          bytes.writeInt16LE(Math.round(3000 * Math.sin(2 * Math.PI * phase * (i < 4 ? 44 : 66))), j * 2);
        }
        receive('session.output_audio.delta', { delta: bytes.toString('base64') });
      }
    } else if (event.type === 'session.close') receive('session.closed', { reason: 'close_requested' });
  };
  return { response: { status: 101, webSocket: socket }, sent, closed: () => closed };
}
