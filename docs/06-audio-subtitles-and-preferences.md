# 06 — Audio, Subtitles, and Preferences

## 1. Track inventory

For every analysed file, store metadata for all audio and subtitle streams:
- current stream index;
- codec and codec profile;
- language tag and normalized language code;
- title;
- default/forced flags;
- hearing-impaired / SDH indicators;
- commentary indicators;
- channel count/layout for audio;
- text versus bitmap subtitle classification.

The stream index is valid for that specific file version only. It must not be used as the long-term identity of a preference.

## 2. Preference scopes and precedence

Support:
1. global preference;
2. series-level override;
3. movie-level override;
4. optional episode-level override if required.

More specific preferences take precedence over less specific preferences.

The UI language is completely independent of media track preferences.

## 3. Matching rules

For each new episode:
1. Try the most specific saved preference.
2. Match by language.
3. Consider title/semantic flags such as SDH, HI, forced, commentary.
4. Consider codec/channel preferences only as secondary matching criteria.
5. If only one usable track exists, select it.
6. If no suitable subtitle exists, disable subtitles.
7. If no audio preference can be matched, use the file's declared default track, then a sensible fallback.

Default example:
- English normal subtitle;
- English SDH subtitle.

If the user has not explicitly requested SDH, select normal English and keep SDH available for manual selection.

## 4. Updating preferences

When the user changes a track during playback, the app should offer or apply a preference update according to the configured scope. For MVP, a simple setting can define whether a manual selection applies to:
- this playback only;
- this series;
- globally.

Do not silently overwrite a global preference when the user intended a one-time change.

## 5. Subtitle delivery

Prefer separate subtitle delivery when supported by the client.

- External SRT: expose through a controlled subtitle endpoint.
- Embedded text subtitles: extract/remux or expose through a supported delivery path.
- ASS/SSA: support where the selected Media3 rendering path allows it; validate fonts and styling behavior.
- PGS/VobSub: identify as bitmap; preserve original stream and expose only if the client path supports it.
- Unsupported subtitle formats: show as unavailable rather than silently pretending they are supported.

Do not burn subtitles into the video unless the user explicitly chooses a compatibility fallback or a client limitation makes it necessary.

## 6. Preservation

Optimization must not silently remove subtitle languages. Subtitle tracks are generally small compared with video, so retaining all compatible text tracks is preferred.

The source media is never modified.
