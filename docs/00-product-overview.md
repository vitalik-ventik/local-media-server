# 00 — Product Overview

## 1. Product vision

Build a private, local alternative to Plex for browsing and playing media stored on a Windows computer on Android TV devices connected to the same home network.

The product consists of:
- a Python-based media server;
- a browser-based administration interface;
- an Android TV application;
- FFmpeg/FFprobe-based media analysis and conversion;
- a local SQLite database and local artwork cache.

The product is not intended to be a public streaming service. It does not require cloud accounts, remote access, subscriptions, or an always-on internet connection.

## 2. Primary user journeys

1. The user adds one or more existing folders as library roots.
2. The server scans the roots, identifies media files, analyses streams, and attempts to match titles and episodes.
3. The user reviews uncertain matches and corrects them in the web administration UI.
4. The user opens the Android TV app, discovers or selects the server, and browses Movies, Series, or Cartoons.
5. The user starts playback. The server chooses Direct Play by default when possible.
6. If playback is problematic, the user opens the playback menu and explicitly switches to transcoding. The app asks the server to create a new compatible stream and resumes near the current playback position.
7. The app remembers playback progress and track preferences.
8. The user may request pre-optimization for selected files or a season. Original files remain untouched.

## 3. Product principles

- **Local-first:** browsing and playback of already indexed content work without internet.
- **Original preservation:** never modify, move, or delete source media files.
- **User control:** the user can manually correct metadata and select playback mode.
- **Progressive compatibility:** prefer Direct Play, then remux/direct stream, then only the necessary transcoding.
- **No unnecessary conversion:** resolution reduction and transcoding are not automatic defaults.
- **Stable identity:** a logical movie or series is not identified by its current filesystem path.
- **Multi-client:** each Android device has its own playback sessions, progress, and compatibility profile.
- **Simple operations:** no mandatory Docker, cloud services, or complex infrastructure.
- **Explicit localization:** UI language is selected by the user and is independent of media audio/subtitle language.

## 4. Scope

### MVP

- Windows server process and local web administration.
- Multiple configurable libraries and root folders.
- Recursive and incremental scanning with progress and error reporting.
- Movie and series identification, seasons, episodes, multiple file versions.
- Manual metadata matching and correction.
- Local metadata/artwork cache with TMDB as the initial metadata provider.
- Android TV app with remote-friendly browsing and playback.
- HTTP file delivery with byte-range support.
- Direct Play, remux where supported, and on-demand FFmpeg transcoding.
- Manual playback-mode switch from the Android player.
- Audio/subtitle selection and preference persistence.
- Per-device playback progress.
- Russian, Ukrainian, and English app UI.
- Multiple independent client sessions.

### Later / optional

- DLNA/UPnP discovery and playback endpoint.
- Advanced recommendations and watchlists.
- Hardware encoder acceleration, after benchmark and correctness tests.
- Advanced HDR tone mapping presets.
- Multiple user profiles and parental controls.
- Remote access outside the LAN.
- More metadata providers.
- Automatic compatibility learning and conversion suggestions.

## 5. Target environment and known hardware

Server baseline:
- Windows 11.
- AMD Ryzen 7 260, 8 cores / 16 threads.
- Integrated AMD Radeon 780M.
- 32 GB RAM.
- Local HDD/SSD and potentially removable drives.

Client baseline:
- X96 Max Plus Android TV box, 4 GB RAM / 64 GB storage.
- Wi-Fi 2.4 GHz and/or Ethernet LAN.
- More than one client may be connected, although concurrent viewing is expected to be uncommon.

One target TV is 1366×768 SDR. Full HD sources may still be useful; the server must not blindly downscale all content to 720p.

## 6. Explicit exclusions

The MVP does not require:
- public internet streaming;
- cloud authentication;
- mobile phone-first UI;
- server-side deletion or organization of source files;
- automatic conversion of every imported file;
- a mandatory standardized folder layout;
- DLNA as the primary playback mechanism.
