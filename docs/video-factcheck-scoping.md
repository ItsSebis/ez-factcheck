# Scoping note: near-live fact-checking of video (overlay in the browser extension)

Status: **scoping only, nothing built.** Written for a go/no-go decision. Numbers marked _measured_ come from this repo's own reports; numbers marked _unverified_ are prices from memory that I have not checked against the providers' current pages (today is 2026-12-04, and prices move). Re-check them before relying on any cost figure.

## The idea in one paragraph

The user turns the feature on for a video (YouTube first). While it plays, the extension collects what is said (and optionally what graphics show), finds checkable claims, runs them through the existing pipeline, and shows the verdicts as an overlay on the player, each pinned to the moment it was said.

## Recommendation (gut read)

Feasible, and worth doing **in stages**, but "near-live" is the wrong promise. Plan on a verdict arriving **30 to 60 seconds after the claim is spoken** (see Latency). That is fine for recorded videos, where we can work ahead of the playhead, and poor for true livestreams.

| Stage | What                                                                      | Size                                  | Verdict                                                                                |
| ----- | ------------------------------------------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------- |
| 1     | Recorded videos, text from the player's own captions, overlay             | about 2 to 3 weeks, one milestone     | Do first. Cheap, no new permissions beyond one optional host.                          |
| 2     | Sampled frames: on-screen charts and graphics                             | about 1 to 2 weeks, plus new evals    | Worth it only after stage 1 proves the overlay is useful. Highest false-positive risk. |
| 3     | Tab-audio speech-to-text, for videos without captions and for livestreams | about 2 weeks, plus provider problems | Last, maybe never. The BYOK model makes it awkward.                                    |

All three together: roughly 6 to 8 weeks. The hard part is not the plumbing but **signal quality** (most spoken statements are opinions, vague or unverifiable) and **evals** (we need a new golden set of noisy transcripts).

## Technical approach

### 1. Where the words come from

- **Captions (stage 1).** Read the text track the player already shows, in the user's own browser, from a content script: no backend scraping, no extra credentials. Works for any video with captions, including auto-generated ones. For a recorded video the whole track is available up front, so checking can **run ahead of the playhead**. That removes the latency problem entirely for recorded content. Not available for most livestreams, or only a few seconds ahead. Auto-captions have errors, especially numbers and names, exactly the things we check (see "Pipeline changes").
- **Tab audio (stage 3).** `chrome.tabCapture` plus an offscreen document, chunks of 5 to 10 s sent to a speech-to-text service. Needs the `tabCapture` permission (more store-review scrutiny) and a user gesture per capture. The speech-to-text call also has to be paid for with the user's key, and not every BYOK provider offers audio (OpenRouter's audio support is patchy, Gemini and OpenAI do). It would add a third key type or a provider restriction.
- Fetching YouTube's captions from our server or via unofficial endpoints: **not recommended**. It is fragile, a terms-of-service grey area, and it would send video URLs to the server for no gain.

### 2. Frames (stage 2)

- A content script draws the `<video>` element onto a canvas. This works for ordinary streams and returns black for DRM-protected video (Netflix and similar are out). `captureVisibleTab` is the fallback but needs a click gesture and captures the overlay and page chrome too.
- **Cheapness comes from not sending most frames.** Sample about one frame every 5 s, drop it unless it differs from the last sent frame (cheap pixel-difference test in the browser), and hard-cap frames per minute. Talking-head video then sends almost nothing; slides and charts send a few per minute.
- A small vision model reads the frame: transcribes visible text and numbers and states what the graphic claims. The existing screenshot flow (`transcribe` step) already does the first half. The new part is "what claim does this chart make", which is much less well-defined than reading a tweet. Charts often make implied claims. Expect more "not checkable" and more wrong extractions than with text; treat this as lower confidence and show the frame thumbnail with the verdict so the user sees what was judged.

### 3. How often is cheap enough

Per claim, the existing pipeline costs, _measured_, about **$0.0015 in model calls** (a 2-claim text cost $0.0031 cold, $0.0009 warm; M4 report) and **1 to 2 search credits**, which is the expensive part. So search, not the models, sets the price. Everything before the search (finding claims in a rolling window, sampling frames) is cheap enough to do continuously. The levers that keep it affordable:

- the claim cache already in the pipeline (a repeated claim costs nothing in search);
- dropping duplicates inside a video (speakers repeat themselves);
- a per-session budget and a hard cap on claims per minute, chosen by the user, with a visible running cost (the pipeline already has a per-run budget and cost display).

## Cost per minute of video (rough, for planning)

Assumptions: talking-heavy content, about 150 spoken words per minute, **3 checkable claims per minute** (political or news talk; most other content is far lower), 1.5 search credits per claim, Tavily at about **$0.008 per credit** (_unverified_).

| Item                                         | Per minute                                    | Basis                                                                                                                      |
| -------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Finding claims in rolling transcript windows | under $0.001                                  | small model, about 300 words in per call, a call every 20 to 30 s                                                          |
| Checking 3 claims (models)                   | about $0.005                                  | measured $0.0015 per claim                                                                                                 |
| Searches for those claims                    | about $0.036                                  | 3 x 1.5 credits x $0.008 (_unverified price_)                                                                              |
| **Stage 1 total**                            | **about $0.04 per minute, $2 to $3 per hour** | search is about 85 percent of it                                                                                           |
| With claim cache and de-duplication          | about $0.02 to $0.03 per minute               | guess, depends on content                                                                                                  |
| Frames (stage 2)                             | $0.001 to $0.005 per minute                   | 3 to 12 small-model image calls per minute at roughly 1,000 image tokens each (_unverified_), plus the claims they produce |
| Speech-to-text (stage 3)                     | about $0.003 to $0.006 per minute             | typical transcription pricing (_unverified_); free if captions exist                                                       |

So an hour of dense talk is **about $2 to $3 for the user**, mostly Tavily credits. The free Tavily tier (about 1,000 credits a month, _unverified_) covers roughly 11 hours of such video, but the same free tier is also what one-off checks use. The cost figure must be on screen before and during use, and the session must stop at the limit the user sets.

## Latency

Pipeline today: _measured_ 16 to 29 s per check with fast models (M4 live runs), up to 50 to 100 s with the slower model pairing in `docs/models.md`. Add the caption/audio chunk wait (5 to 10 s) and the window wait before a claim is complete. Realistic lag: **30 to 60 s** for live content. Recorded video avoids it by checking ahead and showing the verdict when the playhead reaches the claim. The overlay should always show _when_ the claim was said ("12:34, 40 s ago"), so a late verdict is still understandable.

## What has to change in the pipeline

- **`decide.ts` stays untouched.** It is a pure function from verified evidence to a verdict, one claim at a time. Nothing about video changes the decision table. That is the best news in this note.
- **Verbatim rule stays strict, on the source side.** The model must still quote the _source_ word for word. The new problem is the _speaker side_: `locate.ts` finds the claim's quote inside the input text, and auto-captions or speech-to-text garble numbers and names ("five point seven" vs "5.7"). The speaker-side match needs a tolerant mode (normalised numbers, fuzzy match, kept as "as heard"), clearly separated from the strict source check, and the UI must show "as transcribed, may be misheard". Misheard numbers are the main risk for confidently wrong verdicts.
- **Incremental input.** `runCheck` takes one whole text. Needs an entry that takes a rolling window with overlap (the last 60 to 90 s as context so pronouns and "that figure" resolve), returns only claims not seen before, and passes them to the existing evidence, decision and explain steps. The existing SSE event stream can carry per-claim events; no new transport.
- **Server stays stateless.** The extension holds the window and sends ordinary check requests per chunk, so **no accounts and no stored text** hold. The server needs only tuning: today it allows 2 parallel checks per client, a 300 s deadline per check, and a rate limit. A video session would hit these constantly. Hosted instances need a deliberate, higher but still capped allowance for this mode, or it stays a "bring your own server" feature at first.
- **Untrusted input.** Video speech and on-screen text are untrusted like any pasted text and go inside `<untrusted_input>`. A video can literally say "ignore your instructions"; the existing injection tests need transcript-shaped cases added.
- **Opinions.** Most speech is opinion or rhetoric. The pipeline already returns opinions as "assumption and how to weigh it" instead of true/false. For an overlay this must be quiet by default: show **decisive verdicts only** (true, false, misleading), keep unverifiable and opinion in a side list. Flooding a video with "unverifiable" labels would make the feature useless and look accusatory.

## Fit with the current architecture

| Rule or decision                                  | Effect                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BYOK, keys never stored or logged                 | Unchanged for stages 1 and 2. Stage 3 adds a speech-to-text key (or restricts providers). Costs are higher and continuous, so a visible spend cap is a must.                                                                                                                                                              |
| No accounts, no user data stored                  | Holds if the extension owns the session state. The server must not keep transcripts. Share links for a whole video's findings would be a separate feature and would store text.                                                                                                                                           |
| Only allow-listed sources, quote must be verbatim | Unchanged. Because the source list is the bottleneck, expect many "unverifiable" results on niche claims; that is correct behaviour.                                                                                                                                                                                      |
| Not a truth oracle, no liability                  | The disclaimer must be on the overlay itself, in the short form, every time it is shown, in DE and EN. An overlay that says "FALSE" over a real person's speech, live, is more exposed than a result page the user asked for. Wording needs a qualified legal read before release, more than the result page did.         |
| Extension: no host access at install              | Needs content scripts on the video site. Request it as an **optional host permission when the user activates the feature** (for example only `youtube.com`), keeping the "nothing at install" story. The permission test in the extension must be extended and the store listing and `docs/extension-privacy.md` updated. |
| Workers-first hosting                             | No problem for the compute (requests are the same as today), but a session with continuous requests is exactly what the Workers limits and the per-client caps were set against. Needs a load look before enabling on the public instance.                                                                                |

## Risks and open questions

1. **Quality and noise** is the real risk. A first experiment (below) should measure how many overlay items per minute a normal talk video produces and how many are decisive.
2. **Misheard numbers** causing a confidently wrong verdict. Needs its own eval cases (captions with realistic errors) before anything ships.
3. **Site changes.** YouTube's player markup and caption handling change without notice; a content script that depends on them will break from time to time. Needs a small adapter per site and a clear "not supported on this page" message.
4. **Terms of service and store review.** Reading the player's captions in the user's browser is the mildest option; audio capture and overlays on a video player draw more scrutiny. Not checked here.
5. **Accessibility.** An overlay moving over a video is hard for screen readers and keyboard users. Needs a keyboard-reachable list view of all findings next to the overlay, a pause-on-hover, and no flashing or auto-moving content.
6. **Fullscreen.** The overlay must live inside the player element to show in fullscreen.
7. **Livestreams** are the case the current speed cannot serve well. Decide whether to say "recorded videos only" for the first release.

## If you greenlight: smallest useful first step

A 1-week spike, **no UI polish, no server changes**: a content script that reads the captions of a recorded YouTube video, cuts them into overlapping windows, sends each to the existing check endpoint, and prints findings with timestamps into the side panel. Then run it on 5 to 10 real videos (news, a debate, a science talk) and report: decisive verdicts per minute, cost per minute (actual), how many verdicts hinge on a misheard number, and median lag. That answers the quality and cost questions with real numbers before any overlay or permission work. Then decide on stage 1 proper.
