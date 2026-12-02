# Architecture Decision Register

This file records confirmed decisions separately from implementation details. Update it whenever a decision changes.

## Confirmed decisions

| ID | Decision | Status | Rationale |
|---|---|---|---|
| D-001 | Local-first system; no mandatory cloud account or remote access | Confirmed | Intended for home LAN playback |
| D-002 | Python + Flask server | Confirmed | User's preferred server approach |
| D-003 | SQLite for local application data | Confirmed | Single-machine deployment |
| D-004 | FFmpeg/FFprobe for media analysis and conversion | Confirmed | Required media tooling |
| D-005 | Android app is a first-class client | Confirmed | Custom TV interface and playback controls |
| D-006 | AndroidX Media3 is the primary playback candidate | Preferred | Native Android integration; validate on target box |
| D-007 | HTTP is the primary media delivery mechanism | Confirmed | Range requests, playback control, session management |
| D-008 | DLNA is optional, not the primary architecture | Confirmed | HTTP gives better control over tracks and progress |
| D-009 | Multiple user-defined libraries and roots | Confirmed | Existing folders should not need restructuring |
| D-010 | Content type is inferred and can be manually corrected | Confirmed | Flexible mixed folder structures |
| D-011 | Cartoons is an aggregate category/view | Confirmed | Animation can be movies or series |
| D-012 | Logical media items are separate from physical files | Confirmed | Multiple versions and multi-root series |
| D-013 | Source files are never modified/deleted by the server | Confirmed | User controls source media |
| D-014 | Missing files retain metadata and watch history | Confirmed | Reappearance should restore availability |
| D-015 | TMDB is the initial metadata provider | Initial choice | Local cache supports offline browsing |
| D-016 | Audio/subtitle preferences use semantic attributes, not stream index alone | Confirmed | Track order varies between episodes |
| D-017 | Playback modes: Automatic, Direct Play, Direct Stream, Transcode | Confirmed | User control and efficient delivery |
| D-018 | User can switch to live transcoding during playback | Confirmed | Explicit fallback for problematic files |
| D-019 | Live transcoding is per-client session | Confirmed | Independent clients and cleanup |
| D-020 | Pre-optimization is separate from live transcoding | Confirmed | Different output lifetime and purpose |
| D-021 | Original files remain untouched; optimized copies are separate | Confirmed | Preserve source quality |
| D-022 | Optimization modes: Off, Manual, Automatic when needed | Confirmed | Avoid unnecessary conversion |
| D-023 | Android UI languages: Russian, Ukrainian, English | Confirmed | Explicit user-selectable localization |
| D-024 | Internal code/API/database identifiers use English | Confirmed | Maintainability and future localization |
| D-025 | Multiple Android clients must be supported | Confirmed | Independent sessions and progress |

## Initial compatibility evidence

A user-provided source episode had:
- HEVC Main 10, 1920×960, 24 fps, 10-bit;
- E-AC3 5.1 audio;
- multiple text subtitle tracks.

A HandBrake-converted version that played successfully had:
- H.264 Main, 1920×960, 24 fps, 8-bit;
- AAC stereo, 48 kHz;
- text subtitles reported as TX3G.

Resolution and frame rate were unchanged. Both video codec/bit depth and audio codec/channel layout changed, so the evidence does not isolate the cause of the original playback issue. Use this as a test fixture, not as a universal compatibility rule.

## Open decisions — must be tested or agreed

| ID | Question | Suggested approach |
|---|---|---|
| O-001 | Exact Python version and packaging method | Select a supported version and package for Windows |
| O-002 | Web UI framework | Choose a maintainable lightweight framework |
| O-003 | Background job implementation | Start with bounded in-process workers |
| O-004 | Discovery protocol | Test mDNS first, UDP broadcast fallback, manual entry always |
| O-005 | Exact HLS variant/container | Validate Media3 on X96 Max Plus |
| O-006 | Exact FFmpeg output profile | Benchmark x264 and AMD hardware encoding |
| O-007 | Default transcoding quality/CRF | Determine from visual and performance tests |
| O-008 | MP4 vs MKV for persistent optimized files | Test track/subtitle compatibility and seeking |
| O-009 | TMDB image sizing/cache policy | Set after UI design |
| O-010 | Whether the web admin UI also needs ru/uk/en in MVP | Keep architecture localizable; Android three-language selector is mandatory |
| O-011 | Whether multiple episodes can map to multiple physical files in MVP | Prefer a flexible association model |
| O-012 | Local admin PIN/authentication | Decide based on LAN exposure and household needs |
| O-013 | Exact playback completion threshold | Make configurable; choose initial default during implementation |
| O-014 | Subtitle rendering support for ASS/SSA and bitmap formats | Validate on target Android device |
| O-015 | Hardware transcoding availability and stability on Radeon 780M | Benchmark; retain software fallback |

## Change control

When a decision changes:
1. Update the relevant specification document.
2. Update this register.
3. Add rationale and consequences.
4. Update tests and implementation tasks.
