// These settings apply to the image_generation tool, independently of the text model.
export const imageChoices = {
  LEARN_IMAGE_ENABLED: ['on', 'off'],
  LEARN_IMAGE_MODEL: ['gpt-image-2.6-sunburst', 'gpt-image-2.6-flare'],
  LEARN_IMAGE_SIZE: ['auto', '1024x1024'],
  LEARN_IMAGE_QUALITY: ['low', 'medium', 'high'],
  LEARN_IMAGE_COMPLEXITY: ['low', 'medium', 'high'],
  LEARN_IMAGE_FRAMES: ['4', '6', '9'],
  LEARN_IMAGE_FRAME_MS: ['200', '250', '500'],
};
export const imageDefaults = {
  LEARN_IMAGE_ENABLED: 'on', LEARN_IMAGE_MODEL: 'gpt-image-2.6-sunburst',
  LEARN_IMAGE_SIZE: 'auto', LEARN_IMAGE_QUALITY: 'high', LEARN_IMAGE_COMPLEXITY: 'high',
  LEARN_IMAGE_FRAMES: '9', LEARN_IMAGE_FRAME_MS: '200',
};

export function imageSettings(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.entries(input).some(([key, value]) => !Object.hasOwn(imageChoices, key) || !imageChoices[key].includes(value)))
    throw new Error('Invalid Learning image settings.');
  return { ...imageDefaults, ...input };
}
