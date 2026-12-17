# CyberFish mobile Site

The CyberFish repository owns desktop and hosted web. From its root, run `npm run site:test` to assemble and test a local Worker under `tmp/site`. The assembler supplies the root package version, Learning helpers, provider modules and artwork. Settings always shows the desktop release label.

For publishing, open the existing Site with the Sites workflow in a temporary directory outside the project. Run `node scripts/build-site.mjs <checkout-path> <project-id>` from the CyberFish root to prepare that clean checkout, then use the Sites build and packaging workflow there. Never edit a generated checkout as the source of truth or add it as a Git remote. Preserve its project ID, audience, storage binding and per-user object keys. The Worker runs independently of Windows.

## Hosted mode

The default Worker uses the Sites-authenticated visitor ID and the original R2 record. Settings follows the desktop OpenAI and Commands sections. Enter only the OpenAI API key for Learning. The server uses the official Responses API and the default desktop text model. Blank fields retain saved values. Keys previously bound to other providers stay inactive until explicitly replaced or cleared. Never migrate them to a different destination automatically.

The Worker and browser share the label table for streamed and complete lessons. Each abbreviation copies separately and has an expanded accessible name. Stop or Escape cancels the active Learning stream and keeps the input ready for editing. Sentence lessons omit the pronunciation row and never mount a speech player.

Learning may incur provider charges. GPT-6.1 Terra uses standard mode, no reasoning effort or summary, and low-verbosity text without retries. Other configured models retain low-effort retries on explicit rejections. Learning streams English previews before validating the full lesson and issuing any image ticket. Errors expose fixed categories only. Words and phrases show examples. One Mnemonic row combines useful word parts, their meaning and a short memory cue. Creative splits start with “Think” to mark the association. Select text to copy it or activate a row to copy its value. Translation stays hidden until revealed. This version leaves previous browser data untouched and never loads the retired editor.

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

AI voice uses the signed-in visitor’s web OpenAI key on demand. The Worker connects to GPT-Live 1.1 with Marin at the official Live endpoint and streams 24 kHz mono PCM16 via SSE. No microphone input, desktop settings or command provider is used. A tap resumes Web Audio before generation. Speech can incur charges. Only a verified short clip is replayed from memory, scoped to the current result. There is no provider or device fallback on failure. The optional separate service mode retains device pronunciation.

Commands offers a reviewed English root guide and text counts without an AI call. The four fixed XGD operations use only the separate command provider URL and Qwen key. Set them under Commands. Changing destination requires replacing or clearing the Qwen key. The browser receives saved indicators only. Requests reject redirects and arbitrary arguments. Windows clipboard operations are desktop-only. The Worker never executes scripts or opens a desktop connection.

## Optional service mode

The server-only settings FISH_WEB_ORIGIN and FISH_WEB_TOKEN together select the separate service described in the CyberFish repository under apps/web-service. This changes the settings store and Learning provider configuration. The original R2 data stays intact and is never migrated automatically. Supplying only one variable fails closed. Keep both unset to preserve hosted mode.

The Commands tab shows the six desktop script previews. Filter by name or use Search to open the additional word-parts and text-stats tools. View explains unavailable commands. Script paths are labels only.

Learning and Commands share the original [Big Fish artwork](client/bigfish/NOTICE.md). The idle animation falls asleep after two minutes and wakes on input. Reduced motion uses the portrait. Alt+M toggles the character. Keyboard shortcuts also has the toggle and credits.

## Building and testing

Use Node 24. Within the assembled folder, run `node scripts/build.mjs` followed by `node scripts/hosted.test.mjs` and `node scripts/provider.test.mjs` and `node scripts/routing.test.mjs`. Run `node --test scripts/speech.test.mjs scripts/playback.test.mjs` for read-aloud. For the optional service integration test run `node scripts/verify.mjs <service-directory>` with the local apps/web-service directory and its dependencies installed.

For temporary browser checks run `node scripts/preview.mjs` in the project Terminal. The local fixture supplies a synthetic visitor and provider, temporary settings and no external calls. Audio uses a synthetic chime. Use mock-access and mock-format for speech error cases. The root shows the full workspace and /phone-preview shows three narrow views. The middle frame has no provider configured. Passing a service directory selects the separate in-process service fixture. Stop with Ctrl+C. The preview expires after 20 minutes. Never expose it or include it in a deployment.

The build emits dist/server/index.js and the hosting manifest. The original Site shipped as a generated Worker. Its extracted PWA shell is in worker/assets.json. The adapter in scripts/build.mjs reuses the bundled React, Ant Design, sse.js and theme. The single toolbar includes workspace search, theme, keyboard reference and Settings. On very narrow phones the secondary tools move into More tools. The output dialog opens with View or on command execution. Verify the adapter when replacing that bundle. Editable workspace and Learning components are in client. Shared result parsing, reviewed word parts and the prompt are under worker. The build embeds only production modules, rotates shell hashes and keeps API responses out of the service worker cache.
