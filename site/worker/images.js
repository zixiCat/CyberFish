async function imageResponse(request, env, path, user, key, model, settings, ticket, transport) {
  const prefix = 'learning-gifs/' + await imageScope(user) + '/';
  const bucket = env.SETTINGS;
  if (!bucket) return json('GIF storage unavailable.', 503);
  const match = gifRoute.exec(path);
  if (match) {
    const image = await bucket.get(prefix + match[1] + (match[2] || '') + '.gif');
    if (!image) return json('Image not found.', 404);
    const body = match[2] ? image.body || await image.arrayBuffer() : loopingGif(new Uint8Array(await image.arrayBuffer()));
    return new Response(body, { headers: {
      'content-type': 'image/gif', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
    } });
  }
  const store = {
    async get(id) {
      const item = await bucket.get(prefix + id + '.gif');
      return item ? new Uint8Array(await item.arrayBuffer()) : null;
    },
    async put(id, bytes, preview) {
      const options = { httpMetadata: { contentType: 'image/gif', cacheControl: 'private, no-store' } };
      await bucket.put(prefix + id + '.preview.gif', preview, options);
      await bucket.put(prefix + id + '.gif', bytes, options);
      // Retention is best effort and never deletes other settings or lessons.
      try {
        const files = await bucket.list({ prefix });
        const oldest = files.objects.filter(o => !o.key.endsWith('.preview.gif'))
          .sort((a, b) => b.uploaded - a.uploaded).slice(100);
        if (oldest.length) await bucket.delete(oldest.flatMap(o => [o.key, o.key.replace(/\.gif$/, '.preview.gif')]));
      } catch { /* keep the completed result */ }
    },
  };
  const controller = new AbortController();
  const stop = () => controller.abort();
  request.signal?.addEventListener('abort', stop, { once: true });
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    async start(stream) {
      const write = text => { if (stream.desiredSize !== null) stream.enqueue(encoder.encode(text)); };
      const timeout = setTimeout(stop, 120000);
      const tick = setInterval(() => write(': generating\n\n'), 15000);
      try {
        write(': generating\n\n');
        const result = await renderWordImage({ user, key, model, settings, ticket, store, transport, signal: controller.signal });
        write(eventText('image', result));
      } catch {
        write(eventText('image', { phase: 'error', message: 'Could not prepare the memory GIF.' }));
      } finally {
        clearInterval(tick);
        clearTimeout(timeout);
        request.signal?.removeEventListener('abort', stop);
        write(eventText('done', {}));
        if (stream.desiredSize !== null) stream.close();
      }
    },
    cancel: stop,
  });
  return new Response(body, { headers: eventHeaders });
}
