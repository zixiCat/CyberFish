import * as path from 'node:path';

export type SelectionAssistantConfig = {
  apiKey: string;
  baseUrl: string;
  model: string;
  promptFilePath: string;
  logFilePaths: string[];
};

const resolvePath = (value: string): string => {
  return path.isAbsolute(value) ? value : path.resolve(process.cwd(), value);
};

const resolveLogFilePaths = (value: string | undefined): string[] => {
  const logFilePaths = value
    ?.split(',')
    .map((candidate) => candidate.trim())
    .filter(Boolean);

  return (logFilePaths?.length ? logFilePaths : ['tmp/selection-assistant-log.md'])
    .map(resolvePath);
};

const normalizeBaseUrl = (value: string): string => value.replace(/\/+$/, '');

const defaultPromptFilePath = path.resolve(__dirname, '../../../assets/selection-assistant.prompt.md');

const resolvePromptFilePath = (value: string | undefined): string => {
  const normalizedValue = value?.trim();

  return normalizedValue ? resolvePath(normalizedValue) : defaultPromptFilePath;
};

export const readSelectionAssistantConfig = (env: NodeJS.ProcessEnv = process.env): SelectionAssistantConfig => ({
  apiKey: env.SELECTION_ASSISTANT_API_KEY?.trim() || env.OPENAI_API_KEY?.trim() || '',
  baseUrl: normalizeBaseUrl(env.SELECTION_ASSISTANT_BASE_URL?.trim() || env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1'),
  model: env.SELECTION_ASSISTANT_MODEL?.trim() || 'gpt-6.1-terra',
  promptFilePath: resolvePromptFilePath(env.SELECTION_ASSISTANT_PROMPT_PATH),
  logFilePaths: resolveLogFilePaths(env.SELECTION_ASSISTANT_LOG_PATH),
});
