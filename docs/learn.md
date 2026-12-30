# Learning

Learning replaces the separate Assistant and Translation surfaces with one input and
one result. Words get IPA, copy/audio controls and memory clues. Sentences get
correction and alternative wording without a speaker button or audio preload. Correct words do not need
corrections; the English dictionaries additionally protect recognized words from
unnecessary correction suggestions. One Mnemonic row follows Explanation and shares a
line with its bold chunks and short glosses. Chinese meaning/explanation is concealed until Reveal
Chinese is activated and resets for each result. During generation, English rows and examples fill in from
the shared SSE feed. Only the completed, validated lesson can enable speech,
reveal and logging. GIFs can begin earlier after a complete vocabulary meaning
and scene arrive. Dropping a manual submission cancels its
upstream request. While Learning is busy, use Stop or press Escape to cancel,
keep the input and start another search. Reconnecting to the shared feed restores the latest snapshot.

The lesson's `partsOfSpeech` array describes the uses taught in the explanation and
examples. It can include up to three labels, such as `vt.` for “Open the door” and
`vi.` for “The door opened”. Each label has a full accessible name and copies
its abbreviation independently. Phrases can have whole-expression labels.
Sentences, uncertain interpretations and older results without labels display
none. The shared parser normalizes known labels without another request.

Verb words show compact Past and Past participle fields after IPA on the same metadata row,
including regular, irregular and standard alternate forms for the sense taught.
These optional `verbForms` come from the lesson provider; missing or invalid forms
stay hidden. Non-verb lessons never show conjugations. Older saved lessons still
load without the rows and are never regenerated automatically. Submit the word
again for a fresh lesson with verb forms. Each field copies its forms independently;
the metadata wraps naturally on narrow screens.

Learning defaults to `gpt-6.1-terra` with Responses streaming, text format, low
verbosity and reasoning effort `none`. It uses standard mode by default and
omits the optional reasoning summary. Rejected Terra settings fail without
a retry. Other configured models keep their existing low-effort negotiation.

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

A word’s mnemonic contains spelling chunks, glosses, a sense and an optional cue.
Each gloss has at most eight words and 60 characters. The optional arrow
connects the parts to the meaning of the whole word. A root guide is a
teaching breakdown. For example, **hypo-** (under) + **-thet-** (put/place) +
**-ical** (relating to) → based on a supposition. The word comes from
[Greek](https://www.ahdictionary.com/word/search.html?q=hypothetical).
The chunks illustrate the [root connection](https://www.etymonline.com/word/hypothetical)
without claiming a sequence of English derivations.

The service and browser share `shared/learning/word-parts.cjs`. They normalize
boundary hyphens, whitespace and gloss fields before checking the spelling.
A supplied base can lose a final e or change y to i only if the resulting
parts spell the entire word. Reviewed words and selected families can fill
missing parts on older snapshots. A suffix alone is insufficient evidence.
Creative splits begin with “Think” to distinguish them from historical roots. A structured
`mnemonic` may use spelling associations or a single whole-word image
(up to 14 words and 100 characters). For example, **N** (number) +
**once** (one time) → a value used only once illustrates the
[technical meaning](https://csrc.nist.gov/glossary/term/nonce).
[The historical word](https://www.ahdictionary.com/word/search.html?q=nonce)
comes from a Middle English expression for a particular occasion.
If a saved lesson has no usable parts, the view pairs the bold headword
with a brief scene, usage example or definition. Old prose is never split.
Each new lookup requests fresh text. Reading a snapshot leaves the saved
data and the separate GIF cache intact. Older word parts, origin notes and
memory cues are combined once, without adding recall or comparison sections.
GIF prompts keep using the independent `scene` field.
Hover or tab between fields to move a single highlight over the values.
It follows wrapped lines, moves across fields in 220 ms like Global Search,
and switches instantly with reduced motion enabled.
Click a field or focus it and press Enter or Space to copy its value. The IPA
and audio control are independent. Copying a mnemonic includes its glosses,
sense and any inline notes. Words and phrases show Examples. Clicking the heading or any
bullet copies the whole list, one example per line. Sentence and interpretation
results ignore examples in saved data. Selecting text, dragging and long presses leave the
clipboard alone.

Learning requests share an ordered SSE feed and a busy lock. `#selection-assistant` and `#translation`, plus Alt+2 and Alt+3,
route to `#learn`. Old REST translation endpoints remain compatible for existing
clients; no second translation UI is mounted. The earlier palette/footer and
visible input-heading/help cleanup remains intact.

A phrase is a vocabulary expression such as “get rid of”, including phrasal verbs and idioms.
It uses the full expression for pronunciation, examples and the animation.
A phrase can have a short mnemonic for the whole expression.
Only words have structured breakdowns. Submit an older lesson again for fresh classification.
The app never requests
a new paid lesson automatically to upgrade an old result.

## Memory GIFs

The image request is independent of text and audio, using the existing Assistant
API connection. The lesson provider writes `kind`, `headword`, `simple` and `scene`
first. Once these four complete fields identify a word or phrase and its specific
meaning and looping action, the UI starts the image while the rest of the lesson
streams. Partial strings, sentences and uncertain interpretations cannot start it.
The final lesson must retain the same meaning and scene; a change fails the lesson
rather than silently generating a second image. Stop removes the partial result
and cancels its early image work. Merely opening Learn makes no paid request.

Cache lookup precedes generation. Neither cache reads nor generation wait for a
model-list probe; the generation response checks actual model/GIF access. The early
and final result share one job or signed ticket, including the same cache identity.
Default settings:

| Setting | Default | Editable choices |
| --- | --- | --- |
| Model | `gpt-image-2.6-sunburst` | `gpt-image-2.6-sunburst` or `gpt-image-2.6-flare` |
| Frame size | `auto` | API automatic sizing or `1024x1024` |
| Quality | `high` | low, medium, high |
| Planning complexity | `high` | low, medium, high |
| Frames | 9 | 4, 6, 9 |
| Frame delay | 200 ms (5 fps; 1.8-second loop) | 200, 250, 500 ms |
| Output/count/background | GIF / one / opaque | fixed for this feature |

The prompt requests an original Japanese anime-style GIF with full-color manga
artwork in every frame. It calls for tapered ink lines, crisp cel shading,
warm light, cool colored shadows, expressive key poses and a painted background.
Characters appear only when they help convey the word. One compact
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
and [Responses tool reference](https://developers.openai.com/api/reference/resources/responses/methods/create). High complexity gives Sunburst more time to plan
relationships between objects and can increase latency. Saved complexity choices
take precedence. Changing complexity uses a separate cache entry and preserves
existing GIFs. Quality controls rendering separately. GIF output requires the model's
GIF preview entitlement. Model lookup success alone does not prove GIF access.

Actual bytes must be a multi-frame GIF with differing frame data. A still image,
truncated response or invalid media is an error, never labeled an animation.
The complete GIF block follows all result content, including concealed/revealed
translations. Successful media has no visible caption or pause button. Normal
playback begins when the GIF first enters view and loops indefinitely.
Reduced motion uses the original first frame immediately, including its palette and graphic
control. Accessible image text distinguishes the first frame. Cached originals remain intact.
The service sets an infinite loop count on delivery when needed, preserving
frame delays, compressed pixels and palettes without re-encoding.
Display preserves aspect ratio, caps width, and never stretches tiny source
images up to 240px. There is no pet-animation or panning-still substitute.

Identical model/settings/word/meaning requests share a job. Verified GIFs are
cached under `tmp/learning-gifs`, limited to 100 animations and 32 MiB per GIF.
No automatic generation retry runs after failure; Retry is explicit. Disconnects
do not duplicate shared work. New results detach old listeners and reject late
events. Service shutdown aborts pending work. Secrets never go to the browser or
cache metadata. Settings persist through the existing revision/token-protected
settings store. Changes take effect after an app restart. The v4 full-color manga prompt
uses a separate cache key so earlier illustrations stay available at their
original URLs until normal eviction. No bulk regeneration or cache reset occurs.
Explicit saved image choices are respected.

Completed image SSE events include `cacheHit` and `totalMs`. Cold jobs additionally
include `providerRoundTripMs`, measured from sending the Responses request through
reading its JSON response. This includes provider execution and network transfer;
it is not a measurement of provider compute alone. These fields do not measure the
user click or browser download/decode, which require browser instrumentation.
Starting earlier removes the remaining text time from the critical path; it cannot
make a slow image provider finish within ten seconds. Model, quality, complexity,
automatic sizing, frame count, frame delay and illustration instructions are unchanged.

## Validation limits

Mock-provider tests exercise successful/failed GIFs, supported payloads, caching,
local request guards, stale entries, Chinese reveal, and obsolete client events.
Live generation additionally needs a valid configured API key, selected model
access and GIF preview entitlement. Source changes do not update the installed
Electron package until it is rebuilt and updated.
