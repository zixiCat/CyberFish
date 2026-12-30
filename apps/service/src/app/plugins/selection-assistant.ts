import { FastifyInstance } from 'fastify';
// This standalone CJS asset is copied by the service build and shared with the web service.
// eslint-disable-next-line @nx/enforce-module-boundaries
import { createLessonPreview, sameMemoryScene, type MemoryScene } from '../../../../../shared/learning/lesson-preview.cjs';
import fp from 'fastify-plugin';
import {
  appendSelectionAssistantOutput,
  buildSelectionAssistantPrompts,
  createSelectionAssistantController,
  generateSelectionAssistantResponse,
  readSelectionAssistantConfig,
} from '../automation/selection-assistant';
import { createSelectionAssistantRunner } from '../automation/selection-assistant/runner';
import { learningInstructions, parseLearningResult } from '../services/learning/learning-result';
import { isKnownEnglishWord } from '../services/translation/english-spelling';

export default fp(async function selectionAssistantPlugin(fastify: FastifyInstance) {
  const config = readSelectionAssistantConfig();
  const controller = createSelectionAssistantController();
  const run = createSelectionAssistantRunner({
    config,
    controller,
    generate: async (inputText, onDelta, signal, ids) => {
      const prompts = buildSelectionAssistantPrompts(config.promptFilePath, inputText);
      let imageScene: MemoryScene | undefined;
      const output = await generateSelectionAssistantResponse(config, {
        ...prompts, systemPrompt: `${prompts.systemPrompt}\n\n${learningInstructions}`,
      }, createLessonPreview(inputText, (snapshot, scene) => {
        if (imageScene && !sameMemoryScene(imageScene, scene)) throw new Error('Learning changed the selected meaning. Try again.');
        imageScene = scene;
        onDelta(snapshot, scene);
      }, [config.apiKey]), signal, ids);
      const result = parseLearningResult(output, inputText);
      if (imageScene && !sameMemoryScene(imageScene, result)) throw new Error('Learning changed the selected meaning. Try again.');
      if (result.kind === 'word' && result.correction && await isKnownEnglishWord(inputText)) result.correction = null;
      const lesson = JSON.stringify(result);
      if (config.apiKey && lesson.includes(config.apiKey)) throw new Error('Invalid Learning output.');
      return lesson;
    },
    appendOutput: (outputText) => appendSelectionAssistantOutput(config.logFilePaths, outputText),
    onError: (err) => fastify.log.error({ err }, 'Selection assistant task failed.'),
  });

  fastify.decorate('selectionAssistant', { ...controller, run });

  fastify.log.info(
    {
      logFilePaths: config.logFilePaths,
      model: config.model,
      promptFilePath: config.promptFilePath,
    },
    'Selection assistant started.'
  );
});
