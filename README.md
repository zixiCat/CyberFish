# CyberFish

<p align="center">
	<img src="./brand/CyberFish.png" width="220" alt="CyberFish, the blue-haired fish-girl companion" />
</p>

CyberFish uses a neutral gray interface and a [fish-girl mascot](./brand/README.md). The same character appears in the app icon, avatar, and animated desktop companion.

The desktop application and [hosted web app](site/README.md) share this repository.
Both Settings screens display `CyberFish v<version>` from the root `package.json`.
Use `npm run site:build` for a local Worker build or `npm run site:test` to build and verify it.

CyberFish is a small Nx workspace with:

- a Fastify service that discovers runnable script commands and streams output over Server-Sent Events
- a React web app that lets you filter, run, and watch those commands in a terminal-style UI
- a global shortcut selection speaker that captures selected text and streams OpenAI speech
- a global shortcut selection assistant that can capture selected text, call the OpenAI Responses API, stream the result into the web UI, and append an output-only Markdown log
- colocated command entrypoints under [commands](./commands) and a local `.env` file in the `CyberFish` root

## Structure

- [apps/service](./apps/service) contains the Fastify API and command execution backend
- [apps/web](./apps/web) contains the React UI and web assets
- [commands/xgd](./commands/xgd) contains the xgd test scripts
- [commands/zixiCat](./commands/zixiCat) contains the zixiCat helper scripts

## Development

Create a local environment file from [`.env.example`](./.env.example) and add your credentials before running the xgd commands.

Start the web app and service together:

```sh
npm start
```

Start the service:

```sh
npx nx serve @cyber-fish/service
```

Start the web app:

```sh
npx nx serve @cyber-fish/web
```

The web watcher refreshes TypeScript's source-file list when files are added or
removed, avoiding the checker's stale-root TS6307 error while keeping type
checking enabled. Run its regression checks with `npm run test:web-typecheck`.

Build both apps:

```sh
npx nx build @cyber-fish/service
npx nx build @cyber-fish/web
```

## Windows desktop app

Run the Electron app against locally built service and web assets:

```sh
npm run desktop:start
```

Create a portable Windows app folder or an installer:

```sh
npm run desktop:pack
npm run desktop:dist
```

Each build is written to a timestamped folder under `desktop-release/`. On first
launch, the packaged app copies the
`commands/` and `prompts/` folders and an editable `.env` file to
`%APPDATA%\CyberFish\workspace`. Use **Settings** in the app to edit environment settings,
then restart CyberFish to apply them. Existing files in that workspace are kept when the app
is updated. Upgrades from CyberCat reuse the existing profile and workspace, preserving settings, credentials, logs and custom commands. The installer retains its original upgrade identity. Legacy `CYBERCAT_BASH_PATH` and `CYBERCAT_PALETTE_SHORTCUT` settings are still accepted; new configuration uses `CYBERFISH_` names.

The Bash commands require `bash` on your Windows `PATH` (for example,
Git Bash). Set `CYBERFISH_BASH_PATH` in the workspace `.env` if Git Bash is
installed in a custom location. The selection features use Windows PowerShell
and run on the local desktop.

## Quick access

Click the search icon in the navigation bar or press **Ctrl+K** (**Command+K** on macOS)
to open CyberFish's command palette. Search tool names, saved script names, folders,
or command text. Use **Up/Down** and **Enter**, or click a result. **Escape** closes
the palette and returns focus to where you were.

Type or paste any text to use **Ask assistant** or **Look up or translate** directly.
The selected action submits that text and takes you to its result, keeping the
text available in the destination input for editing or retrying. Saved commands
run through the existing command service without opening logs or moving the page.
Hover or focus **View output** in Command Library to preview the latest output;
move away or press **Escape** to dismiss it. Searching for logs in the palette
also opens this temporary preview.

While the desktop app is running, **Ctrl+Shift+Space** brings CyberFish forward and
opens the palette from another app. Configure `CYBERFISH_PALETTE_SHORTCUT` in the
workspace `.env` and restart CyberFish to change it. The desktop shortcut uses
Electron accelerator names, with `CommandOrControl+Shift+Space` as the default.
If another app owns the shortcut, **Ctrl+K** and the Search button still work;
open the keyboard shortcut list to check configured global shortcuts and availability.

Run palette search and desktop shortcut regression checks with `npm run test:quick-access`.

## Settings

Click the gear icon, press **Ctrl+,** (**Command+,** on macOS), or find **Settings**
in Quick search. Settings shows seven everyday controls: the shared OpenAI API key,
Assistant and Translation model, speech model, voice, and three desktop shortcuts.
Companion animation updates are available below those controls.

**Save changes** or **Ctrl+S** writes the workspace `.env`. Existing API keys are
never returned to the browser: leave their fields blank to keep them, enter a
replacement, or explicitly select **Clear saved key**. Comments and unrelated
settings are preserved. If another editor changes the file, reload before saving.
Changes take effect after restarting; the desktop app offers **Restart now** after
a successful save. Prompt and log paths, endpoint and API-key overrides, limits,
Bash setup, and command-script credentials stay in the workspace `.env` and are
preserved when saving the simplified form.

Run persistence, secret-redaction, request-access, and restart checks with `npm run test:settings`.

## Keyboard shortcuts

Click the **keyboard icon beside Settings**, open **Quick search → Keyboard shortcuts**,
or press **F1** for a searchable
reference of app controls, companion controls and configured global shortcuts.
Global selection shortcuts come from the running service's configuration;
the desktop palette shortcut reflects the shortcut registered by Electron.

Press **F2** to show a numbered shortcut on every visible, enabled button, tab,
and theme option. Type its number to activate it; **Escape** closes the hints.
This includes copy/audio controls, recent lookups, spelling suggestions, and
command-palette results. Hints stay inside the active dialog when one is open.

| Shortcut | Action |
| --- | --- |
| F1 | Open or close the keyboard shortcut reference |
| Alt+1 / Alt+2 / Alt+3 | Commands / Selection Assistant / Translation |
| Ctrl+Tab / Ctrl+Shift+Tab | Next / previous app tab |
| Ctrl+K or Command+K | Quick search |
| Ctrl+, or Command+, | Open or close Settings |
| Ctrl+S or Command+S | Save changes while Settings is open |
| Alt+Enter | Run or submit in the current tool |
| Alt+I | Focus the current tool's input |
| Alt+Backspace | Clear the current filter or text when its clear button is available |
| Alt+O | Show command output; Escape dismisses it |
| Alt+T | Focus the theme selector; use Left/Right to choose |
| Alt+U | Open fish girl animation sync |
| Ctrl+Enter or Command+Enter | Start syncing while Animation sync is open |

Use **F1** for the shortcut reference and **F2** for button hints. **Tab** and
**Shift+Tab**, followed by **Enter** or **Space**, also activate buttons normally.
IME composition and held keys cannot repeatedly submit commands or text.

Run keyboard regression checks with `npm run test:shortcuts`.

## Shared animations

The palette, command selection, theme selector, lookup history,
suggestions, and content tables share the same gliding highlight. Reusable Antd
select, segmented, modal, and table adapters live in
[components/animation](./apps/web/src/app/components/animation/README.md).
Markers and arrows travel inside the highlight so their motion stays synchronized.
Reduced-motion preferences remove scaling and make selection changes immediate.
Run geometry regression checks with `npm run test:animation`.

## Fish-girl companion

The floating BigFish companion includes all 115 original animation clips from
[PC2005-cloud/dsh-pet](https://github.com/PC2005-cloud/dsh-pet), pinned to source
revision `4348e07aaf320bbe998d08dd99735b7075ee6727`. She reacts automatically to
commands, assistant responses, translation and speech, then returns to her idle
actions. Touching her plays a response. After two minutes without input or active
work, she falls asleep; input or new work wakes her. No extra model calls are made
for the companion.

Each action uses a small shuffled pool of fitting clips, avoiding immediate
repeats when alternatives exist. Rapid Working/Thinking transitions share one
busy clip, and a quick success waits for its first playback to finish. App results
appear immediately. Quiet idle actions alternate with occasional broader variety.

While idle, she also notices typing, switching tools, opening Quick search and Settings.
These gentle reactions are spaced out and give way immediately to real work.

Drag her to move, or focus her and use the arrow keys (Shift moves farther).
Press **Alt+M** to hide or show her, or **Alt+Shift+M** for pinning, sleep/wake,
returning to the corner, animation sync, and character credits. Right-click keeps
the browser's normal behavior. Mouse and touch drags are separate from taps;
position and pinning survive navigation and reloads. Video playback pauses when
the page is hidden; reduced-motion preferences show a static portrait.

This is a community character. The original animation files are unchanged and
carry **CC BY-NC-SA 4.0** artwork terms, separate from the software license.
Creator attribution, source links and provenance are bundled in
[the asset notice](apps/web/src/assets/pets/bigfish/NOTICE.md), also accessible
from the companion's credits. The files are packaged locally for offline playback.

Use **Settings → Sync animations**, the companion options' **Sync animations** button,
**Alt+U**, or find **Sync fish girl animations** in Quick search. The sync panel
checks the latest revision of the same source repository and shows live progress.
It downloads new or changed compatible animation files, checks their source hashes
and transparency, and activates the complete library without restarting CyberFish.
New actions join the automatic animation pools; current activity, sleep state,
position, and pinning remain intact.

Choose **View library** in Settings or the Animation sync window to see the current
animation and category totals. Search by name, filter categories with their counts,
and select an animation for a local play/pause preview. Arrow keys, Home, and End
move through the animation list. Counts and previews follow the active synced catalog.

The bundled collection remains the offline fallback. Failed downloads keep the
previous library active. Verified media, source revision records, and attribution
are cached under the workspace's `tmp/pet-assets/bigfish` directory. Only a requested
sync contacts GitHub; normal animation playback uses local files.

Run `npm run test:pet` for animation, operation-lifecycle, placement, asset integrity,
sync persistence, and failure-recovery checks.

## Selection Speaker

The selection speaker listens for a global shortcut, reads the current Windows selection, and streams AI-generated speech from OpenAI's Live API directly to local playback. The default speech model is `gpt-live-1.1` with the `marin` voice. Audio is PCM16, mono, 24 kHz; no temporary audio file is needed. Pressing the shortcut again cancels the previous readout.

Set `OPENAI_API_KEY` in Settings or your local, ignored `.env` file. Selection Assistant, Translation, and speech share it. `OPENAI_BASE_URL` defaults to `https://api.openai.com/v1`. Saved keys are never returned to the browser. The command library's Qwen test scripts continue to use their separate XGD settings.

CyberFish uses the GPT-Live primary WebSocket at `/v1/live/sessions`. It supplies the text and voice at startup, drives the session with generated silent input, and streams returned audio immediately. No microphone capture or delegated reasoning model is used for readout. Because Live has no per-response completion event, CyberFish closes after output becomes quiet, allowing longer pauses when the transcript has not covered the supplied text, and waits for session finalization. This is application-controlled endpoint detection; it does not guarantee verbatim delivery. Existing explicitly configured Realtime models remain supported through their original API.

Configure it in [`.env.example`](./.env.example) through these variables:

- `SELECTION_SPEAKER_SHORTCUT` to change the global shortcut
- `SELECTION_SPEAKER_API_KEY` and `SELECTION_SPEAKER_BASE_URL` optionally override the shared OpenAI settings
- `SELECTION_SPEAKER_MODEL` to choose the speech model (`gpt-live-1.1` by default)
- `SELECTION_SPEAKER_VOICE` to choose an OpenAI voice; `marin` and `cedar` are recommended
- `SELECTION_SPEAKER_MAX_INPUT_LENGTH` to cap the captured selection before sending it upstream

Run speech and playback regression checks with `npm run test:speech`.

## Selection Assistant

Assistant and Translation now share **Learning**, one English-first learning input
for words, phrases and sentences. Chinese explanations are revealed on demand;
word results include IPA, audio, copy controls and asynchronous memory GIFs.
Existing selection shortcuts and old section links open Learning. See
[Learning and memory GIF settings](docs/learn.md) for defaults, API requirements and
validation limits. The sections below also describe the retained legacy APIs.

The selection assistant starts with the service on Windows, listens for a global shortcut, reads the current selection, sends it through the OpenAI Responses API using `gpt-6.1-terra`, shows the streamed result in the web UI, and appends each output to a local Markdown log.

Assistant and Translation request `reasoning.effort: none`. If a configured model
rejects that value, CyberFish tries only `minimal` or `low` and remembers the
accepted effort until the service restarts. It never escalates to `medium` or higher,
and never omits the setting on a reasoning model to accept its default. Models that
require higher effort report an error instead. GPT-Live readout has no delegated reasoning backend.
Explicitly selected Realtime models use `minimal`, their lowest supported effort.
No extra configuration is needed.

You can also type or paste text into **Ask about text** in the Selection Assistant
panel. Click **Ask assistant** or press **Enter** to submit. **Ctrl+Enter** (or
**Command+Enter** on macOS) adds a new line. Translation uses the same keyboard
behavior. Manual input uses the same configured model,
prompt, streamed results, copy controls, and output log as the global shortcut.
Empty input is ignored, overlapping requests are blocked, and failed submissions
keep the text available for retry. The Windows selection shortcut still works.

Run the Selection Assistant regression checks with `npm run test:selection-assistant`.

Configure it in [`.env.example`](./.env.example) through these variables:

- `SELECTION_ASSISTANT_SHORTCUT` to change the global shortcut
- `SELECTION_ASSISTANT_API_KEY` and `SELECTION_ASSISTANT_BASE_URL` optionally override the shared OpenAI settings
- `SELECTION_ASSISTANT_MODEL` to change the text model (`gpt-6.1-terra` by default, also used by Translation)
- `SELECTION_ASSISTANT_PROMPT_PATH` to override the default prompt file at [apps/service/src/assets/selection-assistant.prompt.md](./apps/service/src/assets/selection-assistant.prompt.md)
- `SELECTION_ASSISTANT_LOG_PATH` to choose the output-only Markdown log destination

## Translation

Translation reuses the Selection Assistant API key, base URL, and model for
English–Chinese translations. Meanings, pronunciation text, and translations are
AI-generated and labeled as such; they are not verified dictionary definitions.
The speaker icon also uses the shared OpenAI speech model through the local service.
Audio streams to browser playback using Server-Sent Events; the browser does not need an installed speech voice. A spinning icon indicates generation and can be clicked to cancel; a stop icon appears during playback. Starting another readout or leaving the result stops the current one.
After a result appears, CyberFish silently prepares one readout of at most 240 characters: the word pronunciation, standard translation, or interpreted translation. This starts a speech API request even before Play is clicked. Playback uses the already-arriving audio and continues streaming future chunks through the same request; no audio plays until you press the speaker. Changing the result cancels unused preparation, and longer text is generated on demand. The selection shortcut uses a 120 ms startup buffer and 40 ms edge padding instead of the previous half-second buffer and half-second padding.
Successfully generated clips of at most 240 characters are cached only in service memory for ten minutes (32 clips, 8 MiB total); repeating a clip replays the cached audio. Live clips enter this cache only after the output transcript covers the text and the session finalizes. Failed or cancelled generations are not cached. Cache entries are separated by credentials, endpoint, model, voice, and text; no audio cache is written to disk.

After submitting a single English word, a local spelling check uses US and UK
English dictionaries through `nspell`. An unrecognized spelling such as
`estmimate` offers selectable corrections such as `estimate`, without generating
a definition or pronunciation for the typo. Selecting a correction keeps the
original query in the input. Corrections work with the keyboard and without an
API key. Technical identifiers such as `ConsecutiveDetailsGroup` are interpreted
as separate words and translated directly on Search, with a possible meaning
and a clear AI label. Names and terms with no spelling alternatives also get an
AI interpretation attempt immediately. When a spelling suggestion is offered,
**Translate as written with AI** can still interpret the original text instead.
If the provider cannot infer a reliable meaning, add a sentence or surrounding
code for context; the UI does not offer the same unsuccessful fallback again.
Suggestions appear after submitting, rather than while typing.

Run the translation regression checks with `npm run test:translation`.

## Commands

In the Windows app, open **Settings → Commands** to set the Qwen provider's HTTPS API base (including any version prefix) and command key. CyberFish stores them in the local workspace `.env` as `XGD_LLM_BASE_URL` and `XGD_LLM_API_KEY`. Leave a field blank to keep its saved value. When changing providers, enter a replacement key or clear the saved key. Saving makes no provider request. The scripts run on Windows and contact the provider when you run a Qwen test.

CyberFish discovers shell scripts directly from [commands/xgd](./commands/xgd) and [commands/zixiCat](./commands/zixiCat). They run from the repository root:

```sh
bash ./commands/xgd/qwen-chat-llm-test.bash
bash ./commands/xgd/qwen-embed-test.bash
bash ./commands/xgd/qwen-rerank-test.bash
bash ./commands/zixiCat/copy-command2run-remote-bashrc.bash
```
