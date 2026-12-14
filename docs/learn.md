# Learning

Learning replaces the separate Assistant and Translation surfaces with one input and
one result. Words get IPA, copy/audio controls and memory clues. Sentences get
correction and alternative wording in the same layout. Correct words do not need
corrections; the English dictionaries additionally protect recognized words from
unnecessary correction suggestions. Etymology and current word formation are
separate from suggested recall connections. Chinese meaning/explanation is concealed until Reveal
Chinese is activated and resets for each result. Streaming/loading/error states
never render partial provider output.

Etymology uses structured `{kind, parts: [{chunk, meaning}], origin?}` data rather than
prose parsing. Chunks cover the complete spelling, and each gloss is at most
eight words/60 characters. Origins and mnemonic-only spelling aids are labeled
separately. Reviewed entries cover `reinforce` (`re-` + `inforce`),
`monopoly` (`mono-` + `-poly`, from Greek *pōlein*, to sell), and `approval`
(`approv-` + `-al`, with the silent e dropped). Approval additionally explains
approve's historical root and its connection with prove. The concise How to
remember tips apply a word-family, formation or usage pattern instead of imagined
scene prose. Reviewed entries enrich legacy results too; unreviewed old prose is
never guessed into roots. When origins are unavailable, a usage-based tip remains
useful without a false origin claim. Server/client contract tests keep reviewed
entries aligned. No stored results are rewritten. Memory association and its note are no longer displayed
or requested; legacy `mnemonic` data is accepted but hidden. GIF prompts keep
using the independent `scene` field. Everyday examples render as a semantic
list below their own heading, with a copy control for the whole list.

The existing selection hotkey and manual requests use the same ordered SSE feed
and busy lock. `#selection-assistant` and `#translation`, plus Alt+2 and Alt+3,
route to `#learn`. Old REST translation endpoints remain compatible for existing
clients; no second translation UI is mounted. The earlier palette/footer and
visible input-heading/help cleanup remains intact.

## Memory GIFs

The image request is independent of text and audio. It runs once a complete word
result exists, using the existing Assistant API connection. Default settings:

| Setting | Default | Editable choices |
| --- | --- | --- |
| Model | `gpt-image-2.6-sunburst` | `gpt-image-2.6-sunburst` or `gpt-image-2.6-flare` |
| Frame size | `auto` | API automatic sizing or `1024x1024` |
| Quality | `high` | low, medium, high |
| Planning complexity | `low` | low, medium, high |
| Frames | 9 | 4, 6, 9 |
| Frame delay | 200 ms (5 fps; 1.8-second loop) | 200, 250, 500 ms |
| Output/count/background | GIF / one / opaque | fixed for this feature |

The prompt requests a polished flat-color illustration with crisp contours,
restrained colors, clear key poses and consistent objects. It avoids photographic
grain and crowded tiny details that fare poorly in GIF palettes. One compact
square scene illustrates the specific word and meaning with actual subject
motion and a stationary camera. Automatic sizing avoids
assuming unsupported 256/512-pixel GIF limits. The API must accept the selected
frame count and size together within its model-specific GIF pixel budget.

Sunburst is the default for detailed visual work, as requested. Explicit saved
model choices remain respected; changing the default does not migrate other
computers' preferences. To switch an existing installation, choose
`gpt-image-2.6-sunburst` in Settings → Learning images and save, then restart the
app. This changes only the model; rendering quality, planning complexity, size,
and animation timing keep their selected values. Existing Flare GIFs remain
readable at their original URLs, while Sunburst requests use a different cache
identity and never reuse a Flare animation as a Sunburst result.

These settings are documented in the [image generation guide](https://developers.openai.com/api/docs/guides/image-generation)
and [Images API reference](https://developers.openai.com/api/reference/resources/images/methods/generate),
reviewed December 11, 2026. `complexity=low` is the lowest documented image planning
level; `none` and top-level text `reasoning` parameters are not supported image
settings. Quality controls rendering separately. GIF output requires the model's
GIF preview entitlement. Model lookup success alone does not prove GIF access.

Actual bytes must be a multi-frame GIF with differing frame data. A still image,
truncated response or invalid media is an error, never labeled an animation.
The complete GIF block follows all result content, including concealed/revealed
translations. Successful media has no visible caption or pause button. Normal
playback begins when the GIF first enters view and stops automatically within
four seconds after loading; reduced motion
uses the original first frame immediately, including its palette and graphic
control. Accessible image text distinguishes the first frame. Original animation
bytes are stored and served unchanged: no resizing, re-encoding or quantization.
Display preserves aspect ratio, caps width, and never stretches tiny source
images up to 240px. There is no pet-animation or panning-still substitute.

Identical model/settings/word/meaning requests share a job. Verified GIFs are
cached under `tmp/learning-gifs`, limited to 100 animations and 32 MiB per GIF.
No automatic generation retry runs after failure; Retry is explicit. Disconnects
do not duplicate shared work. New results detach old listeners and reject late
events. Service shutdown aborts pending work. Secrets never go to the browser or
cache metadata. Settings persist through the existing revision/token-protected
settings store; changing them requires the normal app restart. The v2 illustration
recipe has a separate cache identity, so older lower-quality outputs are not
silently reused. Old files/URLs remain readable; no bulk regeneration or cache
reset occurs. Explicit saved image choices are respected.

## Validation limits

Mock-provider tests exercise successful/failed GIFs, supported payloads, caching,
local request guards, stale entries, Chinese reveal, and obsolete client events.
Live generation additionally needs a valid configured API key, selected model
access and GIF preview entitlement. Source changes do not update the installed
Electron package until it is rebuilt and updated.
