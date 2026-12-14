# Learning

Learning replaces the separate Assistant and Translation surfaces with one input and
one result. Words get IPA, copy/audio controls and memory clues. Sentences get
correction and alternative wording in the same layout. Correct words do not need
corrections; the English dictionaries additionally protect recognized words from
unnecessary correction suggestions. Creative memory associations are separate
from reliable word parts. Chinese meaning/explanation is concealed until Reveal
Chinese is activated and resets for each result. Streaming/loading/error states
never render partial provider output.

Word parts use structured `{kind, parts: [{chunk, meaning}]}` data rather than
prose parsing. Chunks cover the complete spelling, and each gloss is at most
eight words/60 characters. Origins and mnemonic-only spelling aids are labeled
separately. Reviewed origin entries cover `reinforce` (`re-` + `inforce`) and
`monopoly` (`mono-` + `-poly`, from Greek *pōlein*, to sell); sources are linked in
the service's word-parts module. Incomplete or unavailable clues use a concise
fallback without discarding the rest of the result. Old saved prose is never
guessed into chunks; rerunning Learning supplies the new structure. No stored
results are rewritten. Memory association and its note are no longer displayed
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
| Quality | `low` | low, medium, high |
| Planning complexity | `low` | low, medium, high |
| Frames | 6 | 4, 6, 9 |
| Frame delay | 250 ms (4 fps) | 200, 250, 500 ms |
| Output/count/background | GIF / one / opaque | fixed for this feature |

The prompt requests one compact square scene illustrating the specific word and
meaning, actual subject motion and a stationary camera. Automatic sizing avoids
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
Pause and reduced motion use the first actual frame of the generated GIF and are
explicitly labeled. There is no pet-animation or panning-still substitute.

Identical model/settings/word/meaning requests share a job. Verified GIFs are
cached under `tmp/learning-gifs`, limited to 100 animations and 32 MiB per GIF.
No automatic generation retry runs after failure; Retry is explicit. Disconnects
do not duplicate shared work. New results detach old listeners and reject late
events. Service shutdown aborts pending work. Secrets never go to the browser or
cache metadata. Settings persist through the existing revision/token-protected
settings store; changing them requires the normal app restart.

## Validation limits

Mock-provider tests exercise successful/failed GIFs, supported payloads, caching,
local request guards, stale entries, Chinese reveal, and obsolete client events.
Live generation additionally needs a valid configured API key, selected model
access and GIF preview entitlement. Source changes do not update the installed
Electron package until it is rebuilt and updated.
