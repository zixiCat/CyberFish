export interface ProviderIds { requestId?: string; responseId?: string }
export function recordProviderIds(target: ProviderIds, requestId: unknown, responseId: unknown, ...secrets: string[]): void;
export function memoryGifRequest(model: string, input: string, settings: {
  model: string; size: string; quality: string; complexity: string; frame_count: number; frame_duration_ms: number;
}): Record<string, unknown>;
export function memoryGifResult(response: unknown): string | undefined;
