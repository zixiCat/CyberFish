// Keep only bounded provider identifiers on the existing Learning status events.
function recordProviderIds(target, requestId, responseId, ...secrets) {
  const safe = value => typeof value === 'string' && !secrets.some(key => key && value.includes(key));
  if (safe(requestId) && /^(?:req_[a-zA-Z0-9_-]{1,128}|[a-f0-9-]{16,64})$/.test(requestId)) target.requestId = requestId;
  if (safe(responseId) && /^resp_[a-zA-Z0-9_-]{1,128}$/.test(responseId)) target.responseId = responseId;
}

// The outer model invokes one built-in tool. GIF controls belong to the image model.
function memoryGifRequest(model, input, settings) {
  return {
    model, input, store: true, reasoning: { effort: 'none' },
    tool_choice: { type: 'image_generation' }, max_tool_calls: 1,
    tools: [{ type: 'image_generation', action: 'generate', ...settings,
      output_format: 'gif', background: 'opaque', moderation: 'auto' }],
  };
}

function memoryGifResult(response) {
  if (response?.status !== 'completed' || response.error || !Array.isArray(response.output)) return;
  const images = response.output.filter(item => item?.type === 'image_generation_call');
  const image = images[0];
  if (images.length !== 1 || image.status !== 'completed') return;
  const data = image.result;
  if (typeof data === 'string' && data.length <= 45 * 1024 * 1024 && /^[A-Za-z0-9+/\r\n]+={0,2}$/.test(data)) return data;
}

module.exports = { recordProviderIds, memoryGifRequest, memoryGifResult };
