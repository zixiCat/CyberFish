# CyberFish web service

This is a separate Node 24 process for the authenticated CyberFish Site. Run it on a dedicated service host. The Electron build keeps its embedded local backend, Windows scripts and local configuration. Neither side reads or syncs the other side's settings.

## Setup

1. Install the repository dependencies with `npm ci` from the repository root. The service uses the existing Fastify and TypeBox packages.
2. Supply the following variables through the service host's runtime secret manager. Do not use the desktop environment file or expose these values to a browser build.
3. Run `node apps/web-service/start.mjs` from the repository root. The listener accepts only a loopback bind. Use one process per storage directory. Run it under a dedicated account with a private, persistent directory outside any checkout or served files.
4. For hosted use, arrange an authenticated HTTPS route from the Site Worker to this process via a trusted gateway on the service host. Keep the listener private. Preserve authorization and subject headers, disable response buffering for SSE, allow at least 65 seconds, and disable logging of request bodies, URLs and credentials. Never route to Electron.
5. Configure the existing Site Worker with server-only secrets `FISH_WEB_ORIGIN` (the service gateway HTTPS origin without path, credentials, query or fragment) and `FISH_WEB_TOKEN` (the same shared secret). Preserve the Site's access policy. Use the existing Site build instructions. The Site and service are separate deployment units.
6. In the signed-in Site open Settings, choose the text model, enter the desired provider keys and save. Reload to verify the model and configured indicators. Blank keys preserve the old value. Use the clear controls to remove a key. Old Site storage remains untouched. Keys must be re-entered for the new service.

| Service variable | Required value |
| --- | --- |
| `FISH_WEB_BIND` | Explicit IPv4 or IPv6 loopback address |
| `FISH_WEB_PORT` | Available port from 1 through 65535 |
| `FISH_WEB_TOKEN` | Independent random 32-byte shared secret, encoded as 64 lowercase hex characters |
| `FISH_WEB_STORE_KEY` | Different random 32-byte encryption key, same encoding, retained across restarts on the service host only |
| `FISH_WEB_DATA` | Absolute path to private persistent storage |
| `FISH_WEB_MODEL` | Optional initial text model identifier, defaults to `gpt-6.1-terra` |
| `FISH_WEB_COMMANDS` | Comma-separated subset of the exact operation names below. No wildcard or default |
| `FISH_WEB_COMMAND_BASE` | Optional trusted HTTPS API base for the Qwen checks, including any version prefix |

Learning sends `store: true` for new lessons and newly generated memory GIFs.
Open [Platform Logs → Responses](https://platform.openai.com/logs)
in the organization and project of the key used on that device or web account.
Each new GIF uses a separate response with the configured text model and one
forced `image_generation` call. The selected image model appears inside that
call. The outer model can add token charges. Cached GIFs make no new call.
Old requests are not backfilled. OpenAI can retain prompts, lesson content and
image output under its [data controls](https://developers.openai.com/api/docs/guides/your-data).
Zero Data Retention overrides storage. The final SSE status includes validated
`responseId` and `requestId` values when available. GIF bytes stay out of status events.

Learning uses the official OpenAI Responses API with the user's OpenAI key. The retired FISH_WEB_LEARNING_BASE setting no longer selects a destination. Keys bound to a different provider stay inactive until explicitly replaced or cleared. For XGD only, set a trusted HTTPS command base without credentials, queries or fragments. Missing XGD configuration leaves Learning and local text statistics available. Redirects are rejected. Changing providers requires users to replace keys. Back up the encryption key separately. Loss of that key makes stored settings unreadable.

## Commands

- `text-stats` computes word, Unicode character and line counts for up to 4,000 characters. It needs no paid provider. Use this operation alone for a first smoke test.
- `xgd-qwen-chat-llm-test` and `xgd-qwen-chat-omni-test` send the desktop sample chat request.
- `xgd-qwen-embed-test` reports vector sizes and sample values from the three desktop inputs.
- `xgd-qwen-rerank-test` displays the returned document order and scores.

Provider calls may incur charges. Each Qwen operation takes an empty argument object. View shows the fixed payload before running. Clipboard commands stay on Windows. No shell, executable path, user-specified destination or desktop bridge is available.

The standalone service restricts XGD requests to its operator-configured destination. The private hosted Site runs independently and stores the command URL and key per web account. Both use the same server-only modules `web-providers.mjs` and `web-operations.mjs`. Keep their Site copies under `worker/` identical when publishing.

## Validation and trust boundary

Run `node --test apps/web-service/server.test.mjs`. The Site's integration test also exercises the real Fastify app in memory. Both use temporary files, random test material and no external requests.

The Worker trusts the Sites identity injected by the hosting platform. It authorizes same-origin requests, hashes the Site user ID and creates fresh headers. The service trusts the authenticated Worker to assert that subject. Treat a compromised shared token as access to every service account and rotate it on both sides. Each user's settings file uses AES-256-GCM with the subject as authenticated data. Saves are serialized per user with revision checks and atomic replacement. The service does not retain command output or Learning text.
