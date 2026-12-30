const activeLearners = new Map();

function streamLearning(request, user, connection, inputText, transport) {
  if ((activeLearners.get(user) || 0) >= 2) return json('Wait for a Learning request to finish.', 429);
  const controller = new AbortController();
  const stop = () => controller.abort();
  request.signal?.addEventListener('abort', stop, { once: true });
  const encoder = new TextEncoder();
  const entry = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), inputText, outputText: '',
    status: 'loading', promptFilePath: '', model: connection.model, errorMessage: '' };
  let cancelled = false;
  const body = new ReadableStream({
    async start(stream) {
      activeLearners.set(user, (activeLearners.get(user) || 0) + 1);
      const write = text => { if (!cancelled) stream.enqueue(encoder.encode(text)); };
      const timeout = setTimeout(stop, 60000);
      const tick = setInterval(() => write(': learning\n\n'), 15000);
      try {
        write(eventText('entry', { entry }));
        let imageScene, imageTask;
        entry.outputText = await providerResult(connection, inputText, controller.signal, transport, entry, (outputText, scene) => {
          if (imageScene && !sameMemoryScene(imageScene, scene)) throw new LearningFailure('format');
          if (scene && !imageTask) {
            imageScene = scene;
            imageTask = imageTicket(user, connection.apiKey, scene).then(ticket => {
              if (controller.signal.aborted || entry.status !== 'streaming') return;
              entry.image = ticket;
              if (!controller.signal.aborted && entry.status === 'streaming') write(eventText('entry', { entry }));
            });
            imageTask.catch(() => {});
          }
          entry.status = 'streaming';
          entry.outputText = outputText;
          write(eventText('entry', { entry: { ...entry, status: 'streaming', outputText } }));
        });
        const lesson = JSON.parse(entry.outputText);
        if (imageScene && !sameMemoryScene(imageScene, lesson)) throw new LearningFailure('format');
        if (imageTask) await imageTask;
        else entry.image = await imageTicket(user, connection.apiKey, lesson);
        entry.status = 'complete';
      } catch (error) {
        entry.status = 'error';
        entry.outputText = '';
        delete entry.image;
        entry.errorCode = controller.signal.aborted ? 'timeout' :
          error instanceof LearningFailure ? error.code : 'network';
        if (!cancelled && !request.signal?.aborted) console.warn('Learning failed', entry.errorCode);
      } finally {
        clearTimeout(timeout);
        clearInterval(tick);
        request.signal?.removeEventListener('abort', stop);
        stop();
        const remaining = activeLearners.get(user) - 1;
        if (remaining) activeLearners.set(user, remaining);
        else activeLearners.delete(user);
        write(eventText('entry', { entry }) + eventText('done', {}));
        if (!cancelled) stream.close();
      }
    },
    cancel() { cancelled = true; stop(); },
  });
  return new Response(body, { headers: eventHeaders });
}
