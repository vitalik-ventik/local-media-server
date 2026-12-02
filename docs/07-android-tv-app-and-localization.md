# 07 — Android TV Application and Localization

## 1. Technology

- Kotlin.
- AndroidX Media3 as the primary playback engine.
- TV-optimized UI and navigation.
- Persistent local settings for selected server, device identity, and UI language.

The app must be designed for a TV remote, not a touch-first phone interface.

## 2. Main navigation

Suggested sections:
- Home;
- Movies;
- Series;
- Cartoons;
- Search;
- Settings.

Home may include:
- Continue Watching;
- Recently Added;
- Recently Watched;
- Next Episode.

Do not overcomplicate the initial home screen. Prioritize reliable focus navigation and fast browsing.

## 3. Content browsing

Support:
- poster grids;
- detail screen;
- movie versions/quality selection when multiple files exist;
- series seasons;
- episode list;
- watched/unwatched state;
- continue watching;
- next episode.

Cartoons is an aggregate view of animation content across libraries, not a separate physical storage type.

## 4. Playback UI

Playback controls must include:
- play/pause;
- seek;
- audio track selection;
- subtitle selection;
- playback mode selection;
- return to details;
- next episode where applicable.

The playback mode menu must offer:
- Automatic;
- Original / Direct Play;
- Direct Stream / Remux;
- Transcode on the fly.

When a user changes to Transcode:
- show a preparation/loading state;
- avoid creating duplicate sessions from repeated button presses;
- resume near the previous position;
- show a clear error and recovery action if transcoding fails.

A short pause during source switching is acceptable in MVP; seamless switching is not required.

## 5. Server discovery and connection

- Attempt LAN discovery using mDNS or UDP broadcast.
- Provide manual IP/host and port entry.
- Show server name and connection state.
- Support reconnect after Wi-Fi changes or temporary network loss.
- Do not assume the server IP is permanently fixed.

## 6. Client identity

Generate a stable installation ID on first launch. Allow the user to assign a friendly device name, e.g. `Living Room TV`.

Send client app version and a basic playback capability profile to the server. Do not rely only on the device model string to infer codec support.

## 7. UI localization

The Android app MUST provide an explicit language selector with exactly these initial supported languages:
- Russian (`ru`);
- Ukrainian (`uk`);
- English (`en`).

The selected language must persist across restarts.

Initial selection behavior:
1. If the Android system language is supported, it may be suggested as the initial language.
2. Otherwise default to English.
3. The user can change the language at any time in Settings.
4. Changing app language must not alter media audio/subtitle preferences.

All UI text must be externalized into Android localization resources. Do not hard-code visible strings in Kotlin classes, layouts, or business logic.

Use English for:
- package/module identifiers;
- class and method names;
- database fields;
- API property names;
- internal enums;
- log event identifiers.

Use translated resources for user-facing labels, messages, errors, accessibility descriptions, and dialogs.

Suggested resource organization:
- `values/strings.xml` — English default;
- `values-ru/strings.xml` — Russian;
- `values-uk/strings.xml` — Ukrainian.

The server web UI may initially be English or Russian, but its strings should also be externalized so localization can be added without architectural changes. The Android app's three-language selector is an MVP requirement.

## 8. Accessibility and TV usability

- Focus must always be visible.
- Back navigation must be predictable.
- Large enough typography for viewing distance.
- Avoid hover-only interactions.
- Do not require a keyboard for routine navigation.
- Search may support on-screen keyboard and optional voice input if the platform provides it.
- Loading, empty, offline, and error states must be designed explicitly.
