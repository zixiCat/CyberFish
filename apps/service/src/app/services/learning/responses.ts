// Shared with the standalone service and hosted Worker. Copied by the service build.
// eslint-disable-next-line @nx/enforce-module-boundaries
import { recordProviderIds, memoryGifRequest, memoryGifResult, type ProviderIds } from '../../../../../../shared/learning/responses.cjs';

export { recordProviderIds, memoryGifRequest, memoryGifResult, type ProviderIds };

// SDK HTTP failures arrive before a response stream or tool output is available.
export function captureRequestFailure(ids: ProviderIds, key: string) {
  return (error: unknown): never => {
    const failure = error as { requestID?: string };
    recordProviderIds(ids, failure?.requestID, undefined, key);
    throw error;
  };
}
