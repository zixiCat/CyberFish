import { FastifyInstance } from 'fastify';
// This standalone CJS asset is copied by the service build and shared with the web service.
// eslint-disable-next-line @nx/enforce-module-boundaries
import { createLessonPreview } from '../../../../../shared/learning/lesson-preview.cjs';
import fp from 'fastify-plugin';
import type { UiohookKeyboardEvent } from 'uiohook-napi';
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
import {
  getGlobalSelectedText,
  matchesHotkey,
  parseHotkey,
  registerGlobalKeydownListener,
} from '../automation/selection-shortcuts';

export default fp(async function selectionAssistantPlugin(fastify: FastifyInstance) {
  const config = readSelectionAssistantConfig();
  const hotkey = parseHotkey(config.shortcut);
  const controller = createSelectionAssistantController(hotkey.shortcut, null);
  const run = createSelectionAssistantRunner({
    config,
    controller,
    readSelectedText: getGlobalSelectedText,
    generate: async (inputText, onDelta, signal, ids) => {
      const prompts = buildSelectionAssistantPrompts(config.promptFilePath, inputText);
      const output = await generateSelectionAssistantResponse(config, {
        ...prompts, systemPrompt: `${prompts.systemPrompt}\n\n${learningInstructions}`,
      }, createLessonPreview(inputText, onDelta, [config.apiKey]), signal, ids);
      const result = parseLearningResult(output, inputText);
      if (result.kind === 'word' && result.correction && await isKnownEnglishWord(inputText)) result.correction = null;
      const lesson = JSON.stringify(result);
      if (config.apiKey && lesson.includes(config.apiKey)) throw new Error('Invalid Learning output.');
      return lesson;
    },
    appendOutput: (outputText) => appendSelectionAssistantOutput(config.logFilePaths, outputText),
    onError: (err) => fastify.log.error({ err }, 'Selection assistant task failed.'),
  });

  fastify.decorate('selectionAssistant', { ...controller, run });

  const onKeyDown = (event: UiohookKeyboardEvent): void => {
    if (!matchesHotkey(hotkey, event)) return;
    if (!run()) {
      fastify.log.warn('Selection assistant ignored a trigger while work was already in progress.');
    }
  };
  const stopListening = registerGlobalKeydownListener(onKeyDown);

  fastify.log.info(
    {
      logFilePaths: config.logFilePaths,
      model: config.model,
      promptFilePath: config.promptFilePath,
      shortcut: hotkey.shortcut,
    },
    'Selection assistant started.'
  );

  fastify.addHook('onClose', async () => {
    stopListening();
  });
});
