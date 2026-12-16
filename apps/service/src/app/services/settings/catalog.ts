import { imageChoices, imageDefaults } from '../learning/image-options';

export const settingsCatalog = [
  { key: 'OPENAI_API_KEY', label: 'OpenAI API key', group: 'OpenAI', secret: true, placeholder: '', description: 'Shared by Assistant, Translation, and speech.' },
  { key: 'OPENAI_BASE_URL', label: 'OpenAI base URL', group: 'OpenAI', placeholder: 'https://api.openai.com/v1', description: '' },
  { key: 'SELECTION_ASSISTANT_MODEL', label: 'Assistant and Translation model', group: 'Assistant and Translation', placeholder: 'gpt-6.1-terra', description: '' },
  { key: 'SELECTION_ASSISTANT_SHORTCUT', label: 'Selection shortcut', group: 'Assistant and Translation', placeholder: 'Alt+Shift+0', description: 'Runs Assistant on text selected in another app.' },
  { key: 'SELECTION_ASSISTANT_API_KEY', label: 'Assistant API key override', group: 'Assistant and Translation', secret: true, placeholder: '', description: 'Leave unconfigured to use the shared OpenAI key.' },
  { key: 'SELECTION_ASSISTANT_BASE_URL', label: 'Assistant base URL override', group: 'Assistant and Translation', placeholder: '', description: 'Leave blank to use the shared OpenAI base URL.' },
  { key: 'SELECTION_ASSISTANT_PROMPT_PATH', label: 'Prompt file', group: 'Assistant and Translation', placeholder: 'Built-in prompt', description: 'Relative paths start in the CyberFish workspace.' },
  { key: 'SELECTION_ASSISTANT_LOG_PATH', label: 'Assistant log file', group: 'Assistant and Translation', placeholder: 'tmp/selection-assistant-log.md', description: '' },
  { key: 'SELECTION_SPEAKER_MODEL', label: 'Speech model', group: 'Speech', placeholder: 'gpt-live-1.1', description: '' },
  { key: 'SELECTION_SPEAKER_VOICE', label: 'Voice', group: 'Speech', placeholder: 'marin', description: '' },
  { key: 'SELECTION_SPEAKER_SHORTCUT', label: 'Read selection shortcut', group: 'Speech', placeholder: 'Ctrl+Shift+0', description: '' },
  { key: 'SELECTION_SPEAKER_MAX_INPUT_LENGTH', label: 'Maximum characters', group: 'Speech', placeholder: '600', description: '' },
  { key: 'SELECTION_SPEAKER_API_KEY', label: 'Speech API key override', group: 'Speech', secret: true, placeholder: '', description: 'Leave unconfigured to use the shared OpenAI key.' },
  { key: 'SELECTION_SPEAKER_BASE_URL', label: 'Speech base URL override', group: 'Speech', placeholder: '', description: 'Leave blank to use the shared OpenAI base URL.' },
  { key: 'CYBERFISH_PALETTE_SHORTCUT', label: 'Global Quick search shortcut', group: 'Desktop and commands', placeholder: 'CommandOrControl+Shift+Space', description: 'Ctrl+K always works inside CyberFish.' },
  { key: 'CYBERFISH_BASH_PATH', label: 'Bash executable', group: 'Desktop and commands', placeholder: 'Automatically find Git Bash', description: 'Full path to bash.exe, if needed.' },
  { key: 'XGD_LLM_BASE_URL', label: 'Command provider base URL', group: 'Commands', secret: true, placeholder: '',
    description: 'Enter the HTTPS API base for the Qwen scripts, including any version prefix. Changing providers requires replacing or clearing the saved key.' },
  { key: 'XGD_LLM_API_KEY', label: 'Qwen command key', group: 'Commands', secret: true, placeholder: '',
    description: 'Saved on this PC. Running a Qwen script sends its test request to this provider and may incur charges.' },
  ...Object.entries(imageChoices).map(([key, values]) => ({
    key: key as keyof typeof imageChoices, label: ({
      LEARN_IMAGE_ENABLED: 'Generate word and phrase GIFs', LEARN_IMAGE_MODEL: 'Image model', LEARN_IMAGE_SIZE: 'Frame size',
      LEARN_IMAGE_QUALITY: 'Rendering quality', LEARN_IMAGE_COMPLEXITY: 'Planning complexity',
      LEARN_IMAGE_FRAMES: 'Frames per loop', LEARN_IMAGE_FRAME_MS: 'Frame delay (ms)',
    } as Record<string, string>)[key], group: 'Learning images',
    placeholder: imageDefaults[key as keyof typeof imageDefaults],
    description: key === 'LEARN_IMAGE_COMPLEXITY' ? 'High gives the model more time to plan the scene. Lower it for faster GIFs. Rendering quality is separate.'
      : key === 'LEARN_IMAGE_FRAME_MS' ? '200 ms = 5 fps. Nine frames make a short 1.8-second loop; text appears first.'
      : key === 'LEARN_IMAGE_QUALITY' ? 'Anime-style GIFs use High rendering quality by default. Planning complexity is separate.'
      : key === 'LEARN_IMAGE_SIZE' ? 'Auto lets the API fit its GIF limits; prompts request a compact square scene.'
      : key === 'LEARN_IMAGE_MODEL' ? 'Sunburst is the default for detailed visual work. Uses the existing Assistant connection; model and GIF preview access are required.' : '',
    options: values.map(value => ({ label: value, value })),
  })),
] as const;

export type SettingKey = (typeof settingsCatalog)[number]['key'];

export const legacySettings: Partial<Record<SettingKey, string>> = {
  CYBERFISH_BASH_PATH: 'CYBERCAT_BASH_PATH',
  CYBERFISH_PALETTE_SHORTCUT: 'CYBERCAT_PALETTE_SHORTCUT',
};
