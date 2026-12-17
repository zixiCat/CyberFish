import { captureRequestFailure, recordProviderIds, type ProviderIds } from '../../services/learning/responses';
import OpenAI from 'openai';
import type { SelectionAssistantConfig } from './config';
import { withMinimumReasoning } from '../../services/openai-reasoning';

export const generateSelectionAssistantResponse = async (
  config: Pick<SelectionAssistantConfig, 'apiKey' | 'baseUrl' | 'model'>,
  prompts: {
    systemPrompt: string;
    userPrompt: string;
  },
  onDelta: (outputText: string) => void,
  signal?: AbortSignal,
  ids: ProviderIds = {},
): Promise<string> => {
  const client = new OpenAI({
    apiKey: config.apiKey,
    baseURL: config.baseUrl,
    maxRetries: 0,
  });
  const terra = config.model === 'gpt-6.1-terra';
  // Standard mode and no summary are the Responses defaults. Never retry
  // Terra with a different effort, even if a custom endpoint rejects none.
  const create = (reasoning: OpenAI.Reasoning | undefined) => client.responses.create({
    model: config.model,
    reasoning,
    ...(terra && { text: { format: { type: 'text' as const }, verbosity: 'low' as const } }),
    stream: true,
    store: true,
    instructions: prompts.systemPrompt,
    input: prompts.userPrompt,
  }, { signal }).withResponse();
  const request = terra ? create({ effort: 'none' }) : withMinimumReasoning(config, create);
  const { data: stream, request_id } = await request.catch(captureRequestFailure(ids, config.apiKey));

  recordProviderIds(ids, request_id, undefined, config.apiKey);
  let outputText = '';
  let completed = false;

  for await (const event of stream) {
    if ('response' in event) recordProviderIds(ids, undefined, event.response?.id, config.apiKey);
    if (event.type === 'error') {
      throw new Error(event.message);
    }
    if (event.type === 'response.failed') {
      throw new Error(event.response.error?.message || 'The selection assistant provider failed to generate a response.');
    }
    if (event.type === 'response.incomplete') {
      throw new Error('The selection assistant provider returned an incomplete response. Try again.');
    }
    if (event.type === 'response.completed') {
      const parts = (event.response.output ?? []).flatMap(item => item.type === 'message' ? item.content : []);
      if (parts.some(part => part.type === 'refusal')) throw new Error('The provider declined this input.');
      outputText = parts.map(part => part.type === 'output_text' ? part.text : '').join('') || outputText;
      completed = true;
      break;
    }
    if (event.type === 'response.output_text.delta' && event.delta) {
      outputText += event.delta;
      onDelta(outputText);
    }
  }

  if (!completed) {
    throw new Error('The selection assistant provider stopped before completing the response. Try again.');
  }
  if (!outputText.trim()) {
    throw new Error('The selection assistant provider returned no answer. Try again.');
  }
  return outputText.trim();
};
