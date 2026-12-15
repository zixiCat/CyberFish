// The public OpenAI API is the sole Learning destination. Keep this server-side.
export const openAIBase = 'https://api.openai.com/v1';
export const defaultTextModel = 'gpt-6.1-terra';

export function openAIDestination(base) {
  if (!base) return true;
  try {
    const url = new URL(base);
    return url.origin === new URL(openAIBase).origin && !url.username && !url.password &&
      !url.search && !url.hash && ['', '/v1', '/v1/responses', '/responses'].includes(url.pathname.replace(/\/+$/, ''));
  } catch { return false; }
}

export function commandProvider(input) {
  if (typeof input !== 'string' || !/^https:\/\//i.test(input) || input.length > 2048 ||
      /[\s\\?#@]/.test(input)) return '';
  try {
    const url = new URL(input);
    const host = url.hostname;
    if (url.username || url.password || !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/i.test(host) ||
        /(?:^|\.)(?:localhost|local|internal|home|lan|arpa|onion|localdomain)$/i.test(host) ||
        host === new URL(openAIBase).hostname) return '';
    return url.href.replace(/\/+$/, '');
  } catch { return ''; }
}

// Match desktop's minimum-effort policy. Only retry explicit parameter rejections.
export function nextReasoning(model, effort, status, detail) {
  const message = typeof detail?.message === 'string' ? detail.message : '';
  const reasoning = detail?.param ? /^reasoning(?:[._]effort)?$/.test(detail.param) : /reasoning/i.test(message);
  if (status !== 400 || !reasoning || !effort ||
      (!/^unsupported_(value|parameter)$/.test(detail?.code) && !/unsupported|not supported|does not support/i.test(message))) return null;
  if (detail.code === 'unsupported_parameter' || /unsupported parameter/i.test(message)) {
    return /^(?:gpt-(?:[5-9]|[1-9]\d)|o[134](?:-|$))/i.test(model) ? null : 'omit';
  }
  const allowed = message.match(/supported values(?: are)?\s*:\s*([\s\S]*)/i)?.[1]?.match(/\b(?:none|minimal|low|medium|high|xhigh|max)\b/g);
  const choices = ['none', 'minimal', 'low'];
  return choices.slice(choices.indexOf(effort) + 1).find(v => !allowed || allowed.includes(v)) || null;
}
