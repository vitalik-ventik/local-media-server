# 10 — Security, Reliability, and Testing

## 1. Threat model and LAN boundary

The server is intended for a trusted home LAN, but LAN devices are not automatically trusted.

MVP safeguards:
- bind to private/LAN interfaces by default;
- do not enable public internet access or router port forwarding;
- validate every request;
- never accept arbitrary filesystem paths from Android clients;
- use opaque IDs and session-scoped media URLs;
- protect admin operations from accidental invocation by playback clients;
- avoid shell command construction;
- do not expose secrets or full stack traces;
- provide an option for a simple local admin PIN if the server is reachable by other household devices.

Full multi-user authentication is not required for MVP, but API boundaries should not make it impossible later.

## 2. Reliability

- All long-running jobs have states: queued, running, cancelling, completed, failed, cancelled.
- A job failure is recorded and retryable where safe.
- Cancellation must be cooperative first.
- Startup must reconcile stale playback/transcode sessions from a previous crash.
- Temporary files must have TTL cleanup.
- Cleanup must not remove active-session output.
- Database migrations must be versioned.
- Provide backup and restore.
- A missing external drive must not cause destructive reconciliation.
- Server restart must not lose metadata or playback history.

## 3. Logging and diagnostics

Use structured logs with:
- timestamp;
- level;
- component;
- job/session ID;
- event code;
- concise message.

Do not log:
- API keys;
- secrets;
- unnecessary personal information.

Include FFmpeg/FFprobe exit code and bounded stderr excerpts for diagnostics. Provide a diagnostics export with paths optionally redacted.

## 4. Testing strategy

### Unit tests
- filename parsing;
- season/episode extraction;
- media matching;
- track preference matching;
- missing-file reconciliation;
- playback mode selection;
- API validation;
- path normalization;
- job state transitions.

### Integration tests
- SQLite migrations and repositories;
- FFprobe parsing using representative fixtures;
- FFmpeg process lifecycle;
- Direct Play range requests;
- remux/transcode session creation and cancellation;
- metadata provider mock/offline behavior;
- scan cancellation and unavailable-drive behavior.

### Android tests
- TV remote focus navigation;
- server discovery and manual connection;
- language selection persistence;
- audio/subtitle selection;
- progress persistence;
- playback mode switch;
- reconnect after LAN interruption.

### Hardware acceptance tests
Test on the actual X96 Max Plus box and TV. A generic emulator cannot establish real codec compatibility.

Test at least:
- H.264 8-bit MP4/MKV;
- HEVC 8-bit;
- HEVC Main 10;
- AAC stereo;
- E-AC3 5.1;
- SRT external and embedded;
- multiple subtitle languages;
- seek and resume;
- Direct Play;
- audio-only transcode;
- video transcode;
- mode switch during playback;
- 2 clients browsing and one playing.

## 5. Acceptance criteria

The MVP is acceptable only when:

1. The server starts on Windows 11 and exposes health/API/UI.
2. The user can add multiple roots on different drives.
3. A scan indexes movies and series in non-standard nested folders.
4. `S01`, `S02`, `S01E01`, `1x01`, and `Season 01` patterns are handled.
5. An unavailable drive does not cause false Missing status for all its content.
6. A successfully completed scan marks genuinely absent files Missing while retaining metadata and history.
7. TMDB results and artwork are cached and remain visible offline.
8. The Android TV app can discover the server or connect manually.
9. The app can browse movies, series, and aggregated cartoons.
10. Direct Play supports seeking.
11. The user can switch to on-the-fly transcoding from the player and resume near the current position.
12. Transcode sessions are isolated per client and cleaned up.
13. Audio and subtitle selection works and preferences persist by semantic track properties.
14. The UI language can be selected as Russian, Ukrainian, or English and persists after restart.
15. Source media is never modified or deleted.
16. Multiple clients can connect without sharing playback state accidentally.
17. Core functionality continues without internet access.

## 6. Performance targets

Do not invent hard numeric performance promises before measuring the target hardware.

Measure and record:
- initial scan throughput;
- incremental scan time;
- FFprobe throughput;
- server memory use;
- Direct Play startup time;
- time to first HLS segment;
- sustained transcode speed versus real time;
- CPU/GPU utilization;
- concurrent client behavior.

For live transcoding, sustained conversion speed must remain above real-time playback speed with sufficient margin for buffering. If it cannot, the UI must report that the server cannot sustain the selected conversion profile.
