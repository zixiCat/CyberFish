// These settings apply to the image_generation tool, independently of the text model.
export const imageChoices = {
  LEARN_IMAGE_ENABLED: ['on', 'off'],
  LEARN_IMAGE_MODEL: ['gpt-image-2.6-sunburst', 'gpt-image-2.6-flare'],
  LEARN_IMAGE_SIZE: ['auto', '1024x1024'],
  LEARN_IMAGE_QUALITY: ['low', 'medium', 'high'],
  LEARN_IMAGE_COMPLEXITY: ['low', 'medium', 'high'],
  LEARN_IMAGE_FRAMES: ['4', '6', '9'],
  LEARN_IMAGE_FRAME_MS: ['200', '250', '500'],
} as const;
export const imageDefaults = {
  LEARN_IMAGE_ENABLED: 'on', LEARN_IMAGE_MODEL: 'gpt-image-2.6-sunburst',
  LEARN_IMAGE_SIZE: 'auto', LEARN_IMAGE_QUALITY: 'high', LEARN_IMAGE_COMPLEXITY: 'high',
  LEARN_IMAGE_FRAMES: '9', LEARN_IMAGE_FRAME_MS: '200',
};
export function readLearningImageOptions(env: NodeJS.ProcessEnv = process.env) {
  const value = (key: keyof typeof imageChoices) => {
    const candidate = env[key]?.trim() || imageDefaults[key];
    if (!(imageChoices[key] as readonly string[]).includes(candidate)) throw new Error(`Unsupported ${key}. Choose a supported value in Settings.`);
    return candidate;
  };
  return {
    enabled: value('LEARN_IMAGE_ENABLED') === 'on', model: value('LEARN_IMAGE_MODEL'),
    size: value('LEARN_IMAGE_SIZE'), quality: value('LEARN_IMAGE_QUALITY'),
    complexity: value('LEARN_IMAGE_COMPLEXITY'), frame_count: Number(value('LEARN_IMAGE_FRAMES')),
    frame_duration_ms: Number(value('LEARN_IMAGE_FRAME_MS')),
  };
}
